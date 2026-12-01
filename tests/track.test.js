// Tests du modèle de piste (js/track.js) : position de l'athlète le long de son couloir d'après une caméra
// fixe qui pivote pour le suivre. Lancer : node --test tests/track.test.js   (VERBOSE=1 pour les chiffres)
//
// La simulation ne reprend PAS le modèle du solveur (panorama cylindrique) : elle projette la vraie
// géométrie en perspective, fait suivre l'athlète par un opérateur en retard et qui tremble, zoome en cours
// de course, puis cumule les mouvements image à image comme le fait le stabilisateur de l'app.

import test from 'node:test';
import assert from 'node:assert/strict';
import { racePath, solveTrackPositions, TRACK } from '../js/track.js';

const VERBOSE = process.env.VERBOSE === '1';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Course filmée d'un point fixe par une caméra qui pivote.
 * cam : [x, y] dans le repère de la piste ; zoom : { t, factor, dur } ; hole : [t0, t1] athlète non vu ;
 * mirror : image dont l'abscisse décroît quand l'azimut croît (selon le côté d'où l'on filme).
 */
function simulate({
  race = 200, lane = 3, cam, fps = 50, W = 1920, F0 = 0.8 * 1920, zoom = null, vmax = 9.5, decay = 0.02,
  mirror = false, hole = null, seed = 1, scaleBias = 1, lag = 0.3, tremble = 0.004, mid = true,
  motionNoise = 0.15, zoomNoise = 1e-4, wobble = 0, crouch = false,
}) {
  const path = racePath(race, lane);
  const rand = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const dt = 1 / fps;
  const speed = (tt) => (tt <= 0 ? 0 : vmax * (1 - Math.exp(-tt / 1.3)) * (tt > 8 ? Math.max(0.3, 1 - decay * (tt - 8)) : 1));

  // Vérité : position le long du couloir à chaque image (départ à t = 0, 0,6 s d'attente avant).
  const t = [];
  const sTrue = [];
  const vTrue = [];
  let s = 0;
  let tFinish = NaN;
  let tBend = NaN;
  for (let i = 0, tt = -0.6; ; i++, tt += dt) {
    t.push(tt);
    sTrue.push(Math.min(path.D, s));
    vTrue.push(speed(tt));
    if (finite(tFinish) && tt > tFinish + 0.2) break;
    for (let q = 0; q < 10; q++) {
      const before = s;
      const tq = tt + (q * dt) / 10;
      s += (speed(tq + dt / 20) * dt) / 10;
      if (path.bendExit && before < path.bendExit && s >= path.bendExit) tBend = tq + dt / 10;
      if (before < path.D && s >= path.D) tFinish = tq + dt / 10;
    }
  }
  const n = t.length;

  // Caméra : elle suit l'athlète avec un temps de retard et un tremblement de la main.
  const sgn = mirror ? -1 : 1;
  const x = new Float64Array(n);
  const scaleRaw = new Float64Array(n);
  let alphaPrev = 0, alpha = 0, theta = 0, shake = 0, thetaPrevCam = 0, Fprev = F0;
  let S = 1, U = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = path.point(sTrue[i]);
    const raw = Math.atan2(ay - cam[1], ax - cam[0]);
    if (i === 0) alpha = raw;
    else {
      let d = raw - alphaPrev;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      alpha += d;
    }
    alphaPrev = raw;
    const r = Math.hypot(ax - cam[0], ay - cam[1]);
    theta = i === 0 ? alpha : theta + (alpha - theta) * (1 - Math.exp(-dt / lag));
    shake = 0.95 * shake + tremble * Math.sqrt(1 - 0.95 * 0.95) * gauss();
    const thetaCam = theta + shake;
    let F = F0;
    if (zoom) {
      const u = Math.min(1, Math.max(0, (t[i] - zoom.t) / zoom.dur));
      F = F0 * (1 + (zoom.factor - 1) * u * u * (3 - 2 * u));
    }
    // Mouvement de caméra estimé entre l'image précédente et celle-ci : similitude ajustée (moindres carrés)
    // sur des points fixes du décor répartis sur toute la largeur de l'image, en vraie perspective.
    if (i > 0) {
      let m = 0, sc = 0, sp = 0, scc = 0, scp = 0;
      for (let q = 0; q <= 20; q++) {
        const xc = (q * W) / 20;
        const beta = Math.atan((sgn * (xc - W / 2)) / F);
        const xPrev = W / 2 + sgn * Fprev * Math.tan(thetaCam + beta - thetaPrevCam);
        m++; sc += xc; sp += xPrev; scc += xc * xc; scp += xc * xPrev;
      }
      const ms = ((m * scp - sc * sp) / (m * scc - sc * sc)) * (1 + zoomNoise * gauss());
      const mt = (sp - ms * sc) / m + motionNoise * gauss();
      U = S * mt + U; // p_ref = S·p + U, comme dans js/pose.js
      S *= ms;
    }
    thetaPrevCam = thetaCam;
    Fprev = F;
    const xImg = W / 2 + sgn * F * Math.tan(alpha - thetaCam) + 3 * gauss();
    const seen = xImg > 0 && xImg < W && !(hole && t[i] > hole[0] && t[i] < hole[1]);
    x[i] = seen ? S * xImg + U : NaN;
    // Échelle d'après la longueur des jambes : bruitée (±7 %), éventuellement biaisée, ondulante (erreur lente
    // du squelette selon la posture et l'angle de vue) ou sous-estimée dans les starting-blocks (jambes pliées).
    const slow = Math.exp(wobble * Math.sin((2 * Math.PI * t[i]) / 3.7 + seed) + (crouch && t[i] < 1.2 ? -0.3 * (1 - Math.max(0, t[i]) / 1.2) : 0));
    scaleRaw[i] = seen ? ((S * F) / r) * scaleBias * slow * Math.exp(0.07 * gauss()) : NaN;
  }
  // … puis lissée sur ±0,4 s, comme dans l'app.
  const scale = new Float64Array(n).fill(NaN);
  const half = Math.round(0.4 * fps);
  for (let i = 0; i < n; i++) {
    if (!finite(scaleRaw[i])) continue;
    let m = 0, sum = 0;
    for (let q = Math.max(0, i - half); q <= Math.min(n - 1, i + half); q++) {
      if (finite(scaleRaw[q])) { m++; sum += Math.log(scaleRaw[q]); }
    }
    scale[i] = Math.exp(sum / m);
  }
  // Temps de passage relevés à l'image près.
  const snap = (tt) => Math.round(tt * fps) / fps;
  const passages = [{ t: 0, d: 0 }];
  if (mid && path.bendExit) passages.push({ t: snap(tBend), d: path.bendExit });
  passages.push({ t: snap(tFinish), d: path.D });
  return { t: Float64Array.from(t), x, scale, passages, path, W, cam, sTrue, vTrue, tFinish };
}

const finite = Number.isFinite;

/** Écarts à la vérité, entre le premier et le dernier passage. */
function errors(sim, r) {
  let n = 0, se = 0, ve = 0, nv = 0, worst = 0;
  for (let i = 0; i < sim.t.length; i++) {
    if (!finite(r.s[i])) continue;
    const e = r.s[i] - sim.sTrue[i];
    n++;
    se += e * e;
    worst = Math.max(worst, Math.abs(e));
    // (La première seconde est exclue pour la vitesse : le lissage y arrondit le démarrage.)
    if (sim.t[i] > 1 && sim.t[i] < sim.tFinish - 0.3) {
      ve += Math.abs(r.v[i] - sim.vTrue[i]);
      nv++;
    }
  }
  const camErr = r.camera ? Math.hypot(r.camera.x - sim.cam[0], r.camera.y - sim.cam[1]) : NaN;
  return { rms: Math.sqrt(se / n), worst, v: ve / nv, cam: camErr };
}

function solve(sim, extra = {}) {
  const t0 = performance.now();
  const r = solveTrackPositions({ t: sim.t, x: sim.x, scale: sim.scale, passages: sim.passages, path: sim.path, width: sim.W, ...extra });
  r.ms = performance.now() - t0;
  return r;
}

function report(name, sim, r) {
  const e = r.ok ? errors(sim, r) : {};
  if (VERBOSE) {
    console.log(
      name.padEnd(46),
      r.ok
        ? `s rms ${e.rms.toFixed(2)} m (max ${e.worst.toFixed(2)}) · v ${e.v.toFixed(2)} m/s · caméra ${e.cam.toFixed(1)} m · f ${r.camera.f.toFixed(0)} · k ${r.scaleFactor.toFixed(2)} · résidus ${r.residual.x.toFixed(1)} px / ${r.residual.scale.toFixed(3)} · qualité ${r.quality.toFixed(2)} · ${r.ms.toFixed(0)} ms`
        : `REFUSÉ : ${r.reason} (${r.ms.toFixed(0)} ms)`
    );
  }
  return e;
}

// Emplacements de caméra (repère de la piste : pelouse au centre, ligne droite d'arrivée en bas).
const TRIBUNE = [0, -70]; // face au milieu de la ligne droite d'arrivée, à 30 m
const PELOUSE = [0, 0];
const VIRAGE = [-100, -25]; // à l'extérieur du virage de départ du 200 m : l'athlète finit en s'éloignant

test('tracé : longueurs, départs décalés et raccords de la piste standard', () => {
  // Couloir 1 : un tour fait 400 m, le départ du 400 m est sur la ligne d'arrivée.
  const p400 = racePath(400, 1);
  const start = p400.point(0);
  const finish = p400.point(400);
  assert.ok(Math.hypot(start[0] - finish[0], start[1] - finish[1]) < 0.02, 'tour de 400 m au couloir 1');
  assert.ok(Math.abs(finish[0] - TRACK.straight / 2) < 1e-9 && Math.abs(finish[1] + 36.8) < 1e-9);
  // Longueur du tracé = distance annoncée, sans saut, pour chaque course et plusieurs couloirs.
  for (const [race, lane] of [[100, 4], [200, 1], [200, 3], [200, 8], [400, 1], [400, 5], [400, 8]]) {
    const p = racePath(race, lane);
    let len = 0;
    let jump = 0;
    let prev = p.point(0);
    for (let d = 0.1; d <= p.D + 1e-9; d += 0.1) {
      const q = p.point(d);
      const step = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
      len += step;
      jump = Math.max(jump, step);
      prev = q;
    }
    assert.ok(Math.abs(len - race) < 0.05, `${race} m couloir ${lane} : ${len.toFixed(2)} m`);
    assert.ok(jump < 0.11, `${race} m couloir ${lane} : saut de ${jump.toFixed(2)} m`);
    assert.ok(Math.abs(p.point(p.D)[0] - TRACK.straight / 2) < 1e-9, 'arrivée commune');
  }
  // 200 m : départ dans le virage, d'autant plus avancé que le couloir est extérieur ; sortie de virage à 115,61 m.
  const a = racePath(200, 1);
  const b = racePath(200, 8);
  assert.ok(Math.abs(a.bendExit - 115.61) < 1e-9 && Math.abs(racePath(400, 3).bendExit - 315.61) < 1e-9);
  assert.equal(racePath(100, 2).bendExit, null);
  assert.ok(Math.abs(a.point(0)[0] + TRACK.straight / 2) < 0.01 && a.point(0)[1] > 36, 'départ du 200 m au couloir 1 : entrée du virage');
  assert.ok(b.point(0)[0] < a.point(0)[0] - 3, 'départ décalé au couloir 8');
  // Ligne droite libre.
  const line = racePath({ straight: 60 }, 2);
  assert.ok(Math.abs(line.point(60)[0] - line.point(0)[0] - 60) < 1e-9 && line.bendExit === null);
});

// Conditions difficiles, toutes à la fois : zoom ×1,5 en cours de course, athlète caché 3 s, échelle qui ondule
// de ±8 % (en plus de son bruit de ±7 %), jambes pliées au départ (échelle sous-estimée de 30 %), stabilisateur
// bruité (1 px par image, soit ~35 px de dérive sur la course), opérateur en retard de 0,3 s et qui tremble.
const HARD = { zoom: { t: 6, factor: 1.5, dur: 1.5 }, hole: [16, 19], wobble: 0.08, crouch: true, motionNoise: 1, zoomNoise: 5e-4 };

test('200 m, trois passages (départ, sortie de virage, arrivée) : position et vitesse retrouvées', () => {
  const cases = [
    ['tribune, face à la ligne droite', { cam: TRIBUNE, seed: 5 }],
    ['pelouse, au centre (image inversée)', { cam: PELOUSE, seed: 5, mirror: true }],
    ['extérieur du virage de départ', { cam: VIRAGE, seed: 2 }],
    ['extérieur du virage de départ (autre tirage)', { cam: VIRAGE, seed: 5 }],
  ];
  for (const [name, opts] of cases) {
    const sim = simulate({ race: 200, lane: 3, ...HARD, ...opts });
    const r = solve(sim);
    const e = report(`200 m · ${name}`, sim, r);
    assert.ok(r.ok, `${name} : ${r.reason}`);
    // Atteint sur six tirages par emplacement : 0,3 à 2,0 m (rms), 0,15 à 0,55 m/s ; caméra retrouvée à
    // moins de 4 m (8 m dans un tirage depuis la tribune). Le plus dur : l'athlète qui s'éloigne de la caméra.
    assert.ok(e.rms < 2.5, `${name} : position à ${e.rms.toFixed(2)} m près (rms)`);
    assert.ok(e.worst < 5, `${name} : pire écart ${e.worst.toFixed(2)} m`);
    assert.ok(e.v < 0.6, `${name} : vitesse à ${e.v.toFixed(2)} m/s près`);
    assert.ok(e.cam < 5, `${name} : caméra à ${e.cam.toFixed(1)} m`);
    assert.ok(r.quality > 0.5, `${name} : qualité ${r.quality.toFixed(2)}`);
    assert.equal(r.hint, null);
    assert.equal(Math.sign(r.camera.f), opts.mirror ? -1 : 1, 'sens du panoramique');
    // Recalage exact sur les passages.
    for (const p of sim.passages) {
      const i = sim.t.findIndex((tt) => tt >= p.t - 1e-9);
      assert.ok(Math.abs(r.s[i] - p.d) < 0.3, `${name} : passage à ${p.d} m`);
    }
    // Rien en dehors des passages ; position jamais décroissante ; vitesses plausibles.
    assert.ok(Number.isNaN(r.s[0]) && Number.isNaN(r.v[0]));
    for (let i = 1; i < sim.t.length; i++) {
      if (!finite(r.s[i]) || !finite(r.s[i - 1])) continue;
      assert.ok(r.s[i] >= r.s[i - 1]);
      assert.ok(r.v[i] >= 0 && r.v[i] < 13);
    }
  }
});

test('200 m, deux passages seulement (départ et arrivée) : moins précis, signalé', () => {
  for (const [name, cam] of [['tribune', TRIBUNE], ['pelouse', PELOUSE], ['virage', VIRAGE]]) {
    const sim = simulate({ race: 200, lane: 3, cam, seed: 2, ...HARD, hole: null, mid: false });
    const r = solve(sim);
    const e = report(`200 m, 2 passages · ${name}`, sim, r);
    assert.ok(r.ok, r.reason);
    // Atteint sur six tirages : 0,4 à 3,1 m (rms), 0,3 à 0,65 m/s, jusqu'à 5 m d'écart au pire instant ;
    // la caméra peut être située à 13 m près seulement (tribune). Un 3e passage divise ces écarts par 2 à 3.
    assert.ok(e.rms < 4, `${name} : ${e.rms.toFixed(2)} m`);
    assert.ok(e.worst < 8, `${name} : pire écart ${e.worst.toFixed(2)} m`);
    assert.ok(e.v < 0.9, `${name} : ${e.v.toFixed(2)} m/s`);
    assert.match(r.hint, /milieu/);
  }
});

test('400 m : trois passages suffisent ; avec deux, filmé de la tribune, le résultat est mal contraint et le dit', () => {
  const opts = { race: 400, lane: 4, cam: TRIBUNE, vmax: 8.8, decay: 0.007, seed: 2, ...HARD, hole: [30, 33] };
  const sim = simulate(opts);
  const r3 = solve(sim);
  const e3 = report('400 m · tribune, 3 passages', sim, r3);
  assert.ok(r3.ok, r3.reason);
  assert.ok(e3.rms < 2 && e3.v < 0.4 && e3.cam < 5, JSON.stringify(e3));
  assert.ok(r3.quality > 0.5);
  // Départ et arrivée d'un 400 m sont au même endroit : vus de l'extérieur de la piste, ces deux seuls passages
  // ne donnent presque aucun écart d'angle, donc pas de focale fiable. Cas mal conditionné, documenté :
  // selon les tirages la position est juste à 1 m près ou fausse de 4 à 15 m (rms), sans que les résidus le
  // montrent ; la qualité est donc toujours basse (< 0,2) et un conseil est donné.
  const two = { ...sim, passages: [sim.passages[0], sim.passages[2]] };
  const r2 = solve(two);
  const e2 = report('400 m · tribune, 2 passages (mal conditionné)', two, r2);
  if (r2.ok) {
    assert.ok(r2.quality < 0.3, `qualité ${r2.quality.toFixed(2)}`);
    assert.match(r2.hint, /milieu de la course/);
  }
  // Depuis la pelouse, la caméra fait un tour complet : deux passages suffisent.
  const inside = simulate({ ...opts, cam: PELOUSE, mid: false });
  const ri = solve(inside);
  const ei = report('400 m · pelouse, 2 passages', inside, ri);
  assert.ok(ri.ok && ei.rms < 2 && ei.v < 0.4, JSON.stringify(ei));
});

test('100 m en ligne droite : de côté ou de trois quarts', () => {
  const cases = [
    ['de côté, à 30 m', { cam: [0, -70] }],
    ["de côté, près de l'arrivée, en dézoomant", { cam: [35, -62], zoom: { t: 1, factor: 0.67, dur: 3 } }],
    ['de trois quarts, derrière le départ', { cam: [-75, -55] }],
  ];
  for (const [name, opts] of cases) {
    const sim = simulate({ race: 100, lane: 4, vmax: 10.2, seed: 2, wobble: 0.08, crouch: true, motionNoise: 1, ...opts });
    const r = solve(sim);
    const e = report(`100 m · ${name}`, sim, r);
    assert.ok(r.ok, r.reason);
    // Atteint : 0,5 à 1,8 m (rms) et 0,2 à 0,7 m/s selon les tirages ; sur 10 s de course, les erreurs lentes
    // de l'échelle et la dérive du stabilisateur se moyennent moins que sur un 200 m.
    assert.ok(e.rms < 2.2 && e.v < 0.7, `${name} : ${JSON.stringify(e)}`);
    // En ligne droite, la caméra et son symétrique par rapport au couloir expliquent les mesures aussi bien :
    // l'un ou l'autre est accepté (la position de l'athlète est la même).
    const yLane = sim.path.point(0)[1];
    const mirrored = Math.hypot(r.camera.x - sim.cam[0], r.camera.y - (2 * yLane - sim.cam[1]));
    assert.ok(Math.min(e.cam, mirrored) < 6, `${name} : caméra à ${Math.min(e.cam, mirrored).toFixed(1)} m`);
  }
});

test("échelle biaisée (taille mal saisie) : sans effet, absorbée par le facteur d'échelle", () => {
  const a = simulate({ cam: VIRAGE, seed: 3, zoom: HARD.zoom, scaleBias: 0.85 });
  const b = simulate({ cam: VIRAGE, seed: 3, zoom: HARD.zoom, scaleBias: 1.15 });
  const ra = solve(a);
  const rb = solve(b);
  assert.ok(ra.ok && rb.ok);
  assert.ok(Math.abs(rb.scaleFactor / ra.scaleFactor - 1.15 / 0.85) < 0.02);
  let worst = 0;
  for (let i = 0; i < a.t.length; i++) if (finite(ra.s[i])) worst = Math.max(worst, Math.abs(ra.s[i] - rb.s[i]));
  assert.ok(worst < 0.3, `écart entre les deux : ${worst.toFixed(2)} m`);
  assert.ok(errors(a, ra).rms < 2);
});

test('mesures incohérentes ou insuffisantes : refus propre, avec la raison', () => {
  const sim = simulate({ cam: TRIBUNE, seed: 4, zoom: HARD.zoom });
  const call = (o) => solveTrackPositions({ t: sim.t, x: sim.x, scale: sim.scale, passages: sim.passages, path: sim.path, width: sim.W, ...o });
  const refused = (r, pattern) => {
    assert.equal(r.ok, false);
    assert.match(r.reason, pattern);
    assert.equal(r.s.length, sim.t.length);
    assert.ok(r.s.every(Number.isNaN) && r.v.every(Number.isNaN));
    assert.equal(r.quality, 0);
  };
  const rand = mulberry32(9);
  refused(call({ x: Float64Array.from(sim.x, () => rand() * 4000) }), /ne correspondent pas/);
  let walk = 0;
  refused(call({ x: Float64Array.from(sim.x, () => (walk += (rand() - 0.5) * 60)) }), /ne correspondent pas/);
  // Mauvaise course : un 100 m en ligne droite pour les mesures d'un 200 m.
  refused(call({ path: racePath(100, 3), passages: [{ t: 0, d: 0 }, { t: sim.passages[2].t, d: 100 }] }), /ne correspondent pas/);
  // Échelle sans rapport avec la distance (constante) ou absente.
  refused(call({ scale: new Float64Array(sim.t.length).fill(20) }), /ne correspondent pas/);
  refused(call({ scale: new Float64Array(sim.t.length).fill(NaN) }), /échelle/);
  // Passages.
  refused(call({ passages: [sim.passages[0]] }), /deux temps de passage/);
  refused(call({ passages: [{ t: 0, d: 0 }, { t: 10, d: 200 }] }), /vitesse impossible/);
  refused(call({ passages: [{ t: 0, d: 200 }, { t: 20, d: 0 }] }), /distances croissantes/);
  refused(call({ x: Float64Array.from(sim.x, (q, i) => (sim.t[i] < 3 || sim.t[i] > 20 ? NaN : q)) }), /visible/);
  refused(call({ path: null }), /Tracé/);
});

test('entrées douteuses mais plausibles : un résultat, avec une qualité en baisse', () => {
  const sim = simulate({ cam: TRIBUNE, seed: 4, zoom: HARD.zoom });
  const good = solve(sim);
  report('référence', sim, good);
  assert.ok(good.ok && good.quality > 0.7);
  // Passage de la sortie de virage relevé 2 s trop tard : la course ne « colle » plus (position fausse de plus de 10 m).
  const late = { ...sim, passages: sim.passages.map((p, i) => (i === 1 ? { t: p.t + 2, d: p.d } : p)) };
  const r1 = solve(late);
  report('passage du milieu décalé de 2 s', late, r1);
  assert.ok(!r1.ok || r1.quality < 0.5 * good.quality, `qualité ${r1.quality}`);
  // Mauvais couloir (8 au lieu de 3).
  const lane = { ...sim, path: racePath(200, 8) };
  const r2 = solve(lane);
  report('couloir 8 au lieu de 3', sim, r2);
  assert.ok(!r2.ok || r2.quality < 0.5 * good.quality, `qualité ${r2.quality}`);
  // Une erreur d'une ou deux images sur un passage (0,3 s ici, c'est déjà beaucoup) reste tolérée.
  const near = { ...sim, passages: sim.passages.map((p, i) => (i === 1 ? { t: p.t + 0.3, d: p.d } : p)) };
  const r3 = solve(near);
  const e3 = report('passage du milieu décalé de 0,3 s', sim, r3);
  assert.ok(r3.ok && e3.rms < 3.5, JSON.stringify(e3));
});

test("suivi passé une seconde sur un autre coureur : la courbe n'en tient pas compte", () => {
  const burst = (sim, shift) => ({
    ...sim,
    x: Float64Array.from(sim.x, (q, i) => (sim.t[i] > 9 && sim.t[i] < 10 ? q + shift : q)),
    scale: Float64Array.from(sim.scale, (q, i) => (sim.t[i] > 9 && sim.t[i] < 10 ? q * 1.2 : q)),
  });
  const near = (sim, r) => {
    let worst = 0;
    for (let i = 0; i < sim.t.length; i++) if (sim.t[i] > 8.5 && sim.t[i] < 10.5) worst = Math.max(worst, Math.abs(r.s[i] - sim.sTrue[i]));
    return worst;
  };
  for (const [name, cam] of [['tribune', TRIBUNE], ['pelouse', PELOUSE]]) {
    const sim = simulate({ cam, seed: 2, ...HARD });
    const clean = solve(sim);
    for (const shift of [250, -250]) {
      const bad = burst(sim, shift);
      const r = solve(bad);
      const e = report(`écart de ${shift} px pendant 1 s · ${name}`, sim, r);
      assert.ok(r.ok, r.reason);
      // Autour du passage aberrant, la courbe reste à moins de 1,5 m de la vérité (0,3 à 0,4 m atteints).
      assert.ok(near(sim, r) < 1.5, `${name} ${shift} : ${near(sim, r).toFixed(2)} m`);
      assert.ok(e.rms < errors(sim, clean).rms + 0.5);
      assert.ok(r.residual.outliers > 0.01 && r.quality < clean.quality);
    }
  }
  // Limite connue, documentée : si l'écart tombe juste avant une phase où l'athlète s'éloigne de la caméra
  // (l'azimut ne dit alors presque plus rien), un écart modéré (4 m vers l'arrière) est en partie suivi :
  // la courbe peut être fausse de 4 à 5 m pendant 2 s. Le reste de la course n'est pas touché.
  const sim = simulate({ cam: VIRAGE, seed: 2, ...HARD });
  const r = solve(burst(sim, 250));
  const e = report('écart de 250 px pendant 1 s · virage (limite)', sim, r);
  assert.ok(r.ok && near(sim, r) < 6 && e.rms < 2.5, `${near(sim, r).toFixed(2)} m, rms ${e.rms.toFixed(2)}`);
});

test('temps de calcul : un 200 m de 1 300 images en moins de 5 s', () => {
  const sim = simulate({ cam: VIRAGE, seed: 1, ...HARD });
  assert.ok(sim.t.length > 1200, `${sim.t.length} images`);
  const r = solve(sim);
  if (VERBOSE) console.log(`${sim.t.length} images : ${r.ms.toFixed(0)} ms`);
  assert.ok(r.ok && r.ms < 5000, `${r.ms.toFixed(0)} ms`);
});

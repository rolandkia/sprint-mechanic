// Tests des mesures de technique (posture à la pose du pied).
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRun, stabilizeFrames } from '../js/analysis.js';
import { postureAt, postureIn, sideViewRatio, measureTechnique, smoothFrames, keyFrames, assignPhases, dropImpossible, EXTRAS, MESURES } from '../js/technique.js';
import { computeHomography } from '../js/geometry.js';
import { simulateRun, calibrationPoints, MEDIAPIPE_3D } from '../js/simulate.js';
import { LM } from '../js/analysis.js';

const VERBOSE = process.env.VERBOSE === '1';
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Squelette dessiné à la main (pixels, y vers le bas), angles connus, course vers la droite (dir = 1). */
function skeleton({ trunk, shin, thigh, footAhead, mirror = false }) {
  const pts = new Float32Array(99).fill(0);
  const set = (k, x, y) => {
    pts[k * 3] = mirror ? 1000 - x : x;
    pts[k * 3 + 1] = y;
    pts[k * 3 + 2] = 0.9;
  };
  const hip = [500, 500];
  set(LM.L_HIP, hip[0], hip[1]);
  set(LM.R_HIP, hip[0], hip[1]);
  const sh = [hip[0] + 300 * Math.sin(rad(trunk)), hip[1] - 300 * Math.cos(rad(trunk))];
  set(LM.L_SHOULDER, sh[0], sh[1]);
  set(LM.R_SHOULDER, sh[0], sh[1]);
  // Jambe d'appui (gauche) : milieu du pied à footAhead px devant les hanches.
  const toe = [hip[0] + footAhead + 20, 905];
  const ankle = [hip[0] + footAhead - 20, 900];
  set(LM.L_TOE, ...toe);
  set(LM.L_ANKLE, ...ankle);
  set(LM.L_KNEE, ankle[0] + 200 * Math.sin(rad(shin)), ankle[1] - 200 * Math.cos(rad(shin)));
  // Jambe libre (droite).
  set(LM.R_KNEE, hip[0] + 200 * Math.sin(rad(thigh)), hip[1] + 200 * Math.cos(rad(thigh)));
  set(LM.R_ANKLE, hip[0] - 100, 650);
  set(LM.R_TOE, hip[0] - 80, 640);
  return pts;
}

test('posture : angles exacts sur un squelette connu, dans les deux sens de course', () => {
  const want = { trunk: 10, shin: 5, thigh: -12, footAhead: 120 };
  for (const mirror of [false, true]) {
    const p = postureAt(skeleton({ ...want, mirror }), 'L', mirror ? -1 : 1);
    assert.ok(Math.abs(p.trunk - want.trunk) < 0.01, `tronc ${p.trunk}`);
    assert.ok(Math.abs(p.shin - want.shin) < 0.01, `tibia ${p.shin}`);
    assert.ok(Math.abs(p.thigh - want.thigh) < 0.01, `cuisse ${p.thigh}`);
    assert.ok(Math.abs(p.footAhead - want.footAhead) < 0.01, `pied ${p.footAhead}`);
  }
  // De profil, épaules et hanches se superposent ; de face, elles s'écartent.
  assert.ok(sideViewRatio(skeleton(want)) < 0.1);
});

/** Posture réelle du coureur simulé au moment de la pose du pied. */
function truthAt(sim, g) {
  const w = sim.bodyAt(g.td);
  const st = g.foot === 'G' ? { toe: LM.L_TOE, ankle: LM.L_ANKLE, knee: LM.L_KNEE } : { toe: LM.R_TOE, ankle: LM.R_ANKLE, knee: LM.R_KNEE };
  const sw = g.foot === 'G' ? { hip: LM.R_HIP, knee: LM.R_KNEE } : { hip: LM.L_HIP, knee: LM.L_KNEE };
  const [ax, , az] = w[st.ankle];
  const [kx, , kz] = w[st.knee];
  const [tx] = w[st.toe];
  const hipX = w[LM.L_HIP][0];
  return {
    trunk: deg(Math.atan2(w[LM.L_SHOULDER][0] - hipX, w[LM.L_SHOULDER][2] - w[LM.L_HIP][2])),
    shin: deg(Math.atan2(kx - ax, kz - az)),
    thigh: deg(Math.atan2(w[sw.knee][0] - w[sw.hip][0], w[sw.hip][2] - w[sw.knee][2])),
    footAhead: (ax + tx) / 2 - hipX,
  };
}

/** Erreur de la valeur médiane de la course (ce que l'app affiche) et des appuis pris un à un. */
function compare(result, sim) {
  const errs = { trunk: [], shin: [], thigh: [], footAhead: [], footShare: [] };
  for (const c of result.contacts) {
    if (!c.tech) continue;
    const g = sim.truth.reduce((a, b) => (Math.abs(b.td - c.td) < Math.abs(a.td - c.td) ? b : a));
    if (Math.abs(g.td - c.td) > 0.04) continue;
    const want = truthAt(sim, g);
    want.footShare = want.footAhead / (sim.bodyAt(g.to)[LM.L_HIP][0] - sim.bodyAt(g.td)[LM.L_HIP][0]);
    for (const k of Object.keys(errs)) if (Number.isFinite(c.tech[k])) errs[k].push(c.tech[k] - want[k]);
  }
  const med = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
  };
  const report = Object.fromEntries(
    Object.entries(errs).map(([k, a]) => [k, { n: a.length, median: +med(a).toFixed(3), max: +Math.max(...a.map(Math.abs)).toFixed(3) }])
  );
  if (VERBOSE) console.table(report);
  return report;
}

test('technique : caméra de côté calibrée, 240 i/s', () => {
  const sim = simulateRun({ fps: 240, seed: 3 });
  const { world, image } = calibrationPoints(sim.cam, 34, 46);
  const r = analyzeRun(sim.frames, { H: computeHomography(image, world), laneY: 0.61, zone: [34, 46] });
  assert.ok(r.ok, r.error);
  // (Les premiers et derniers appuis sont hors champ ou commencés avant la vidéo.)
  assert.ok(r.technique.available && r.technique.measured >= 6, JSON.stringify(r.technique));
  const e = compare(r, sim);
  // Valeurs de la course (médianes) : ce que l'app affiche.
  assert.ok(e.trunk.n >= 6 && Math.abs(e.trunk.median) < 2.5, `tronc ${JSON.stringify(e.trunk)}`);
  assert.ok(Math.abs(e.shin.median) < 5, `tibia ${JSON.stringify(e.shin)}`);
  assert.ok(Math.abs(e.thigh.median) < 7, `cuisse ${JSON.stringify(e.thigh)}`);
  assert.ok(Math.abs(e.footAhead.median) < 0.04, `pied ${JSON.stringify(e.footAhead)}`);
  assert.ok(Math.abs(e.footShare.median) < 0.05, `part devant ${JSON.stringify(e.footShare)}`);
  // Appui par appui, les angles des jambes restent plus bruités (instant de la pose à quelques ms près).
  assert.ok(e.trunk.max < 4 && e.shin.max < 14, JSON.stringify(e));
  // Résumé par phase : la vitesse max est trouvée, avec un repère pour chaque mesure.
  const vmax = r.technique.phases.find((p) => p.key === 'vmax');
  assert.ok(vmax && vmax.n >= 3, JSON.stringify(r.technique.phases.map((p) => [p.key, p.n])));
  assert.ok(['ok', 'limite', 'surveiller'].includes(vmax.values.trunk.status));
});

test('technique : téléphone qui suit l’athlète, sans calibration, 120 i/s', () => {
  const sim = simulateRun({ fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 21 });
  const r = analyzeRun(stabilizeFrames(sim.frames), { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(r.ok, r.error);
  const e = compare(r, sim);
  // Vu un peu en biais aux extrémités : angles légèrement grossis, distances en cm moins justes ;
  // la part de l'appui faite devant le bassin (sans échelle) reste juste.
  assert.ok(e.trunk.n >= 6 && Math.abs(e.trunk.median) < 3, `tronc ${JSON.stringify(e.trunk)}`);
  assert.ok(Math.abs(e.shin.median) < 8, `tibia ${JSON.stringify(e.shin)}`);
  assert.ok(Math.abs(e.footShare.median) < 0.05, `part devant ${JSON.stringify(e.footShare)}`);
  assert.ok(Math.abs(e.footAhead.median) < 0.12, `pied ${JSON.stringify(e.footAhead)}`);
});

test('technique : vue de face, pas d’angles', () => {
  const sim = simulateRun({ fps: 120, camera: { C: [66, 1.6, 1.3], yawDeg: -90 }, noisePx: 0.5, seed: 31 });
  const r = analyzeRun(sim.frames, { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(r.ok, r.error);
  assert.ok(!r.technique.available, 'aucune mesure de technique de face');
  assert.ok(r.technique.reason.includes('face'));
});

// ---------- Mesures enrichies : lissage, plan de course en 3D, genou, talon, bassin, bras ----------

/**
 * Squelette 3D connu, construit dans le plan de course (avant, droite, haut ; mètres, origine aux hanches) puis vu
 * par une caméra : la course fait l'angle `yaw` avec le plan de l'image (0 = pur profil, > 0 = l'athlète s'éloigne).
 * Rend les points de l'image (projection à plat, 400 px par mètre) et les points 3D au format de MediaPipe
 * (x vers la droite de l'image, y vers le bas, z en profondeur).
 */
function skeleton3D({ trunk, shin, thigh, footAhead, elbowL = 90, elbowR = 110, yaw = 0, mirror = false }) {
  const body = new Array(33).fill(null).map(() => [0, 0, 0]);
  const up = (a) => [Math.sin(rad(a)), Math.cos(rad(a))]; // [avant, haut] d'un segment incliné de a par rapport à la verticale
  body[LM.L_HIP] = [0, -0.1, 0];
  body[LM.R_HIP] = [0, 0.1, 0];
  const sh = up(trunk).map((v) => 0.5 * v);
  body[LM.L_SHOULDER] = [sh[0], -0.18, sh[1]];
  body[LM.R_SHOULDER] = [sh[0], 0.18, sh[1]];
  // Jambe d'appui (gauche) : milieu du pied à footAhead devant les hanches.
  const ankle = [footAhead - 0.1, -0.8];
  body[LM.L_TOE] = [footAhead + 0.1, -0.08, -0.86];
  body[LM.L_ANKLE] = [ankle[0], -0.08, ankle[1]];
  body[LM.L_HEEL] = [footAhead - 0.14, -0.08, -0.85];
  const knee = [ankle[0] + 0.43 * up(shin)[0], ankle[1] + 0.43 * up(shin)[1]];
  body[LM.L_KNEE] = [knee[0], -0.08, knee[1]];
  // Jambe libre (droite).
  body[LM.R_KNEE] = [0.43 * Math.sin(rad(thigh)), 0.08, -0.43 * Math.cos(rad(thigh))];
  body[LM.R_ANKLE] = [-0.3, 0.08, -0.4];
  body[LM.R_HEEL] = [-0.36, 0.08, -0.38];
  body[LM.R_TOE] = [-0.2, 0.08, -0.48];
  // Bras : le gauche 20° en avant, le droit 30° en arrière, coudes fléchis.
  for (const [s, e, w, y, a, E] of [[11, 13, 15, -0.18, 20, elbowL], [12, 14, 16, 0.18, -30, elbowR]]) {
    const el = [body[s][0] + 0.3 * Math.sin(rad(a)), body[s][2] - 0.3 * Math.cos(rad(a))];
    const f = a + 180 - E;
    body[e] = [el[0], y, el[1]];
    body[w] = [el[0] + 0.27 * Math.sin(rad(f)), y, el[1] - 0.27 * Math.cos(rad(f))];
  }
  const c = Math.cos(rad(yaw));
  const s = Math.sin(rad(yaw));
  const pts = new Float32Array(99);
  const world = new Float32Array(99);
  body.forEach(([f, r, u], k) => {
    // avant = (c, 0, s) ; droite de l'athlète = (s, 0, -c) : il montre son côté droit à la caméra.
    const x = (mirror ? -1 : 1) * (f * c + r * s);
    world.set([x, -u, f * s - r * c], k * 3);
    pts.set([960 + 400 * x, 540 - 400 * u, 0.9], k * 3);
  });
  const hipKnee = [knee[0], knee[1]];
  const kneeAngle = deg(Math.acos((-hipKnee[0] * (ankle[0] - knee[0]) - hipKnee[1] * (ankle[1] - knee[1])) / (Math.hypot(...hipKnee) * 0.43)));
  return { pts, world, kneeAngle };
}

test('posture en 3D : angles exacts quel que soit l’angle de vue, là où l’image seule se trompe', () => {
  const want = { trunk: 15, shin: -12, thigh: 35, footAhead: 0.32 };
  for (const mirror of [false, true]) {
    for (const yaw of [0, 25, 40, -40]) {
      const sk = skeleton3D({ ...want, yaw, mirror });
      const dir = mirror ? -1 : 1;
      const p = postureIn(sk.pts, sk.world, 'L', dir);
      assert.equal(p.source, '3d');
      assert.ok(Math.abs(p.yaw - yaw) < 0.01, `biais ${p.yaw} au lieu de ${yaw}`);
      assert.ok(Math.abs(p.trunk - want.trunk) < 0.01, `tronc ${p.trunk}`);
      assert.ok(Math.abs(p.shin - want.shin) < 0.01, `tibia ${p.shin}`);
      assert.ok(Math.abs(p.thigh - want.thigh) < 0.01, `cuisse ${p.thigh}`);
      assert.ok(Math.abs(p.footAhead - want.footAhead) < 1e-4, `pied ${p.footAhead}`);
      assert.ok(Math.abs(p.knee - sk.kneeAngle) < 0.01, `genou ${p.knee} au lieu de ${sk.kneeAngle}`);
      assert.ok(Math.abs(p.elbow.L - 90) < 0.01 && Math.abs(p.elbow.R - 110) < 0.01, `coudes ${JSON.stringify(p.elbow)}`);
      // Sans les points 3D : mêmes valeurs de profil, mais fausses dès que l'athlète est vu en biais.
      const flat = postureIn(sk.pts, null, 'L', dir);
      assert.equal(flat.source, '2d');
      if (yaw === 0) {
        assert.ok(Math.abs(flat.thigh - want.thigh) < 0.01 && Math.abs(flat.knee - sk.kneeAngle) < 0.01);
        assert.ok(Math.abs(flat.trunk - postureAt(sk.pts, 'L', dir).trunk) < 1e-9, 'même lecture que postureAt');
      } else if (Math.abs(yaw) === 40) {
        assert.ok(Math.abs(flat.thigh - want.thigh) > 5, `cuisse à plat ${flat.thigh}`);
        assert.ok(Math.abs(flat.trunk - want.trunk) > 2, `tronc à plat ${flat.trunk}`);
      }
    }
  }
});

test('lissage : réduit le bruit sans traverser les images où l’athlète n’est pas vu', () => {
  const opts = { fps: 240, seed: 4, dropRate: 0 };
  const noisy = simulateRun(opts).frames;
  const clean = simulateRun({ ...opts, noisePx: 0 }).frames;
  const rms = (frames, pick) => {
    let e = 0;
    let n = 0;
    frames.forEach((f, i) => {
      const p = pick(f, i);
      if (!p || !clean[i].pts) return;
      for (const k of [11, 23, 25, 27, 31]) for (const c of [0, 1]) e += (p[k * 3 + c] - clean[i].pts[k * 3 + c]) ** 2;
      n += 10;
    });
    return Math.sqrt(e / n);
  };
  const sm = smoothFrames(noisy, 240);
  const before = rms(noisy, (f) => f.pts);
  const after = rms(noisy, (f, i) => sm[i]?.pts);
  assert.ok(after < 0.6 * before, `bruit ${before.toFixed(2)} px → ${after.toFixed(2)} px`);

  // Un trou, puis l'athlète retrouvé ailleurs (autre personne, saut du suivi) : rien ne se mélange.
  const h0 = noisy.findIndex((f) => f.pts) + 60;
  const h1 = h0 + 10;
  const holed = noisy.map((f, i) => {
    if (i >= h0 && i < h1) return { ...f, pts: null };
    if (i < h1 || !f.pts) return f;
    const pts = Float32Array.from(f.pts);
    for (let k = 0; k < 33; k++) pts[k * 3] += 500;
    return { ...f, pts };
  });
  const sh = smoothFrames(holed, 240);
  for (let i = h0; i < h1; i++) assert.equal(sh[i], null);
  for (const i of [h0 - 3, h0 - 2, h0 - 1, h1, h1 + 1, h1 + 2]) {
    assert.ok(holed[i].pts, `image ${i} vue`);
    for (let k = 0; k < 33; k++) assert.ok(Math.abs(sh[i].pts[k * 3] - holed[i].pts[k * 3]) < 15, `image ${i}, point ${k}`);
  }
  // À 50 i/s, seuls épaules et hanches sont lissées : les jambes restent telles quelles.
  const slow = simulateRun({ fps: 50, seed: 4 }).frames;
  const s50 = smoothFrames(slow, 50);
  const i = slow.findIndex((f, j) => j > 10 && f.pts && slow.slice(j - 3, j + 4).every((g) => g.pts));
  assert.equal(s50[i].pts[LM.L_KNEE * 3], slow[i].pts[LM.L_KNEE * 3]);
  assert.notEqual(s50[i].pts[LM.L_HIP * 3], slow[i].pts[LM.L_HIP * 3]);
});

/** Vérité des mesures enrichies pour l'appui g (gn : l'appui suivant), d'après le squelette réel de la simulation. */
function truthExtras(sim, g, gn, { elbowDeg = 90 } = {}) {
  const L = g.foot === 'G';
  const st = L ? { hip: 23, knee: 25, ankle: 27 } : { hip: 24, knee: 26, ankle: 28 };
  const heel = L ? LM.R_HEEL : LM.L_HEEL;
  const knee = (b) => {
    const u = [b[st.hip][0] - b[st.knee][0], b[st.hip][2] - b[st.knee][2]];
    const v = [b[st.ankle][0] - b[st.knee][0], b[st.ankle][2] - b[st.knee][2]];
    return deg(Math.acos(Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)))));
  };
  const out = { ...truthAt(sim, g), kneeTd: knee(sim.bodyAt(g.td)), kneeMin: Infinity };
  for (let t = g.td; t <= g.to; t += 0.0005) out.kneeMin = Math.min(out.kneeMin, knee(sim.bodyAt(t)));
  out.kneeGive = out.kneeTd - out.kneeMin;
  if (!gn) return out;
  const T = gn.td - g.td;
  let heelUp = -Infinity;
  let zLo = Infinity;
  let zHi = -Infinity;
  const hand = { L: [Infinity, -Infinity], R: [Infinity, -Infinity] };
  for (let t = g.td - T / 2; t <= g.td + 1.5 * T; t += 0.0005) {
    const b = sim.bodyAt(t);
    if (!b) continue;
    if (t >= g.td && t <= gn.td) {
      heelUp = Math.max(heelUp, 1 - (b[LM.L_HIP][2] - b[heel][2]) / (1.08 * 0.86));
      zLo = Math.min(zLo, b[LM.L_HIP][2]);
      zHi = Math.max(zHi, b[LM.L_HIP][2]);
    }
    for (const [k, s, w] of [['L', 11, 15], ['R', 12, 16]]) {
      const x = b[w][0] - b[s][0];
      hand[k] = [Math.min(hand[k][0], x), Math.max(hand[k][1], x)];
    }
  }
  out.heelRecovery = heelUp;
  out.pelvisDrop = zHi - zLo;
  out.armSwing = (hand.L[1] - hand.L[0] + hand.R[1] - hand.R[0]) / 2 / 0.57;
  out.elbow = typeof elbowDeg === 'object' ? (elbowDeg.G + elbowDeg.D) / 2 : elbowDeg;
  return out;
}

/** Erreurs (mesure − vérité) de toutes les mesures, sur plusieurs courses simulées mises ensemble. */
function errorsOver(seeds, simOpts, analyze) {
  const errs = {};
  const runs = [];
  for (const seed of seeds) {
    const sim = simulateRun({ ...simOpts, seed });
    const r = analyze(sim);
    assert.ok(r.ok, r.error);
    runs.push(r);
    for (const c of r.contacts) {
      if (!c.tech) continue;
      const gi = sim.truth.reduce((a, b, i) => (Math.abs(b.td - c.td) < Math.abs(sim.truth[a].td - c.td) ? i : a), 0);
      if (Math.abs(sim.truth[gi].td - c.td) > 0.04) continue;
      const want = truthExtras(sim, sim.truth[gi], sim.truth[gi + 1], simOpts);
      for (const k of Object.keys(want)) {
        if (Number.isFinite(c.tech[k]) && Number.isFinite(want[k])) (errs[k] ??= []).push(c.tech[k] - want[k]);
      }
    }
  }
  const med = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
  };
  const report = Object.fromEntries(Object.entries(errs).map(([k, a]) => [k, { n: a.length, median: +med(a).toFixed(3), spread: +med(a.map((v) => Math.abs(v - med(a)))).toFixed(3) }]));
  if (VERBOSE) console.table(report);
  return { e: report, runs };
}

const calibratedSide = (a, b) => (sim) => {
  const { world, image } = calibrationPoints(sim.cam, a, b);
  return analyzeRun(sim.frames, { H: computeHomography(image, world), laneY: 0.61, zone: [a, b] });
};
const within = (e, key, tol) => assert.ok(e[key] && Math.abs(e[key].median) < tol, `${key} ${JSON.stringify(e[key])} (tolérance ${tol})`);
// Dispersion d'un appui à l'autre (écart médian à la médiane) : la précision d'une valeur prise seule.
const scattered = (e, key, max) => assert.ok(e[key] && e[key].spread < max, `${key} ${JSON.stringify(e[key])} (dispersion ${max} au plus)`);

test('mesures enrichies : caméra de côté calibrée, 240 i/s (genou, talon, bassin, bras)', () => {
  const { e, runs } = errorsOver([3, 4, 5], { fps: 240, bounce: 0.06 }, calibratedSide(34, 46));
  // Erreur médiane sur trois courses. (Le genou à la pose est le plus difficile : dans la simulation la jambe
  // arrive tendue puis fléchit d'un coup, quelques millisecondes d'écart sur l'instant de la pose font plusieurs degrés.)
  within(e, 'kneeTd', 8);
  within(e, 'kneeMin', 4);
  within(e, 'kneeGive', 9);
  within(e, 'heelRecovery', 0.04);
  within(e, 'pelvisDrop', 0.01);
  within(e, 'elbow', 1.5);
  within(e, 'armSwing', 0.04);
  assert.ok(e.kneeMin.n >= 15 && e.pelvisDrop.n >= 12, JSON.stringify(e));
  // Les mesures d'origine ne sont pas dégradées par le lissage.
  within(e, 'trunk', 1.5);
  within(e, 'shin', 5);
  within(e, 'thigh', 7);
  within(e, 'footAhead', 0.04);
  const tech = runs[0].technique;
  assert.deepEqual(tech.extras, EXTRAS);
  assert.equal(tech.threeD, false);
  assert.ok(tech.precise.kneeTd && tech.precise.pelvisDrop);
  // Résumé par phase : mêmes champs que les mesures d'origine, sans verdict, avec l'écart gauche / droite.
  const vmax = tech.phases.find((p) => p.key === 'vmax');
  for (const m of EXTRAS) {
    assert.ok(MESURES[m] && Number.isFinite(vmax.values[m].all), `${m} ${JSON.stringify(vmax.values[m])}`);
    assert.equal(vmax.values[m].status, null);
    assert.ok('asym' in vmax.values[m] && 'G' in vmax.values[m] && 'D' in vmax.values[m]);
  }
  assert.ok(['ok', 'limite', 'surveiller'].includes(vmax.values.trunk.status));
  for (const c of runs[0].contacts.filter((q) => q.tech)) assert.equal(c.tech.source, '2d');
});

test('mesures enrichies à 50 i/s : bassin, talon et bras tiennent, le genou n’est qu’indicatif', () => {
  const { e, runs } = errorsOver([3, 4, 5, 6], { fps: 50, bounce: 0.06 }, calibratedSide(34, 46));
  within(e, 'pelvisDrop', 0.015);
  within(e, 'heelRecovery', 0.05);
  within(e, 'elbow', 3);
  within(e, 'armSwing', 0.06);
  assert.equal(runs[0].technique.precise.kneeMin, false);
  assert.equal(runs[0].technique.precise.heelRecovery, true);
});

test('3D : téléphone qui suit l’athlète — les appuis vus en biais sont mesurés aussi', () => {
  const base = { fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, bounce: 0.06 };
  const analyze = (sim) => analyzeRun(stabilizeFrames(sim.frames), { H: null, athleteHeight: 0.86 / 0.49 });
  const flat = errorsOver([21, 22, 23], base, analyze);
  const deep = errorsOver([21, 22, 23], { ...base, world: true, worldNoise: MEDIAPIPE_3D }, analyze);
  const count = (x) => x.runs.reduce((a, r) => a + r.technique.measured, 0);
  assert.ok(count(deep) > count(flat) + 3, `${count(deep)} appuis mesurés en 3D, ${count(flat)} sans`);
  for (const r of deep.runs) {
    assert.equal(r.technique.threeD, true);
    assert.ok(r.contacts.filter((c) => c.tech).every((c) => c.tech.source === '3d' && c.tech.fwd && c.tech.flat));
    // L'athlète arrive vers la caméra puis s'en éloigne : le biais mesuré change de signe au passage.
    const yaws = r.contacts.filter((c) => c.tech).map((c) => c.tech.yaw);
    assert.ok(yaws[0] < -15 && yaws[yaws.length - 1] > 15, `biais ${yaws.map((y) => Math.round(y))}`);
  }
  for (const r of flat.runs) assert.equal(r.technique.threeD, false);
  within(deep.e, 'trunk', 1);
  assert.ok(Math.abs(deep.e.trunk.median) < Math.abs(flat.e.trunk.median), `tronc ${JSON.stringify([deep.e.trunk, flat.e.trunk])}`);
  assert.ok(Math.abs(deep.e.footAhead.median) < Math.abs(flat.e.footAhead.median), 'pied devant le bassin plus juste en 3D');
  within(deep.e, 'footAhead', 0.08);
  within(deep.e, 'kneeMin', 4);
  within(deep.e, 'heelRecovery', 0.04);
  within(deep.e, 'pelvisDrop', 0.01);
  within(deep.e, 'elbow', 1.5);
  within(deep.e, 'armSwing', 0.04);
  // Erreurs du squelette 3D comme sur de vraies vidéos (MEDIAPIPE_3D) : justes en médiane, mais une valeur prise
  // seule est dispersée (jambes surtout). Bornes à environ +30 % de la dispersion actuelle.
  scattered(deep.e, 'trunk', 1.4);
  scattered(deep.e, 'shin', 10);
  scattered(deep.e, 'kneeTd', 12);
  scattered(deep.e, 'footAhead', 0.1);
  scattered(deep.e, 'elbow', 2);
  scattered(deep.e, 'armSwing', 0.07);
});

test('3D : caméra fixe qui voit l’athlète à 40° de biais — l’image seule se trompe, la 3D corrige les médianes', () => {
  const base = { fps: 240, camera: { C: [48, -9, 1.5], yawDeg: -40 }, bounce: 0.06 };
  const seeds = [1, 2, 3, 4, 5, 6];
  const flat = errorsOver(seeds, base, calibratedSide(34, 46)).e;
  const { e: deep, runs } = errorsOver(seeds, { ...base, world: true, worldNoise: MEDIAPIPE_3D }, calibratedSide(34, 46));
  const yaws = runs.flatMap((r) => r.contacts.filter((c) => c.tech).map((c) => c.tech.yaw)).sort((a, b) => a - b);
  assert.ok(Math.abs(yaws[yaws.length >> 1] + 40) < 8, `biais médian ${yaws[yaws.length >> 1]}`);
  within(deep, 'trunk', 1);
  within(deep, 'kneeMin', 4);
  within(deep, 'pelvisDrop', 0.01);
  within(deep, 'armSwing', 0.06);
  // Sans la 3D : tronc redressé, bassin grossi, bras raccourcis par le biais.
  assert.ok(flat.trunk.median < -1.5, `tronc à plat ${JSON.stringify(flat.trunk)}`);
  assert.ok(flat.pelvisDrop.median > 0.008, `bassin à plat ${JSON.stringify(flat.pelvisDrop)}`);
  assert.ok(flat.armSwing.median < -0.04, `bras à plat ${JSON.stringify(flat.armSwing)}`);
  // Ce que la 3D ne corrige pas avec des erreurs réalistes : le coude se lit un peu moins bien qu'à plat, et le
  // retour du talon reste surestimé d'environ 5 points dans les deux cas (la plus petite distance hanche - talon est
  // tirée vers le bas par le bruit des points).
  within(deep, 'elbow', 2.5);
  within(deep, 'heelRecovery', 0.07);
  within(flat, 'heelRecovery', 0.08);
  // Appui par appui : dispersion actuelle + 30 % environ. Elle dépasse celle de l'image seule : environ 2 fois pour le
  // tibia et le genou à la pose, 8 fois pour le coude.
  scattered(deep, 'trunk', 1.8);
  scattered(deep, 'shin', 6.5);
  scattered(deep, 'kneeTd', 6.5);
  scattered(deep, 'footAhead', 0.095);
  scattered(deep, 'elbow', 4.3);
  scattered(deep, 'armSwing', 0.065);
});

test('3D : squelette d’une autre taille que l’athlète — distances recalées sur l’échelle de l’image', () => {
  const sim = simulateRun({ fps: 240, seed: 3, bounce: 0.06, world: true, worldNoise: 0.01 });
  const a = calibratedSide(34, 46)(sim);
  // Le même squelette 3D, 10 % trop petit (le modèle suppose une morphologie moyenne).
  const small = sim.frames.map((f) => (f.world ? { ...f, world: f.world.map((v) => 0.9 * v) } : f));
  const { world, image } = calibrationPoints(sim.cam, 34, 46);
  const b = analyzeRun(small, { H: computeHomography(image, world), laneY: 0.61, zone: [34, 46] });
  assert.ok(Math.abs(b.technique.bodyScale / a.technique.bodyScale - 1 / 0.9) < 0.01, `${b.technique.bodyScale} / ${a.technique.bodyScale}`);
  assert.ok(Math.abs(a.technique.bodyScale - 1) < 0.06, `échelle ${a.technique.bodyScale}`);
  const vm = (r, m) => r.technique.phases.find((p) => p.key === 'vmax').values[m].all;
  for (const m of ['footAhead', 'pelvisDrop']) assert.ok(Math.abs(vm(a, m) - vm(b, m)) < 0.002, `${m} ${vm(a, m)} / ${vm(b, m)}`);
  for (const m of ['trunk', 'kneeMin', 'heelRecovery', 'armSwing']) assert.ok(Math.abs(vm(a, m) - vm(b, m)) < 1e-3, `${m} inchangé`);
});

test('bras : un seul bras visible, ou squelette inversé gauche / droite en pleine course', () => {
  const opts = { fps: 240, bounce: 0.06, elbowDeg: { G: 80, D: 110 } };
  const both = errorsOver([3, 4], opts, calibratedSide(34, 46)).e;
  // Les deux bras vus : moyenne des deux coudes (95°).
  within(both, 'elbow', 1.5);
  within(both, 'armSwing', 0.04);
  // Bras droit caché par le buste (le squelette le « devine » avec une visibilité faible) : seul le gauche compte.
  const hideRight = (sim) => {
    for (const f of sim.frames) if (f.pts) for (const k of [14, 16]) f.pts[k * 3 + 2] = 0.1;
    return calibratedSide(34, 46)(sim);
  };
  const one = errorsOver([3, 4], opts, hideRight).e;
  assert.ok(Math.abs(one.elbow.median + 95 - 80) < 1.5, `coude gauche seul : ${JSON.stringify(one.elbow)}`);
  // (La vérité de errorsOver est la moyenne des deux bras ; celle du seul bras gauche, coude à 80°, est plus petite.)
  const swing = (E) => {
    const xs = [];
    for (let th = -40; th <= 40; th += 0.5) xs.push(0.3 * Math.sin(rad(th)) + 0.27 * Math.sin(rad(th + 180 - E)));
    return (Math.max(...xs) - Math.min(...xs)) / 0.57;
  };
  const leftOnly = swing(80) - (swing(80) + swing(110)) / 2;
  assert.ok(Math.abs(one.armSwing.median - leftOnly) < 0.05, `bras gauche seul : ${JSON.stringify(one.armSwing)}, attendu ${leftOnly}`);
  // Squelette inversé pendant 0,4 s : les mesures ne bougent pas (le lissage s'arrête à l'inversion, et le
  // balancement des bras ne dépend pas de quel bras est appelé « gauche »).
  const swapped = errorsOver([3, 4], { ...opts, swap: [1.0, 1.4] }, calibratedSide(34, 46)).e;
  within(swapped, 'armSwing', 0.04);
  within(swapped, 'heelRecovery', 0.04);
  within(swapped, 'kneeMin', 4);
  within(swapped, 'trunk', 1.5);
});

test('asymétrie gauche / droite : une jambe qui remonte moins le talon se voit dans le résumé', () => {
  const run = (swingHeight) => {
    const sim = simulateRun({ fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, noisePx: 2, seed: 21, world: true, worldNoise: MEDIAPIPE_3D, swingHeight });
    const frames = stabilizeFrames(sim.frames);
    const r = analyzeRun(frames, { H: null, athleteHeight: 0.86 / 0.49 });
    assert.ok(r.ok, r.error);
    // (Sans vitesse : une seule phase, toute la course.)
    const t = measureTechnique(frames, r.contacts, { fps: 120, panning: true });
    assert.equal(t.phases.length, 1);
    return t.phases[0].values;
  };
  const even = run(0.35);
  assert.ok(even.heelRecovery.asym < 0.1, `course symétrique : ${JSON.stringify(even.heelRecovery)}`);
  // Le pied gauche monte à 0,25 m, le droit à 0,50 m : retour du talon gauche plus bas, attribué à la bonne jambe.
  const odd = run({ G: 0.25, D: 0.5 });
  const h = odd.heelRecovery;
  assert.ok(h.D - h.G > 0.18 && h.D - h.G < 0.36, JSON.stringify(h));
  assert.ok(Math.abs(h.asym - Math.abs(h.G - h.D) / ((h.G + h.D) / 2)) < 1e-9 && h.asym > 0.35, `écart ${h.asym}`);
  // Les angles s'expriment en degrés d'écart, et ne sont pas touchés par cette asymétrie-là.
  assert.ok(Math.abs(odd.trunk.asym - Math.abs(odd.trunk.G - odd.trunk.D)) < 1e-9);
  assert.ok(odd.trunk.asym < 3 && odd.elbow.asym < 3, JSON.stringify([odd.trunk, odd.elbow]));
});

test('images clés d’une foulée : pose, milieu d’appui, décollage, vol, pose suivante', () => {
  const sim = simulateRun({ fps: 240, seed: 3 });
  const r = calibratedSide(34, 46)(sim);
  const kf = keyFrames(sim.frames, r.contacts, { fps: 240 });
  assert.deepEqual(kf.map((q) => q.key), ['pose', 'milieu', 'decollage', 'vol', 'pose_suivante']);
  for (let i = 0; i < kf.length; i++) {
    const q = kf[i];
    assert.ok(q.label && sim.frames[q.i].pts, `image ${q.key}`);
    assert.ok(Math.abs(sim.frames[q.i].t - q.t) <= 1 / 240 + 1e-9, `${q.key} : image à ${sim.frames[q.i].t}, instant ${q.t}`);
    if (i) assert.ok(q.t > kf[i - 1].t, 'dans l’ordre du temps');
  }
  // L'appui retenu est un vrai appui de la phase de vitesse maximale, suivi de l'appui de l'autre pied.
  const gi = sim.truth.reduce((a, b, i) => (Math.abs(b.td - kf[0].t) < Math.abs(sim.truth[a].td - kf[0].t) ? i : a), 0);
  const g = sim.truth[gi];
  const gn = sim.truth[gi + 1];
  assert.ok(Math.abs(kf[0].t - g.td) < 0.012 && Math.abs(kf[2].t - g.to) < 0.015 && Math.abs(kf[4].t - gn.td) < 0.012, JSON.stringify(kf.map((q) => q.t)));
  assert.equal(kf[0].foot, g.foot);
  assert.equal(kf[4].foot, gn.foot);
  assert.notEqual(kf[0].foot, kf[4].foot);
  const c = r.contacts.find((q) => q.tech && Math.abs(q.tech.t - kf[0].t) < 1e-9);
  assert.equal(c.tech.phase, 'vmax');
  // Milieu d'appui : les hanches sont au-dessus du pied (à 10 cm près), en plein appui.
  const b = sim.bodyAt(kf[1].t);
  assert.ok(Math.abs(b[LM.L_HIP][0] - (g.X - 0.02)) < 0.1, `hanches à ${b[LM.L_HIP][0] - g.X} m du pied`);
  assert.ok(kf[1].t > g.td && kf[1].t < g.to);
  // Vol : aucun pied au sol.
  assert.ok(kf[3].t > g.to && kf[3].t < gn.td);
  assert.deepEqual(keyFrames(sim.frames, [], { fps: 240 }), []);
});

test('phases avec la vitesse par tronçon : accélération repérée au buste penché, appuis après l’arrivée écartés', () => {
  // 30 appuis toutes les 0,22 s. Buste de 60° qui se redresse jusqu'à 10° sur les 10 premiers, puis 8° ;
  // un tronc mal lu (40°) en pleine course. Tronçons : départ → 4 s à 8,0 m/s, puis 8,4 m/s jusqu'à l'arrivée à 6,5 s.
  const per = Array.from({ length: 30 }, (_, i) => ({ td: 0.3 + 0.22 * i, tech: { trunk: i < 10 ? 60 - 5.5 * i : i === 15 ? 40 : 8, phase: 'all' } }));
  const splits = [{ t0: 0, t1: 4, speed: 8.0 }, { t0: 4, t1: 6.5, speed: 8.4 }];
  const speedAt = (t) => splits.find((s) => t >= s.t0 && t <= s.t1)?.speed ?? NaN;
  const phases = () => per.map((c) => c.tech.phase);

  // Avant : tout le tronçon du départ était soit « vmax » (8,0 ≥ 95 % de 8,4), soit, plus lent, « accel » d'un bloc ;
  // et les appuis d'après la ligne, de vitesse inconnue, faisaient la « fin de course ».
  assert.ok(assignPhases(per, { speedAt, coarseSpeed: true, finishAt: 6.5 }));
  const want = per.map((c, i) => (c.td > 6.5 ? 'apres' : i < 7 ? 'accel' : 'vmax'));
  assert.deepEqual(phases(), want);

  // Tronçon du départ nettement plus lent (6,5 m/s, moyenne abaissée par l'accélération) : sa fin, buste
  // redressé, reste en vitesse max.
  splits[0].speed = 6.5;
  assignPhases(per, { speedAt, coarseSpeed: true, finishAt: 6.5 });
  assert.deepEqual(phases(), want);

  // Sans la ligne d'arrivée : les appuis d'après le dernier repère restent la fin de course.
  assignPhases(per, { speedAt, coarseSpeed: true });
  assert.deepEqual(phases(), per.map((c, i) => (c.td > 6.5 ? 'fin' : i < 7 ? 'accel' : 'vmax')));

  // Départ lancé (buste droit dès le début) : rien n'est classé en accélération d'après la posture.
  for (const c of per) c.tech.trunk = 8;
  splits[0].speed = 8.0;
  assignPhases(per, { speedAt, coarseSpeed: true, finishAt: 6.5 });
  assert.ok(!phases().includes('accel'), phases().join(' '));
});

test('mesures impossibles écartées : part devant > 100 %, genou trop tendu, talon au-dessus des hanches, bassin qui saute', () => {
  const bad = { footShare: -2.99, kneeTd: 205, kneeMin: 178, kneeGive: 27, heelRecovery: 1.22, pelvisDrop: 0.41, trunk: 68, elbow: 150 };
  dropImpossible(bad);
  for (const m of ['footShare', 'kneeTd', 'kneeGive', 'heelRecovery', 'pelvisDrop']) assert.ok(Number.isNaN(bad[m]), `${m} = ${bad[m]}`);
  assert.equal(bad.kneeMin, 178);
  assert.equal(bad.trunk, 68);
  assert.equal(bad.elbow, 150);
  const good = { footShare: 0.4, kneeTd: 150, kneeMin: 138, kneeGive: 12, heelRecovery: 0.8, pelvisDrop: 0.05 };
  const copy = { ...good };
  dropImpossible(good);
  assert.deepEqual(good, copy);
  // Pied posé un peu derrière le bassin (début d'accélération) : part devant négative, mais possible.
  const early = { footShare: -0.2 };
  dropImpossible(early);
  assert.equal(early.footShare, -0.2);
});

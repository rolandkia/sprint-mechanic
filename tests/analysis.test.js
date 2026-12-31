// Tests du moteur d'analyse sur des courses simulées (vérité terrain connue).
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRun, stabilizeFrames } from '../js/analysis.js';
import { computeHomography, applyH, invertH, isConvexQuad } from '../js/geometry.js';
import { simulateRun, calibrationPoints } from '../js/simulate.js';
import { onGround, project } from '../js/camera.js';
import { knownRun } from './scene.js';

const VERBOSE = process.env.VERBOSE === '1';

// Les erreurs sont mesurées sur les appuis situés dans la zone calibrée (± 1 m), comme l'app le conseille.
function evaluate(result, truth, zone = [-Infinity, Infinity]) {
  const inZone = (g) => g.X >= zone[0] - 1 && g.X <= zone[1] + 1;
  const matches = result.contacts.map((c) => {
    let gi = -1;
    let bd = Infinity;
    truth.forEach((g, i) => {
      const d = Math.abs(g.td - c.td);
      if (d < bd) { bd = d; gi = i; }
    });
    return { c, gi: bd < 0.06 ? gi : -1 };
  });
  const visible = truth.map((g, i) => ({ g, i })).filter((x) => x.g.visible);
  const errs = { len: [], time: [], speed: [], contact: [] };
  matches.forEach((m, k) => {
    if (m.gi < 0) return;
    const g = truth[m.gi];
    if (!inZone(g)) return;
    if (Number.isFinite(m.c.contactTime)) errs.contact.push(m.c.contactTime - (g.to - g.td));
    // Le pas est rattaché à l'appui d'arrivée ; la vérité le stocke sur l'appui de départ.
    const prev = matches[k - 1];
    if (m.c.step?.valid && prev && prev.gi === m.gi - 1 && inZone(truth[prev.gi])) {
      const g0 = truth[prev.gi];
      errs.len.push(m.c.step.length - g0.len);
      errs.time.push(m.c.step.time - g0.time);
      errs.speed.push(m.c.step.speed / g0.speed - 1);
    }
  });
  const maxAbs = (a) => (a.length ? Math.max(...a.map(Math.abs)) : NaN);
  const report = {
    detectes: result.contacts.length,
    visibles: visible.length,
    fauxPositifs: matches.filter((m) => m.gi < 0 && m.c.tdKnown).length,
    piedsFaux: matches.filter((m) => m.gi >= 0 && m.c.foot !== truth[m.gi].foot).length,
    manques: visible.filter((v) => !matches.some((m) => m.gi === v.i)).length,
    pasCompares: errs.len.length,
    errLongueur_m: maxAbs(errs.len),
    biaisLongueur_m: errs.len.length ? errs.len.reduce((a, b) => a + b, 0) / errs.len.length : NaN,
    errDuree_s: maxAbs(errs.time),
    errVitesse_pct: maxAbs(errs.speed) * 100,
    errContact_s: maxAbs(errs.contact),
  };
  if (VERBOSE) console.table(report);
  return report;
}

const ZONE = [34, 46];

function calibrated(sim, [x0, x1] = ZONE) {
  const { world, image } = calibrationPoints(sim.cam, x0, x1);
  const H = computeHomography(image, world);
  return analyzeRun(sim.frames, { H, laneY: 0.61, zone: [x0, x1] });
}

test('homographie : aller-retour exact', () => {
  const src = [[100, 700], [1800, 690], [1650, 620], [250, 630]];
  const dst = [[30, 0], [50, 0], [50, 1.22], [30, 1.22]];
  assert.ok(isConvexQuad(src));
  assert.ok(!isConvexQuad([src[0], src[2], src[1], src[3]]));
  const H = computeHomography(src, dst);
  src.forEach((p, i) => {
    const [X, Y] = applyH(H, ...p);
    assert.ok(Math.abs(X - dst[i][0]) < 1e-6 && Math.abs(Y - dst[i][1]) < 1e-6);
  });
  const Hi = invertH(H);
  const [u, v] = applyH(Hi, 42, 0.5);
  const [X, Y] = applyH(H, u, v);
  assert.ok(Math.abs(X - 42) < 1e-6 && Math.abs(Y - 0.5) < 1e-6);
});

test('240 i/s, caméra basse au bord de la piste', () => {
  const sim = simulateRun({ fps: 240, camera: { C: [40, -12, 1.5] }, noisePx: 3 });
  const r = calibrated(sim);
  assert.ok(r.ok, r.error);
  const e = evaluate(r, sim.truth, ZONE);
  assert.equal(e.fauxPositifs, 0);
  assert.equal(e.manques, 0);
  assert.ok(e.pasCompares >= 4);
  assert.ok(e.errLongueur_m < 0.06, `longueur ${e.errLongueur_m}`);
  assert.ok(e.errDuree_s < 0.01, `durée ${e.errDuree_s}`);
  assert.ok(e.errVitesse_pct < 4, `vitesse ${e.errVitesse_pct}`);
  assert.ok(e.errContact_s < 0.025, `contact ${e.errContact_s}`);
});

test('240 i/s, caméra en tribune, en biais', () => {
  const sim = simulateRun({ fps: 240, camera: { C: [37, -16, 5], yawDeg: 12, pitchDeg: 14 }, noisePx: 3, seed: 7 });
  const r = calibrated(sim);
  assert.ok(r.ok, r.error);
  const e = evaluate(r, sim.truth, ZONE);
  assert.equal(e.fauxPositifs, 0);
  assert.equal(e.manques, 0);
  assert.ok(e.errLongueur_m < 0.06, `longueur ${e.errLongueur_m}`);
  // Caméra plus loin = moins de pixels par mètre : ±8 % pas à pas, mais moyenne très juste.
  assert.ok(e.errVitesse_pct < 8, `vitesse ${e.errVitesse_pct}`);
  const vrai = sim.truth.filter((g) => g.X >= 34 && g.X <= 44).reduce((s, g) => s + g.speed, 0) / sim.truth.filter((g) => g.X >= 34 && g.X <= 44).length;
  assert.ok(Math.abs(r.summary.speed / vrai - 1) < 0.03, `vitesse moyenne ${r.summary.speed} vs ${vrai}`);
});

test('30 i/s : appuis et longueurs corrects, temps moins précis', () => {
  const sim = simulateRun({ fps: 30, camera: { C: [40, -12, 1.5] }, noisePx: 2, seed: 3 });
  const r = calibrated(sim);
  assert.ok(r.ok, r.error);
  const e = evaluate(r, sim.truth, ZONE);
  assert.equal(e.fauxPositifs, 0);
  assert.equal(e.manques, 0);
  assert.ok(e.errLongueur_m < 0.1, `longueur ${e.errLongueur_m}`);
  assert.ok(e.errDuree_s < 0.035, `durée ${e.errDuree_s}`);
  // (La cadence trop basse est expliquée par la note de confiance des temps.)
  assert.ok(r.confidence.items.timing.score <= 2 && r.confidence.items.timing.why.some((w) => w.includes('33 ms')), JSON.stringify(r.confidence.items.timing));
});

test('temps de contact et de vol à une fraction d’image près (30 et 60 i/s)', () => {
  // À l'image près, la pose et le décollage sont décalés d'une demi-image en moyenne, et le contact est
  // allongé d'autant (+20 ms à 30 i/s). La ligne brisée ajustée à la hauteur du pied retire ce biais.
  const errors = (fps, subFrame) => {
    const ct = [];
    const fl = [];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = simulateRun({ fps, camera: { C: [40, -12, 1.5] }, noisePx: 2, seed });
      const { world, image } = calibrationPoints(sim.cam, 34, 46);
      const r = analyzeRun(sim.frames, { H: computeHomography(image, world), laneY: 0.61, zone: [34, 46], subFrame });
      assert.ok(r.ok, r.error);
      const match = (c) => sim.truth.findIndex((g) => Math.abs(c.td - g.td) < 0.06);
      r.contacts.forEach((c, k) => {
        const gi = match(c);
        if (gi < 1 || !sim.truth[gi].visible) return;
        const g = sim.truth[gi];
        if (Number.isFinite(c.contactTime)) ct.push(c.contactTime - (g.to - g.td));
        const p = r.contacts[k - 1];
        if (p && Number.isFinite(c.step?.flightTime) && match(p) === gi - 1) fl.push(c.step.flightTime - (g.td - sim.truth[gi - 1].to));
      });
    }
    const bias = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
    return { n: ct.length, contactBias: bias(ct), contactRms: rms(ct), flightBias: bias(fl), flightRms: rms(fl) };
  };
  for (const fps of [30, 60]) {
    const coarse = errors(fps, false);
    const fine = errors(fps, true);
    if (VERBOSE) console.log(fps, { coarse, fine });
    assert.ok(fine.n >= 30, JSON.stringify(fine));
    assert.ok(Math.abs(fine.contactBias) < 0.006 && Math.abs(fine.flightBias) < 0.006, JSON.stringify(fine));
    assert.ok(fine.contactRms < coarse.contactRms && fine.flightRms < coarse.flightRms, JSON.stringify({ coarse, fine }));
  }
  assert.ok(errors(30, true).contactRms < 0.015);
});

test('inversion gauche/droite du squelette en pleine course', () => {
  const sim = simulateRun({ fps: 240, camera: { C: [40, -12, 1.5] }, noisePx: 3, seed: 11, swap: [1.0, 1.35] });
  const r = calibrated(sim);
  assert.ok(r.ok, r.error);
  const e = evaluate(r, sim.truth, ZONE);
  assert.equal(e.fauxPositifs, 0);
  assert.equal(e.manques, 0);
  assert.equal(e.piedsFaux, 0);
  assert.ok(e.errLongueur_m < 0.06, `longueur ${e.errLongueur_m}`);
});

test('sans calibration : échelle estimée par la taille de l’athlète', () => {
  const sim = simulateRun({ fps: 240, camera: { C: [40, -12, 1.5] }, noisePx: 3, seed: 5 });
  const r = analyzeRun(sim.frames, { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(r.ok, r.error);
  const e = evaluate(r, sim.truth, ZONE);
  assert.equal(e.manques, 0);
  assert.ok(e.errLongueur_m < 0.2, `longueur ${e.errLongueur_m}`);
  assert.ok(r.confidence.items.distance.why.some((w) => w.includes('taille')), JSON.stringify(r.confidence.items.distance));
});

test('caméra tenue à la main qui suit l’athlète (120 i/s, sans calibration)', () => {
  const sim = simulateRun({ fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 21 });
  // Sans compensation du mouvement de caméra, le pied d'appui « glisse » avec l'image : résultats faux.
  const brut = analyzeRun(sim.frames, { H: null, athleteHeight: 0.86 / 0.49 });
  const eBrut = brut.ok ? evaluate(brut, sim.truth) : { manques: Infinity };
  const r = analyzeRun(stabilizeFrames(sim.frames), { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(r.ok, r.error);
  // Longueurs vérifiées quand l'athlète est filmé à moins de ±35° du face-à-face (au-delà, il est trop de biais).
  const e = evaluate(r, sim.truth, [31.5, 48.5]);
  if (VERBOSE) console.log('sans compensation :', eBrut);
  assert.equal(e.fauxPositifs, 0);
  assert.equal(e.manques, 0);
  assert.ok(e.pasCompares >= 8);
  assert.ok(e.errLongueur_m < 0.25, `longueur ${e.errLongueur_m}`);
  assert.ok(!r.summary.frontal);
  assert.ok(eBrut.manques > 0 || eBrut.errLongueur_m > 0.5, 'la compensation doit servir à quelque chose');
});

test('caméra mobile + temps de passage : échelle corrigée', () => {
  const sim = simulateRun({ fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 22 });
  const passages = [30, 50].map((d) => ({ t: sim.passageAt(d), d }));
  // Taille volontairement fausse (+8 %) : les passages doivent rattraper l'erreur d'échelle.
  const r = analyzeRun(stabilizeFrames(sim.frames), { H: null, athleteHeight: (0.86 / 0.49) * 1.08, passages });
  assert.ok(r.ok, r.error);
  const e = evaluate(r, sim.truth, [30, 50]);
  assert.equal(e.manques, 0);
  assert.ok(Math.abs(e.biaisLongueur_m) < 0.05, `biais ${e.biaisLongueur_m}`);
  assert.ok(e.errLongueur_m < 0.2, `longueur ${e.errLongueur_m}`);
  assert.equal(r.summary.splits.length, 1);
  assert.ok(Math.abs(r.summary.splits[0].speed - 20 / (passages[1].t - passages[0].t)) < 1e-9);
});

test('temps de passage : vitesse, longueur et fréquence justes, même sans une seule durée de pas connue', () => {
  const run = (marks, { change = () => {}, ...opts } = {}) => {
    const sim = simulateRun({ fps: 60, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 22, nSteps: 20, ...opts });
    const passages = marks.map((d) => ({ t: sim.passageAt(d), d: d - marks[0] }));
    change(sim.frames, sim.truth);
    const frames = sim.frames.filter((f) => f.t > passages[0].t - 0.3 && f.t < passages.at(-1).t + 0.3);
    const r = analyzeRun(stabilizeFrames(frames), { H: null, athleteHeight: 0.86 / 0.49, passages });
    assert.ok(r.ok, r.error);
    assert.ok(!r.summary.estimated, 'pas mesurés un à un');
    // Pas réels entre deux instants, d'un milieu d'appui au suivant.
    const mid = sim.truth.map((g) => (g.td + g.to) / 2);
    const real = (t0, t1) => {
      const ks = mid.map((_, i) => i).filter((i) => i + 1 < mid.length && (mid[i] + mid[i + 1]) / 2 >= t0 && (mid[i] + mid[i + 1]) / 2 <= t1);
      const last = ks.at(-1) + 1;
      return { length: (sim.truth[last].X - sim.truth[ks[0]].X) / ks.length, frequency: ks.length / (mid[last] - mid[ks[0]]) };
    };
    return { r, s: r.summary, truth: sim.truth, real, passages };
  };
  const close = (v, real, part, what) => assert.ok(Math.abs(v / real - 1) < part, `${what} : ${v} au lieu de ${real}`);
  // Chaque pose de pied est cachée : on voit tous les appuis, mais aucune durée de pas n'est sûre (départ filmé à 60 i/s).
  const unsure = (frames, truth) => {
    for (const g of truth) for (const f of frames) if (f.t > g.td - 0.1 && f.t < g.td + 0.02) f.pts = null;
  };

  for (const change of [undefined, unsure]) {
    const what = change ? 'durées inconnues' : 'durées connues';
    const { r, s, truth, real, passages: [a, b] } = run([30, 46], { change });
    assert.ok(change ? s.validSteps === 0 : s.validSteps >= 4, `${s.validSteps} durées connues`);
    assert.ok(s.countedSteps >= 5, `${s.countedSteps} pas comptés`);
    assert.ok(Math.abs(s.speed - b.d / (b.t - a.t)) < 1e-9, `vitesse ${s.speed}`);
    close(s.stepLength, real(a.t, b.t).length, 0.03, `longueur, ${what}`);
    close(s.frequency, real(a.t, b.t).frequency, 0.03, `fréquence, ${what}`);
    close(s.stepLength * s.frequency, s.speed, 1e-9, 'longueur × fréquence');
    // Vitesse max : tenue sur 1 s, entre les deux repères, et jamais plus basse que la moyenne.
    assert.ok(s.vmaxAt && s.vmax >= s.speed && s.vmax < 1.15 * s.speed, `vitesse max ${s.vmax}, moyenne ${s.speed}`);
    assert.ok(s.vmaxAt.d > 0 && s.vmaxAt.d < b.d, `vitesse max à ${s.vmaxAt.d} m`);
    // Vitesse de chaque pas : celle du bassin, connue même quand la durée du pas ne l'est pas.
    for (const { step, td } of r.contacts.filter((c) => c.step?.lengthOk)) {
      const k = truth.reduce((n, g, i) => (Math.abs(g.td - td) < Math.abs(truth[n].td - td) ? i : n), 0);
      close(step.speed, truth[k - 1].speed, 0.12, `vitesse du pas à ${step.t.toFixed(2)} s, ${what}`);
    }
  }

  // Trois repères : chaque tronçon a sa vitesse, sa longueur et sa fréquence.
  const three = run([28, 40, 54], { change: unsure });
  for (const sp of three.s.splits) {
    close(sp.speed * sp.stepTime, three.real(sp.t0, sp.t1).length, 0.05, `longueur de ${sp.from} à ${sp.to} m`);
    close(1 / sp.stepTime, three.real(sp.t0, sp.t1).frequency, 0.05, `fréquence de ${sp.from} à ${sp.to} m`);
  }
  assert.ok(three.s.vmax >= Math.max(...three.s.splits.map((sp) => sp.speed)), 'vitesse max sous celle d’un tronçon');

  // Caché 0,6 s au milieu : les pas vus suffisent.
  const gone = run([28, 48], { change: (frames) => { for (const f of frames) if (f.t > 1.5 && f.t < 2.1) f.pts = null; } });
  const seen = gone.real(gone.passages[0].t, gone.passages[1].t);
  assert.ok(gone.s.hiddenSteps >= 2, `${gone.s.hiddenSteps} pas cachés`);
  close(gone.s.stepLength, seen.length, 0.04, 'longueur, un passage caché');
  close(gone.s.frequency, seen.frequency, 0.04, 'fréquence, un passage caché');

  // Repères à moins d'une seconde l'un de l'autre : pas de vitesse max, la moyenne suffit.
  const short = run([32, 39]);
  assert.ok(Number.isNaN(short.s.vmax) && !short.s.vmaxAt, `vitesse max ${short.s.vmax}`);
  close(short.s.speed, 7 / (short.passages[1].t - short.passages[0].t), 1e-9, 'vitesse sur 7 m');
});

test('temps de passage, filmé de biais : pas de fausse différence entre gauche et droite', () => {
  // De biais, le pied le plus proche de la caméra paraît décalé le long de la piste : un pas sur deux semblait trop long.
  for (const C of [[62, -9, 1.5], [14, -9, 1.5]]) {
    const sim = simulateRun({ fps: 120, camera: { C }, follow: true, wobble: 0.01, noisePx: 2, seed: 3 });
    const passages = [28, 44].map((d) => ({ t: sim.passageAt(d), d }));
    const r = analyzeRun(stabilizeFrames(sim.frames), { H: null, athleteHeight: 0.86 / 0.49, passages });
    assert.ok(r.ok, r.error);
    const near = (c) => sim.truth.reduce((n, g, i) => (Math.abs(g.td - c.td) < Math.abs(sim.truth[n].td - c.td) ? i : n), 0);
    const errs = r.contacts.flatMap((c, i) => {
      const k = near(c);
      if (!c.step?.lengthOk || near(r.contacts[i - 1]) !== k - 1) return [];
      return [{ foot: c.foot, e: c.step.length / sim.truth[k - 1].len - 1 }];
    });
    assert.ok(errs.length >= 5, `${errs.length} pas comparés`);
    assert.ok(errs.every(({ e }) => Math.abs(e) < 0.12), `longueur de chaque pas : ${errs.map(({ e }) => (100 * e).toFixed(0)).join(' ')} % d'écart`);
    const mean = (foot) => errs.filter((x) => x.foot === foot).reduce((a, x, i, all) => a + x.e / all.length, 0);
    assert.ok(Math.abs(mean('G') - mean('D')) < 0.03, `gauche ${mean('G')}, droite ${mean('D')}`);
    // Appuis et longueurs vont ensemble : un pas = l'écart entre deux appuis.
    r.contacts.slice(1).forEach((c, i) => assert.ok(Math.abs(Math.abs(c.X - r.contacts[i].X) - Math.abs(c.step.length)) < 1e-9));
  }
});

test('vue de face : longueurs seulement avec des temps de passage', () => {
  // Téléphone posé au bord de la piste, l'athlète arrive face à lui (de 40 m à 10 m de distance).
  // Bruit du squelette faible ici : de face, le pied bouge très peu à l'image près de l'appui, et la
  // détection des appuis devient fragile dès que l'athlète est petit (limite assumée, voir docs/suivi-et-precision.md).
  const opts = { fps: 120, camera: { C: [66, 1.6, 1.3], yawDeg: -90 }, noisePx: 0.5, seed: 31 };
  const sim = simulateRun(opts);
  const sans = analyzeRun(sim.frames, { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(sans.ok, sans.error);
  assert.ok(sans.summary.frontal, 'la vue de face doit être reconnue');
  assert.ok(!Number.isFinite(sans.summary.stepLength));
  assert.ok(sans.warnings.some((w) => w.includes('Vue de face')));
  // Appuis vérifiés quand l'athlète est à moins de ~25 m (plus loin, il est trop petit à l'image).
  const e0 = evaluate(sans, sim.truth.map((g) => ({ ...g, visible: g.visible && g.X >= 41 })));
  if (VERBOSE) console.log('vue de face, appuis :', e0);
  assert.ok(e0.fauxPositifs <= 1 && e0.manques <= 1, JSON.stringify(e0));

  const passages = [41, 53].map((d) => ({ t: sim.passageAt(d), d }));
  const avec = analyzeRun(sim.frames, { H: null, athleteHeight: 0.86 / 0.49, passages });
  const e = evaluate(avec, sim.truth, [41, 53]);
  assert.ok(e.errLongueur_m < 0.15, `longueur ${e.errLongueur_m}`);
});

test('temps de passage : mesure pas à pas incohérente → repli sur la vitesse du tronçon', () => {
  // Caméra qui suit l'athlète, mais échelle d'après la taille brouillée : les genoux sont décalés par
  // vagues, la longueur apparente des jambes varie du simple au double. Les appuis restent visibles,
  // mais les longueurs pas à pas deviennent incohérentes : le moteur doit se rabattre sur vitesse × durée.
  const sim = simulateRun({ fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 23 });
  const frames = stabilizeFrames(sim.frames).map((f) => {
    if (!f.pts) return f;
    const pts = Float32Array.from(f.pts);
    const dx = 110 * Math.max(0, Math.sin((2 * Math.PI * f.t) / 1.1));
    for (const knee of [25, 26]) pts[knee * 3] += dx;
    return { ...f, pts };
  });
  const passages = [30, 50].map((d) => ({ t: sim.passageAt(d), d }));
  const r = analyzeRun(frames, { H: null, athleteHeight: 0.86 / 0.49, passages });
  assert.ok(r.ok, r.error);
  assert.ok(r.summary.estimated, 'les longueurs doivent venir de la vitesse du tronçon');
  const e = evaluate(r, sim.truth, [30, 50]);
  assert.ok(Math.abs(e.biaisLongueur_m) < 0.15, `biais ${e.biaisLongueur_m}`);
  assert.ok(r.summary.validSteps >= 8, `pas valides ${r.summary.validSteps}`);
  // Position des appuis : interpolée entre les repères (ici, la distance réelle du coureur simulé), pas tirée
  // de la mesure pas à pas qui a dérivé.
  const inside = r.contacts.filter((c) => c.td > passages[0].t && c.to < passages[1].t);
  assert.ok(inside.length >= 6, `${inside.length} appuis entre les repères`);
  for (const c of inside) {
    const g = sim.truth.reduce((a, b) => (Math.abs(b.td - c.td) < Math.abs(a.td - c.td) ? b : a));
    assert.ok(Math.abs(c.X - g.X) < 1, `appui à ${c.X.toFixed(2)} m, réel ${g.X.toFixed(2)} m`);
  }
});

test('course sur piste, caméra qui pivote : vitesse suivie le long du tracé, ou repli propre', () => {
  // Ligne droite de 50 m filmée par un téléphone qui suit l'athlète ; passages au départ, au milieu et à la fin.
  const sim = simulateRun({ fps: 120, camera: { C: [55, -14, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 22, nSteps: 30 });
  const marks = [30, 55, 80];
  const passages = marks.map((X) => ({ t: sim.passageAt(X), d: X - marks[0] }));
  const base = { H: null, athleteHeight: 0.86 / 0.49, passages };
  const sans = analyzeRun(stabilizeFrames(sim.frames), base);
  const r = analyzeRun(stabilizeFrames(sim.frames), { ...base, track: { race: { straight: 50 }, lane: 1 }, width: 1920 });
  assert.ok(r.ok, r.error);
  if (r.summary.mode === 'piste') {
    // Vitesse le long du tracé : celle du coureur simulé, à 0,6 m/s près en moyenne.
    const errs = [];
    for (const p of r.speedCurve) {
      if (p.t < passages[0].t + 0.3 || p.t > passages[2].t - 0.3) continue;
      const dt = 0.25;
      const truth = (sim.bodyAt(p.t + dt)[23][0] - sim.bodyAt(p.t - dt)[23][0]) / (2 * dt);
      errs.push(Math.abs(p.v - truth));
    }
    const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
    assert.ok(errs.length > 100 && mean < 0.6, `écart moyen de vitesse ${mean.toFixed(2)} m/s sur ${errs.length} points`);
    assert.ok(r.summary.vmax > 0 && r.summary.vmax <= 12.5);
    assert.ok(r.summary.track.quality >= 0 && r.confidence.items.distance.score >= 2);
    // La position des appuis est exprimée en distance depuis le départ.
    assert.ok(r.contacts.some((c) => c.X > 5 && c.X < 45));
  } else {
    // Ajustement refusé ou jugé non plausible : mêmes résultats qu'avec les seuls temps de passage, et un message.
    assert.equal(r.summary.mode, 'passages');
    assert.equal(r.summary.speed, sans.summary.speed);
    assert.ok(r.warnings.some((w) => w.includes('piste')), JSON.stringify(r.warnings));
  }
  // Dans tous les cas, temps et vitesse moyenne viennent des passages.
  assert.ok(Math.abs(r.summary.speed - 50 / (passages[2].t - passages[0].t)) < 1e-6);
});

test('couloirs : pas mesurés sur la piste, moyennes sur tous les pas dont la longueur est connue', () => {
  const measure = (change = () => {}) => {
    const { frames, truth, lanes } = knownRun({ simulateRun, fps: 60, wobble: 0.004, nSteps: 14, startX: 30 });
    change(frames, truth, lanes);
    const r = analyzeRun(stabilizeFrames(frames), { athleteHeight: 1.75, width: 1920, lanes });
    assert.ok(r.ok, r.error);
    assert.equal(r.summary.mode, 'couloirs');
    return { r, s: r.summary, truth, real: truth.reduce((a, g) => a + g.len, 0) / truth.reduce((a, g) => a + g.time, 0) };
  };
  const close = (v, real, part, what) => assert.ok(Math.abs(v / real - 1) < part, `${what} : ${v.toFixed(2)} au lieu de ${real.toFixed(2)}`);

  const { r, s, truth, real } = measure();
  const e = evaluate(r, truth);
  assert.equal(e.fauxPositifs, 0);
  assert.ok(e.pasCompares >= 8 && e.errLongueur_m < 0.1, `longueur ${e.errLongueur_m} sur ${e.pasCompares} pas`);
  close(s.speed, real, 0.02, 'vitesse');
  // Vitesse de chaque pas, y compris ceux dont la durée est inconnue : au pire écart.
  const mid = (c) => (c.td + c.to) / 2;
  const stepSpeeds = ({ r, truth }) => {
    const known = r.contacts.filter((c) => c.step?.lengthOk);
    return known.map((c) => {
      const k = truth.reduce((b, g, i) => (Math.abs(mid(g) - mid(c)) < Math.abs(mid(truth[b]) - mid(c)) ? i : b), 0);
      return Math.abs(c.step.speed / truth[k - 1].speed - 1);
    });
  };
  const off = stepSpeeds({ r, truth });
  assert.ok(off.every((v) => v < 0.05), `vitesse de chaque pas : ${off.map((v) => (100 * v).toFixed(0)).join(' ')} % d'écart`);

  // Une pose de pied sur deux mal vue : la durée de ces pas est inconnue, mais pas leur longueur. Tous comptent.
  const hidden = measure((frames, contacts) => {
    contacts.forEach((g, k) => {
      if (k % 2) for (const f of frames) if (f.t > g.td - 0.1 && f.t < g.td + 0.02) f.pts = null;
    });
  });
  assert.ok(hidden.s.validSteps < s.validSteps - 3, `${hidden.s.validSteps} durées connues`);
  assert.ok(hidden.s.measuredLengths >= s.measuredLengths - 1, `${hidden.s.measuredLengths} longueurs sur ${s.measuredLengths}`);
  close(hidden.s.speed, real, 0.03, 'vitesse, durées inconnues');
  const blind = stepSpeeds(hidden);
  assert.ok(blind.every((v) => v < 0.05), `vitesse de chaque pas, durées inconnues : ${blind.map((v) => (100 * v).toFixed(0)).join(' ')} % d'écart`);
  close(hidden.s.frequency, s.frequency, 0.03, 'fréquence, durées inconnues');

  // Faux appui en plein vol : l'autre pied reste 0,1 s au sol, 60 cm plus loin seulement. Ce pas est écarté des moyennes.
  const extra = measure((frames, contacts, cams) => {
    const g = contacts[7];
    const [toe, other] = g.foot === 'G' ? [31, [28, 30, 32]] : [32, [27, 29, 31]];
    const stance = frames.find((f) => f.t >= (g.td + g.to) / 2);
    const [X, Y] = onGround(cams.get(stance.i), stance.pts[toe * 3], stance.pts[toe * 3 + 1], 0.03);
    for (const f of frames) {
      if (!f.pts || f.t <= g.to + 0.02 || f.t >= g.to + 0.12) continue;
      other.forEach((k, q) => f.pts.set(project(cams.get(f.i), X - 0.6 + 0.12 * (2 - q), Y, [0.09, 0.05, 0.03][q]), k * 3));
    }
  });
  assert.equal(extra.r.contacts.length, r.contacts.length + 1);
  assert.equal(extra.r.contacts.filter((c) => c.step?.flags.includes('vitesse douteuse')).length, 1);
  close(extra.s.speed, real, 0.03, 'vitesse, un appui en trop');
});

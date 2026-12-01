// Tests des mesures de technique (posture à la pose du pied).
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRun, stabilizeFrames } from '../js/analysis.js';
import { postureAt, sideViewRatio } from '../js/technique.js';
import { computeHomography } from '../js/geometry.js';
import { simulateRun, calibrationPoints } from '../js/simulate.js';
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

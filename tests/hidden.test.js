// Tests des passages cachés (athlète masqué un moment) et de la note de confiance.
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRun, stabilizeFrames } from '../js/analysis.js';
import { computeHomography } from '../js/geometry.js';
import { simulateRun, calibrationPoints } from '../js/simulate.js';

/** Efface le squelette entre deux instants, comme si l'athlète passait derrière un obstacle. */
const hide = (frames, t0, t1) => frames.map((f) => (f.t > t0 && f.t < t1 ? { ...f, pts: null } : f));

const follow = (extra = {}) => simulateRun({ fps: 120, camera: { C: [48, -14, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 21, nSteps: 30, ...extra });
const nearest = (sim, c) => sim.truth.reduce((p, q) => (Math.abs(q.td - c.td) < Math.abs(p.td - c.td) ? q : p));

test('passage caché : nombre de pas retrouvé, quelle que soit la durée du trou', () => {
  const sim = follow();
  let confirmed = 0;
  let cases = 0;
  for (let a = 1.2; a < 2.0; a += 0.13) {
    for (const dur of [0.7, 1.1, 1.55, 2.3, 3.1]) {
      const r = analyzeRun(stabilizeFrames(hide(sim.frames, a, a + dur)), { H: null, athleteHeight: 0.86 / 0.49 });
      assert.ok(r.ok, r.error);
      const h = r.hidden.reduce((p, q) => (q.n > (p?.n ?? 0) ? q : p), null);
      assert.ok(h && h.n >= 3, `trou ${a.toFixed(2)} + ${dur} : ${JSON.stringify(r.hidden)}`);
      // Vrai nombre de pas entre le dernier appui vu avant le trou et le premier vu après.
      const before = r.contacts.filter((c) => c.td < h.t0).pop();
      const after = r.contacts.find((c) => c.td >= h.t1 - 1e-6);
      const want = sim.truth.indexOf(nearest(sim, after)) - sim.truth.indexOf(nearest(sim, before));
      assert.equal(h.n, want, `trou ${a.toFixed(2)} + ${dur}`);
      // Durée et longueur d'un pas caché : celles des vrais pas du passage.
      const g0 = nearest(sim, before);
      const g1 = nearest(sim, after);
      assert.ok(Math.abs(h.time - (g1.td - g0.td) / want) < 0.016, `durée ${h.time} contre ${(g1.td - g0.td) / want}, trou ${a.toFixed(2)} + ${dur}, ${before.td.toFixed(3)}/${before.tdKnown} ${after.td.toFixed(3)}/${after.tdKnown} n=${h.n}`);
      const len = (g1.X - g0.X) / want;
      // (Sans calibration, l'échelle vient de la taille de l'athlète : un long trou la dégrade pour toute la course.)
      assert.ok(Math.abs(h.length - len) / len < (dur <= 1.2 ? 0.12 : 0.3), `longueur ${h.length} contre ${len}`);
      // Les pieds restent justes de part et d'autre du trou.
      for (const c of r.contacts) assert.equal(c.foot, nearest(sim, c).foot, `pied à ${c.td.toFixed(2)} s`);
      cases++;
      // (« corrigé » : la durée seule donnait un pas de trop ou de moins, le pied vu à la reprise a tranché.)
      if (h.check) confirmed++;
      if (process.env.VERBOSE) console.log(a.toFixed(2), dur, h.n, h.check);
    }
  }
  assert.ok(confirmed >= 0.8 * cases, `${confirmed} trous vérifiés sur ${cases}`);
});

test('passage caché : un compte de mauvaise parité est corrigé par le pied vu à la reprise', () => {
  // La cadence change pendant le trou (ici : images du trou resserrées) : la durée seule donnerait
  // un pas de moins ; le pied vu à la reprise rétablit le compte.
  const sim = follow();
  const cut = hide(sim.frames, 1.5, 3.0);
  const shift = 0.11; // le trou paraît plus court d'un demi-pas
  const frames = cut.map((f) => (f.t >= 3.0 ? { ...f, t: f.t - shift } : f));
  const r = analyzeRun(stabilizeFrames(frames), { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(r.ok, r.error);
  const h = r.hidden.find((x) => x.n >= 3);
  const before = r.contacts.filter((c) => c.td < h.t0).pop();
  const after = r.contacts.find((c) => c.td >= h.t1 - 1e-6);
  const g1 = sim.truth.reduce((p, q) => (Math.abs(q.td - shift - after.td) < Math.abs(p.td - shift - after.td) ? q : p));
  const want = sim.truth.indexOf(g1) - sim.truth.indexOf(nearest(sim, before));
  assert.equal((h.n - want) % 2, 0, `${h.n} pas estimés, ${want} en réalité`);
  assert.ok(['confirmé', 'corrigé'].includes(h.check));
  assert.equal(after.foot, g1.foot);
});

test('note de confiance : haute en conditions idéales, basse à 50 i/s sans repère', () => {
  const good = simulateRun({ fps: 240, seed: 3 });
  const { world, image } = calibrationPoints(good.cam, 34, 46);
  const a = analyzeRun(good.frames, { H: computeHomography(image, world), laneY: 0.61, zone: [34, 46] });
  assert.ok(a.confidence.global >= 4, JSON.stringify(a.confidence));
  assert.equal(a.confidence.items.timing.score, 5);
  const weak = simulateRun({ fps: 50, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 21 });
  const b = analyzeRun(stabilizeFrames(weak.frames), { H: null, athleteHeight: 0.86 / 0.49 });
  assert.ok(b.ok, b.error);
  assert.ok(b.confidence.global <= 3, JSON.stringify(b.confidence));
  assert.equal(b.confidence.items.timing.score, 1);
  assert.ok(b.confidence.items.timing.why.length > 0);
});

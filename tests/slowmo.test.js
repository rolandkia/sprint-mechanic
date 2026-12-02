// Tests de la détection du ralenti d'après la cadence des pas (js/slowmo.js).
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRun, stabilizeFrames } from '../js/analysis.js';
import { simulateRun } from '../js/simulate.js';
import { diagnoseSlow } from '../js/slowmo.js';

const FACTORS = [1, 2, 4, 8];
const OPTS = { H: null, athleteHeight: 0.86 / 0.49 };

/** Course simulée à 240 i/s réels, filmée par un téléphone qui suit l'athlète (environ 6,7 s, 30 pas). */
const run = () => stabilizeFrames(simulateRun({ fps: 240, camera: { C: [48, -14, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 21, nSteps: 30 }).frames);

/** Analyses du même fichier en supposant chaque facteur de ralenti (temps réel = temps de la vidéo ÷ facteur). */
function scan(file) {
  return Object.fromEntries(FACTORS.map((k) => [k, analyzeRun(file.map((f) => ({ ...f, t: f.mediaTime / k })), OPTS)]));
}

test('vidéo en temps réel : rien à signaler', () => {
  // Fichier à 60 i/s réels : une image sur quatre.
  const file = run().filter((_, i) => i % 4 === 0).map((f) => ({ ...f, mediaTime: f.t }));
  assert.deepEqual(diagnoseSlow(scan(file), 1), { kind: 'ok' });
});

for (const k of [4, 8]) {
  test(`vidéo ralentie ×${k} d'un bout à l'autre : le facteur est retrouvé`, () => {
    // Toutes les images du 240 i/s, relues à 240 ÷ k images par seconde.
    const file = run().map((f) => ({ ...f, mediaTime: f.t * k }));
    const d = diagnoseSlow(scan(file), 1);
    assert.equal(d.kind, 'factor', JSON.stringify(d));
    assert.equal(d.factor, k);
    assert.ok(d.cadence > 3.5 && d.cadence < 5.5, `cadence ${d.cadence}`);
    assert.ok(d.steps >= 15, `pas trouvés : ${d.steps}`);
    // Une fois le bon facteur indiqué, plus rien à signaler.
    assert.deepEqual(diagnoseSlow(scan(file), k), { kind: 'ok' });
  });
}

test('ralenti indiqué à tort sur une vidéo en temps réel : « aucun » est conseillé', () => {
  const file = run().filter((_, i) => i % 4 === 0).map((f) => ({ ...f, mediaTime: f.t }));
  const d = diagnoseSlow(scan(file), 8);
  assert.equal(d.kind, 'factor', JSON.stringify(d));
  assert.equal(d.factor, 1);
});

test('ralenti d’iPhone incrusté (normal, ×8, normal) : vitesse variable signalée, avec ses passages', () => {
  // Fichier à 30 i/s : une image sur huit avant 1,8 s et après 4,8 s (temps réel), toutes les images entre les
  // deux (ralenti ×8).
  const A = 1.8;
  const B = 4.8;
  const file = [];
  run().forEach((f, i) => {
    if (f.t < A) {
      if (i % 8 === 0) file.push({ ...f, mediaTime: f.t });
    } else if (f.t < B) {
      file.push({ ...f, mediaTime: A + (f.t - A) * 8 });
    } else if (i % 8 === 0) {
      file.push({ ...f, mediaTime: A + (B - A) * 8 + (f.t - B) });
    }
  });
  const d = diagnoseSlow(scan(file), 1);
  assert.equal(d.kind, 'variable', JSON.stringify(d));
  assert.deepEqual(d.parts.map((p) => p.factor), [1, 8, 1]);
  // Le passage ralenti est situé à 2 s près dans la vidéo (il y dure 24 s).
  const slowPart = d.parts[1];
  assert.ok(Math.abs(slowPart.from - A) < 2 && Math.abs(slowPart.to - (A + (B - A) * 8)) < 2, JSON.stringify(slowPart));
});

// Tests des obstacles peints sur la vidéo (js/obstacles.js). Lancer : node --test tests/obstacles.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { strokeDabs, zoneDist, zoneBox, wallsForRun } from '../js/obstacles.js';

test('pinceau : touches serrées le long du tracé, sans trou', () => {
  const dabs = strokeDabs([[0, 0], [100, 0], [100, 60]], 10);
  // Tout point du tracé est couvert par une touche.
  for (let x = 0; x <= 100; x += 1) assert.ok(zoneDist(dabs, [x, 0]) < 0, `x = ${x}`);
  for (let y = 0; y <= 60; y += 1) assert.ok(zoneDist(dabs, [100, y]) < 0, `y = ${y}`);
  // Espacées d'un demi-rayon : ni trop (lent), ni trop peu (trous).
  for (let k = 1; k < dabs.length; k++) {
    const d = Math.hypot(dabs[k].x - dabs[k - 1].x, dabs[k].y - dabs[k - 1].y);
    assert.ok(d <= 5 + 1e-9, `écart ${d}`);
  }
  assert.ok(dabs.length <= 2 + 160 / 5);
});

test('pinceau : un simple toucher fait une touche', () => {
  assert.deepEqual(strokeDabs([[5, 7]], 12), [{ x: 5, y: 7, r: 12 }]);
  assert.deepEqual(strokeDabs([], 12), []);
});

test('distance à la zone : négative dedans, nulle au bord, positive dehors', () => {
  const dabs = strokeDabs([[0, 0], [100, 0]], 10);
  assert.ok(zoneDist(dabs, [50, 0]) < 0);
  assert.ok(Math.abs(zoneDist(dabs, [50, 10])) < 0.5);
  assert.ok(Math.abs(zoneDist(dabs, [130, 0]) - 20) < 1e-9);
  assert.deepEqual(zoneBox(dabs), [-10, -10, 110, 10]);
});

test("obstacle posé sur le décor à l'image où il a été peint, immobile à l'écran avant", () => {
  const at = wallsForRun([{ mediaTime: 5, dabs: [{ x: 100, y: 50, r: 10 }] }], { tolerance: 0.01 });
  // Caméra qui tourne : le décor glisse de 20 px par seconde (p_ref = p_écran + 20·t), avec un zoom ×2 à la fin.
  const cam = (t) => ({ S: t >= 6 ? 2 : 1, U: [20 * t, 0] });
  const ref = (t) => (p) => [cam(t).S * p[0] + cam(t).U[0], cam(t).S * p[1] + cam(t).U[1]];
  assert.deepEqual(at(2.9, ref(2.9), 1), [], 'pas encore en jeu (plus de 2 s avant)');
  // Avant l'image peinte : à la même place de l'écran, donc ailleurs dans le décor.
  let [w] = at(4, ref(4), 1);
  assert.deepEqual(w.dabs, [{ x: 180, y: 50, r: 10 }]);
  // À l'image peinte : posé sur le décor, et n'en bouge plus.
  [w] = at(5, ref(5), 1);
  assert.deepEqual(w.dabs, [{ x: 200, y: 50, r: 10 }]);
  [w] = at(7, ref(7), 2);
  assert.deepEqual(w.dabs, [{ x: 200, y: 50, r: 10 }]);
});

test('analyse qui démarre après l’image peinte : obstacle posé dès la première image', () => {
  const at = wallsForRun([{ mediaTime: 1, dabs: [{ x: 10, y: 10, r: 4 }] }]);
  const [w] = at(3, (p) => [p[0] + 1, p[1]], 1);
  assert.deepEqual(w.dabs, [{ x: 11, y: 10, r: 4 }]);
  const [w2] = at(4, (p) => [p[0] + 50, p[1]], 1);
  assert.equal(w2.dabs[0].x, 11);
});

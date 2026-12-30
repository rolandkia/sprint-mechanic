import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWheel } from '../js/wheel.js';

// La molette sans navigateur : un doigt posé à x = 100, puis une suite de déplacements (en pixels depuis ce point).
globalThis.ResizeObserver ??= class {
  observe() {}
};

function finger(moves, { from = 500, first = 0, last = Infinity } = {}) {
  const on = {};
  let at = from;
  const seen = [];
  const el = {
    clientWidth: 0, // (rien à dessiner)
    querySelector: () => ({ getContext: () => null }),
    addEventListener: (type, fn) => (on[type] = fn),
    classList: { add() {}, remove() {} },
  };
  createWheel(el, { frame: () => at, step: (n) => (at = Math.min(last, Math.max(first, at + n))) });
  on.pointerdown({ pointerId: 1, clientX: 100 });
  for (const x of moves) {
    on.pointermove({ pointerId: 1, clientX: 100 + x });
    seen.push(at - from);
  }
  on.pointerup({ pointerId: 1, clientX: 100 + (moves.at(-1) ?? 0) });
  return seen;
}
const sweep = (to, step = 1) => Array.from({ length: Math.abs(to) / step }, (_, i) => Math.sign(to) * step * (i + 1));

test('molette : 10 px de doigt font une image, vers la gauche on avance', () => {
  assert.equal(finger(sweep(-200)).at(-1), 20);
  assert.equal(finger(sweep(100)).at(-1), -10);
  assert.equal(finger([-200]).at(-1), 20, "d'un seul mouvement, même compte");
  assert.equal(finger([...sweep(-200), -150, -90, -40, 0]).at(-1), 0, 'revenu au point de départ, à la même image');
});

test("molette : le pouce qui tremble ou se lève ne change pas d'image", () => {
  assert.deepEqual(finger([1, -2, 3, -4, 5, -6, 7, -7]), [0, 0, 0, 0, 0, 0, 0, 0]);
  // Il avance, s'arrête dès que l'image a changé, tremble, puis se lève en glissant de 3 px.
  const stop = -(sweep(-60).findIndex((_, i) => finger(sweep(-60)).at(i) === 3) + 1);
  for (const shake of [[1, -1, 2, -2, 3], [-3, 2, -1, 3, -3]])
    assert.deepEqual(new Set(finger([...sweep(stop), ...shake.map((d) => stop + d)]).slice(-shake.length)), new Set([3]));
});

test('molette : au bout de la vidéo, elle repart dès que le doigt change de sens', () => {
  const seen = finger([...sweep(-300), -290], { from: 500, last: 505 });
  assert.equal(Math.max(...seen), 5);
  assert.equal(seen.at(-1), 4);
});

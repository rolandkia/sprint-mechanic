// Pointe de la chaussure lue dans l'image : chaussures de synthèse, posées à des places connues, vues par une caméra connue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { project, onGround } from '../js/camera.js';
import { placeToes, toeWindows } from '../js/toe.js';
import { appCamera } from './scene.js';

const RED = [170, 60, 55];
const YELLOW = [215, 235, 110];
const WHITE = [235, 230, 230];

/** Contour convexe d'un nuage de points. */
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
const inside = (h, x, y) => h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });

/**
 * Appuis d'une course vue d'un point fixe à 14 m, à 5,5 m de haut, la caméra tournée vers chaque appui.
 * La chaussure dessinée (10 cm de large, bout plus pointu) n'est pas exactement celle que le calcul suppose.
 * Le squelette voit la pointe 3,7 cm trop en arrière, à quelques centimètres près.
 */
function run({ sense = 1, shoe = YELLOW, line = null, noise = [2, -3, 3, -2, 5, -4, 1, -1, 2, -3] } = {}) {
  const contacts = [];
  const images = new Map();
  for (let k = 0; k < 10; k++) {
    const tip = { X: sense * (-17 + 3.7 * k), Y: k % 2 ? 0.08 : -0.08 };
    const C = [0, -14, 5.5];
    const cam = { ...appCamera(0, 0, C), f: 3000, k1: 0, cx: 960, cy: 540 };
    // Caméra tournée vers l'appui : z vers lui, x à l'horizontale, y vers le bas.
    const d = [tip.X - cam.C[0], tip.Y - cam.C[1], 0.3 - cam.C[2]];
    const n = Math.hypot(...d);
    const z = d.map((v) => v / n);
    const m = Math.hypot(z[0], z[1]);
    const x = [z[1] / m, -z[0] / m, 0];
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    cam.R = [...x, ...y, ...z];
    const body = [];
    for (let a = -90; a <= 90; a += 10) {
      const [c, s] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
      for (const [h, w] of [[0, 0.95], [0.02, 1], [0.04, 0.85]]) body.push([-0.09 + 0.09 * c * (h > 0.03 ? 0.8 : 1), 0.05 * w * s, h]);
    }
    for (const w of [-0.035, 0.035]) body.push([-0.27, w, 0.01], [-0.27, w, 0.09]);
    const outline = hull(body.map(([a, b, h]) => project(cam, tip.X + sense * a, tip.Y + b, h)));
    const p = project(cam, tip.X, tip.Y, 0.03);
    const patch = { x: Math.round(p[0]) - 60, y: Math.round(p[1]) - 40, w: 120, h: 80, cols: 120, rows: 80, data: new Uint8ClampedArray(120 * 80 * 4) };
    for (let v = 0; v < 80; v++) {
      for (let u = 0; u < 120; u++) {
        const sum = [0, 0, 0];
        for (let q = 0; q < 9; q++) { // bords adoucis, comme par un vrai capteur
          const [px, py] = [patch.x + u + ((q % 3) + 0.5) / 3, patch.y + v + (Math.floor(q / 3) + 0.5) / 3];
          let c = RED;
          if (line !== null && Math.abs(onGround(cam, px, py)[1] - tip.Y - line) < 0.025) c = WHITE;
          if (inside(outline, px, py)) c = shoe;
          for (let j = 0; j < 3; j++) sum[j] += c[j] / 9;
        }
        patch.data.set([...sum, 255], 4 * (v * 120 + u));
      }
    }
    const c = { s: 10 * k, e: 10 * k + 5, X: tip.X + sense * (-0.037 + noise[k] / 100), Y: tip.Y + noise[k] / 150, tip0: tip };
    contacts.push(c);
    images.set(c, Array.from({ length: 6 }, () => ({ cam, patches: [patch] })));
  }
  return { contacts, images, sense };
}

/** Plus grande erreur sur un pas, de pointe à pointe (m). */
const worst = ({ contacts: c, sense }) => Math.max(...c.slice(1).map((b, i) => Math.abs(sense * (b.X - c[i].X) - sense * (b.tip0.X - c[i].tip0.X))));

for (const sense of [1, -1]) {
  test(`pointe des chaussures : à 1,5 cm près, athlète vers la ${sense > 0 ? 'gauche' : 'droite'}`, () => {
    const r = run({ sense });
    assert.ok(worst(r) > 0.08, `le squelette seul se trompe de ${(100 * worst(r)).toFixed(1)} cm`);
    assert.equal(placeToes(r.contacts, (c) => r.images.get(c)), 10);
    assert.ok(worst(r) < 0.015, `pire pas : ${(100 * worst(r)).toFixed(1)} cm`);
    for (const c of r.contacts) assert.ok(Math.abs(c.X - c.tip0.X) < 0.02, `pointe à ${(100 * (c.X - c.tip0.X)).toFixed(1)} cm`);
  });
}

test('pointe des chaussures : couleur de la piste, rien ne change', () => {
  const r = run({ shoe: [178, 66, 60] });
  const before = r.contacts.map((c) => [c.X, c.Y]);
  assert.equal(placeToes(r.contacts, (c) => r.images.get(c)), 0);
  assert.deepEqual(r.contacts.map((c) => [c.X, c.Y]), before);
});

test('pointe des chaussures : une pointe illisible garde le squelette, avancé comme les autres', () => {
  const r = run({ noise: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  const lost = r.contacts[4];
  assert.equal(placeToes(r.contacts, (c) => (c === lost ? [] : r.images.get(c))), 9);
  assert.equal(lost.tip, false);
  assert.ok(Math.abs(lost.X - lost.tip0.X) < 0.015, `${(100 * (lost.X - lost.tip0.X)).toFixed(1)} cm`);
});

test('pointe des chaussures : une ligne blanche sous le pied ne fausse aucun pas', () => {
  const r = run({ shoe: WHITE, line: 0.02 }); // chaussure blanche sur la ligne : le pire cas
  const before = worst(r);
  placeToes(r.contacts, (c) => r.images.get(c));
  assert.ok(worst(r) <= before + 0.001, `pire pas : ${(100 * worst(r)).toFixed(1)} cm, squelette seul ${(100 * before).toFixed(1)} cm`);
});

test('morceaux d’image autour des pieds : dans l’image, et rien pour un athlète trop petit', () => {
  const pts = new Float32Array(99);
  const set = (k, x, y) => pts.set([x, y, 1], 3 * k);
  const body = (s, x) => { for (const [k, y] of [[12, 0], [24, 50], [23, 50], [25, 92], [26, 92], [27, 135], [28, 135], [31, 142], [32, 142]]) set(k, x, 1070 + s * (y - 142)); };
  body(2, 20);
  const cut = toeWindows(pts, 1920, 1080);
  assert.equal(cut.length, 2);
  for (const p of cut) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 1920 && p.y + p.h <= 1080 && p.w * p.k <= 128);
  body(0.2, 900);
  assert.equal(toeWindows(pts, 1920, 1080).length, 0);
});

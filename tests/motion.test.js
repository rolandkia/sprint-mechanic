// Tests du mouvement de caméra, sur des images fabriquées : une fenêtre qui se déplace dans un grand décor.
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMotion } from '../js/motion.js';

const W = 480;
const H = 270;

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Décor de stade : tribunes et panneaux (rectangles de toutes tailles), puis une piste et ses lignes. */
function scenery(w, h, seed) {
  const rnd = rng(seed);
  const g = new Float32Array(w * h).fill(120);
  const box = (x0, y0, bw, bh, v) => {
    for (let y = Math.max(0, y0); y < Math.min(h, y0 + bh); y++) g.fill(v, y * w + Math.max(0, x0), y * w + Math.min(w, x0 + bw));
  };
  for (let k = 0; k < (w * h) / 220; k++) {
    const size = 3 + rnd() ** 3 * 40;
    box(Math.floor(rnd() * w), Math.floor(rnd() * h * 0.6), Math.ceil(size * (0.5 + rnd())), Math.ceil(size * (0.5 + rnd())), 30 + 200 * rnd());
  }
  box(0, Math.floor(h * 0.6), w, h, 95);
  for (let y = h * 0.64; y < h; y += 17) box(0, Math.floor(y), w, 2, 215);
  for (let k = 0; k < w / 25; k++) box(Math.floor(rnd() * w), Math.floor(h * (0.6 + 0.4 * rnd())), 2 + Math.floor(6 * rnd()), 2 + Math.floor(4 * rnd()), 60 + 100 * rnd());
  return { g, w, h };
}

/**
 * Image vue par la caméra : coin en (x, y) du décor, z pixels du décor par pixel d'image, bruit du capteur.
 * runners : { boxes, g, w } coureurs que la caméra suit, donc immobiles à l'écran quand le décor défile.
 */
function shoot({ g, w }, x, y, z, noise, runners) {
  const out = new Float32Array(W * H);
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      const fx = x + z * u;
      const fy = y + z * v;
      const i = Math.floor(fy) * w + Math.floor(fx);
      const a = fx - Math.floor(fx);
      const b = fy - Math.floor(fy);
      out[v * W + u] = (1 - b) * ((1 - a) * g[i] + a * g[i + 1]) + b * ((1 - a) * g[i + w] + a * g[i + w + 1]) + 8 * (noise() - 0.5);
    }
  }
  for (const [x0, y0, x1, y1] of runners?.boxes || []) {
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) out[v * W + u] = runners.g[v * runners.w + u] + 8 * (noise() - 0.5);
  }
  return out;
}

/** Suit la caméra d'image en image, comme extractPoses : seul un mouvement retrouvé sert de départ au suivant. */
function follow(images) {
  let guess = { tx: 0, ty: 0 };
  let S = 1;
  return images.slice(1).map((img, k) => {
    const m = estimateMotion(images[k], img, W, H, { guess });
    if (m.ok) guess = { tx: m.tx, ty: m.ty };
    S *= m.s;
    return { ...m, S };
  });
}

/** Écart (px) entre le mouvement trouvé et le vrai, au pire des quatre coins de l'image. */
function error(m, from, to) {
  const s = to.z / from.z;
  const [tx, ty] = [(to.x - from.x) / from.z, (to.y - from.y) / from.z];
  return Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot((m.s - s) * x + m.tx - tx, (m.s - s) * y + m.ty - ty)));
}

test('panoramique et zoom lents : mouvement retrouvé à un demi-pixel près', () => {
  const place = scenery(1200, 400, 1);
  const noise = rng(2);
  const cams = Array.from({ length: 8 }, (_, k) => ({ x: 60 + 7.3 * k, y: 40 + 1.4 * k, z: 1.2 * 0.99 ** k }));
  const found = follow(cams.map((c) => shoot(place, c.x, c.y, c.z, noise)));
  found.forEach((m, k) => {
    assert.ok(m.ok);
    assert.ok(error(m, cams[k], cams[k + 1]) < 0.5, `image ${k + 1} : ${error(m, cams[k], cams[k + 1]).toFixed(2)} px`);
  });
});

test('panoramique très rapide puis arrêt : la caméra est suivie jusqu’au bout, sans zoom inventé', () => {
  // La caméra accélère jusqu'à 45 px par image avec le peloton, s'arrête net, puis repart en sens inverse. Une image
  // sur six est une copie de la précédente, comme dans un film à 25 images/s enregistré à 30.
  const speeds = [];
  for (let v = 3; v < 45; v += 3) speeds.push(v);
  speeds.push(...Array(12).fill(45), ...Array(10).fill(0), ...Array(6).fill(-20));
  const place = scenery(2200, 330, 3);
  const runners = { ...scenery(W, H, 8), boxes: [[90, 100, 130, 225], [170, 110, 205, 220], [235, 90, 285, 230], [330, 105, 365, 215]] };
  const noise = rng(4);
  let x = 20;
  const cams = [{ x, y: 30, z: 1 }];
  const images = [shoot(place, x, 30, 1, noise, runners)];
  speeds.forEach((v, k) => {
    const copy = k % 6 === 5;
    if (!copy) x += v;
    cams.push({ x, y: 30, z: 1 });
    images.push(copy ? images[images.length - 1] : shoot(place, x, 30, 1, noise, runners));
  });
  const found = follow(images);
  found.forEach((m, k) => {
    assert.ok(m.ok, `image ${k + 1} : décor pas retrouvé`);
    const e = error(m, cams[k], cams[k + 1]);
    // (Les coureurs, immobiles à l'écran, tirent un peu l'estimation : 2 px au pire. Sans reprise : 100 px.)
    assert.ok(e < 3, `image ${k + 1} : écart de ${e.toFixed(1)} px (S = ${m.S.toPrecision(3)})`);
    assert.ok(Math.abs(m.S - 1) < 0.02, `image ${k + 1} : S = ${m.S.toPrecision(3)}`);
  });
});

test('images sans rapport (coupure) : pas de mouvement inventé, puis la nouvelle scène est suivie', () => {
  const noise = rng(5);
  const before = scenery(700, 330, 6);
  const after = scenery(700, 330, 7);
  const cut = [shoot(before, 10, 30, 1, noise), shoot(before, 40, 30, 1, noise), ...[100, 104, 108].map((x) => shoot(after, x, 30, 1, noise))];
  const [pan, jump, ...next] = follow(cut);
  assert.ok(pan.ok && Math.abs(pan.tx - 30) < 0.5);
  assert.deepEqual(jump, { s: 1, tx: pan.tx, ty: pan.ty, inliers: 0, ok: false, S: pan.S });
  for (const m of next) assert.ok(m.ok && Math.hypot(m.tx - 4, m.ty) < 0.5, `${m.ok} ${m.tx.toFixed(1)}`);
});

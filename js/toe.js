// Couloirs : la vraie pointe de la chaussure posée, lue dans l'image. Module pur (pas de DOM).
//
// Le point « pointe du pied » du squelette n'est pas le bout de la chaussure : il est 3 à 4 cm derrière, et surtout sa
// hauteur à l'image varie de quelques pixels d'un appui à l'autre. Vu en biais, un pixel de haut vaut 3 cm de long. Ici,
// les images d'un appui sont superposées (la caméra est connue, le pied ne bouge pas), la chaussure est séparée de la
// piste par sa couleur, et un avant de chaussure posé au sol est ajusté à son contour : son bout donne la place du pied.
//
// Un contour qui ne ressemble pas à une chaussure (ligne blanche, ombre, autre pied) est écarté : l'appui garde alors le
// point du squelette, avancé du décalage médian des appuis lus. D'une pointe à l'autre, tout reste donc comparable.

import { onGround, project, ray } from './camera.js';

const HALF = 0.0475; // demi-largeur de l'avant d'une chaussure (m)
const ROUND = 0.075; // longueur de son bout arrondi
const REACH = [0.25, 0.17]; // demi-taille de la fenêtre regardée autour de la pointe (m)
const MAX_PATCH = 128; // px : au-delà (4K, athlète proche), le morceau d'image est réduit

/** Avant de chaussure : points [en avant du bout, de côté, au-dessus du sol], en mètres. */
const SHOE = [];
for (const [z, s] of [[0.004, 0.93], [0.015, 1], [0.03, 0.97], [0.045, 0.75]]) {
  for (let a = -90; a <= 90; a += 6) {
    const c = Math.cos((a * Math.PI) / 180);
    SHOE.push([-ROUND + ROUND * c * (1 - (1 - s) / 2), HALF * s * Math.sin((a * Math.PI) / 180), z]);
  }
}
for (const y of [-HALF, HALF]) SHOE.push([-0.12, y, 0.01]);

const middle = (values) => {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};

/**
 * Morceaux d'image à garder pour lire les pointes plus tard : un par pied, en pixels de la vidéo.
 * @returns [{ x, y, w, h, k }] : coin, taille, et réduction à appliquer (k ≤ 1)
 */
export function toeWindows(pts, width, height) {
  const len = (a, b) => Math.hypot(pts[a * 3] - pts[b * 3], pts[a * 3 + 1] - pts[b * 3 + 1]);
  // Jambe la plus longue à l'image (hanche, genou, cheville : 0,85 m environ), ou buste : au moins l'un des deux est à plat.
  const meter = Math.max((len(23, 25) + len(25, 27)) / 0.85, (len(24, 26) + len(26, 28)) / 0.85, len(12, 24) / 0.5);
  if (!(meter > 40)) return []; // athlète trop petit : une chaussure ferait moins de 4 px de large
  const [rx, ry] = REACH.map((r) => Math.ceil(1.35 * r * meter));
  const out = [];
  for (const j of [31, 32]) {
    const x = Math.max(0, Math.round(pts[j * 3]) - rx);
    const y = Math.max(0, Math.round(pts[j * 3 + 1]) - ry);
    const w = Math.min(width - x, 2 * rx);
    const h = Math.min(height - y, 2 * ry);
    if (w > 8 && h > 8) out.push({ x, y, w, h, k: Math.min(1, MAX_PATCH / w) });
  }
  return out;
}

/** Couleur (3 valeurs, dans out) au point (x, y) de la vidéo ; false hors du morceau. */
function colour(patch, x, y, out) {
  const { data, cols, rows } = patch;
  const u = ((x - patch.x) * cols) / patch.w - 0.5;
  const v = ((y - patch.y) * rows) / patch.h - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  if (x0 < 0 || y0 < 0 || x0 >= cols - 1 || y0 >= rows - 1) return false;
  const a = u - x0;
  const b = v - y0;
  const i = 4 * (y0 * cols + x0);
  const j = i + 4 * cols;
  for (let c = 0; c < 3; c++) out[c] = (1 - b) * ((1 - a) * data[i + c] + a * data[i + 4 + c]) + b * ((1 - a) * data[j + c] + a * data[j + 4 + c]);
  return true;
}

/**
 * Pointe d'une chaussure posée.
 * @param images  [{ cam, patches }] : les images de l'appui, chacune avec sa caméra et ses morceaux
 * @param at      { X, Y } : place du pied d'après le squelette (m)
 * @param sense   +1 si l'athlète avance vers les X croissants, −1 sinon
 * @returns { X, Y, gap } : bout de la chaussure (m), écart au contour (px) ; ou null
 */
export function readToe(images, at, sense) {
  if (!images.length) return null;
  const { cam } = images[images.length >> 1];
  const p0 = project(cam, at.X, at.Y, 0.03);
  if (!p0) return null;
  const side = project(cam, at.X, at.Y, 0.13);
  const meter = 10 * Math.hypot(side[0] - p0[0], side[1] - p0[1]);
  if (!(meter > 40)) return null;
  // Fenêtre lue au tiers de pixel (moins finement si la chaussure est grande à l'image).
  const step = Math.max(1 / 3, (2 * REACH[0] * meter) / 270);
  const w = Math.round((2 * REACH[0] * meter) / step);
  const h = Math.round((2 * REACH[1] * meter) / step);
  const [x0, y0] = [p0[0] - (w * step) / 2, p0[1] - (h * step) / 2];
  const sum = new Float32Array(3 * w * h);
  const count = new Uint8Array(w * h);
  const px = [0, 0, 0];
  for (const { cam: c, patches } of images) {
    const q = project(c, at.X, at.Y, 0.03);
    // Des deux morceaux (un par pied), celui où la pointe est la plus centrée.
    const off = (p) => Math.hypot(p.x + p.w / 2 - q[0], p.y + p.h / 2 - q[1]);
    const patch = q && patches.length ? patches.reduce((a, b) => (off(b) < off(a) ? b : a)) : null;
    if (!patch) continue;
    for (let v = 0; v < h; v++) {
      for (let u = 0; u < w; u++) {
        const d = ray(cam, x0 + (u + 0.5) * step, y0 + (v + 0.5) * step);
        const s = project(c, c.C[0] + d[0], c.C[1] + d[1], c.C[2] + d[2]); // la caméra pivote sans se déplacer
        if (!s || !colour(patch, s[0], s[1], px)) continue;
        const i = v * w + u;
        count[i]++;
        for (let k = 0; k < 3; k++) sum[3 * i + k] += px[k];
      }
    }
  }
  for (let i = 0; i < count.length; i++) if (count[i]) for (let k = 0; k < 3; k++) sum[3 * i + k] /= count[i];

  // Couleur de la chaussure : autour du point du squelette. De la piste : au sol, devant la pointe.
  const sample = (X, Y, Z, list) => {
    const p = project(cam, X, Y, Z);
    if (!p) return;
    const [u, v] = [Math.floor((p[0] - x0) / step), Math.floor((p[1] - y0) / step)];
    if (u >= 0 && v >= 0 && u < w && v < h && count[v * w + u]) list.push(v * w + u);
  };
  const [onShoe, onTrack] = [[], []];
  for (let a = -5; a <= 0; a++) for (let z = 2; z <= 5; z++) sample(at.X + (sense * a) / 100, at.Y, z / 100, onShoe);
  for (let a = 10; a <= 22; a++) for (let y = -12; y <= 12; y += 2) sample(at.X + (sense * a) / 100, at.Y + y / 100, 0, onTrack);
  if (onShoe.length < 8 || onTrack.length < 40) return null;
  const typical = (list) => [0, 1, 2].map((k) => middle(list.map((i) => sum[3 * i + k])));
  const track = typical(onTrack);
  const axis = typical(onShoe).map((v, k) => v - track[k]);
  const size2 = axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2;
  if (size2 < 40 ** 2) return null; // chaussure de la couleur de la piste
  const isShoe = (i) => {
    if (!count[i]) return false;
    const d = [sum[3 * i] - track[0], sum[3 * i + 1] - track[1], sum[3 * i + 2] - track[2]];
    const s = (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) / size2;
    const rest = (d[0] - s * axis[0]) ** 2 + (d[1] - s * axis[1]) ** 2 + (d[2] - s * axis[2]) ** 2;
    return s > 0.5 && rest < 0.12 * size2 * Math.max(1, s * s);
  };

  // La chaussure : d'un seul tenant depuis le point du squelette.
  const seen = new Uint8Array(w * h);
  const stack = [];
  const visit = (u, v) => {
    const i = v * w + u;
    if (u < 0 || v < 0 || u >= w || v >= h || seen[i] || !isShoe(i)) return;
    seen[i] = 1;
    stack.push(i);
  };
  const r = Math.round(0.02 * meter / step);
  for (let v = -r; v <= r / 3; v++) for (let u = -r; u <= r; u++) visit((w >> 1) + u, (h >> 1) + v);
  const shoe = [];
  while (stack.length) {
    const i = stack.pop();
    const u = i % w;
    const v = (i - u) / w;
    const p = [x0 + (u + 0.5) * step, y0 + (v + 0.5) * step];
    const g = onGround(cam, p[0], p[1], 0.02);
    if (g && Math.abs(g[0] - at.X) < 0.2 && Math.abs(g[1] - at.Y) < 0.3) shoe.push(p);
    visit(u + 1, v);
    visit(u - 1, v);
    visit(u, v + 1);
    visit(u, v - 1);
  }
  if (shoe.length * step * step < (0.05 * meter) ** 2) return null;

  // Contour comparé dans 10 directions, de l'avant du pied jusqu'à son bord côté caméra : les seules où l'on voit la
  // semelle toucher le sol.
  const [a0, a1] = [project(cam, at.X, at.Y), project(cam, at.X + 0.1 * sense, at.Y)];
  if (!a0 || !a1) return null;
  const front = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]);
  const turn = Math.cos(front) < 0 ? -1 : 1; // le bas de l'image est à droite ou à gauche de l'avant
  const dirs = Array.from({ length: 10 }, (_, k) => {
    const a = front + (turn * k * Math.PI) / 18;
    return [Math.cos(a), Math.sin(a)];
  });
  const extent = (points, [c, s]) => points.reduce((m, p) => Math.max(m, p[0] * c + p[1] * s), -Infinity);
  const real = dirs.map((d) => extent(shoe, d) + step / 2);
  const gaps = (X, Y) => {
    const model = SHOE.map((q) => project(cam, X + sense * q[0], Y + q[1], q[2]));
    return dirs.map((d, k) => extent(model, d) - real[k]);
  };
  let X = at.X + 0.035 * sense;
  let Y = at.Y;
  const e = 0.002;
  for (let it = 0; it < 12; it++) {
    const g = gaps(X, Y);
    const gx = gaps(X + e, Y).map((v, k) => (v - g[k]) / e);
    const gy = gaps(X, Y + e).map((v, k) => (v - g[k]) / e);
    const dot = (p, q) => p.reduce((s, v, k) => s + v * q[k], 0);
    const [xx, xy, yy, xg, yg] = [dot(gx, gx), dot(gx, gy), dot(gy, gy), dot(gx, g), dot(gy, g)];
    const det = xx * yy - xy * xy;
    if (!(det > 1e-6 * xx * yy)) return null;
    X -= (yy * xg - xy * yg) / det;
    Y -= (xx * yg - xy * xg) / det;
    if (!(Math.abs(X - at.X) < 0.4 && Math.abs(Y - at.Y) < 0.4)) return null;
  }
  const gap = Math.sqrt(gaps(X, Y).reduce((s, v) => s + v * v, 0) / dirs.length);
  return gap < Math.max(0.6, 0.004 * meter) ? { X, Y, gap } : null;
}

/**
 * Met chaque appui à la pointe de la chaussure (X, Y modifiés sur place, tip : vrai si elle a été lue dans l'image).
 * Trop peu de pointes lues, ou des pointes en désaccord avec le squelette : rien ne change.
 * @param contacts   appuis dans l'ordre, avec X et Y (m) d'après le squelette, s et e : première et dernière image
 * @param imagesOf   appui → [{ cam, patches }], dans l'ordre
 * @param known      pointes déjà lues (Map gardée d'un calcul à l'autre) : les résultats sont recalculés à chaque réglage
 * @returns nombre de pointes lues (0 : rien n'a changé)
 */
export function placeToes(contacts, imagesOf, known = new Map()) {
  const placed = contacts.filter((c) => Number.isFinite(c.X) && Number.isFinite(c.Y));
  if (placed.length < 4) return 0;
  const sense = Math.sign(placed[placed.length - 1].X - placed[0].X) || 1;
  const read = placed.map((c) => {
    // Pied à plat, immobile : ni l'arrivée au sol, ni la fin de l'appui (le talon se lève et le pied roule).
    const key = [c.s, c.e, c.X, c.Y, sense].join();
    if (!known.has(key)) {
      const all = imagesOf(c);
      const n = all.length - 1;
      known.set(key, readToe(all.slice(Math.round(0.2 * n), Math.round(0.7 * n) + 1), c, sense));
    }
    const tip = known.get(key);
    return tip && Math.abs(tip.X - c.X) < 0.15 && Math.abs(tip.Y - c.Y) < 0.12 ? tip : null;
  });
  const lead = read.map((t, k) => (t ? sense * (t.X - placed[k].X) : NaN)); // avance sur le point du squelette
  const typical = middle(lead);
  const spread = middle(lead.map((v) => Math.abs(v - typical)));
  const good = lead.map((v) => Math.abs(v - typical) < 0.08);
  const n = good.filter(Boolean).length;
  if (n < 4 || n < 0.4 * placed.length || spread > 0.03 || typical < -0.01 || typical > 0.09) return 0;
  const aside = middle(read.map((t, k) => (good[k] ? t.Y - placed[k].Y : NaN)));
  placed.forEach((c, k) => {
    c.X = good[k] ? read[k].X : c.X + sense * typical;
    c.Y = good[k] ? read[k].Y : c.Y + aside;
    c.tip = good[k];
  });
  return n;
}

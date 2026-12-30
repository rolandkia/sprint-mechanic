// Calage de la caméra sur les lignes des couloirs. Module pur (pas de DOM) : il reçoit des images en niveaux de gris.
//
// L'athlète court en ligne droite, filmé de côté par une caméra qui pivote pour le suivre, sans se déplacer ni
// zoomer. Les lignes blanches de la piste sont parallèles et écartées de 1,22 m : cela suffit pour retrouver où est
// la caméra, sa focale et où elle regarde à chaque image, donc pour lire des mètres sur la vidéo.
//
//  1. Pendant l'analyse, LaneWatch regarde passer les images : déplacement d'une centaine de blocs du décor depuis
//     l'image précédente et, tous les 150 px de panoramique (« images clés »), lignes blanches de la piste.
//  2. solveLanes cherche ensuite la caméra :
//     - la focale se lit dans la courbure du déplacement du décor (quand la caméra pivote, les bords de l'image se
//       déplacent plus vite que le centre), puis s'affine sur le décor commun aux images clés ;
//     - la direction de la course est celle à laquelle le plus de lignes blanches sont parallèles ;
//     - distance et hauteur : un peigne de lignes écartées d'un couloir, autour de la distance que donne la taille de
//       l'athlète. Plusieurs peignes peuvent convenir (une ligne cachée, une ligne qui n'en est pas une) ;
//     - chacun est ajusté sur les points des lignes et sur le décor commun ; le bon est celui qui explique le plus de
//       lignes, au plus près, avec un athlète de taille normale ;
//     - chaque image clé doit alors être expliquée, par ses lignes ou par le décor partagé avec sa voisine.
//     Rien d'assez sûr : pas de réponse plutôt qu'une fausse.
//  3. laneCameras donne la caméra de chaque image.
//
// Toutes les images sont ramenées à 1 920 px de grand côté : les seuils en pixels s'y rapportent. Dans ce fichier, les
// coordonnées sont prises depuis le centre de l'image.

import { cornerScore, half, zsad } from './motion.js';
import { between, onGround, onRunPlane, orthonormal, project, ray, rotation, rotationVector, transpose } from './camera.js';
import { mul3 } from './geometry.js';

export const LANE_WIDTH = 1.22;
const LONG = 1920;
const KEY_STEP = 150; // panoramique entre deux images clés (px)
const F_GUESS = 2200; // focale supposée au début de l'observation, entre un téléphone sans zoom (1 500) et au zoom ×2 (3 000)
const F_RANGE = [900, 11000];

const finite = Number.isFinite;
const median = (a) => {
  const s = Float64Array.from(a).sort();
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / n, a[1] / n, a[2] / n];
};
/** a·x + b·y */
const mix = (a, x, b, y) => [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
const inside = (x, y, b, m = 0) => x >= b[0] - m && x <= b[2] + m && y >= b[1] - m && y <= b[3] + m;

/** Équations normales d'un ajustement par moindres carrés, où chaque mesure ne touche que quelques inconnues. */
class Normal {
  constructor(n) {
    this.n = n;
    this.A = new Float64Array(n * n);
    this.b = new Float64Array(n);
  }
  /** Mesure d'écart r et de poids w ; J : dérivées de r par rapport aux inconnues idx. */
  add(idx, J, r, w) {
    for (let p = 0; p < idx.length; p++) {
      const row = idx[p] * this.n;
      this.b[idx[p]] -= w * J[p] * r;
      for (let q = 0; q < idx.length; q++) this.A[row + idx[q]] += w * J[p] * J[q];
    }
  }
  /** Correction des inconnues (Cholesky), ou null si le système est singulier. */
  solve() {
    const { n, A } = this;
    const L = Float64Array.from(A);
    const x = Float64Array.from(this.b);
    for (let j = 0; j < n; j++) {
      let d = L[j * n + j] * (1 + 1e-9);
      for (let k = 0; k < j; k++) d -= L[j * n + k] ** 2;
      if (!(d > 1e-12)) return null;
      d = Math.sqrt(d);
      L[j * n + j] = d;
      for (let i = j + 1; i < n; i++) {
        let s = L[i * n + j];
        for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
        L[i * n + j] = s / d;
      }
    }
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < i; k++) x[i] -= L[i * n + k] * x[k];
      x[i] /= L[i * n + i];
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let k = i + 1; k < n; k++) x[i] -= L[k * n + i] * x[k];
      x[i] /= L[i * n + i];
    }
    return x;
  }
}

// ---------- Observation : déplacement du décor ----------

/**
 * Déplacement attendu en (x, y) quand la caméra pivote et zoome un peu ; m = [horizontal, vertical, roulis, zoom].
 * q = 1/f² : plus la focale est courte, plus les bords de l'image se déplacent vite.
 */
const flow = (m, x, y, q) => [
  m[0] * (1 + q * x * x) + m[1] * q * x * y - m[2] * y + m[3] * x,
  m[1] * (1 + q * y * y) + m[0] * q * x * y + m[2] * x + m[3] * y,
];

/** Mouvement d'ensemble qui explique les déplacements des blocs (robuste : un coureur ou un drapeau ne compte pas). */
function fitFlow(pairs, q, tol = 0.35) {
  let m = [median(pairs.map((p) => p.dx)), median(pairs.map((p) => p.dy)), 0, 0];
  let e = [];
  for (let it = 0; it < 12; it++) {
    e = pairs.map((p) => {
      const f = flow(m, p.x, p.y, q);
      return Math.hypot(f[0] - p.dx, f[1] - p.dy);
    });
    const c = Math.max(tol, it < 4 ? 1.5 * median(e) : tol);
    const eq = new Normal(4);
    pairs.forEach((p, k) => {
      const w = 1 / (1 + (e[k] / c) ** 2) ** 2;
      // (Modèle linéaire : la solution se lit directement, sans partir de m.)
      eq.add([0, 1, 2, 3], [1 + q * p.x * p.x, q * p.x * p.y, -p.y, p.x], -p.dx, w);
      eq.add([0, 1, 2, 3], [q * p.x * p.y, 1 + q * p.y * p.y, p.x, p.y], -p.dy, w);
    });
    const s = eq.solve();
    if (!s) break;
    m = [...s];
  }
  return { m, e, inliers: e.filter((v) => v < 2 * tol).length };
}

/** Courbure q lue dans les blocs qui suivent le mouvement m, et son poids (d'autant plus grand que la caméra tourne vite). */
function flowCurve({ m, e }, pairs, q, tol = 0.7) {
  const eq = new Normal(5);
  const idx = [0, 1, 2, 3, 4];
  pairs.forEach((p, k) => {
    if (e[k] > tol) return;
    eq.add(idx, [1, 0, -p.y, p.x, m[0] * p.x * p.x + m[1] * p.x * p.y], -p.dx, 1);
    eq.add(idx, [0, 1, p.x, p.y, m[0] * p.x * p.y + m[1] * p.y * p.y], -p.dy, 1);
  });
  const best = eq.solve();
  eq.b.fill(0);
  eq.b[4] = 1;
  const spread = eq.solve();
  return best && spread && spread[4] > 0 ? { q: best[4], weight: 1 / spread[4] } : { q, weight: 0 };
}

const vertex = (a, z, c) => (finite(a) && finite(c) && a + c - 2 * z > 1e-6 ? (0.5 * (a - c)) / (a + c - 2 * z) : 0);

/** Écart quadratique centré entre deux blocs (insensible à la luminosité). */
function zssd(gc, gp, w, h, cx, cy, px, py, r) {
  if (px - r < 0 || py - r < 0 || px + r >= w || py + r >= h) return Infinity;
  const n = (2 * r + 1) ** 2;
  let s = 0;
  let s2 = 0;
  for (let y = -r; y <= r; y++) {
    let i = (cy + y) * w + cx - r;
    let j = (py + y) * w + px - r;
    for (let x = -r; x <= r; x++) {
      const d = gp[j++] - gc[i++];
      s += d;
      s2 += d * d;
    }
  }
  return s2 / n - (s / n) ** 2;
}

/** Meilleure position, à une fraction de pixel, du bloc (cx, cy) de gc autour de (px, py) dans gp. */
function locate(gc, gp, w, h, cx, cy, px, py, reach, r) {
  const n = 2 * reach + 1;
  const s = new Float64Array(n * n);
  let bi = 0;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const i = (dy + reach) * n + dx + reach;
      s[i] = zssd(gc, gp, w, h, cx, cy, px + dx, py + dy, r);
      if (s[i] < s[bi]) bi = i;
    }
  }
  const bx = bi % n;
  const by = (bi / n) | 0;
  if (!finite(s[bi]) || bx === 0 || by === 0 || bx === n - 1 || by === n - 1) return null;
  return {
    x: px + bx - reach + vertex(s[bi - 1], s[bi], s[bi + 1]),
    y: py + by - reach + vertex(s[bi - n], s[bi], s[bi + n]),
    score: s[bi],
  };
}

/**
 * Déplacement du décor de l'image courante vers la précédente. Un motif répété (grillage, sièges) trompe un bloc pris
 * seul : ici tous les blocs votent ensemble pour un déplacement, et chacun n'est cherché finement qu'autour.
 * @param P, C  images précédente et courante : [demi-format, quart, huitième]
 * @param q     1/f² supposé, en pixels du format de travail
 * @returns { m, pairs, curve } ou null ; pairs = [x, y, x', y', …] au format de travail, depuis le coin de l'image
 */
function decorMoves(P, C, { skip, guess, reach, q: curve }) {
  const [, C4, C8] = C;
  const [, P4, P8] = P;
  const { w, h } = C4;
  const q = 16 * curve;
  const r = 6;
  const step = Math.max(12, Math.round(Math.min(w, h) / 20));
  const cand = [];
  for (let y = r + 4; y < h - r - 4; y += step) {
    for (let x = r + 4; x < w - r - 4; x += step) {
      if (skip && inside(4 * x, 4 * y, skip, 4 * r)) continue;
      cand.push({ x, y, s: cornerScore(C4.g, w, x, y, r) });
    }
  }
  const least = Math.max(50, 0.5 * median(cand.map((c) => c.s)));
  const blocks = cand.filter((c) => c.s > least).sort((a, b) => b.s - a.s).slice(0, 90);
  if (blocks.length < 8) return null;

  // 1. Vote de tous les blocs, au huitième.
  const n = 2 * reach + 1;
  const sum = new Float64Array(n * n);
  const count = new Uint16Array(n * n);
  const gx = Math.round(guess[0] / 8);
  const gy = Math.round(guess[1] / 8);
  const scores = new Float64Array(n * n);
  for (const b of blocks) {
    const cx = b.x >> 1;
    const cy = b.y >> 1;
    if (cx < 4 || cy < 4 || cx >= C8.w - 4 || cy >= C8.h - 4) continue;
    for (let i = 0; i < scores.length; i++) {
      scores[i] = zsad(C8.g, P8.g, C8.w, C8.h, cx, cy, cx + gx + (i % n) - reach, cy + gy + ((i / n) | 0) - reach, 4);
    }
    const usual = median(scores.filter(finite)) || 1;
    for (let i = 0; i < scores.length; i++) {
      if (!finite(scores[i])) continue;
      sum[i] += Math.min(1, scores[i] / usual);
      count[i]++;
    }
  }
  let bi = -1;
  for (let i = 0; i < sum.length; i++) {
    if (count[i] >= 0.4 * blocks.length && (bi < 0 || sum[i] / count[i] < sum[bi] / count[bi])) bi = i;
  }
  if (bi < 0) return null;
  let m = [2 * (gx + (bi % n) - reach), 2 * (gy + ((bi / n) | 0) - reach), 0, 0];

  // 2. Chaque bloc autour du déplacement prévu, au quart puis au demi-format.
  const cx = w / 2;
  const cy = h / 2;
  let fit = null;
  let pairs = [];
  for (const near of [4, 2]) {
    pairs = [];
    for (const b of blocks) {
      const d = flow(m, b.x - cx, b.y - cy, q);
      const at = locate(C4.g, P4.g, w, h, b.x, b.y, b.x + Math.round(d[0]), b.y + Math.round(d[1]), near, r);
      if (at) pairs.push({ x: b.x - cx, y: b.y - cy, dx: at.x - b.x, dy: at.y - b.y });
    }
    if (pairs.length < 8) return null;
    fit = fitFlow(pairs, q);
    m = fit.m;
  }
  if (fit.inliers < Math.max(8, 0.35 * pairs.length)) return null;
  const out = [];
  const { w: w2, h: h2 } = C[0];
  for (const p of pairs) {
    const x = Math.round(2 * (p.x + cx));
    const y = Math.round(2 * (p.y + cy));
    if (x < 12 || y < 12 || x > w2 - 13 || y > h2 - 13) continue;
    const d = flow(m, p.x, p.y, q);
    const at = locate(C[0].g, P[0].g, w2, h2, x, y, x + Math.round(2 * d[0]), y + Math.round(2 * d[1]), 3, 8);
    if (at) out.push(2 * x, 2 * y, 2 * at.x, 2 * at.y);
  }
  const seen = flowCurve(fit, pairs, q);
  return {
    m: [4 * m[0], 4 * m[1], m[2], m[3]],
    zoom: m[3] - panStretch(m, pairs, q),
    pairs: Float32Array.from(out),
    curve: { q: seen.q / 16, weight: seen.weight },
  };
}

/**
 * Agrandissement apparent dû à la rotation seule (terme du second ordre, absent de `flow`) : négligeable quand la caméra
 * suit un coureur de loin, il dépasse 0,5 % par image quand elle pivote vite, et passerait pour un zoom.
 */
function panStretch(m, pairs, q) {
  const pan = Math.hypot(m[0], m[1]);
  if (pan < 1e-6) return 0;
  let sum = 0;
  let all = 0;
  for (const { x, y } of pairs) {
    const along = ((x * m[0] + y * m[1]) / pan) ** 2;
    const r2 = x * x + y * y;
    sum += along + (r2 - along) / 2 + q * along * r2;
    all += r2;
  }
  return all ? (q * pan * pan * sum) / all : 0;
}

// ---------- Observation : lignes blanches ----------

/**
 * Lignes blanches d'une image : crêtes claires et fines relevées colonne par colonne, puis reliées de proche en proche.
 * (De côté, les couloirs traversent l'image dans sa largeur.) Rend des morceaux droits de 200 px au plus, la
 * distorsion de l'objectif courbant les lignes longues : { x0, y0, x1, y1 }.
 */
export function whiteLines(g, w, h, skip = null) {
  const cols = [];
  for (let x = 6; x < w - 6; x += 6) {
    const found = [];
    for (let y = 10; y < h - 10; y++) {
      if (skip && inside(x, y, skip)) continue;
      const i = y * w + x;
      const v = g[i];
      if (v < g[i - w] || v <= g[i + w]) continue;
      let contrast = 0;
      for (const k of [3, 5, 8]) contrast = Math.max(contrast, v - Math.max(g[i - k * w], g[i + k * w]));
      if (contrast < 16) continue;
      found.push({ y: y + vertex(-g[i - w], -v, -g[i + w]), used: false });
    }
    cols.push({ x, found });
  }
  const lines = [];
  for (let c = 0; c < cols.length; c++) {
    for (const first of cols[c].found) {
      if (first.used) continue;
      const pts = [{ x: cols[c].x, y: first.y, p: first }];
      let slope = null;
      for (let k = c + 1, missed = 0; k < cols.length && missed < 4; k++) {
        const last = pts[pts.length - 1];
        const n = cols[k].x - last.x;
        let best = null;
        for (const p of cols[k].found) {
          if (p.used) continue;
          const off = slope === null ? Math.abs(p.y - last.y) / n : Math.abs(p.y - last.y - slope * n);
          if (off > (slope === null ? 1.2 : 1.3 + 0.1 * n)) continue;
          if (!best || off < best.off) best = { p, off };
        }
        if (!best) {
          missed++;
          continue;
        }
        missed = 0;
        pts.push({ x: cols[k].x, y: best.p.y, p: best.p });
        if (pts.length >= 4) {
          const a = pts[pts.length - Math.min(pts.length, 10)];
          slope = (best.p.y - a.y) / (cols[k].x - a.x);
        }
      }
      if (pts[pts.length - 1].x - pts[0].x < 90) continue;
      for (const q of pts) q.p.used = true;
      for (let a = 0; a < pts.length; ) {
        let b = a;
        while (b + 1 < pts.length && pts[b + 1].x - pts[a].x <= 200) b++;
        const piece = pts.slice(a, b + 1);
        a = b + 1;
        const line = straight(piece);
        if (line) lines.push(line);
      }
    }
  }
  return lines;
}

/** Droite des moindres carrés d'un morceau de ligne, ou null s'il est trop court ou pas droit. */
function straight(pts) {
  const n = pts.length;
  const x0 = pts[0].x;
  const x1 = pts[n - 1].x;
  if (x1 - x0 < 60) return null;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const s = sxy / sxx;
  const rms = Math.sqrt(pts.reduce((t, p) => t + (p.y - my - s * (p.x - mx)) ** 2, 0) / n);
  return rms > 1 ? null : { x0, y0: my + s * (x0 - mx), x1, y1: my + s * (x1 - mx) };
}

/** Milieu exact d'une ligne blanche le long de la normale (nx, ny), à `reach` px au plus de (x, y) ; null si elle n'y est pas. */
function ridge(g, w, h, x, y, nx, ny, reach) {
  const n = 2 * reach; // un point tous les demi-pixels
  const a = new Float32Array(2 * n + 1);
  for (let i = -n; i <= n; i++) {
    let s = 0;
    for (const q of [-1.5, 0, 1.5]) s += bilinear(g, w, h, x + (nx * i) / 2 - ny * q, y + (ny * i) / 2 + nx * q);
    a[i + n] = s / 3;
    if (!finite(a[i + n])) return null;
  }
  const base = Float32Array.from(a).sort()[Math.floor(a.length * 0.3)];
  let bi = -1;
  let best = 0;
  for (let i = 1; i < a.length - 1; i++) {
    if (a[i] < a[i - 1] || a[i] <= a[i + 1] || a[i] - base < 28) continue;
    const v = a[i] - base - 0.6 * Math.abs(i - n); // à force égale, la plus proche
    if (bi < 0 || v > best) {
      best = v;
      bi = i;
    }
  }
  if (bi < 0) return null;
  const half = base + 0.5 * (a[bi] - base);
  let l = bi;
  let r = bi;
  while (l > 0 && a[l] > half) l--;
  while (r < a.length - 1 && a[r] > half) r++;
  if (a[l] > half || a[r] > half) return null;
  const xl = l + (half - a[l]) / (a[l + 1] - a[l]);
  const xr = r - (half - a[r]) / (a[r - 1] - a[r]);
  const d = ((xl + xr) / 2 - n) / 2;
  return { x: x + nx * d, y: y + ny * d, width: (xr - xl) / 2 };
}

function bilinear(g, w, h, x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return NaN;
  const a = x - x0;
  const b = y - y0;
  const i = y0 * w + x0;
  return (1 - b) * ((1 - a) * g[i] + a * g[i + 1]) + b * ((1 - a) * g[i + w] + a * g[i + w + 1]);
}

/** Observateur du décor et des lignes, image après image. */
export class LaneWatch {
  /**
   * @param width, height  taille de la vidéo
   * @param fps            images par seconde de la course (ralenti compris) : au-delà de 60, une partie suffit
   */
  constructor(width, height, fps = 60) {
    this.scale = LONG / Math.max(width, height); // vidéo → format de travail
    this.w = 8 * Math.round((width * this.scale) / 8);
    this.h = 8 * Math.round((height * this.scale) / 8);
    this.every = Math.max(1, Math.round(fps / 60));
    this.frames = []; // images observées, dans l'ordre
    this.moves = new Map(); // image → déplacements du décor vers l'image observée juste avant : [x, y, x', y', …] depuis le centre
    this.keys = []; // images clés : { i, gray, lines: [{ x0, y0, x1, y1, len, pts }] }
    this.zoom = { now: 0, min: 0, max: 0, trail: [] }; // logarithme du grossissement, cumulé ; sa valeur à chaque image
    this.curve = { q: 1 / F_GUESS ** 2, weight: 3e9 };
    this.prev = null;
    this.guess = [0, 0];
    this.lost = true;
    this.since = Infinity;
  }

  /** L'image i compte-t-elle ? (À haute cadence, une partie suffit.) */
  wants(i) {
    return !this.frames.length || i - this.frames[this.frames.length - 1] >= this.every;
  }

  /**
   * Une image de plus (elles se suivent).
   * @param i     numéro de l'image
   * @param grab  () → luminance au demi-format de travail (w/2 × h/2)
   * @param fine  () → canal vert au format de travail (w × h), demandé pour les images clés seulement
   * @param box   cadre de l'athlète [x0, y0, x1, y1] en pixels de la vidéo, ou null
   */
  add(i, grab, fine, box = null) {
    if (!this.wants(i)) return;
    const { w, h, scale } = this;
    const gray = grab();
    const b = box && box.map((v) => v * scale);
    const skip = b && [b[0] - 0.2 * (b[2] - b[0]) - 25, b[1] - 0.1 * (b[3] - b[1]) - 25, b[2] + 0.2 * (b[2] - b[0]) + 25, b[3] + 0.1 * (b[3] - b[1]) + 25];
    const g2 = { g: gray, w: w / 2, h: h / 2 };
    const g4 = half(g2.g, g2.w, g2.h);
    const g8 = half(g4.g, g4.w, g4.h);
    const cur = [g2, g4, g8];
    if (this.prev) {
      // Le panoramique change peu d'une image à l'autre : on cherche près du précédent, plus loin si on l'a perdu.
      const opt = { skip, guess: this.guess, q: this.curve.q };
      const near = this.lost ? null : decorMoves(this.prev, cur, { ...opt, reach: 6 });
      const move = near || decorMoves(this.prev, cur, { ...opt, reach: 16 });
      this.lost = !move;
      if (move) {
        this.guess = [move.m[0], move.m[1]];
        const z = this.zoom;
        z.now += move.zoom;
        z.min = Math.min(z.min, z.now);
        z.max = Math.max(z.max, z.now);
        this.learn(move.curve);
        const p = move.pairs;
        for (let k = 0; k < p.length; k += 2) {
          p[k] -= w / 2;
          p[k + 1] -= h / 2;
        }
        this.moves.set(i, p);
      }
      this.since += Math.hypot(this.guess[0], this.guess[1]);
    }
    this.prev = cur;
    this.frames.push(i);
    this.zoom.trail.push(this.zoom.now);
    if (this.since < KEY_STEP) return;
    this.since = 0;
    const lines = whiteLines(gray, w / 2, h / 2, b && [b[0] / 2 - 8, b[1] / 2 - 8, b[2] / 2 + 8, b[3] / 2 + 8]);
    this.keys.push({ i, gray: Uint8Array.from(gray), skip, lines: this.refine(lines, fine()) });
  }

  /** Focale mieux connue à chaque image où la caméra tourne : les blocs des bords sont cherchés au bon endroit. */
  learn({ q, weight }) {
    const c = this.curve;
    const total = c.weight + weight;
    c.q = Math.min(1 / F_RANGE[0] ** 2, Math.max(1 / F_RANGE[1] ** 2, (c.q * c.weight + q * weight) / total));
    c.weight = total;
  }

  /** Points des lignes au format de travail, à une fraction de pixel. */
  refine(lines, green) {
    const { w, h } = this;
    return lines.map((l) => {
      const [x0, y0, x1, y1] = [2 * l.x0, 2 * l.y0, 2 * l.x1, 2 * l.y1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const nx = -(y1 - y0) / len;
      const ny = (x1 - x0) / len;
      const n = Math.max(3, Math.round(len / 16));
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const r = ridge(green, w, h, x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, nx, ny, 5);
        if (r && r.width < 16) pts.push(r.x - w / 2, r.y - h / 2);
      }
      return { x0: x0 - w / 2, y0: y0 - h / 2, x1: x1 - w / 2, y1: y1 - h / 2, len, pts: Float32Array.from(pts) };
    });
  }

  /**
   * Ligne blanche touchée : la plus proche du point (x, y), à `reach` px au plus. La recherche est locale, pour ne pas
   * dépendre des croisements avec d'autres marques (ligne de départ, couloirs du virage), et suit les pointillés.
   * @param gray, green  l'image touchée, aux mêmes formats que pour add()
   * @returns { x0, y0, x1, y1 } en pixels de la vidéo, ou null
   */
  lineAt(gray, green, x, y, reach) {
    const { w, h, scale } = this;
    const [w2, h2] = [w / 2, h / 2];
    const [cx, cy] = [(x * scale) / 2, (y * scale) / 2];
    const far = Math.max(6, (reach * scale) / 2);
    const pixel = (px, py) => (px < 0 || py < 0 || px >= w2 || py >= h2 ? 255 : gray[Math.round(py - 0.5) * w2 + Math.round(px - 0.5)] ?? 255);
    /** Clair au point donné, sombre des deux côtés : contraste, ou 0. */
    const white = (px, py, nx, ny) => {
      const v = pixel(px, py);
      let c = 0;
      for (const k of [3, 5, 8]) c = Math.max(c, v - Math.max(pixel(px + k * nx, py + k * ny), pixel(px - k * nx, py - k * ny)));
      return c < 14 ? 0 : Math.min(c, 60);
    };
    // 1. Au demi-format : longueur blanche de part et d'autre, pour chaque direction et chaque décalage.
    const seen = [];
    for (let a = -80; a <= 80; a += 2) {
      const [ux, uy] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
      for (let off = -far; off <= far; off++) {
        const [px, py] = [cx - uy * off, cy + ux * off];
        let hits = 0;
        let sum = 0;
        for (const dir of [1, -1]) {
          for (let t = dir > 0 ? 0 : 2, missed = 0; t <= 100 && missed < 4; t += 2) {
            const c = white(px + dir * t * ux, py + dir * t * uy, -uy, ux);
            if (c) {
              hits++;
              sum += c;
              missed = 0;
            } else missed++;
          }
        }
        if (hits >= 7) seen.push({ ux, uy, off, sum, near: Math.min(1, hits / 10) - Math.abs(off) / far });
      }
    }
    if (!seen.length) return null;
    const closest = seen.reduce((p, q) => (q.near > p.near ? q : p));
    const { ux, uy, off } = seen.filter((q) => Math.abs(q.off - closest.off) <= 4).reduce((p, q) => (q.sum > p.sum ? q : p));

    // 2. Au format entier, en s'éloignant peu à peu : la droite s'affine à mesure qu'elle s'allonge.
    let line = { x: 2 * (cx - uy * off), y: 2 * (cy + ux * off), ux, uy };
    let ends = null;
    for (const [length, tol] of [[60, 5], [150, 3], [400, 2.5]]) {
      const pts = [];
      for (let t = -length; t <= length; t += 6) {
        const r = ridge(green, w, h, line.x + t * line.ux, line.y + t * line.uy, -line.uy, line.ux, 5);
        if (r && r.width < 20) pts.push({ t, e: (r.x - line.x) * -line.uy + (r.y - line.y) * line.ux });
      }
      let [c0, c1] = [0, 0]; // écart e = c0 + c1·t
      let used = [];
      for (let round = 0; round < 4; round++) {
        used = pts.filter((q) => Math.abs(q.e - c0 - c1 * q.t) < tol / (round + 1) + 0.7);
        if (used.length < 5) return null;
        const mt = used.reduce((v, q) => v + q.t, 0) / used.length;
        const me = used.reduce((v, q) => v + q.e, 0) / used.length;
        c1 = used.reduce((v, q) => v + (q.t - mt) * (q.e - me), 0) / Math.max(1, used.reduce((v, q) => v + (q.t - mt) ** 2, 0));
        c0 = me - c1 * mt;
      }
      const n = Math.hypot(1, c1);
      line = {
        x: line.x - line.uy * c0,
        y: line.y + line.ux * c0,
        ux: (line.ux - line.uy * c1) / n,
        uy: (line.uy + line.ux * c1) / n,
      };
      ends = [used[0].t, used[used.length - 1].t];
    }
    if (ends[1] - ends[0] < 40) return null;
    const at = (t) => [(line.x + t * line.ux) / scale, (line.y + t * line.uy) / scale];
    const [[x0, y0], [x1, y1]] = ends.map(at);
    return { x0, y0, x1, y1 };
  }
}

// ---------- Recherche de la caméra ----------

/** Rayon (repère de la caméra) du point (x, y) pour une focale et une distorsion. */
const eye = (f, k1) => ({ f, k1, cx: 0, cy: 0, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
const turn = (R, v) => [
  R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
  R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
  R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
];
const see = (f, k1, v) => {
  const a = v[0] / v[2];
  const b = v[1] / v[2];
  const k = f * (1 + k1 * (a * a + b * b));
  return [a * k, b * k];
};

const THREE = [0, 1, 2];

/** Dernier point projeté par image() : position (u, v), dérivées par rapport au point (x, y, z), et a, b, k de la distorsion. */
const seen = { u: 0, v: 0, ux: 0, uy: 0, uz: 0, vx: 0, vy: 0, vz: 0, a: 0, b: 0, k: 1 };
function image(f, k1, x, y, z) {
  const a = x / z;
  const b = y / z;
  const k = 1 + k1 * (a * a + b * b);
  const ua = (f * (k + 2 * k1 * a * a)) / z;
  const ub = (f * 2 * k1 * a * b) / z;
  const vb = (f * (k + 2 * k1 * b * b)) / z;
  seen.a = a;
  seen.b = b;
  seen.k = k;
  seen.u = f * a * k;
  seen.v = f * b * k;
  seen.ux = ua;
  seen.uy = ub;
  seen.uz = -(a * ua + b * ub);
  seen.vx = ub;
  seen.vy = vb;
  seen.vz = -(a * ub + b * vb);
}

/** Dérivées, rangées dans J à partir de o, d'une grandeur de gradient (gx, gy, gz) au point (x, y, z) quand la caméra tourne un peu. */
function byTurn(J, o, gx, gy, gz, x, y, z) {
  J[o] = gz * y - gy * z;
  J[o + 1] = gx * z - gz * x;
  J[o + 2] = gy * x - gx * y;
}

/** Rotation de la caméra entre l'image i et la précédente, d'après les déplacements du décor. */
function turnBetween(moves, f, k1, w0) {
  const n = moves.length / 4;
  const lens = eye(f, k1);
  const rays = new Float64Array(2 * n);
  for (let k = 0; k < n; k++) {
    const v = ray(lens, moves[4 * k], moves[4 * k + 1]);
    rays[2 * k] = v[0];
    rays[2 * k + 1] = v[1];
  }
  const J = new Float64Array(6 * n);
  const r = new Float64Array(2 * n);
  const e = new Float64Array(n);
  let M = rotation(w0);
  for (let it = 0; it < 6; it++) {
    for (let k = 0; k < n; k++) {
      const a = rays[2 * k];
      const b = rays[2 * k + 1];
      const x = M[0] * a + M[1] * b + M[2];
      const y = M[3] * a + M[4] * b + M[5];
      const z = M[6] * a + M[7] * b + M[8];
      image(f, k1, x, y, z);
      r[2 * k] = seen.u - moves[4 * k + 2];
      r[2 * k + 1] = seen.v - moves[4 * k + 3];
      e[k] = Math.hypot(r[2 * k], r[2 * k + 1]);
      byTurn(J, 6 * k, seen.ux, seen.uy, seen.uz, x, y, z);
      byTurn(J, 6 * k + 3, seen.vx, seen.vy, seen.vz, x, y, z);
    }
    const c = Math.max(0.5, it < 3 ? 1.5 * median(e) : 0.5);
    const eq = new Normal(3);
    for (let k = 0; k < n; k++) {
      const w = 1 / (1 + (e[k] / c) ** 2) ** 2;
      eq.add(THREE, J.subarray(6 * k, 6 * k + 3), r[2 * k], w);
      eq.add(THREE, J.subarray(6 * k + 3, 6 * k + 6), r[2 * k + 1], w);
    }
    const d = eq.solve();
    if (!d) break;
    M = mul3(rotation(d), M);
    if (Math.hypot(d[0], d[1], d[2]) < 1e-7) break;
  }
  return rotationVector(orthonormal(M));
}

/**
 * Focale lue dans la courbure du déplacement du décor, à 10 % près (la distorsion de l'objectif, encore inconnue, a un
 * effet voisin). Rend null si la caméra ne pivote pas assez.
 */
function focalFromFlow(watch) {
  const shift = (m) => median(Array.from({ length: m.length / 4 }, (_, k) => Math.abs(m[4 * k + 2] - m[4 * k])));
  const moving = [...watch.moves.values()].filter((m) => m.length > 48).map((m) => ({ m, d: shift(m) })).filter((q) => q.d > 4);
  if (moving.length < 8) return null;
  const best = moving.sort((a, b) => b.d - a.d).slice(0, 80);
  const cost = (f) => {
    let s = 0;
    let n = 0;
    const lens = eye(f, 0);
    for (const { m } of best) {
      const M = rotation(turnBetween(m, f, 0, [0, 0, 0]));
      for (let k = 0; k < m.length; k += 4) {
        const p = see(f, 0, turn(M, ray(lens, m[k], m[k + 1])));
        s += Math.log1p(((p[0] - m[k + 2]) ** 2 + (p[1] - m[k + 3]) ** 2) / 0.25);
        n++;
      }
    }
    return s / n;
  };
  let low = null;
  for (let f = F_RANGE[0]; f < F_RANGE[1]; f *= 1.25) {
    const c = cost(f);
    if (!low || c < low.c) low = { f, c };
  }
  for (const k of [1.12, 1.06, 1.03]) {
    for (const f of [low.f * k, low.f / k]) {
      const c = cost(f);
      if (c < low.c) low = { f, c };
    }
  }
  return low.f;
}

/** Rotations enchaînées des images observées : R[i] ramène un rayon de l'image i dans le repère de la première. */
function chain(watch, f, k1) {
  const R = new Map();
  let turned = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let w = [0, 0, 0];
  watch.frames.forEach((i, k) => {
    const m = watch.moves.get(i);
    // (Décor perdu sur une image : la caméra continue sur sa lancée.)
    if (m && m.length > 48) w = turnBetween(m, f, k1, w);
    if (k) turned = orthonormal(mul3(turned, rotation(w)));
    R.set(i, turned);
  });
  return R;
}

/** Rotation monde → caméra des images observées, d'après celle des images clés : enchaînées de proche en proche entre elles. */
function everyFrame(watch, keys, pose) {
  const R = chain(watch, pose.f, pose.k1);
  const out = new Map();
  let k = 0;
  for (const i of watch.frames) {
    while (k + 2 < keys.length && keys[k + 1] <= i) k++;
    const from = (q) => orthonormal(mul3(mul3(transpose(R.get(i)), R.get(keys[q])), pose.R[q]));
    const [a, b] = [keys[k], keys[k + 1] ?? keys[k]];
    const u = b > a ? Math.max(0, Math.min(1, (i - a) / (b - a))) : 0;
    out.set(i, u === 0 ? from(k) : u === 1 ? from(k + 1) : between(from(k), from(k + 1), u));
  }
  return out;
}

/** Axe perpendiculaire à tous les rayons donnés (normale du plan qui les contient), robuste. */
function planeNormal(rays) {
  let n = [0, -1, 0];
  let w = rays.map(() => 1);
  for (let it = 0; it < 8; it++) {
    const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    rays.forEach((r, k) => {
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += w[k] * r[a] * r[b];
    });
    // Comatrice : elle grandit surtout le long de l'axe de plus petite inertie.
    const adj = [...cross(C.slice(3, 6), C.slice(6, 9)), ...cross(C.slice(6, 9), C.slice(0, 3)), ...cross(C.slice(0, 3), C.slice(3, 6))];
    for (let k = 0; k < 30; k++) n = unit(turn(adj, n));
    const e = rays.map((r) => Math.abs(dot(r, n)));
    const c = 2 * median(e);
    w = e.map((v) => 1 / (1 + (v / c) ** 2));
  }
  return n[1] > 0 ? n.map((v) => -v) : n; // vers le haut
}

/**
 * Direction de la course : celle à laquelle le plus de lignes blanches sont parallèles.
 * Seules comptent les lignes plus basses, à l'image, que le bassin de l'athlète : derrière lui, grillages et tribunes
 * en ont bien plus que la piste.
 * @param hint  direction approchée (réglage à la main), ou null
 * @returns { d, up, low, hips, lines } d : direction ; up : verticale approximative ; low, hips : directions des pieds et du
 *          bassin ; lines : lignes blanches retenues
 */
function runDirection(keys, feet, pose, R, hint = null) {
  const lens = { ...pose, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const world = (i, x, y) => unit(turn(transpose(R.get(i)), ray(lens, x, y)));
  const low = feet.map((p) => world(p.i, p.x, p.y));
  const hips = feet.map((p) => world(p.i, p.hx, p.hy));
  const up = planeNormal(low);
  const lines = [];
  keys.forEach((key, k) => {
    const q = feet.reduce((best, p, j) => (Math.abs(p.i - key.i) < Math.abs(feet[best].i - key.i) ? j : best), 0);
    const top = 0.9 * dot(hips[q], up);
    for (const l of key.lines) {
      const mid = world(key.i, (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2);
      if (dot(mid, up) > top) continue;
      lines.push({ k, l, len: l.len, mid, normal: unit(cross(world(key.i, l.x0, l.y0), world(key.i, l.x1, l.y1))) });
    }
  });
  let ahead = mix(low[0], 1, low[low.length - 1], 1);
  if (hint) ahead = cross(hint, up);
  ahead = unit(mix(ahead, 1, up, -dot(ahead, up)));
  const along = unit(cross(up, ahead));
  const range = hint ? [0.05, 0.05] : [1, 0.08];
  const total = lines.reduce((s, l) => s + l.len, 0);
  // Écart de pente (radians) entre la ligne et la direction de son point de fuite, au-delà duquel elle n'est pas parallèle.
  const cost = (d, c) => {
    let s = 0;
    for (const l of lines) s += l.len * Math.min(1, dot(l.normal, d) ** 2 / (1 - dot(l.mid, d) ** 2) / (c * c));
    return s / total;
  };
  const dir = (a, b) => unit(mix(mix(along, Math.cos(a), ahead, Math.sin(a)), Math.cos(b), up, Math.sin(b)));
  let best = null;
  for (let a = -range[0]; a <= range[0]; a += 0.01) {
    for (let b = -range[1]; b <= range[1]; b += 0.01) {
      const c = cost(dir(a, b), 0.012);
      if (!best || c < best.c) best = { a, b, c };
    }
  }
  for (const c of [0.008, 0.004]) {
    best.c = cost(dir(best.a, best.b), c);
    for (let step = 0.008; step > 3e-5; step /= 2) {
      for (let moved = true; moved; ) {
        moved = false;
        for (const [da, db] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
          const v = cost(dir(best.a + da, best.b + db), c);
          if (v < best.c - 1e-9) {
            best = { a: best.a + da, b: best.b + db, c: v };
            moved = true;
            break;
          }
        }
      }
    }
  }
  return { d: dir(best.a, best.b), up, low, hips, lines };
}

/**
 * Focale, distorsion et rotation de chaque image clé, d'après le décor commun et, si `lines` n'est pas vide, les lignes
 * rendues exactement parallèles à la course (axe X du monde). Distance et hauteur de la caméra restent inconnues ici.
 */
function fitPose(keys, lines, matches, start) {
  let g = [start.f / 1000, 0, 0, start.k1, start.cx / 100, start.cy / 100]; // même ordre que fitCamera ; distance et hauteur ne servent pas
  let R = start.R;
  const n = 6 + 3 * keys.length;
  const J = new Float64Array(7);
  const h = 1e-5;
  for (const tol of [8, 5, 3, 2, 1.4, 1, 1, 1]) {
    const eq = new Normal(n);
    const lens = (q) => ({ f: 1000 * q[0], k1: q[3], cx: 100 * q[4], cy: 100 * q[5], R: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
    const bent = [0, 3, 4, 5].map((j) => lens(g.map((v, q) => (q === j ? v + h : v))));
    for (const { k, l } of lines) {
      const X = [R[k][0], R[k][3], R[k][6]];
      // Écart (px) au bout de la ligne si on la faisait tourner autour de son milieu pour viser le point de fuite.
      const off = (c) => {
        const m = unit(cross(ray(c, l.x0, l.y0), ray(c, l.x1, l.y1)));
        const mid = unit(ray(c, (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2));
        const s = l.len / 2 / Math.hypot(...cross(mid, X));
        return { r: s * dot(m, X), m, s };
      };
      const { r, m, s } = off(lens(g));
      if (Math.abs(r) > 6 * tol) continue;
      for (let j = 0; j < 4; j++) J[j] = (off(bent[j]).r - r) / h;
      const t = cross(X, m);
      for (let j = 0; j < 3; j++) J[4 + j] = s * t[j];
      eq.add([0, 3, 4, 5, 6 + 3 * k, 7 + 3 * k, 8 + 3 * k], J, r, (4 * l.len) / 300 / (1 + (r / tol) ** 2) ** 2);
    }
    for (const m of matches) decorError(eq, m, g, R[m.a], R[m.b], Math.max(0.7, tol / 2));
    for (const [j, w] of [[1, 1], [2, 1], [3, 40], [4, 1e4], [5, 1e4]]) eq.add([j], [1], g[j], w);
    // (Tourner toutes les images autour de l'axe de la course ne change rien : ce mouvement est retenu.)
    for (let j = 6; j < n; j++) eq.A[j * n + j] += 1e3;
    const d = eq.solve();
    if (!d) return null;
    g = g.map((v, j) => v + Math.max(-0.3, Math.min(0.3, d[j])));
    R = R.map((r, a) => orthonormal(mul3(rotation([d[6 + 3 * a], d[7 + 3 * a], d[8 + 3 * a]]), r)));
    if (!(g[0] > 0.3)) return null;
  }
  return { f: 1000 * g[0], k1: g[3], cx: 100 * g[4], cy: 100 * g[5], R };
}

/**
 * Peignes de couloirs possibles. Vues dans le plan perpendiculaire à la course, les lignes parallèles sont des points :
 * on cherche la distance D de la ligne de course, l'angle g sous lequel la caméra la voit et le décalage s des lignes.
 * @param pose  résultat de fitPose
 * @param hip   hauteur apparente du bassin au-dessus de la ligne de course, vue perpendiculairement à elle (radians)
 */
function combs(keys, lines, pose, hip, lane, height) {
  const lens = { ...pose, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  // Distance approximative : bassin d'un sprinteur, à 46 % de sa taille.
  const near = (0.46 * height) / hip;
  if (!(near > 1 && near < 300)) return { near, starts: [] };
  // Direction de chaque ligne dans le plan (Y, Z) du monde : 0 vers la course, négative plus près de la caméra.
  // On garde de 7 couloirs côté caméra à un peu au-delà de la course.
  const lo = -4 / near;
  const hi = 0.8 / near;
  const seen = keys.map(() => []);
  for (const { k, l } of lines) {
    const R = pose.R[k];
    const X = [R[0], R[3], R[6]];
    const m = unit(cross(ray(lens, l.x0, l.y0), ray(lens, l.x1, l.y1)));
    const mid = unit(ray(lens, (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2));
    if (Math.abs((dot(m, X) * l.len) / 2 / Math.hypot(...cross(mid, X))) > 2.5) continue; // pas parallèle à la course
    const v = cross(m, X);
    const t = Math.atan(-(R[2] * v[0] + R[5] * v[1] + R[8] * v[2]) / (R[1] * v[0] + R[4] * v[1] + R[7] * v[2]));
    if (t > lo && t < hi) seen[k].push({ t, len: l.len });
  }
  const total = seen.reduce((s, list) => s + list.reduce((a, q) => a + q.len, 0), 0);
  if (!total) return { near, starts: [] };
  const bin = 0.5 / pose.f; // un demi-pixel
  const size = Math.ceil((hi - lo) / bin) + 1;
  const place = (t) => Math.round((t - lo) / bin);
  /** Longueur de lignes vue à chaque position, étalée sur ±reach demi-pixels ; sans l'image clé `but`. */
  const profile = (reach, but = -1) => {
    const out = new Float64Array(size);
    seen.forEach((list, k) => {
      if (k === but) return;
      for (const q of list) {
        const i = place(q.t + shift[k]);
        for (let j = Math.max(0, i - reach); j <= Math.min(size - 1, i + reach); j++) out[j] += q.len * (1 - ((j - i) / (reach + 1)) ** 2);
      }
    });
    return out;
  };
  // Le décor seul laisse les images clés glisser un peu les unes par rapport aux autres (une quinzaine de pixels d'un bout
  // à l'autre) : chacune est décalée pour que ses lignes tombent sur celles des autres.
  const shift = keys.map(() => 0);
  for (const reach of [30, 20, 12, 8, 8]) {
    seen.forEach((list, k) => {
      if (!list.length) return;
      const h = profile(reach, k);
      let best = { v: -1, d: 0 };
      for (let d = -40; d <= 40; d++) {
        let v = 0;
        for (const q of list) v += q.len * (h[place(q.t + shift[k] + d * bin)] || 0);
        v *= 1 - 1e-4 * Math.abs(d);
        if (v > best.v) best = { v, d };
      }
      shift[k] += best.d * bin;
    });
  }
  const wide = profile(16); // 8 px
  const fine = profile(6); // 3 px
  // Un bon peigne couvre les lignes vues, et chacune de ses dents tombe sur une ligne.
  const score = (h, reach, D, g, s) => {
    let sum = 0;
    let teeth = 0;
    let filled = 0;
    const strong = 0.04 * total;
    let last = -Infinity;
    for (let j = -10; j <= 6; j++) {
      const y = s + j * lane;
      const x = D + y * Math.cos(g);
      if (x < 1) continue;
      const t = Math.atan2(y * Math.sin(g), x);
      if (t <= lo || t >= hi) continue;
      // Vers le fond, les couloirs se resserrent : au-delà d'un certain point, on ne les distingue plus.
      if (t - last < 3 * reach * bin) break;
      last = t;
      const v = h[Math.round((t - lo) / bin)];
      teeth++;
      sum += v;
      filled += Math.min(1, v / strong);
    }
    return teeth < 3 ? 0 : (sum / total) * (filled / teeth);
  };
  const starts = [];
  for (let D = 0.65 * near; D <= 1.5 * near; D *= 1.025) {
    let best = { score: 0 };
    for (let g = 0.05; g < 0.9; g += 0.01) {
      for (let s = 0; s < lane; s += lane / 24) {
        const v = score(wide, 16, D, g, s);
        if (v > best.score) best = { D, g, s, score: v };
      }
    }
    if (!best.score) continue;
    // Puis au plus juste, sur 3 px.
    best.score = score(fine, 6, best.D, best.g, best.s);
    for (let step = 1; step > 0.01; step /= 2) {
      for (let moved = true; moved; ) {
        moved = false;
        for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1]]) {
          const q = { D: best.D * (1 + 0.02 * step * a), g: best.g + 0.01 * step * b, s: best.s + 0.04 * step * c };
          q.score = score(fine, 6, q.D, q.g, q.s);
          if (q.score > best.score + 1e-9) {
            best = q;
            moved = true;
          }
        }
      }
    }
    if (best.score) starts.push(best);
  }
  starts.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const s of starts) if (kept.length < 4 && s.score > 0.4 * starts[0].score && kept.every((k) => Math.abs(k.D - s.D) > 0.03 * k.D)) kept.push(s);
  return { near, starts: kept, R: pose.R.map((r, k) => mul3(r, rotation([shift[k], 0, 0]))) };
}

/**
 * Lignes touchées sur une même image : sont-elles parallèles sur la piste, et se suivent-elles ? Pas besoin de connaître la
 * caméra : des couloirs convergent tous vers un même point, et le birapport de quatre lignes régulières vaut 4/3.
 * @param picks  3 ou 4 lignes { x0, y0, x1, y1 }
 * @returns null si tout va bien ; { odd } : rang de celle qui ne va pas avec les autres ; { odd: null } : elles ne vont pas
 *          ensemble ; { gap: true } : une ligne a été sautée
 */
export function checkPicks(picks) {
  const n = picks.length;
  const mx = picks.reduce((s, p) => s + p.x0 + p.x1, 0) / (2 * n);
  const my = picks.reduce((s, p) => s + p.y0 + p.y1, 0) / (2 * n);
  const lines = picks.map((p) => {
    const len = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
    return {
      x: (p.x0 + p.x1) / 2 - mx,
      y: (p.y0 + p.y1) / 2 - my,
      ux: (p.x1 - p.x0) / len,
      uy: (p.y1 - p.y0) / len,
      eq: cross([(p.x0 - mx) / 1000, (p.y0 - my) / 1000, 1], [(p.x1 - mx) / 1000, (p.y1 - my) / 1000, 1]),
      slack: 0.02 + 1.5 / len, // pente mal connue sur un trait court
    };
  });
  // Point de fuite donné par deux lignes ; écart de pente des autres.
  let best = null;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const v = cross(lines[a].eq, lines[b].eq);
      const off = lines.map((l, k) => {
        if (k === a || k === b) return 0;
        const [dx, dy] = [1000 * v[0] - l.x * v[2], 1000 * v[1] - l.y * v[2]];
        return Math.abs(l.ux * dy - l.uy * dx) / Math.hypot(dx, dy) / l.slack;
      });
      const bad = off.map((_, k) => k).filter((k) => off[k] > 1);
      const rest = off.reduce((s, o, k) => s + (bad.includes(k) ? 0 : o), 0);
      if (!best || bad.length < best.bad.length || (bad.length === best.bad.length && rest < best.rest)) best = { bad, rest };
    }
  }
  if (best.bad.length) return { odd: n > 3 && best.bad.length === 1 ? best.bad[0] : null };
  if (n < 4) return null;
  // Places sur une droite qui les coupe toutes, perpendiculaire à leur direction moyenne.
  const ref = lines[0];
  const [sx, sy] = lines.reduce(([p, q], l) => {
    const s = l.ux * ref.ux + l.uy * ref.uy < 0 ? -1 : 1;
    return [p + s * l.ux, q + s * l.uy];
  }, [0, 0]);
  const [nx, ny] = [-sy / Math.hypot(sx, sy), sx / Math.hypot(sx, sy)];
  const t = lines.map((l) => (l.x * l.uy - l.y * l.ux) / (nx * l.uy - ny * l.ux)).sort((p, q) => p - q);
  const ratio = (d) => ((t[2] - t[0]) * (t[3] - t[1] + d)) / ((t[2] - t[1]) * (t[3] - t[0] + d));
  const steps = [t[1] - t[0], t[2] - t[1], t[3] - t[2]];
  const blur = (2.5 * ratio(0)) / Math.min(...steps); // effet de 1 à 2 px sur le birapport
  return Math.abs(ratio(0) - 4 / 3) > Math.max(0.08, blur) ? { gap: true } : null;
}

/** Direction commune de lignes désignées à la main (leur point de fuite), dans le repère de la chaîne. */
function vanishing(picks, pose, R) {
  const lens = { ...pose, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const normals = picks.map((p) => {
    const v = unit(cross(ray(lens, p.x0, p.y0), ray(lens, p.x1, p.y1)));
    const n = turn(transpose(R.get(p.i)), v);
    return n;
  });
  let d = [0, 0, 0];
  for (let a = 0; a < normals.length; a++) {
    for (let b = a + 1; b < normals.length; b++) {
      const c = cross(normals[a], normals[b]); // d'autant plus long que les deux lignes sont écartées
      d = mix(d, 1, c, dot(d, c) < 0 ? -1 : 1);
    }
  }
  return Math.hypot(...d) > 1e-6 ? unit(d) : null;
}

/**
 * Départs donnés par des lignes de couloir qui se suivent, désignées à la main. À chaque distance D de la course correspond
 * une inclinaison g qui les rend régulièrement espacées ; quatre lignes ne disent pas bien laquelle est la bonne : on en
 * garde plusieurs, l'ajustement d'ensemble tranchera.
 * @param R     Map image → rotation monde → caméra, X le long de la course
 * @param near  distance approximative de la course
 */
function fromPicks(picks, pose, R, lane, near) {
  const lens = { ...pose, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const seen = picks
    .map((p) => {
      const v = turn(transpose(R.get(p.i)), ray(lens, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2));
      return Math.atan2(v[2], -v[1]); // angle au-dessus de la direction de la course (Y vers la caméra, Z vers le haut)
    })
    .sort((a, b) => b - a); // du fond vers la caméra
  const fits = [];
  for (let D = 0.6 * near; D <= 1.6 * near; D *= 1.04) {
    let best = null;
    for (let g = Math.max(0.03, seen[0] + 0.005); g < 1.2; g += 0.002) {
      // Vue sous l'angle t, la piste est à D·sin(t) / sin(g − t) derrière la course.
      const y0 = seen.reduce((s, t, j) => s + (D * Math.sin(t)) / Math.sin(g - t) + j * lane, 0) / seen.length;
      const e = seen.reduce((s, t, j) => {
        const y = y0 - j * lane;
        return s + (t - Math.atan2(y * Math.sin(g), D + y * Math.cos(g))) ** 2;
      }, 0);
      if (!best || e < best.e) best = { D, g, y0, e };
    }
    if (best) fits.push({ ...best, e: Math.sqrt(best.e / seen.length) * pose.f });
  }
  fits.sort((a, b) => a.e - b.e);
  const kept = [];
  for (const q of fits) if (kept.length < 6 && q.e < Math.max(1.5, 2 * fits[0].e) && kept.every((k) => Math.abs(k.D - q.D) > 0.07 * k.D)) kept.push(q);
  // Ligne 0 : juste derrière la course.
  return kept.map(({ D, g, y0 }) => ({ g, h: D * Math.sin(g), y: D * Math.cos(g) + y0 - Math.floor(y0 / lane) * lane }));
}

/**
 * Points du décor d'une image clé retrouvés sur celles qui suivent, `steps` images clés plus loin : [x, y, x', y', …].
 * La pose (focale, distorsion, rotations) dit où les chercher.
 */
function decorMatches(watch, keys, pose, steps) {
  const w = watch.w / 2;
  const h = watch.h / 2;
  const lens = { ...pose, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const out = [];
  const corners = keys.map((key) => {
    if (key.corners) return key.corners;
    const list = [];
    for (let gy = 12; gy + 55 < h - 10; gy += 55) {
      for (let gx = 12; gx + 55 < w - 10; gx += 55) {
        let best = null;
        for (let y = gy; y < gy + 55; y += 4) {
          for (let x = gx; x < gx + 55; x += 4) {
            if (key.skip && inside(2 * x, 2 * y, key.skip)) continue;
            const s = cornerScore(key.gray, w, x, y, 4);
            if (!best || s > best.s) best = { x, y, s };
          }
        }
        if (best && best.s > 800) list.push(best);
      }
    }
    key.corners = list;
    return list;
  });
  keys.forEach((key, a) => {
    for (const step of steps) {
      const other = keys[a + step];
      if (!other) continue;
      const M = mul3(pose.R[a + step], transpose(pose.R[a]));
      const m = [];
      for (const c of corners[a]) {
        const x = 2 * c.x - watch.w / 2;
        const y = 2 * c.y - watch.h / 2;
        const v = turn(M, ray(lens, x, y));
        if (v[2] < 0.1) continue;
        const p = see(pose.f, pose.k1, v);
        const px = Math.round((p[0] + pose.cx + watch.w / 2) / 2);
        const py = Math.round((p[1] + pose.cy + watch.h / 2) / 2);
        if (px < 14 || py < 14 || px > w - 15 || py > h - 15) continue;
        const at = locate(key.gray, other.gray, w, h, c.x, c.y, px, py, 5, 7);
        if (at && at.score < 500) m.push(x, y, 2 * at.x - watch.w / 2, 2 * at.y - watch.h / 2);
      }
      out.push({ a, b: a + step, m });
    }
  });
  return out;
}

const GATES = [9, 6, 5, 4.5]; // écart accepté entre une ligne et son couloir, tour après tour (px)
const DRIFT = [3.5, 2.2, 1.5, 1.2]; // et d'un bout à l'autre de la ligne : au-delà, elle tourne (virage)

/**
 * Ajustement d'ensemble : focale, distance, hauteur, distorsion et centre de l'image communs à toute la vidéo, rotation
 * de chaque image clé. Mesures : les points des lignes, sur des couloirs écartés de `lane` ; le décor commun.
 * Entre la caméra et l'athlète il n'y a que la piste ; derrière lui, un grillage ou une bordure peut passer pour une
 * ligne. On part donc des lignes les plus sûres (de la caméra à un couloir derrière lui) et les suivantes ne sont
 * ajoutées, une par une vers le fond, que si elles tombent à leur place.
 */
function fitCamera(keys, matches, start, lane) {
  let g = [start.f / 1000, start.y, start.h, start.k1, start.cx / 100, start.cy / 100]; // focale/1000, distance, hauteur, distorsion, centre/100
  let R = start.R;
  let far = -1;
  let stat = null;
  const cams = () => R.map((r) => ({ f: 1000 * g[0], k1: g[3], cx: 100 * g[4], cy: 100 * g[5], C: [0, g[1], g[2]], R: r }));
  const settle = (round, tours) => {
    const c = cams();
    const points = keys.map((key, a) => laneOf(c[a], key.lines, lane, far, 8, GATES[round], DRIFT[round]));
    const n = 6 + 3 * keys.length;
    for (let it = 0; it < tours; it++) {
      const eq = new Normal(n);
      const gaps = [];
      keys.forEach((_, a) => linesError(eq, gaps, points[a], g, R[a], 6 + 3 * a));
      for (const m of matches) decorError(eq, m, g, R[m.a], R[m.b]);
      // Rappels : distorsion et centre de l'image restent près de zéro. Trop léger, celui du centre laisse le calcul finir
      // sur une autre caméra, à 80 px de là, pour une image de décalage au départ ; il ne change pas les distances (0,1 %).
      for (const [j, w] of [[3, 40], [4, 1e4], [5, 1e4]]) eq.add([j], [1], g[j], w);
      const d = gaps.length && eq.solve();
      if (!d) return false;
      const limit = [0.15, 1.5, 1, 0.05, 0.2, 0.2];
      g = g.map((v, j) => v + Math.max(-limit[j], Math.min(limit[j], d[j])));
      R = R.map((r, a) => orthonormal(mul3(rotation([d[6 + 3 * a], d[7 + 3 * a], d[8 + 3 * a]]), r)));
      stat = { points: gaps.length, gap: median(gaps) };
      if (d.every((v) => Math.abs(v) < 1e-6)) break;
    }
    return g[0] > 0.3 && g[1] > 0.5 && g[2] > 0.3;
  };
  for (let round = 0; round < GATES.length; round++) if (!settle(round, 5)) return null;
  const last = GATES.length - 1;
  while (far > -9) {
    const c = cams();
    const next = keys.flatMap((key, a) => laneOf(c[a], key.lines, lane, far - 1, far - 1, 14, DRIFT[last]));
    if (next.length < 30 || !(median(next.map((p) => Math.abs(p.r))) < 2)) break;
    far--;
    if (!settle(last, 3)) return null;
  }
  if (!settle(last, 5)) return null;
  return { ...stat, far, f: 1000 * g[0], k1: g[3], cx: 100 * g[4], cy: 100 * g[5], y: g[1], h: g[2], R };
}

/** Écart, perpendiculaire à la ligne, entre chaque point relevé et son couloir. at : rang de la rotation de cette image. */
function linesError(eq, gaps, points, g, R, at) {
  const [f, k1] = [1000 * g[0], g[3]];
  const idx = [0, 1, 2, 3, 4, 5, at, at + 1, at + 2];
  const J = new Float64Array(9);
  for (const o of points) {
    const dy = o.Y - g[1];
    const x = R[0] * o.X + R[1] * dy - R[2] * g[2];
    const y = R[3] * o.X + R[4] * dy - R[5] * g[2];
    const z = R[6] * o.X + R[7] * dy - R[8] * g[2];
    image(f, k1, x, y, z);
    const r = (seen.u + 100 * g[4] - o.x) * o.nx + (seen.v + 100 * g[5] - o.y) * o.ny;
    const gx = seen.ux * o.nx + seen.vx * o.ny;
    const gy = seen.uy * o.nx + seen.vy * o.ny;
    const gz = seen.uz * o.nx + seen.vz * o.ny;
    const radial = seen.a * o.nx + seen.b * o.ny;
    J[0] = 1000 * seen.k * radial;
    J[1] = -(gx * R[1] + gy * R[4] + gz * R[7]);
    J[2] = -(gx * R[2] + gy * R[5] + gz * R[8]);
    J[3] = f * (seen.a ** 2 + seen.b ** 2) * radial;
    J[4] = 100 * o.nx;
    J[5] = 100 * o.ny;
    byTurn(J, 6, gx, gy, gz, x, y, z);
    gaps.push(Math.abs(r));
    eq.add(idx, J, r, 4 / (1 + (r / 0.8) ** 2));
  }
}

/** Écart entre les points du décor vus sur l'image clé b et leur place prévue d'après l'image clé a. */
function decorError(eq, { a, b, m }, g, Ra, Rb, tol = 0.7) {
  const [f, k1, cx, cy] = [1000 * g[0], g[3], 100 * g[4], 100 * g[5]];
  const lens = { f, k1, cx, cy, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const M = mul3(Rb, transpose(Ra));
  const idx = [0, 3, 4, 5, 6 + 3 * a, 7 + 3 * a, 8 + 3 * a, 6 + 3 * b, 7 + 3 * b, 8 + 3 * b];
  const J = [new Float64Array(10), new Float64Array(10)];
  for (let k = 0; k < m.length; k += 4) {
    const [p, q] = ray(lens, m[k], m[k + 1]);
    const x = M[0] * p + M[1] * q + M[2];
    const y = M[3] * p + M[4] * q + M[5];
    const z = M[6] * p + M[7] * q + M[8];
    if (!(z > 0.05)) continue;
    image(f, k1, x, y, z);
    const r = [seen.u + cx - m[k + 2], seen.v + cy - m[k + 3]];
    const w = 1 / (1 + (r[0] ** 2 + r[1] ** 2) / tol ** 2) / 0.09;
    // Le rayon du point (p, q) dépend lui aussi de la focale, de la distorsion et du centre.
    const rho = p * p + q * q;
    const c = 1 + k1 * rho;
    const det = (c + 2 * k1 * p * p) * (c + 2 * k1 * q * q) - (2 * k1 * p * q) ** 2;
    const undo = (ex, ey) => [((c + 2 * k1 * q * q) * ex - 2 * k1 * p * q * ey) / det, ((c + 2 * k1 * p * p) * ey - 2 * k1 * p * q * ex) / det];
    const byLens = [undo((-p * c) / g[0], (-q * c) / g[0]), undo(-p * rho, -q * rho), undo(-100 / f, 0), undo(0, -100 / f)];
    [[seen.ux, seen.uy, seen.uz, seen.a, 0], [seen.vx, seen.vy, seen.vz, seen.b, 1]].forEach(([gx, gy, gz, t, c1]) => {
      const j = J[c1];
      // Gradient dans le repère de l'image a.
      const ax = gx * M[0] + gy * M[3] + gz * M[6];
      const ay = gx * M[1] + gy * M[4] + gz * M[7];
      const az = gx * M[2] + gy * M[5] + gz * M[8];
      for (let q2 = 0; q2 < 4; q2++) j[q2] = ax * byLens[q2][0] + ay * byLens[q2][1];
      j[0] += 1000 * seen.k * t;
      j[1] += f * (seen.a ** 2 + seen.b ** 2) * t;
      j[2 + c1] += 100;
      byTurn(j, 4, -ax, -ay, -az, p, q, 1);
      byTurn(j, 7, gx, gy, gz, x, y, z);
      eq.add(idx, j, r[c1], w);
    });
  }
}

/**
 * Points des lignes d'une image, rapportés au couloir le plus proche parmi les lignes far à near (0 : celle qui borde le
 * couloir de l'athlète côté fond ; les suivantes vers la caméra). Une ligne trop loin de sa place, ou qui s'en écarte
 * d'un bout à l'autre, est laissée. `missed.points` compte ceux des lignes parallèles à la course, mais pas à leur place.
 */
function laneOf(cam, lines, lane, far, near, gate, drift, missed = null) {
  const out = [];
  for (const l of lines) {
    const mid = onGround(cam, (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2);
    if (!mid || Math.abs(mid[0]) > 45) continue;
    const j = Math.round(mid[1] / lane);
    if (j < far || j > near) continue;
    const Y = j * lane;
    const pts = [];
    for (let k = 0; k < l.pts.length; k += 2) {
      const [x, y] = [l.pts[k], l.pts[k + 1]];
      const p = onGround(cam, x, y);
      const a = p && project(cam, p[0], Y);
      const b = p && project(cam, p[0] + 0.05, Y);
      if (!a || !b) continue;
      const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = -(b[1] - a[1]) / n;
      const ny = (b[0] - a[0]) / n;
      pts.push({ X: p[0], Y, x, y, nx, ny, r: (a[0] - x) * nx + (a[1] - y) * ny });
    }
    if (pts.length < 3) continue;
    const third = Math.max(1, Math.floor(pts.length / 3));
    const ends = [pts.slice(0, third), pts.slice(-third)].map((q) => median(q.map((p) => p.r)));
    if (Math.abs(ends[1] - ends[0]) > drift) continue;
    if (Math.abs(median(pts.map((p) => p.r))) > gate) {
      if (missed) missed.points += pts.length;
      continue;
    }
    out.push(...pts);
  }
  return out;
}

/**
 * Ce qui départage les solutions, et fait refuser les mauvaises :
 * - share : part des lignes, entre l'athlète et la caméra, qui tombent sur un couloir ;
 * - lanes : nombre de lignes de couloir différentes (avec trois, n'importe quel écartement convient) ; first, last : rang
 *   de la plus éloignée et de la plus proche, même aperçues un instant (pour les redessiner) ;
 * - body : taille de l'athlète si cette caméra est la bonne, d'après la longueur de ses jambes ;
 * - run : position de sa course en travers de la piste (m) ; length : sa longueur (m).
 */
function rate(keys, tracked, sol, lane, height) {
  const last = GATES.length - 1;
  const missed = { points: 0 };
  const seen = new Map();
  const legs = [];
  const across = [];
  const along = [];
  const toes = [];
  keys.forEach((key, a) => {
    const cam = { f: sol.f, k1: sol.k1, cx: sol.cx, cy: sol.cy, C: [0, sol.y, sol.h], R: sol.R[a] };
    for (const p of laneOf(cam, key.lines, lane, -1, 8, GATES[last] / 2, DRIFT[last], missed)) seen.set(p.Y, (seen.get(p.Y) || 0) + 1);
    const pose = tracked.get(key.i);
    if (!pose) return;
    const foot = pose[31][1] > pose[32][1] ? pose[31] : pose[32];
    const g = onGround(cam, foot[0], foot[1], 0.03);
    if (g) {
      across.push(g[1]);
      along.push(g[0]);
    }
    toes.push({ cam, pose });
  });
  // Pied le plus bas : au sol une fois sur deux, en l'air le reste du temps (il paraît alors plus loin que la course).
  const run = across.sort((p, q) => p - q)[Math.floor(0.65 * across.length)];
  for (const { cam, pose } of toes) {
    const at = [23, 24, 25, 26, 27, 28].map((k) => onRunPlane(cam, pose[k][0], pose[k][1], run));
    if (at.some((p) => !p)) continue;
    const leg = (s) => Math.hypot(at[s][0] - at[s + 2][0], at[s][1] - at[s + 2][1]) + Math.hypot(at[s + 2][0] - at[s + 4][0], at[s + 2][1] - at[s + 4][1]);
    legs.push(Math.max(leg(0), leg(1)));
  }
  const used = [...seen.values()].reduce((s, n) => s + n, 0);
  const body = median(legs) / 0.49; // cuisse et jambe : 49 % de la taille
  const share = used / Math.max(1, used + missed.points);
  const ranks = (part) => [...seen].filter(([, n]) => n > part * used).map(([Y]) => Math.round(Y / lane));
  const off = finite(body) ? Math.log(body / height) : 0;
  const length = Math.abs(along[along.length - 1] - along[0]);
  return { share, lanes: ranks(0.03).length, first: Math.min(sol.far, ...ranks(0.005)), last: Math.max(1, ...ranks(0.005)), body, run, length, score: (sol.points * share * Math.exp(-0.5 * (off / 0.15) ** 2)) / (0.25 + sol.gap) };
}

/**
 * Cherche la caméra. À appeler quand toutes les images ont été vues.
 * @param watch         LaneWatch
 * @param opts.poses    images suivies : [{ i, pts }], points en pixels de la vidéo
 * @param opts.height   taille de l'athlète (m), même approximative : elle situe la caméra à 30 % près
 * @param opts.lane     largeur d'un couloir (m)
 * @param opts.picks    réglage à la main : au moins 3 lignes de couloir qui se suivent, [{ i, x0, y0, x1, y1 }] (numéro de
 *                      l'image et morceau de la ligne en pixels de la vidéo) ; elles remplacent la recherche des peignes
 * @param opts.pause    appelée entre deux étapes (avancement de 0 à 1), pour laisser la page respirer
 * @returns { ok: true, keys, best, solutions } ou { ok: false, reason, at } : 'fixe' (la caméra ne pivote pas assez),
 *          'zoom' (vers l'image `at`), 'decor' (décor introuvable d'une image à l'autre), 'lignes' (pas de couloirs droits),
 *          'doute' (rien de sûr), 'corps' (l'athlète aurait une taille impossible), 'perdue' (une partie des images, vers
 *          `at`, ne va pas avec la caméra trouvée)
 */
export async function solveLanes(watch, { poses, height = 1.75, lane = LANE_WIDTH, picks = null, pause = async () => {} }) {
  const at = (p, k) => [p.pts[k * 3] * watch.scale - watch.w / 2, p.pts[k * 3 + 1] * watch.scale - watch.h / 2];
  const observed = new Set(watch.frames);
  const tracked = poses.filter((p) => p.pts && observed.has(p.i));
  if (tracked.length < 10 || watch.keys.length < 4) return { ok: false, reason: 'fixe' };
  // (Sans zoom, le décor en montre 3 % au plus. Jusqu'à 8 %, la distance reste juste à 1 % près ; au-delà, une caméra
  // fausse peut coller aux lignes.)
  if (watch.zoom.max - watch.zoom.min > 0.08) return { ok: false, reason: 'zoom', at: zoomedAt(watch) };

  // 1. Focale, distorsion et rotation des images clés, d'après le décor seul : images clés voisines, puis plus éloignées.
  const f0 = focalFromFlow(watch);
  if (!f0) return { ok: false, reason: 'fixe' };
  await pause(0.1);
  const keys = watch.keys.filter((_, a) => a % Math.ceil(watch.keys.length / 30) === 0);
  const first = chain(watch, f0, 0);
  let pose = { f: f0, k1: 0, cx: 0, cy: 0, R: keys.map((key) => transpose(first.get(key.i))) };
  for (const steps of [[1], [1, 3]]) {
    pose = fitPose(keys, [], decorMatches(watch, keys, pose, steps), pose);
    if (!pose) return { ok: false, reason: 'decor' };
    await pause(steps.length === 1 ? 0.3 : 0.5);
  }

  // Pied le plus bas de chaque image : il suit la ligne de course. Une seule image par endroit où passe le bassin : les
  // secondes d'attente avant le départ, accroupi, ne pèsent pas plus qu'un pas.
  const hips = (p) => [0, 1].map((k) => (at(p, 23)[k] + at(p, 24)[k]) / 2);
  const toHips = (p) => unit(turn(first.get(p.i), ray(eye(f0, 0), ...hips(p))));
  const way = unit(mix(toHips(tracked[tracked.length - 1]), 1, toHips(tracked[0]), -1));
  const places = new Set();
  const feet = [];
  for (const p of tracked) {
    const place = Math.round(dot(toHips(p), way) / 0.004);
    if (places.has(place)) continue;
    places.add(place);
    const [x, y] = p.pts[94] > p.pts[97] ? at(p, 31) : at(p, 32);
    const [hx, hy] = hips(p);
    feet.push({ i: p.i, x, y, hx, hy });
  }
  if (feet.length < 10) return { ok: false, reason: 'fixe' };

  // 2. Direction de la course, lignes rendues parallèles, puis peignes de couloirs possibles.
  const all = everyFrame(watch, keys.map((k) => k.i), pose);
  const nearest = (i) => watch.frames.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a));
  const hand = picks?.map((p) => ({
    i: nearest(p.i),
    x0: p.x0 * watch.scale - watch.w / 2,
    y0: p.y0 * watch.scale - watch.h / 2,
    x1: p.x1 * watch.scale - watch.w / 2,
    y1: p.y1 * watch.scale - watch.h / 2,
  }));
  const run = runDirection(keys, feet, pose, all, hand && vanishing(hand, pose, all));
  const toRun = unit(cross(run.d, run.up)); // de la caméra vers la course, perpendiculairement à elle
  const e = dot(toRun, run.low[run.low.length >> 1]) < 0 ? toRun.map((v) => -v) : toRun;
  const up = dot(cross(e, run.d), run.up) < 0 ? cross(run.d, e) : cross(e, run.d);
  // Axes du monde dans le repère de la chaîne : Y vers la caméra, Z vers le haut (à peu près : la caméra regarde la
  // piste de plus ou moins haut), donc X vers la gauche de la caméra, que ce soit ou non le sens de la course.
  const back = e.map((v) => -v);
  const side = cross(back, up);
  const W = [side[0], back[0], up[0], side[1], back[1], up[1], side[2], back[2], up[2]];
  const matches = decorMatches(watch, keys, pose, [1, 3]);
  pose = fitPose(keys, run.lines, matches, { ...pose, R: pose.R.map((r) => orthonormal(mul3(r, W))) });
  if (!pose) return { ok: false, reason: 'lignes' };
  // (Le bassin n'est jamais plus haut que debout, mais souvent plus bas, au départ surtout : on lit les images où il est haut.)
  const hip = run.hips.map((r) => dot(r, up) / dot(r, e)).sort((p, q) => p - q)[Math.floor(0.8 * (run.hips.length - 1))];
  let starts;
  let aligned = pose.R;
  if (hand) starts = fromPicks(hand, pose, everyFrame(watch, keys.map((k) => k.i), pose), lane, (0.46 * height) / hip);
  else {
    const found = combs(keys, run.lines, pose, hip, lane, height);
    aligned = found.R;
    starts = found.starts.map((s) => ({ g: s.g, h: s.D * Math.sin(s.g), y: s.D * Math.cos(s.g) + s.s }));
  }
  if (!starts.length) return { ok: false, reason: 'lignes' };
  await pause(0.65);

  // 3. Chaque peigne est ajusté sur les lignes et le décor.
  const solutions = [];
  const body = new Map(tracked.map((p) => [p.i, Array.from({ length: 33 }, (_, k) => at(p, k))]));
  for (const s of starts) {
    // La piste est inclinée de g sous le rayon qui va de la caméra à la course.
    const tilt = [1, 0, 0, 0, Math.cos(s.g), -Math.sin(s.g), 0, Math.sin(s.g), Math.cos(s.g)];
    const fit = fitCamera(keys, matches, {
      ...pose,
      y: s.y,
      h: s.h,
      R: aligned.map((r) => mul3(r, transpose(tilt))),
    }, lane);
    // (Des départs voisins mènent souvent à la même caméra, à un couloir près.)
    const known = fit && solutions.some((q) => Math.abs(q.h - fit.h) < 0.02 * fit.h && Math.abs(q.f - fit.f) < 0.01 * fit.f);
    if (fit && !known) solutions.push({ ...fit, ...rate(keys, body, fit, lane, height) });
    await pause(0.65 + (0.35 * (starts.indexOf(s) + 1)) / starts.length);
  }
  if (!solutions.length) return { ok: false, reason: 'lignes' };
  // (Réglage à la main : les lignes touchées se suivent. Le calcul n'a pas le droit d'en décider autrement.)
  if (hand) for (const q of solutions) q.asked = inOrder(hand, everyFrame(watch, keys.map((k) => k.i), q), q, lane);
  solutions.sort((a, b) => !!b.asked - !!a.asked || b.score - a.score);
  const best = solutions[0];
  const other = solutions.find((q) => q !== best && !(Math.abs(Math.log(q.length / best.length)) < 0.03)); // à distance égale, pas de doute
  const found = hand ? best.asked && best.gap < 1 && best.points > 200 : // les lignes sont connues : il suffit de les retrouver
    best.gap < 0.7 && best.points > 400 && best.share > 0.75 && best.lanes >= 4 && // assez de lignes, à leur place
    !(other && other.score > 0.5 * best.score); // et une seule solution
  // Un athlète bien trop petit ou trop grand : une ligne sur deux a été prise, ou d'autres lignes que celles des couloirs.
  const grown = !(Math.abs(Math.log(best.body / height)) > 0.4);
  const result = { ok: false, keys: keys.map((k) => k.i), solutions, best };
  const none = best.lanes < 2 || best.points < 100; // des bouts de décor, pas des couloirs
  if (!found) return { ...result, reason: none ? 'lignes' : 'doute' };
  if (!grown) return { ...result, reason: 'corps' };
  const lost = unexplained(watch, keys, best, lane);
  if (!lost.length) return { ...result, ok: true };
  return { ...result, reason: 'perdue', at: lost[lost.length >> 1] };
}

/** Image où le zoom est à mi-chemin entre ses deux extrêmes. */
function zoomedAt({ frames, zoom }) {
  const middle = (zoom.min + zoom.max) / 2;
  const k = zoom.trail.findIndex((z, j) => j && (z - middle) * (zoom.trail[j - 1] - middle) <= 0);
  return frames[Math.max(0, k)];
}

/**
 * Images clés que la caméra trouvée n'explique ni par leurs lignes, ni par le décor partagé avec une image expliquée. Le
 * calcul écarte ce qui ne colle pas : il peut réussir sur presque toute la course alors que la caméra a zoomé au début.
 */
function unexplained(watch, keys, sol, lane) {
  const last = GATES.length - 1;
  const lens = { f: sol.f, k1: sol.k1, cx: sol.cx, cy: sol.cy };
  const sure = keys.map((key, a) => {
    const missed = { points: 0 };
    const n = laneOf({ ...lens, C: [0, sol.y, sol.h], R: sol.R[a] }, key.lines, lane, -1, 8, GATES[last] / 2, DRIFT[last], missed).length;
    return n >= 40 && n > 0.5 * (n + missed.points); // (caméra juste : plus de 79 % ; déplacée ou zoomée : moins de 38 %)
  });
  const links = decorMatches(watch, keys, sol, [1]).filter(({ a, b, m }) => {
    const M = mul3(sol.R[b], transpose(sol.R[a]));
    let good = 0;
    for (let k = 0; k < m.length; k += 4) {
      const p = see(sol.f, sol.k1, turn(M, ray({ ...lens, R: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, m[k], m[k + 1])));
      if (Math.hypot(p[0] + sol.cx - m[k + 2], p[1] + sol.cy - m[k + 3]) < 2) good++;
    }
    return good >= 8 && good > 0.3 * (m.length / 4); // (au hasard : moins de 15 %)
  });
  for (let again = true; again; ) {
    again = false;
    for (const { a, b } of links) {
      if (sure[a] === sure[b]) continue;
      sure[a] = sure[b] = again = true;
    }
  }
  return keys.filter((_, a) => !sure[a]).map((key) => key.i);
}

/** Les lignes touchées tombent-elles sur des couloirs qui se suivent ? */
function inOrder(picks, R, sol, lane) {
  const at = picks.map((p) => {
    const cam = { f: sol.f, k1: sol.k1, cx: sol.cx, cy: sol.cy, C: [0, sol.y, sol.h], R: R.get(p.i) };
    return (onGround(cam, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2)?.[1] ?? NaN) / lane;
  });
  const first = Math.round(Math.min(...at));
  return at.sort((a, b) => a - b).every((v, k) => Math.abs(v - first - k) < 0.25);
}

/**
 * Caméra de chaque image, en pixels de la vidéo : rotations enchaînées de proche en proche, recalées sur les images clés.
 * @returns Map image → cam (voir camera.js)
 */
export function laneCameras(watch, keys, sol) {
  const { scale } = watch;
  const base = {
    f: sol.f / scale,
    k1: sol.k1,
    cx: (sol.cx + watch.w / 2) / scale,
    cy: (sol.cy + watch.h / 2) / scale,
    C: [0, sol.y, sol.h],
  };
  const seen = everyFrame(watch, keys, sol);
  const out = new Map();
  watch.frames.forEach((i, k) => {
    const next = watch.frames[k + 1] ?? i + 1;
    // (À haute cadence, toutes les images ne sont pas observées : la caméra tourne régulièrement de l'une à l'autre.)
    for (let j = i; j < next; j++) out.set(j, { ...base, R: j === i || !seen.has(next) ? seen.get(i) : between(seen.get(i), seen.get(next), (j - i) / (next - i)) });
  });
  return out;
}

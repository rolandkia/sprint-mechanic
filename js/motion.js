// Mouvement de la caméra entre deux images, estimé sur le décor (piste, lignes, tribunes…).
// Sert à « stabiliser » une vidéo filmée à la main : on ramène tout dans le repère d'une image de référence.
// Modèle : similitude sans rotation  p_précédente = s · p_courante + t  (zoom + translation).
// Méthode : blocs texturés répartis sur l'image (hors athlètes), recherchés dans l'image précédente
// (grossier puis fin, précision sous-pixel), puis ajustement robuste (on ignore les blocs aberrants).
// On cherche autour du mouvement de l'image d'avant. Quand les blocs ne s'accordent plus sur rien (panoramique très
// rapide, arrêt brusque, image en double), on repart de zéro : recherche large, votes de tous les blocs.

/** Niveaux de gris (Float32Array) à partir d'un ImageData. */
export function toGray(img) {
  const { data, width, height } = img;
  const g = new Float32Array(width * height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  return g;
}

/** Image réduite de moitié (moyenne par blocs de 2 × 2). */
export function half(g, w, h) {
  const w2 = w >> 1;
  const h2 = h >> 1;
  const out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    for (let x = 0; x < w2; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * w2 + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) / 4;
    }
  }
  return { g: out, w: w2, h: h2 };
}

/** Plus petite valeur propre du tenseur de structure : élevée = bloc texturé dans les 2 directions. */
export function cornerScore(g, w, cx, cy, r) {
  let a = 0;
  let b = 0;
  let c = 0;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const i = y * w + x;
      const gx = g[i + 1] - g[i - 1];
      const gy = g[i + w] - g[i - w];
      a += gx * gx;
      b += gx * gy;
      c += gy * gy;
    }
  }
  const tr = (a + c) / 2;
  return tr - Math.sqrt(Math.max(0, tr * tr - (a * c - b * b)));
}

/** Différence absolue entre blocs, centrée (insensible aux variations de luminosité). */
export function zsad(gc, gp, w, h, cx, cy, px, py, r) {
  if (px - r < 0 || py - r < 0 || px + r >= w || py + r >= h) return Infinity;
  let mc = 0;
  let mp = 0;
  const n = (2 * r + 1) ** 2;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      mc += gc[(cy + y) * w + cx + x];
      mp += gp[(py + y) * w + px + x];
    }
  }
  const d = (mp - mc) / n;
  let s = 0;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) s += Math.abs(gp[(py + y) * w + px + x] - gc[(cy + y) * w + cx + x] - d);
  }
  return s;
}

function bestMatch(gc, gp, w, h, cx, cy, gx, gy, R, r) {
  let best = Infinity;
  let bx = 0;
  let by = 0;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const s = zsad(gc, gp, w, h, cx, cy, cx + gx + dx, cy + gy + dy, r);
      if (s < best) {
        best = s;
        bx = gx + dx;
        by = gy + dy;
      }
    }
  }
  return { dx: bx, dy: by, score: best };
}

function inBoxes(x, y, boxes, margin) {
  return boxes.some((b) => x >= b[0] - margin && x <= b[2] + margin && y >= b[1] - margin && y <= b[3] + margin);
}

function fitSimilarity(pairs) {
  const n = pairs.length;
  let mx = 0, my = 0, px = 0, py = 0;
  for (const p of pairs) {
    mx += p.x / n; my += p.y / n; px += p.px / n; py += p.py / n;
  }
  let num = 0;
  let den = 0;
  for (const p of pairs) {
    const ax = p.x - mx;
    const ay = p.y - my;
    num += ax * (p.px - px) + ay * (p.py - py);
    den += ax * ax + ay * ay;
  }
  let s = den > 1e-6 ? num / den : 1;
  s = Math.min(1.1, Math.max(0.9, s));
  return { s, tx: px - s * mx, ty: py - s * my };
}

const median = (a) => {
  const b = [...a].sort((x, y) => x - y);
  return b.length ? b[b.length >> 1] : 0;
};

// Écart médian (px) entre les blocs et le mouvement trouvé, au-delà duquel ce mouvement ne veut rien dire : 7 au plus
// sur les vidéos suivies sans accroc, 10 à 24 après un décrochage.
const LOST = 8;
// Reprise : un bloc confirme un mouvement à moins de 1,5 px ; il en faut 10, et 10 % des blocs retrouvés (entre deux
// images sans rapport, 5 % au plus tombent d'accord par hasard).
const AGREE = 1.5;
const MIN_AGREE = 10;
const MIN_PART = 0.1;

const miss = (m, p) => Math.hypot(m.s * p.x + m.tx - p.px, m.s * p.y + m.ty - p.py);

/**
 * Décalages les plus probables du décor, sans rien supposer du mouvement : tous les blocs sont comparés à l'image
 * précédente à tous les décalages, jusqu'à un quart de sa largeur et de sa hauteur, et leurs écarts s'additionnent.
 * prev, cur : images réduites au quart (w × h), d'où une précision de 4 px, affinée ensuite.
 */
function wideShifts(prev, cur, w, h, blocks) {
  const r = 3;
  const plain = new Float32Array(w * h);
  // contrast : écart du bloc à une image unie. Rapporté à lui, 0 = bloc identique, 1 = rien de commun. L'écart est
  // plafonné : un bloc absent de l'image précédente (coureur, bord, bandeau de télévision) ne pèse pas plus qu'un autre.
  const list = blocks.map((b) => {
    const [x, y] = [b.x >> 2, b.y >> 2];
    return { x, y, contrast: zsad(cur, plain, w, h, x, y, x, y, r) + 1e-3 };
  });
  const shifts = [];
  for (let dy = -(h >> 2); dy <= h >> 2; dy++) {
    for (let dx = -(w >> 2); dx <= w >> 2; dx++) {
      let cost = 0;
      for (const b of list) cost += Math.min(0.6, zsad(cur, prev, w, h, b.x, b.y, b.x + dx, b.y + dy, r) / b.contrast);
      shifts.push({ dx, dy, cost });
    }
  }
  // Les trois meilleurs, assez différents : des lignes de couloir parallèles se ressemblent à plusieurs décalages.
  const best = [];
  for (const s of shifts.sort((a, b) => a.cost - b.cost)) {
    if (best.some((o) => Math.abs(o.dx - s.dx) <= 3 && Math.abs(o.dy - s.dy) <= 3)) continue;
    if (best.push(s) === 3) break;
  }
  return best.map((s) => ({ tx: 4 * s.dx, ty: 4 * s.dy }));
}

/**
 * Mouvement de caméra entre l'image précédente et l'image courante (mêmes dimensions w×h).
 * @param exclude  rectangles [x0, y0, x1, y1] à ignorer (athlètes), en pixels de ces images
 * @param guess    mouvement attendu { tx, ty } (celui de l'image précédente)
 * @returns { s, tx, ty, inliers, ok }  avec p_précédente = s·p_courante + t ; ok faux : décor pas retrouvé, le
 *          mouvement attendu est rendu tel quel, sans zoom
 */
export function estimateMotion(prev, cur, w, h, { exclude = [], guess = { tx: 0, ty: 0 } } = {}) {
  const P1 = half(prev, w, h);
  const C1 = half(cur, w, h);
  const r0 = 7;
  const r1 = 4;
  const R1 = 14;
  const step = Math.max(14, Math.round(Math.min(w, h) / 18));
  const margin = r0 + 2 * R1 + 4;

  // Blocs candidats : grille régulière, on garde les plus texturés.
  const cand = [];
  for (let y = margin; y < h - margin; y += step) {
    for (let x = margin; x < w - margin; x += step) {
      if (inBoxes(x, y, exclude, r0 + 2)) continue;
      cand.push({ x, y, score: cornerScore(cur, w, x, y, r0) });
    }
  }
  const lost = { s: 1, tx: guess.tx, ty: guess.ty, inliers: 0, ok: false };
  if (cand.length < 6) return lost;
  const scores = cand.map((c) => c.score);
  const thr = Math.max(50, median(scores) * 0.5);
  const textured = cand.filter((c) => c.score > thr).sort((a, b) => b.score - a.score);
  if (textured.length < 6) return lost;

  // Blocs retrouvés dans l'image précédente, à 2 × R pixels au plus du décalage `start`.
  const match = (blocks, start, R) => {
    const pairs = [];
    const gx1 = Math.round(start.tx / 2);
    const gy1 = Math.round(start.ty / 2);
    for (const b of blocks) {
      // Grossier (demi-résolution, large fenêtre de recherche) puis fin (pleine résolution).
      const c = bestMatch(C1.g, P1.g, C1.w, C1.h, b.x >> 1, b.y >> 1, gx1, gy1, R, r1);
      if (!Number.isFinite(c.score)) continue;
      const f = bestMatch(cur, prev, w, h, b.x, b.y, 2 * c.dx, 2 * c.dy, 2, r0);
      if (!Number.isFinite(f.score)) continue;
      // Précision sous-pixel : parabole sur les scores voisins.
      const sub = (m, z, p) => (Number.isFinite(m) && Number.isFinite(p) && m + p - 2 * z > 1e-6 ? (0.5 * (m - p)) / (m + p - 2 * z) : 0);
      const at = (dx, dy) => zsad(cur, prev, w, h, b.x, b.y, b.x + f.dx + dx, b.y + f.dy + dy, r0);
      const ox = sub(at(-1, 0), f.score, at(1, 0));
      const oy = sub(at(0, -1), f.score, at(0, 1));
      pairs.push({ x: b.x, y: b.y, px: b.x + f.dx + Math.max(-0.5, Math.min(0.5, ox)), py: b.y + f.dy + Math.max(-0.5, Math.min(0.5, oy)) });
    }
    return pairs;
  };

  const pairs = match(textured.slice(0, 70), guess, R1);
  if (pairs.length >= 6) {
    // Ajustement robuste : départ = translation médiane, puis similitude sur les blocs cohérents.
    let m = { s: 1, tx: median(pairs.map((p) => p.px - p.x)), ty: median(pairs.map((p) => p.py - p.y)) };
    let inl = pairs;
    for (let it = 0; it < 4; it++) {
      const res = pairs.map((p) => miss(m, p));
      const lim = Math.max(0.75, 2.5 * median(res));
      inl = pairs.filter((_, k) => res[k] < lim);
      if (inl.length < 6) break;
      m = fitSimilarity(inl);
    }
    // La tolérance suit l'écart médian : plus les blocs se contredisent, plus elle en accepte. Leur nombre ne prouve
    // donc rien, seul l'écart dit si le mouvement est bon.
    if (inl.length >= 6 && median(pairs.map((p) => miss(m, p))) <= LOST) return { ...m, inliers: inl.length, ok: true };
  }

  // Décrochage. Un mouvement faux rendu ici servirait de point de départ à l'image suivante, et l'estimation ne
  // reviendrait jamais : on repart des décalages probables, et le plus confirmé par les blocs l'emporte.
  let best = lost;
  const P2 = half(P1.g, P1.w, P1.h);
  const C2 = half(C1.g, C1.w, C1.h);
  for (const shift of wideShifts(P2.g, C2.g, C2.w, C2.h, textured)) {
    const found = match(textured, shift, 5);
    let m = { s: 1, ...shift };
    for (const tol of [8, 4, 2, AGREE, AGREE]) {
      const inl = found.filter((p) => miss(m, p) < tol);
      if (inl.length < 6) break;
      m = fitSimilarity(inl);
    }
    const inliers = found.filter((p) => miss(m, p) < AGREE).length;
    if (inliers >= Math.max(MIN_AGREE, MIN_PART * found.length) && inliers > best.inliers) best = { ...m, inliers, ok: true };
    if (inliers > found.length / 2) break;
  }
  return best;
}

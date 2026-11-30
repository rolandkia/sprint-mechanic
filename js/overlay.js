// Dessins par-dessus la vidéo : calibration, squelette, appuis.
// Toutes les coordonnées reçues sont en pixels de la vidéo ; `k` convertit en pixels du canvas.

import { applyH } from './geometry.js';

export const COLORS = {
  G: '#3d8bf0', // pied / côté gauche (bleu)
  D: '#22c58b', // pied / côté droit (vert d'eau ; l'orange est réservé aux actions)
  unknown: '#b9b8b1',
  calib: '#ffd34d',
  grid: 'rgba(255, 255, 255, 0.55)',
  target: '#ffffff',
};

const BONES_LEFT = [[11, 13], [13, 15], [11, 23], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31]];
const BONES_RIGHT = [[12, 14], [14, 16], [12, 24], [24, 26], [26, 28], [28, 30], [30, 32], [28, 32]];
const BONES_MID = [[11, 12], [23, 24]];

function label(ctx, text, x, y, { color = '#fff', bg = 'rgba(11,11,11,0.72)', align = 'center' } = {}) {
  ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
  const w = ctx.measureText(text).width + 10;
  const h = 18;
  let bx = align === 'center' ? x - w / 2 : x;
  bx = Math.max(2, Math.min(ctx.canvas.width / (window.devicePixelRatio || 1) - w - 2, bx));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(bx, y - h / 2, w, h, 4);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 5, y + 0.5);
}

/** Projette un point de la piste (m) dans l'image, ou null s'il est derrière la caméra. */
function worldToImage(Hinv, X, Y, refSign) {
  const w = Hinv[6] * X + Hinv[7] * Y + Hinv[8];
  if (Math.sign(w) !== refSign || Math.abs(w) < 1e-9) return null;
  return applyH(Hinv, X, Y);
}

/**
 * Calibration : les points cliqués et, si elle est complète, une grille au sol tous les mètres
 * (pour vérifier d'un coup d'œil que la calibration colle aux marquages de la piste).
 */
export function drawCalibration(ctx, k, { points, Hinv, d1, d2, width }) {
  if (Hinv) {
    const refSign = Math.sign(Hinv[6] * d1 + Hinv[7] * 0 + Hinv[8]);
    const xMin = Math.floor(Math.min(d1, d2)) - 10;
    const xMax = Math.ceil(Math.max(d1, d2)) + 10;
    const seg = (X0, Y0, X1, Y1) => {
      const a = worldToImage(Hinv, X0, Y0, refSign);
      const b = worldToImage(Hinv, X1, Y1, refSign);
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(a[0] * k, a[1] * k);
      ctx.lineTo(b[0] * k, b[1] * k);
      ctx.stroke();
    };
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.grid;
    for (let X = xMin; X <= xMax; X++) {
      ctx.globalAlpha = X % 5 === 0 ? 0.9 : 0.4;
      seg(X, 0, X, width);
    }
    ctx.globalAlpha = 0.8;
    // Lignes de couloir, découpées en tronçons (la perspective peut couper loin de la caméra).
    for (let X = xMin; X < xMax; X++) {
      seg(X, 0, X + 1, 0);
      seg(X, width, X + 1, width);
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.calib;
    seg(d1, 0, d1, width);
    seg(d2, 0, d2, width);
    for (const X of [d1, d2]) {
      const p = worldToImage(Hinv, X, width, refSign);
      if (p) label(ctx, `${String(X).replace('.', ',')} m`, p[0] * k, p[1] * k - 16, { color: '#111', bg: COLORS.calib });
    }
  }
  if (points.length > 1) {
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = COLORS.calib;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p[0] * k, p[1] * k) : ctx.moveTo(p[0] * k, p[1] * k)));
    if (points.length === 4) ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
  }
  points.forEach((p, i) => {
    const x = p[0] * k;
    const y = p[1] * k;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.calib;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#111';
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, y + 0.5);
  });
}

export function drawSkeleton(ctx, k, pts) {
  if (!pts) return;
  const vis = (i) => pts[i * 3 + 2] > 0.2;
  const line = (bones, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const [a, b] of bones) {
      if (!vis(a) || !vis(b)) continue;
      ctx.beginPath();
      ctx.moveTo(pts[a * 3] * k, pts[a * 3 + 1] * k);
      ctx.lineTo(pts[b * 3] * k, pts[b * 3 + 1] * k);
      ctx.stroke();
    }
  };
  ctx.globalAlpha = 0.95;
  line(BONES_MID, 'rgba(255,255,255,0.85)');
  line(BONES_LEFT, COLORS.G);
  line(BONES_RIGHT, COLORS.D);
  // Pointes de pied (le point utilisé pour détecter les appuis).
  for (const [i, c] of [[31, COLORS.G], [32, COLORS.D]]) {
    if (!vis(i)) continue;
    ctx.beginPath();
    ctx.arc(pts[i * 3] * k, pts[i * 3 + 1] * k, 5, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * Appuis détectés : passés en plein, futurs en transparence, appui en cours mis en valeur.
 * toImage convertit une position du repère stabilisé vers l'image affichée (caméra mobile).
 */
export function drawContacts(ctx, k, contacts, realTime, toImage = (x, y) => [x, y]) {
  const w = ctx.canvas.width / (window.devicePixelRatio || 1);
  const h = ctx.canvas.height / (window.devicePixelRatio || 1);
  for (const c of contacts) {
    if (!Number.isFinite(c.px)) continue;
    const [ix, iy] = toImage(c.px, c.py);
    const x = ix * k;
    const y = iy * k;
    if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
    const active = realTime >= c.td && realTime <= c.to;
    const past = realTime >= c.td;
    ctx.globalAlpha = active || past ? 1 : 0.35;
    ctx.beginPath();
    ctx.arc(x, y, active ? 9 : 6, 0, Math.PI * 2);
    ctx.fillStyle = COLORS[c.foot] || COLORS.unknown;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    if (past || active) label(ctx, String(c.index), x, y + 20);
  }
  ctx.globalAlpha = 1;
}

export function drawTarget(ctx, k, p) {
  if (!p) return;
  const x = p[0] * k;
  const y = p[1] * k;
  ctx.strokeStyle = COLORS.target;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.moveTo(x - 22, y);
  ctx.lineTo(x - 8, y);
  ctx.moveTo(x + 8, y);
  ctx.lineTo(x + 22, y);
  ctx.moveTo(x, y - 22);
  ctx.lineTo(x, y - 8);
  ctx.moveTo(x, y + 8);
  ctx.lineTo(x, y + 22);
  ctx.stroke();
}

/** Fenêtre de recherche de l'athlète pendant l'analyse (ou cadre tracé à la souris). */
export function drawBox(ctx, k, x0, y0, x1, y1, { dashed = true, label: text } = {}) {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  if (dashed) ctx.setLineDash([6, 4]);
  ctx.strokeRect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k);
  ctx.restore();
  if (text) label(ctx, text, x0 * k, y0 * k - 12, { align: 'left' });
}

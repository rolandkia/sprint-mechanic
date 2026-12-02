// Dessins par-dessus la vidéo : calibration, squelette, appuis.
// Toutes les coordonnées reçues sont en pixels de la vidéo ; `k` convertit en pixels du canvas.
// Quand on zoome, `k` grandit et le contexte est décalé : seule la partie visible apparaît.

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
const ACTION = '#d93a1e'; // couleur des actions de l'interface : ici, « touche ce cadre »

/** Zone visible du canvas, dans les coordonnées de dessin (tient compte du zoom). */
function visible(ctx) {
  const dpr = window.devicePixelRatio || 1;
  const t = ctx.getTransform();
  const x0 = -t.e / dpr;
  const y0 = -t.f / dpr;
  return { x0, y0, x1: x0 + ctx.canvas.width / dpr, y1: y0 + ctx.canvas.height / dpr };
}

function label(ctx, text, x, y, { color = '#fff', bg = 'rgba(11,11,11,0.72)', align = 'center' } = {}) {
  ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
  const w = ctx.measureText(text).width + 10;
  const h = 18;
  let bx = align === 'center' ? x - w / 2 : x;
  const v = visible(ctx);
  bx = Math.max(v.x0 + 2, Math.min(v.x1 - w - 2, bx));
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
  const v = visible(ctx);
  for (const c of contacts) {
    if (!Number.isFinite(c.px)) continue;
    const [ix, iy] = toImage(c.px, c.py);
    const x = ix * k;
    const y = iy * k;
    if (x < v.x0 || y < v.y0 || x > v.x1 || y > v.y1) continue;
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

/** Coureurs trouvés sur l'image, numérotés de gauche à droite : on touche le sien pour le désigner. */
export function drawPeople(ctx, k, people) {
  const v = visible(ctx);
  people.forEach((p, i) => {
    const pad = 0.06 * p.size;
    const x0 = (p.box[0] - pad) * k;
    const y0 = (p.box[1] - pad) * k;
    const x1 = (p.box[2] + pad) * k;
    const y1 = (p.box[3] + pad) * k;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 6);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.5)';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    // Pastille numérotée posée au-dessus du cadre, pour ne pas cacher le coureur
    // (gardée dans l'image s'il touche le bord).
    const r = 11;
    const bx = Math.max(v.x0 + r + 2, Math.min(v.x1 - r - 2, (x0 + x1) / 2));
    const by = Math.max(v.y0 + r + 2, Math.min(v.y1 - r - 2, y0 - r - 3));
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = ACTION;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '800 13px Barlow, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), bx, by + 0.5);
    ctx.restore();
  });
}

/**
 * Angles de la technique sur le squelette affiché (pendant un appui vu de côté) : tronc et tibia
 * par rapport à la verticale, cuisse libre par rapport à la verticale descendante, et distance
 * horizontale entre l'aplomb du bassin et le milieu du pied d'appui.
 * values : { trunk, shin, thigh } en degrés, cm en centimètres (ou NaN).
 */
export function drawTechnique(ctx, k, pts, { stance }) {
  if (!pts) return;
  const P = (i) => [pts[i * 3] * k, pts[i * 3 + 1] * k];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const legs = { L: { hip: 23, knee: 25, ankle: 27, toe: 31 }, R: { hip: 24, knee: 26, ankle: 28, toe: 32 } };
  const st = legs[stance];
  const sw = legs[stance === 'L' ? 'R' : 'L'];
  const hip = mid(P(23), P(24));
  const shoulders = mid(P(11), P(12));
  const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ACCENT = COLORS.calib;

  // Repère vertical pointillé depuis `o`, puis arc jusqu'au segment o → p (les valeurs sont dans l'encadré).
  const mark = (o, p, down) => {
    const L = len(o, p);
    if (!(L > 8)) return;
    const ref = down ? Math.PI / 2 : -Math.PI / 2;
    const a = Math.atan2(p[1] - o[1], p[0] - o[0]);
    let d = a - ref;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const r = Math.max(16, 0.42 * L);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(o[0], o[1]);
    ctx.lineTo(o[0], o[1] + (down ? 1 : -1) * 0.8 * L);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(o[0], o[1]);
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(o[0], o[1], r, ref, ref + d, d < 0);
    ctx.stroke();
    ctx.restore();
  };

  mark(hip, shoulders, false);
  mark(P(st.ankle), P(st.knee), false);
  mark(P(sw.hip), P(sw.knee), true);

  // Pied devant (ou derrière) le bassin : aplomb du bassin jusqu'au sol, puis écart horizontal.
  const foot = mid(P(st.ankle), P(st.toe));
  const groundY = Math.max(P(st.toe)[1], P(st.ankle)[1]) + 6;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(hip[0], hip[1]);
  ctx.lineTo(hip[0], groundY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(hip[0], groundY);
  ctx.lineTo(foot[0], groundY);
  ctx.stroke();
  ctx.restore();
}

/**
 * Encadré des mesures du pas en cours, en haut à gauche de la partie visible de la vidéo (lisible même si
 * l'athlète est petit à l'image) : un titre, puis des lignes « libellé  valeur ».
 * rows : [[libellé, valeur]] ; les valeurs sont déjà mises en forme.
 */
export function drawStepBox(ctx, { title = '', rows = [] }) {
  if (!title && !rows.length) return;
  const v = visible(ctx);
  // Petite vidéo (téléphone) : texte resserré pour ne pas la couvrir.
  const small = v.y1 - v.y0 < 300;
  const fs = small ? 10.5 : 12.5;
  const lh = small ? 14 : 18;
  const pad = small ? 7 : 9;
  ctx.save();
  const labelFont = `600 ${fs}px Barlow, system-ui, sans-serif`;
  const valueFont = `800 ${fs}px Barlow, system-ui, sans-serif`;
  ctx.font = labelFont;
  const wLabel = Math.max(0, ...rows.map((r) => ctx.measureText(r[0]).width));
  ctx.font = valueFont;
  const wValue = Math.max(0, ...rows.map((r) => ctx.measureText(r[1]).width));
  const wTitle = title ? ctx.measureText(title).width : 0;
  const gap = small ? 8 : 12;
  const w = Math.max(wTitle, wLabel + gap + wValue) + 2 * pad + 6;
  const h = (rows.length + (title ? 1 : 0)) * lh + 2 * pad - 2;
  const x = v.x0 + (small ? 6 : 10);
  const y = v.y0 + (small ? 6 : 10);
  ctx.fillStyle = 'rgba(31, 27, 22, 0.82)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, small ? 9 : 11);
  ctx.fill();
  ctx.textBaseline = 'middle';
  let line = 0;
  const lineY = () => y + pad - 1 + lh * (line++ + 0.5);
  if (title) {
    ctx.font = valueFont;
    ctx.fillStyle = COLORS.calib;
    ctx.textAlign = 'left';
    ctx.fillText(title, x + pad + 3, lineY());
  }
  for (const [label, value] of rows) {
    const yy = lineY();
    ctx.font = labelFont;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + pad + 3, yy);
    ctx.font = valueFont;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'right';
    ctx.fillText(value, x + w - pad - 3, yy);
  }
  ctx.restore();
}

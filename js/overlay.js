// Dessins par-dessus la vidéo : calibration, squelette, appuis.
// Toutes les coordonnées reçues sont en pixels de la vidéo ; `k` convertit en pixels du canvas.
// Quand on zoome, `k` grandit et le contexte est décalé : seule la partie visible apparaît.

import { project } from './camera.js';
import { applyH } from './geometry.js';
import { inLang } from './i18n.js';

// Bleu et orange : le couple de pieds qu'un daltonien distingue le mieux, plus clair ici que sur la page.
// Tout trait posé sur l'image est bordé de noir : il reste visible sur la piste, l'herbe et un fond blanc.
export const COLORS = {
  G: '#4aa3ff', // pied / côté gauche
  D: '#ff9a2e', // pied / côté droit
  unknown: '#b9b8b1',
  calib: '#e3ff2b', // repères posés par l'utilisateur ou mesurés par l'app (le jaune fluo de l'interface)
  badgeInk: '#0b0c0e',
  target: '#ffffff',
  casing: 'rgba(11, 12, 14, 0.78)',
};

const BONES_LEFT = [[11, 13], [13, 15], [11, 23], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31]];
const BONES_RIGHT = [[12, 14], [14, 16], [12, 24], [24, 26], [26, 28], [28, 30], [30, 32], [28, 32]];
const BONES_MID = [[11, 12], [23, 24]];

/** Trace le chemin courant bordé de noir : le liseré d'abord, la couleur par-dessus. */
function strokeCased(ctx, color, width, edge = 1.75) {
  const dash = ctx.getLineDash();
  ctx.setLineDash([]);
  ctx.lineWidth = width + 2 * edge;
  ctx.strokeStyle = COLORS.casing;
  ctx.stroke();
  ctx.setLineDash(dash);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** Pastille de couleur cerclée de blanc, l'ensemble bordé de noir. */
function ringedDot(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = 5;
  ctx.strokeStyle = COLORS.casing;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

/**
 * Zone visible du canvas, dans les coordonnées de dessin (tient compte du zoom). L'échelle du contexte est la
 * densité de pixels de l'écran, ou celle du fichier pour une vidéo exportée.
 */
function visible(ctx) {
  const t = ctx.getTransform();
  const x0 = -t.e / t.a;
  const y0 = -t.f / t.d;
  return { x0, y0, x1: x0 + ctx.canvas.width / t.a, y1: y0 + ctx.canvas.height / t.d };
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
    // Deux passes, un bord noir puis le jaune : la grille se lit sur la piste claire comme dans l'ombre.
    for (const [color, edge] of [[COLORS.casing, 2], [COLORS.calib, 0]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 + edge;
      for (let X = xMin; X <= xMax; X++) {
        ctx.globalAlpha = X % 5 === 0 ? 0.9 : 0.45;
        seg(X, 0, X, width);
      }
      ctx.globalAlpha = 0.9;
      // Lignes de couloir, découpées en tronçons (la perspective peut couper loin de la caméra).
      for (let X = xMin; X < xMax; X++) {
        seg(X, 0, X + 1, 0);
        seg(X, width, X + 1, width);
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2 + edge;
      seg(d1, 0, d1, width);
      seg(d2, 0, d2, width);
    }
    for (const X of [d1, d2]) {
      const p = worldToImage(Hinv, X, width, refSign);
      if (p) label(ctx, `${String(X).replace('.', inLang(',', '.'))} m`, p[0] * k, p[1] * k - 16, { color: '#111', bg: COLORS.calib });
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

/**
 * Couloirs retrouvés par le calcul, redessinés sur l'image : ils doivent tomber sur les lignes de la piste.
 * Sur le couloir de l'athlète, un trait par mètre depuis son premier appui, et la distance tous les 5 m.
 * @param cam    caméra de cette image (voir js/camera.js)
 * @param first, last  rangs des lignes, espacées de `lane` mètres
 * @param run    { line, origin, sense } : ligne de course, premier appui et sens de la course ; null : pas de distances
 */
export function drawLanes(ctx, k, { cam, lane, first, last, run, length = 0 }) {
  const v = visible(ctx);
  const near = (p) => p && p[0] * k > v.x0 - 400 && p[0] * k < v.x1 + 400 && p[1] * k > v.y0 - 400 && p[1] * k < v.y1 + 400;
  const path = (points) => {
    ctx.beginPath();
    let on = false;
    for (const p of points) {
      if (near(p)) {
        if (on) ctx.lineTo(p[0] * k, p[1] * k);
        else ctx.moveTo(p[0] * k, p[1] * k);
        on = true;
      } else on = false;
    }
    ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = COLORS.calib;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.85;
  // D'un bout à l'autre de la course, avec un peu de marge : au-delà, la ligne droite s'arrête peut-être.
  const ends = run ? [run.origin - run.sense * 5, run.origin + run.sense * (length + 5)] : [cam.C[0] - 40, cam.C[0] + 40];
  for (let j = first; j <= last; j++) {
    const points = [];
    for (let u = 0; u <= 60; u++) points.push(project(cam, ends[0] + ((ends[1] - ends[0]) * u) / 60, j * lane));
    path(points);
  }
  if (run) {
    const side = Math.floor(run.line / lane) * lane;
    const at = (d, Y) => project(cam, run.origin + run.sense * d, Y);
    for (let d = 0; d <= Math.ceil(length); d++) {
      // (Tous les 5 m, le trait descend d'un couloir de plus : la distance ne tombe pas sur les numéros d'appui.)
      const [a, b] = [at(d, side), at(d, side + (d % 5 ? 1 : 2) * lane)];
      if (!near(a) || !near(b)) continue;
      ctx.globalAlpha = d % 5 ? 0.45 : 1;
      ctx.lineWidth = d % 5 ? 1 : 2;
      path([a, b]);
      // (Repère sorti de l'image : rien à écrire. L'étiquette serait ramenée au bord, par-dessus celles des autres.)
      const seen = b[0] * k > v.x0 && b[0] * k < v.x1;
      if (d % 5 === 0 && seen) label(ctx, `${d} m`, b[0] * k, b[1] * k + 12, { color: '#111', bg: COLORS.calib });
    }
  }
  ctx.restore();
}

/** Lignes de couloir touchées par l'utilisateur, numérotées. */
export function drawPicks(ctx, k, picks) {
  picks.forEach((p, i) => {
    ctx.strokeStyle = COLORS.calib;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x0 * k, p.y0 * k);
    ctx.lineTo(p.x1 * k, p.y1 * k);
    ctx.stroke();
    label(ctx, String(i + 1), ((p.x0 + p.x1) / 2) * k, ((p.y0 + p.y1) / 2) * k, { color: '#111', bg: COLORS.calib });
  });
}

export function drawSkeleton(ctx, k, pts) {
  if (!pts) return;
  const vis = (i) => pts[i * 3 + 2] > 0.2;
  const line = (bones, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of bones) {
      if (!vis(a) || !vis(b)) continue;
      ctx.moveTo(pts[a * 3] * k, pts[a * 3 + 1] * k);
      ctx.lineTo(pts[b * 3] * k, pts[b * 3 + 1] * k);
    }
    ctx.stroke();
  };
  // Le liseré de tous les segments d'abord : il ne recouvre jamais une couleur là où deux segments se croisent.
  line([...BONES_MID, ...BONES_LEFT, ...BONES_RIGHT], COLORS.casing, 7);
  line(BONES_MID, '#ffffff', 3.5);
  line(BONES_LEFT, COLORS.G, 3.5);
  line(BONES_RIGHT, COLORS.D, 3.5);
  // Pointes de pied (le point utilisé pour détecter les appuis).
  for (const [i, c] of [[31, COLORS.G], [32, COLORS.D]]) {
    if (vis(i)) ringedDot(ctx, pts[i * 3] * k, pts[i * 3 + 1] * k, 5, c);
  }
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
    ringedDot(ctx, x, y, active ? 9 : 6, COLORS[c.foot] || COLORS.unknown);
    if (past || active) label(ctx, String(c.index), x, y + 20);
  }
  ctx.globalAlpha = 1;
}

export function drawTarget(ctx, k, p) {
  if (!p) return;
  const x = p[0] * k;
  const y = p[1] * k;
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
  strokeCased(ctx, COLORS.target, 2);
}

/** Fenêtre de recherche de l'athlète pendant l'analyse (ou cadre tracé à la souris). */
export function drawBox(ctx, k, x0, y0, x1, y1, { dashed = true, label: text } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k);
  if (dashed) ctx.setLineDash([6, 4]);
  strokeCased(ctx, '#ffffff', 1.5, 1.25);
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
    strokeCased(ctx, '#fff', 2, 1.5);
    // Pastille numérotée posée au-dessus du cadre, pour ne pas cacher le coureur
    // (gardée dans l'image s'il touche le bord).
    const r = 12;
    const bx = Math.max(v.x0 + r + 2, Math.min(v.x1 - r - 2, (x0 + x1) / 2));
    const by = Math.max(v.y0 + r + 2, Math.min(v.y1 - r - 2, y0 - r - 3));
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.calib;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.badgeInk;
    ctx.stroke();
    ctx.fillStyle = COLORS.badgeInk;
    ctx.font = '700 14px Barlow, system-ui, sans-serif';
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

  // Repère vertical pointillé depuis `o`, puis arc jusqu'au segment o → p (les valeurs sont dans la fiche sous la vidéo).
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
    ctx.beginPath();
    ctx.moveTo(o[0], o[1]);
    ctx.lineTo(p[0], p[1]);
    strokeCased(ctx, ACCENT, 3);
    ctx.beginPath();
    ctx.arc(o[0], o[1], r, ref, ref + d, d < 0);
    strokeCased(ctx, ACCENT, 2, 1.25);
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
  ctx.beginPath();
  ctx.moveTo(hip[0], groundY);
  ctx.lineTo(foot[0], groundY);
  strokeCased(ctx, ACCENT, 3);
  ctx.restore();
}

// Hachures des obstacles peints : la zone reste lisible (on voit encore ce qu'on a peint) sans se confondre
// avec un cadre de coureur.
let hatch = null;
function hatchPattern(ctx) {
  if (hatch) return hatch;
  const c = document.createElement('canvas');
  c.width = c.height = 10;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(11, 11, 11, 0.42)';
  g.fillRect(0, 0, 10, 10);
  g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-2, 12);
  g.lineTo(12, -2);
  g.moveTo(-2, 2);
  g.lineTo(2, -2);
  g.moveTo(8, 12);
  g.lineTo(12, 8);
  g.stroke();
  hatch = ctx.createPattern(c, 'repeat');
  return hatch;
}

/**
 * Obstacles peints (mur, tapis, panneau…) : zones hachurées. zones : [[{ x, y, r }]] en pixels vidéo.
 * brush : { x, y, r } contour du pinceau sous la souris (ou null).
 */
export function drawObstacles(ctx, k, zones, { brush = null, text = 'obstacle' } = {}) {
  ctx.save();
  let top = null;
  for (const dabs of zones) {
    if (!dabs.length) continue;
    ctx.beginPath();
    for (const c of dabs) {
      ctx.moveTo((c.x + c.r) * k, c.y * k);
      ctx.arc(c.x * k, c.y * k, c.r * k, 0, Math.PI * 2);
    }
    ctx.fillStyle = hatchPattern(ctx);
    ctx.fill('nonzero');
    for (const c of dabs) if (!top || c.y - c.r < top.y - top.r) top = c;
  }
  if (brush) {
    ctx.beginPath();
    ctx.arc(brush.x * k, brush.y * k, brush.r * k, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(11, 11, 11, 0.5)';
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
  ctx.restore();
  if (top && text) label(ctx, text, top.x * k, (top.y - top.r) * k - 12);
}

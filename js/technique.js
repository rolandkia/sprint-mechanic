// Technique de course mesurée sur le squelette : posture à la pose du pied, puis ce qui se passe pendant
// l'appui et le pas qui suit. Module pur (pas de DOM) : il est testé dans tests/technique.test.js.
//
// À la pose du pied :
//  - pied devant le bassin : distance horizontale entre le milieu du pied d'appui et les hanches
//    (un pied posé loin devant freine la course) ;
//  - tibia : inclinaison de la jambe d'appui (genou devant la cheville = penché vers l'avant) ;
//  - tronc : inclinaison des épaules par rapport aux hanches ;
//  - cuisse libre : position du genou de l'autre jambe (devant ou derrière les hanches) ;
//  - genou d'appui : angle hanche-genou-cheville (180° = jambe tendue).
// Pendant l'appui et la foulée : flexion du genou d'appui (« écrasement »), retour du talon libre,
// oscillation verticale du bassin, angle du coude et balancement des bras.
// Angles en degrés ; ceux par rapport à la verticale sont positifs vers l'avant (sens de course).
//
// Tout se lit dans le plan de course (avant / haut). Sans points 3D, c'est le plan de l'image : juste
// seulement si l'athlète est filmé de côté. Avec les points 3D de MediaPipe (frames[i].world), le plan de
// course est orienté d'après l'axe des hanches et des épaules : les mesures ne dépendent plus de l'angle de vue.

import { inLang } from './i18n.js';

// Indices des points MediaPipe utilisés (définis ici pour éviter une dépendance circulaire avec analysis.js).
const SHOULDERS = [11, 12];
const HIPS = [23, 24];
const LEGS = {
  L: { hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  R: { hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
};
const ARMS = {
  L: { shoulder: 11, elbow: 13, wrist: 15 },
  R: { shoulder: 12, elbow: 14, wrist: 16 },
};
const VIS_MIN = 0.2;
const VIS_ARM = 0.5; // un bras caché par le buste est « deviné » par le squelette : on ne le mesure pas
// Largeur apparente épaules/hanches ÷ tronc au-delà de laquelle l'athlète est vu trop en biais
// (environ 30° : les angles y sont grossis de plus de 10 %). De face, elle vaut environ 0,6.
const SIDE_MAX = 0.35;
const SIDE_FRONT = 0.6;
// Hauteur de la hanche debout ≈ 1,08 × (cuisse + jambe) : s'y ajoute la hauteur de la cheville (tables de Winter).
const HIP_HEIGHT = 1.08;
const finite = Number.isFinite;

const pt = (pts, k) => [pts[k * 3], pts[k * 3 + 1]];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (r) => (r * 180) / Math.PI;

function median(values) {
  const a = values.filter(finite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function percentile(values, p) {
  const a = values.filter(finite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const x = p * (a.length - 1);
  const i = Math.floor(x);
  return i + 1 < a.length ? a[i] + (x - i) * (a[i + 1] - a[i]) : a[i];
}

/** Inclinaison (°) du segment a → b par rapport à la verticale montante ; positive si b est devant a. */
function fromUp(a, b, dir) {
  return deg(Math.atan2(dir * (b[0] - a[0]), a[1] - b[1]));
}

/** Inclinaison (°) du segment a → b par rapport à la verticale descendante ; positive si b est devant a. */
function fromDown(a, b, dir) {
  return deg(Math.atan2(dir * (b[0] - a[0]), b[1] - a[1]));
}

/**
 * Vue de côté ? Largeur apparente des épaules et des hanches rapportée à la longueur du tronc :
 * presque nulle de profil (les deux épaules se superposent), environ 0,7 de face.
 */
export function sideViewRatio(pts) {
  const sh = dist(pt(pts, SHOULDERS[0]), pt(pts, SHOULDERS[1]));
  const hp = dist(pt(pts, HIPS[0]), pt(pts, HIPS[1]));
  const trunk = dist(mid(pt(pts, SHOULDERS[0]), pt(pts, SHOULDERS[1])), mid(pt(pts, HIPS[0]), pt(pts, HIPS[1])));
  return trunk > 0 ? (sh + hp) / 2 / trunk : NaN;
}

/** Jambe d'appui sur une image : celle dont la pointe du pied est la plus proche du point d'appui. */
export function stanceLeg(pts, contactPoint) {
  const dL = dist(pt(pts, LEGS.L.toe), contactPoint);
  const dR = dist(pt(pts, LEGS.R.toe), contactPoint);
  return dL <= dR ? 'L' : 'R';
}

/**
 * Posture sur une image, la jambe d'appui (stance) et le sens de course à l'image (dir = ±1) connus.
 * Distances en pixels de l'image.
 */
export function postureAt(pts, stance, dir) {
  const st = LEGS[stance];
  const sw = LEGS[stance === 'L' ? 'R' : 'L'];
  const hip = mid(pt(pts, HIPS[0]), pt(pts, HIPS[1]));
  const shoulders = mid(pt(pts, SHOULDERS[0]), pt(pts, SHOULDERS[1]));
  const foot = mid(pt(pts, st.ankle), pt(pts, st.toe));
  const seen = (...ks) => ks.every((k) => pts[k * 3 + 2] >= VIS_MIN);
  return {
    trunk: seen(...SHOULDERS, ...HIPS) ? fromUp(hip, shoulders, dir) : NaN,
    shin: seen(st.knee, st.ankle) ? fromUp(pt(pts, st.ankle), pt(pts, st.knee), dir) : NaN,
    thigh: seen(sw.hip, sw.knee) ? fromDown(pt(pts, sw.hip), pt(pts, sw.knee), dir) : NaN,
    footAhead: seen(st.ankle, st.toe, ...HIPS) ? dir * (foot[0] - hip[0]) : NaN,
    hipX: hip[0],
    leg: dist(pt(pts, st.hip), pt(pts, st.knee)) + dist(pt(pts, st.knee), pt(pts, st.ankle)),
    side: sideViewRatio(pts),
  };
}

// ---------- Lissage des points dans le temps ----------

const sgCache = new Map();
/**
 * Poids d'un lissage de Savitzky-Golay : valeur au point 0 de la parabole ajustée (moindres carrés) sur les
 * voisins d'indices lo..hi. Une parabole suit sans retard un mouvement qui accélère (contrairement à une
 * moyenne glissante), ce qui compte autour de la pose du pied.
 */
function sgWeights(lo, hi) {
  const key = lo * 64 + hi;
  let w = sgCache.get(key);
  if (w) return w;
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
  for (let j = lo; j <= hi; j++) {
    s0 += 1; s1 += j; s2 += j * j; s3 += j * j * j; s4 += j * j * j * j;
  }
  const c0 = s2 * s4 - s3 * s3;
  const c1 = -(s1 * s4 - s2 * s3);
  const c2 = s1 * s3 - s2 * s2;
  const det = s0 * c0 + s1 * c1 + s2 * c2;
  w = [];
  for (let j = lo; j <= hi; j++) w.push((c0 + c1 * j + c2 * j * j) / det);
  sgCache.set(key, w);
  return w;
}

const LEG_PAIRS = [[25, 26], [27, 28], [31, 32]];
const ARM_PAIRS = [[13, 14], [15, 16]];
/**
 * Le squelette a-t-il échangé gauche et droite entre ces deux images (erreur fréquente de profil) ?
 * Oui si chaque point est bien plus près de l'ancienne position de son vis-à-vis que de la sienne.
 * size : points donnant la taille du membre (pour ignorer les écarts qui ne sont que du bruit).
 */
function sidesSwapped(p, q, pairs, size) {
  const d = (a, i, b, j) => Math.hypot(a[i * 3] - b[j * 3], a[i * 3 + 1] - b[j * 3 + 1]);
  let same = 0;
  let cross = 0;
  for (const [l, r] of pairs) {
    same += d(q, l, p, l) + d(q, r, p, r);
    cross += d(q, l, p, r) + d(q, r, p, l);
  }
  const len = d(q, size[0], q, size[1]) + d(q, size[1], q, size[2]);
  return cross < 0.5 * same && same > 0.1 * pairs.length * len;
}
const legsSwapped = (p, q) => sidesSwapped(p, q, LEG_PAIRS, [23, 25, 27]);
const armsSwapped = (p, q) => sidesSwapped(p, q, ARM_PAIRS, [11, 13, 15]);

/**
 * Points du squelette lissés dans le temps (image et, s'ils existent, points 3D), passage par passage :
 * le lissage ne traverse ni les images où l'athlète n'est pas vu, ni une inversion gauche/droite du squelette.
 * En dessous de 90 i/s, deux images voisines sont trop éloignées dans le temps pour mélanger les points des
 * membres (le mouvement compte alors plus que le bruit) : seuls épaules et hanches sont lissées.
 * @returns [{ pts, world, armFlip } | null] aligné sur frames ; armFlip : true tant que le squelette a ses bras
 *          inversés par rapport au début du passage (pour suivre le même bras d'une image à l'autre)
 */
export function smoothFrames(frames, fps, halfWindow) {
  const n = frames.length;
  const out = new Array(n).fill(null);
  const flips = new Array(n).fill(false);
  // Membres : ±12 ms environ, et rien en dessous de 90 i/s. Épaules et hanches bougent lentement et
  // régulièrement : ±25 ms, à toute cadence (c'est ce qui rend l'inclinaison du tronc plus stable).
  const wLimb = halfWindow ?? (fps >= 90 ? Math.max(2, Math.round(0.0125 * fps)) : 0);
  const wCore = halfWindow ?? Math.max(2, Math.round(0.025 * fps));
  const CORE = new Set([...SHOULDERS, ...HIPS]);
  const run = (a, b) => {
    for (let i = a; i <= b; i++) {
      const f = frames[i];
      const pts = Float32Array.from(f.pts);
      let world = f.world ? Float32Array.from(f.world) : null;
      for (const w of wLimb === wCore ? [wLimb] : [wLimb, wCore]) {
        const lo = Math.max(a - i, -w);
        const hi = Math.min(b - i, w);
        if (hi - lo < 3) continue; // trop peu de voisins : points laissés tels quels
        const wt = sgWeights(lo, hi);
        let all3d = !!world;
        for (let j = lo; j <= hi && all3d; j++) all3d = !!frames[i + j].world;
        for (let k = 0; k < 33; k++) {
          if (wLimb !== wCore && CORE.has(k) !== (w === wCore)) continue;
          for (let c = 0; c < 3; c++) {
            if (c < 2) {
              let v = 0;
              for (let j = lo; j <= hi; j++) v += wt[j - lo] * frames[i + j].pts[k * 3 + c];
              pts[k * 3 + c] = v;
            }
            if (all3d) {
              let v = 0;
              for (let j = lo; j <= hi; j++) v += wt[j - lo] * frames[i + j].world[k * 3 + c];
              world[k * 3 + c] = v;
            }
          }
        }
      }
      out[i] = { pts, world, armFlip: flips[i] };
    }
  };
  let a = -1;
  let flipped = false;
  for (let i = 0; i <= n; i++) {
    const here = i < n && frames[i].pts;
    const prev = here && a >= 0 && i > a ? frames[i - 1].pts : null;
    const arms = prev && armsSwapped(prev, frames[i].pts);
    const broken = prev && (arms || legsSwapped(prev, frames[i].pts));
    if (a >= 0 && (!here || broken)) {
      run(a, i - 1);
      a = -1;
    }
    if (!here) flipped = false; // athlète perdu de vue : on ne sait plus quel bras est lequel
    else if (arms) flipped = !flipped;
    if (i < n) flips[i] = flipped;
    if (here && a < 0) a = i;
  }
  return out;
}

// ---------- Plan de course : chaque point devient [vers l'avant, vers le haut] ----------

/** Dans l'image (pixels), l'athlète vu de côté : l'avant est le sens de course à l'image (dir = ±1). */
const flatView = (pts, dir) => (k) => [dir * pts[k * 3], -pts[k * 3 + 1]];
/** En 3D (mètres, origine aux hanches) : fwd = direction de course, horizontale, dans le repère de la caméra. */
const sagittalView = (world, fwd) => (k) => [world[k * 3] * fwd[0] + world[k * 3 + 2] * fwd[2], -world[k * 3 + 1]];

/**
 * Direction de course en 3D sur les images a..b : perpendiculaire à l'axe gauche-droite des hanches et des épaules
 * (moyenné : les épaules et le bassin tournent en sens opposés à chaque pas), du côté du sens de course à l'image.
 * La profondeur est ce que le squelette 3D estime le moins bien : l'angle de biais retenu reste donc à moins de
 * 15° de celui que donne la largeur apparente des épaules et des hanches à l'image (side), qui, elle, est sûre.
 * @returns [fx, 0, fz] unitaire, ou null (pas de points 3D, ou athlète vu presque de face)
 */
function heading(sm, a, b, dir, side) {
  let lx = 0;
  let lz = 0;
  let count = 0;
  for (let i = a; i <= b; i++) {
    const w = sm[i]?.world;
    if (!w) continue;
    let ax = w[24 * 3] - w[23 * 3] + w[12 * 3] - w[11 * 3];
    let az = w[24 * 3 + 2] - w[23 * 3 + 2] + w[12 * 3 + 2] - w[11 * 3 + 2];
    // Squelette inversé gauche/droite sur cette image : on l'aligne sur les précédentes.
    if (count && ax * lx + az * lz < 0) {
      ax = -ax;
      az = -az;
    }
    lx += ax;
    lz += az;
    count++;
  }
  const norm = Math.hypot(lx, lz);
  if (!count || norm < 1e-9) return null;
  let fx = -lz / norm;
  let fz = lx / norm;
  if (fx * dir < 0) {
    fx = -fx;
    fz = -fz;
  }
  let yaw = Math.atan2(fz, Math.abs(fx)); // biais : 0 = pur profil, > 0 = l'athlète s'éloigne de la caméra
  if (finite(side)) {
    const seen = Math.asin(Math.min(1, Math.max(0, side) / SIDE_FRONT));
    const margin = (15 * Math.PI) / 180;
    const sign = yaw < 0 ? -1 : 1;
    yaw = sign * Math.min(seen + margin, Math.max(seen - margin, Math.abs(yaw)));
  }
  if (Math.abs(yaw) > (72 * Math.PI) / 180) return null; // presque de face : le plan de course n'est plus lisible
  return [dir * Math.cos(yaw), 0, Math.sin(yaw)];
}

/** Angle (°) au sommet b du triangle a-b-c : 180 = points alignés (membre tendu). */
function angleAt(a, b, c) {
  const ux = a[0] - b[0], uy = a[1] - b[1];
  const vx = c[0] - b[0], vy = c[1] - b[1];
  const den = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return den > 0 ? deg(Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy) / den)))) : NaN;
}

/**
 * Angle du genou (°) dans le plan de course : 180 = jambe tendue, moins = genou fléchi. Compté avec son signe
 * (une jambe mesurée « au-delà » de la rectitude donne plus de 180) : ainsi le bruit de mesure se compense
 * d'une image à l'autre au lieu de toujours tirer vers le bas une jambe presque tendue.
 */
function kneeAngle(hip, knee, ankle) {
  const tx = knee[0] - hip[0], ty = knee[1] - hip[1];
  const sx = ankle[0] - knee[0], sy = ankle[1] - knee[1];
  if (!(Math.hypot(tx, ty) > 0) || !(Math.hypot(sx, sy) > 0)) return NaN;
  return 180 + deg(Math.atan2(tx * sy - ty * sx, tx * sx + ty * sy));
}

/**
 * Posture dans le plan de course. P : point k → [avant, haut] (pixels ou mètres), vis : point k → visibilité.
 * Mêmes mesures que postureAt, plus l'angle du genou d'appui.
 */
function readPosture(P, vis, stance) {
  const st = LEGS[stance];
  const sw = LEGS[stance === 'L' ? 'R' : 'L'];
  const seen = (...ks) => ks.every((k) => vis(k) >= VIS_MIN);
  const hip = mid(P(HIPS[0]), P(HIPS[1]));
  const sh = mid(P(SHOULDERS[0]), P(SHOULDERS[1]));
  const knee = P(st.knee);
  const ankle = P(st.ankle);
  const foot = mid(ankle, P(st.toe));
  const swHip = P(sw.hip);
  const swKnee = P(sw.knee);
  return {
    trunk: seen(...SHOULDERS, ...HIPS) ? deg(Math.atan2(sh[0] - hip[0], sh[1] - hip[1])) : NaN,
    shin: seen(st.knee, st.ankle) ? deg(Math.atan2(knee[0] - ankle[0], knee[1] - ankle[1])) : NaN,
    thigh: seen(sw.hip, sw.knee) ? deg(Math.atan2(swKnee[0] - swHip[0], swHip[1] - swKnee[1])) : NaN,
    footAhead: seen(st.ankle, st.toe, ...HIPS) ? foot[0] - hip[0] : NaN,
    knee: seen(st.hip, st.knee, st.ankle) ? kneeAngle(P(st.hip), knee, ankle) : NaN,
  };
}

/**
 * Posture d'une image dans le plan de course : en 3D si les points 3D sont donnés (world), sinon dans l'image.
 * Mêmes mesures que postureAt (angles en degrés ; footAhead en mètres en 3D, en pixels sinon), plus `knee`
 * (genou d'appui) et `elbow` ({ L, R } : angle de chaque coude).
 * fwd : direction de course en 3D ([fx, 0, fz], gardée par appui dans c.tech.fwd) ; à défaut, estimée sur cette image.
 */
export function postureIn(pts, world, stance, dir, fwd) {
  const side = sideViewRatio(pts);
  const f = world ? fwd || heading([{ world }], 0, 0, dir, side) : null;
  const P = f ? sagittalView(world, f) : flatView(pts, dir);
  const elbow = (A) => angleAt(P(A.shoulder), P(A.elbow), P(A.wrist));
  return {
    ...readPosture(P, (k) => pts[k * 3 + 2], stance),
    elbow: { L: elbow(ARMS.L), R: elbow(ARMS.R) },
    side,
    source: f ? '3d' : '2d',
    yaw: f ? deg(Math.atan2(f[2], Math.abs(f[0]))) : NaN,
  };
}

/** Résout un petit système linéaire (pivot de Gauss) ; null s'il est mal posé. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / M[i][i]);
}

/** Ajustement par moindres carrés de y ≈ Σ coef_j · base_j(t). */
function fit(ts, ys, basis) {
  const m = basis.length;
  const A = Array.from({ length: m }, () => new Array(m).fill(0));
  const b = new Array(m).fill(0);
  for (let i = 0; i < ts.length; i++) {
    const row = basis.map((f) => f(ts[i]));
    for (let r = 0; r < m; r++) {
      b[r] += row[r] * ys[i];
      for (let c = 0; c < m; c++) A[r][c] += row[r] * row[c];
    }
  }
  return solve(A, b);
}

/**
 * Amplitude crête à crête d'un mouvement périodique (période T) noyé dans le bruit : on ajuste
 * y ≈ a (+ b·t) + Σ harmoniques, puis on mesure la courbe ajustée. Bien plus sûr que « maximum − minimum »
 * des points mesurés, que le bruit grossit toujours.
 */
function periodicRange(ts, ys, T, { trend = false, peak = false } = {}) {
  const N = ts.length;
  if (N < 8 || !(T > 0)) return NaN;
  const span = ts[N - 1] - ts[0];
  // Harmoniques 1 et 2 si la fenêtre couvre deux périodes ; sur une seule période, 1 à 3 selon le nombre de points.
  const periods = span / T;
  const maxH = periods >= 1.6 ? (N >= 16 ? 2 : 1) : N >= 30 ? 3 : N >= 16 ? 2 : 1;
  const t0 = (ts[0] + ts[N - 1]) / 2;
  const w = (2 * Math.PI) / T;
  const basis = [() => 1];
  if (trend) basis.push((t) => t - t0);
  for (let h = 1; h <= maxH; h++) {
    basis.push((t) => Math.cos(h * w * (t - t0)));
    basis.push((t) => Math.sin(h * w * (t - t0)));
  }
  const coef = fit(ts, ys, basis);
  if (!coef) return NaN;
  const off = trend ? 2 : 1;
  let lo = Infinity;
  let hi = -Infinity;
  for (let s = 0; s < 96; s++) {
    const t = t0 + (s / 96) * T;
    let v = 0;
    for (let j = off; j < basis.length; j++) v += coef[j] * basis[j](t);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  // peak : la plus grande valeur de la courbe ajustée (niveau moyen compris), au lieu de son amplitude.
  return peak ? coef[0] + hi : hi - lo;
}

/**
 * Instant précis de la pose du pied. La détection des appuis le situe à une image près (et souvent un peu
 * tard : le pied « se fige » dans la tolérance au bruit) ; or, autour de la pose, le tibia tourne d'environ
 * 1° par milliseconde. On prolonge donc l'approche du pied (sa distance au point d'appui, qui diminue
 * à vitesse à peu près constante juste avant la pose) jusqu'à ce qu'elle s'annule.
 */
export function touchdownTime(frames, c, fps) {
  const P = [c.px, c.py];
  const toe = (i) => {
    const p = frames[i]?.pts;
    if (!p) return null;
    const L = pt(p, LEGS.L.toe);
    const R = pt(p, LEGS.R.toe);
    return dist(L, P) <= dist(R, P) ? L : R;
  };
  const fallback = c.td;
  // Bruit : distance typique de la pointe du pied immobile à son point d'appui.
  const still = [];
  for (let i = c.s; i <= c.e; i++) {
    const q = toe(i);
    if (q) still.push(dist(q, P));
  }
  if (!still.length) return fallback;
  const thr = Math.max(2, 2.5 * median(still));
  // Dernières images avant la pose où le pied est franchement en approche (hors du bruit).
  const want = Math.max(2, Math.round(0.025 * fps));
  const pts = [];
  for (let i = c.s; i >= Math.max(0, c.s - Math.round(0.08 * fps)) && pts.length < want; i--) {
    const q = toe(i);
    if (!q) continue;
    const d = dist(q, P);
    if (d > thr) pts.push([frames[i].t, d]);
    else if (pts.length) break; // repassé dans le bruit : ce n'est plus l'approche
  }
  if (pts.length < 2) return fallback;
  const mt = pts.reduce((a, q) => a + q[0], 0) / pts.length;
  const md = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  let num = 0;
  let den = 0;
  for (const [ti, di] of pts) {
    num += (ti - mt) * (di - md);
    den += (ti - mt) ** 2;
  }
  const slope = den > 0 ? num / den : NaN;
  if (!(slope < 0)) return fallback;
  const t0 = mt - md / slope;
  // Bornes : entre la dernière image en approche et la première image au sol, et pas plus de
  // 1,5 image avant la pose détectée (au-delà, l'approche n'était pas rectiligne : on garde la détection).
  const lo = Math.max(...pts.map((q) => q[0]));
  const hi = frames[c.s]?.t ?? c.td + 0.5 / fps;
  if (t0 < c.td - 1.5 / fps - 0.004) return fallback;
  return Math.min(hi, Math.max(lo, t0));
}

// Repères indicatifs en vitesse maximale, d'après des mesures publiées (à prendre comme ordres de grandeur) :
//  - finale du 100 m des Mondiaux 2017 (Bissas et al., 2018) : tronc 8 à 20° vers l'avant, tibia avec la cheville
//    2 à 16° devant le genou, cuisse libre +2 à +27° devant la verticale, pied 0,28 à 0,48 m devant le centre de masse ;
//  - 79 sprinteurs de 10,30 à 12,14 s (Miyashiro, Nagahara et al., 2019) : tibia ≈ 5 ± 3° (cheville devant),
//    cuisse libre 4 ± 9°, plus en avant chez les plus rapides ; pied ≈ 50 % de la longueur de jambe devant la hanche.
// Pour la part de l'appui faite devant le bassin, pas de valeur publiée : ≈ 0,35-0,40 m sur ≈ 0,9-1 m parcouru.
// ok : dans la norme ; limite : à la marge ; sinon : à travailler.
export const REPERES = {
  footShare: { ok: [0, 0.45], limite: [0, 0.55] },
  shin: { ok: [-14, 2], limite: [-18, 8] },
  trunk: { ok: [5, 20], limite: [0, 25] },
  thigh: { ok: [-5, 40], limite: [-15, 45] },
};

function status(key, v) {
  const r = REPERES[key];
  if (!r || !finite(v)) return null;
  if (v >= r.ok[0] && v <= r.ok[1]) return 'ok';
  if (v >= r.limite[0] && v <= r.limite[1]) return 'limite';
  return 'surveiller';
}

export const PHASES = {
  accel: inLang('Accélération', 'Acceleration'),
  vmax: inLang('Vitesse maximale', 'Top speed'),
  fin: inLang('Fin de course', 'End of race'),
  all: inLang('Toute la course', 'Whole race'),
  apres: inLang("Après l'arrivée", 'After the finish'), // appuis mesurés mais hors course : écartés des résumés
};

// Buste encore penché de l'accélération : au-delà de 25°, hors même de la marge des repères de vitesse max.
const ACCEL_TRUNK = 25;

/**
 * Phase de course de chaque appui mesuré (c.tech.phase), d'après la vitesse : vitesse max = à 5 % du maximum ;
 * avant, accélération ; après, fin de course.
 * @param per        appuis mesurés, dans l'ordre (c.td, c.tech)
 * @param speedAt    (t) → vitesse (m/s) ou NaN
 * @param coarseSpeed la vitesse n'est connue que par tronçon (temps de passage) : la moyenne du tronçon du
 *                   départ mélange accélération et vitesse max. L'accélération se repère alors à la posture.
 * @param finishAt   instant du passage de la ligne d'arrivée (NaN si inconnu) : les appuis d'après sont « apres ».
 * @returns true si la course a pu être découpée
 */
export function assignPhases(per, { speedAt = () => NaN, coarseSpeed = false, finishAt = NaN } = {}) {
  // Après la ligne, l'athlète ralentit : ces appuis ne disent rien de sa course.
  const racing = per.filter((c) => !(c.td > finishAt));
  for (const c of per) if (c.td > finishAt) c.tech.phase = 'apres';
  const speeds = racing.map((c) => speedAt(c.td));

  // Vitesse par tronçon : les premiers appuis, buste encore penché (médiane sur 3 appuis, pour qu'un tronc mal
  // lu ne coupe pas la phase), sont en accélération ; le reste du tronçon du départ passe en vitesse max (sa
  // vitesse moyenne, abaissée par l'accélération, ne sert pas de repère).
  let nAccel = 0;
  if (coarseSpeed) {
    const seen = racing.map((c, i) => i).filter((i) => finite(racing[i].tech.trunk));
    const lean = (k) => median(seen.slice(Math.max(0, k - 1), k + 2).map((i) => racing[i].tech.trunk));
    if (seen.length && lean(0) > ACCEL_TRUNK) {
      nAccel = racing.length;
      for (let k = 1; k < seen.length; k++) {
        if (!(lean(k) > ACCEL_TRUNK)) {
          nAccel = seen[k];
          break;
        }
      }
    }
  }
  const vStart = nAccel > 0 ? speeds[nAccel - 1] : NaN;
  const forced = speeds.map((v, i) => i >= nAccel && finite(vStart) && v === vStart);
  const pace = speeds.map((v, i) => (i < nAccel || forced[i] ? NaN : v));
  const known = pace.filter((v) => finite(v) && v > 0);
  if (known.length < 4 && !nAccel) return false;

  const sorted = [...known].sort((a, b) => a - b);
  const vtop = sorted.length ? sorted[Math.floor(0.9 * (sorted.length - 1))] : NaN;
  const top = pace.map((v, i) => forced[i] || (finite(v) && v >= 0.95 * vtop));
  const firstTop = top.indexOf(true);
  const lastTop = top.lastIndexOf(true);
  racing.forEach((c, i) => {
    if (i < nAccel) c.tech.phase = 'accel';
    else if (top[i]) c.tech.phase = 'vmax';
    else if (firstTop >= 0 && i < firstTop) c.tech.phase = 'accel';
    else if (i > lastTop) c.tech.phase = 'fin';
    else c.tech.phase = 'vmax'; // trou de mesure en pleine vitesse max
  });
  return true;
}

// Valeurs hors de portée du corps humain : un point mal placé (image floue, membre caché), pas une mesure.
const BORNES = {
  // Le bassin passe au-dessus du pied pendant l'appui : la part faite devant ne dépasse pas 100 %. Pied posé
  // derrière le bassin (tout début d'accélération) : guère plus d'une demi-longueur d'appui.
  footShare: [-0.5, 1],
  // 180° = jambe tendue ; un genou ne se tend pas de plus de 10° au-delà.
  kneeTd: [60, 190],
  kneeMin: [60, 190],
  // 1 = talon à hauteur de hanche : il ne passe pas au-dessus.
  heelRecovery: [-0.1, 1.1],
  // Le centre de masse monte et descend de 4 à 6 cm par pas : 20 cm, ce serait un saut.
  pelvisDrop: [0, 0.2],
};

/** Remplace par NaN les mesures impossibles d'un appui (c.tech). */
export function dropImpossible(tech) {
  for (const [m, [lo, hi]] of Object.entries(BORNES)) if (!(tech[m] >= lo && tech[m] <= hi)) tech[m] = NaN;
  if (!finite(tech.kneeTd) || !finite(tech.kneeMin)) tech.kneeGive = NaN;
}

// Les mesures : unité, et façon d'exprimer l'écart gauche / droite (en degrés pour un angle, sinon en part
// de la moyenne des deux côtés). leg : 'libre' quand la mesure porte sur la jambe qui n'est PAS au sol
// (le résumé « gauche » regroupe alors les appuis du pied droit).
export const MESURES = {
  footAhead: { label: inLang('Pied devant le bassin', 'Foot ahead of the pelvis'), unit: 'm', asym: 'rel' },
  footShare: { label: inLang("Part de l'appui devant le bassin", 'Share of the contact ahead of the pelvis'), unit: 'ratio', asym: 'rel' },
  shin: { label: inLang('Tibia à la pose', 'Shin at touchdown'), unit: 'deg', asym: 'deg' },
  trunk: { label: inLang('Tronc', 'Trunk'), unit: 'deg', asym: 'deg' },
  thigh: { label: inLang('Cuisse libre à la pose', 'Swing thigh at touchdown'), unit: 'deg', asym: 'deg' },
  kneeTd: { label: inLang("Genou d'appui à la pose", 'Stance knee at touchdown'), unit: 'deg', asym: 'deg' },
  kneeMin: { label: inLang("Genou d'appui au plus fléchi", 'Stance knee at its most bent'), unit: 'deg', asym: 'deg' },
  kneeGive: { label: inLang("Flexion du genou pendant l'appui", 'Knee bend during the contact'), unit: 'deg', asym: 'deg' },
  heelRecovery: { label: inLang('Retour du talon', 'Heel recovery'), unit: 'ratio', asym: 'rel', leg: 'libre' },
  pelvisDrop: { label: inLang('Oscillation verticale du bassin', 'Vertical oscillation of the pelvis'), unit: 'm', asym: 'rel' },
  elbow: { label: inLang('Angle du coude', 'Elbow angle'), unit: 'deg', asym: 'deg' },
  armSwing: { label: inLang('Balancement des bras', 'Arm swing'), unit: 'ratio', asym: 'rel' },
};
const BASE_KEYS = ['footAhead', 'footShare', 'shin', 'trunk', 'thigh'];
export const EXTRAS = ['kneeTd', 'kneeMin', 'kneeGive', 'heelRecovery', 'pelvisDrop', 'elbow', 'armSwing'];

// Ordres de grandeur INDICATIFS pour les nouvelles mesures, en vitesse maximale. Ce ne sont pas des repères
// sourcés comme REPERES (aucun verdict n'en est tiré) : seulement de quoi situer une valeur.
//  - oscillation verticale : le centre de masse d'un sprinteur monte et descend d'environ 4 à 6 cm par pas ;
//    le bassin, mesuré ici, bouge un peu plus ;
//  - coude : fléchi autour de 90° en moyenne (il s'ouvre vers l'arrière et se referme vers l'avant).
// Pour le genou d'appui, le retour du talon et le balancement des bras, pas de fourchette assez sûre :
// ces mesures servent surtout à comparer gauche et droite, et une séance à l'autre.
export const REPERES_INDICATIFS = {
  pelvisDrop: [0.04, 0.09],
  elbow: [75, 115],
};

/**
 * Mesures de technique de chaque appui, puis résumé par phase et par jambe.
 * @param frames   images stabilisées ({ t, pts, world? })
 *                 world : les 33 points 3D de MediaPipe (mètres, origine aux hanches, x à droite, y vers le bas,
 *                 z en profondeur) ; s'ils sont là, les mesures sont prises dans le plan de course en 3D.
 * @param contacts appuis, dans l'ordre ({ s, e, td, to, tdKnown, toKnown, px, py, foot })
 * @param opts.fps cadence
 * @param opts.pxPerMeter (i, x) → pixels par mètre à l'image i (NaN si inconnu)
 * @param opts.speedAt (t) → vitesse (m/s) ou NaN, pour situer chaque appui dans la course
 * @param opts.coarseSpeed speedAt ne donne que la vitesse moyenne de chaque tronçon (voir assignPhases)
 * @param opts.finishAt instant du passage de la ligne d'arrivée, s'il est connu
 * @param opts.frontal vue de face sur toute la course : rien n'est mesuré
 * @param opts.panning caméra qui pivote pour suivre l'athlète : sans points 3D, on écarte les appuis vus trop
 *   en biais. (Caméra fixe de côté : un athlète au bord de l'image paraît « de biais » par la perspective, mais
 *   son plan de course reste parallèle à l'image et les angles restent justes.)
 * @param opts.threeD  false : ignorer les points 3D même s'ils sont fournis
 * @param opts.smooth  false : ne pas lisser les points dans le temps
 *
 * Chaque appui mesuré reçoit c.tech (null sinon) :
 *   dir, side, t (instant de la pose), phase, pxPerMeter — comme avant ;
 *   trunk, shin, thigh (°, positifs vers l'avant), footAhead (m), footShare (part de 0 à 1) ;
 *   kneeTd, kneeMin (°, 180 = jambe tendue), kneeGive (° de flexion entre la pose et le plus fléchi, ≥ 0) ;
 *   heelRecovery (0 = talon libre au niveau du sol, 1 = à hauteur de hanche) : jambe LIBRE, pas celle au sol ;
 *   pelvisDrop (m, crête à crête sur un pas), elbow (°, 180 = bras tendu), armSwing (part de la longueur du bras) ;
 *   source ('3d' | '2d'), et en 3D : yaw (° de biais, > 0 si l'athlète s'éloigne), fwd (direction de course),
 *   flat ({ trunk, shin, thigh, footAhead } lus à plat dans l'image, pour comparer).
 * @returns { available, measured, phased, phases, reason, anglesPrecise } comme avant, plus :
 *   extras   : nouvelles mesures obtenues sur cette course (parmi EXTRAS) ;
 *   precise  : { mesure: fiable à cette cadence ? } (le genou est indicatif en dessous de 100 i/s) ;
 *   threeD   : des appuis ont été mesurés avec les points 3D ; bodyScale : recalage de leur taille ;
 *   phases[].values[m] = { G, D, all, n, status, asym } pour toutes les mesures (status : null pour les nouvelles ;
 *   asym : écart gauche / droite, en degrés pour un angle, en part de la moyenne sinon — voir MESURES).
 */
export function measureTechnique(
  frames,
  contacts,
  {
    fps,
    pxPerMeter = () => NaN,
    speedAt = () => NaN,
    coarseSpeed = false,
    finishAt = NaN,
    frontal = false,
    panning = false,
    threeD = true,
    smooth = true,
  } = {}
) {
  const n = frames.length;
  // (smooth : false = points tels quels ; un nombre = demi-fenêtre imposée, en images, pour les essais.)
  const sm = smoothFrames(frames, fps, smooth === false ? 0 : typeof smooth === 'number' ? smooth : undefined);
  const has3d = threeD && frames.some((f) => f.pts && f.world);
  const hipAt = (i) => (i >= 0 && i < n && frames[i].pts ? mid(pt(frames[i].pts, HIPS[0]), pt(frames[i].pts, HIPS[1])) : null);
  // Sens de course à l'image autour de l'image i (hanches 80 ms avant / après) ; null s'il est surtout vertical.
  const k = Math.max(1, Math.round(0.08 * fps));
  const runDir = (i) => {
    let a = null;
    let b = null;
    for (let d = k; d <= 3 * k && !(a && b); d++) {
      a ||= hipAt(i - d);
      b ||= hipAt(i + d);
    }
    if (!a || !b) return null;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    if (Math.abs(dx) < 1e-6 || Math.abs(dy) > 0.6 * Math.hypot(dx, dy)) return null;
    return Math.sign(dx);
  };

  // Images comprises entre deux instants.
  const first = (t) => {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (frames[m].t < t) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const between = (ta, tb) => [first(ta - 1e-9), first(tb + 1e-9) - 1];
  // Durée d'un pas autour de chaque appui (celui qui suit, sinon celui qui précède, sinon la durée habituelle).
  const gaps = [];
  for (let j = 1; j < contacts.length; j++) gaps.push(contacts[j].td - contacts[j - 1].td);
  const usual = median(gaps.filter((g) => g > 0.1 && g < 0.6));
  const plausible = (g) => finite(g) && finite(usual) && g > 0.6 * usual && g < 1.6 * usual;
  const stepTime = (j) => (plausible(gaps[j]) ? gaps[j] : plausible(gaps[j - 1]) ? gaps[j - 1] : usual);

  const per = [];
  let used3d = 0;
  contacts.forEach((c, j) => {
    c.tech = null;
    if (frontal || !c.tdKnown) return;
    const dir = runDir(c.s);
    if (!dir) return;
    // Posture interpolée entre les deux images qui encadrent l'instant précis de la pose.
    const tTd = touchdownTime(frames, c, fps);
    let ib = c.s;
    while (ib > 0 && frames[ib - 1].t >= tTd) ib--;
    const at = [ib - 1, ib].filter((i) => i >= 0 && i < n && sm[i]);
    if (!at.length) return;
    const P0 = [c.px, c.py];
    const stanceOf = (i) => stanceLeg(sm[i].pts, P0);
    const flat = at.map((i) => ({ i, t: frames[i].t, p: postureAt(sm[i].pts, stanceOf(i), dir) }));
    const side = median(flat.map((r) => r.p.side));

    // Fenêtres : le pas qui suit la pose, et la foulée (deux pas) centrée sur lui.
    const T = stepTime(j);
    const [s0, s1] = finite(T) ? between(tTd, tTd + T) : [ib, Math.min(n - 1, c.e)];
    const [w0, w1] = finite(T) ? between(tTd - T / 2, tTd + 1.5 * T) : [s0, s1];

    // Plan de course : en 3D si les points sont là (y compris à la pose), sinon l'image (athlète de profil).
    const fwd = has3d && at.every((i) => sm[i].world) ? heading(sm, w0, w1, dir, side) : null;
    if (!fwd && panning && !(side <= SIDE_MAX)) return; // vu trop en biais, sans 3D : angles faussés
    const view = (i) => (fwd ? (sm[i].world ? sagittalView(sm[i].world, fwd) : null) : flatView(sm[i].pts, dir));
    const vis = (i) => (q) => sm[i].pts[q * 3 + 2];
    const reads = at
      .map((i) => ({ i, t: frames[i].t, P: view(i) }))
      .filter((r) => r.P)
      .map((r) => ({ ...r, p: readPosture(r.P, vis(r.i), stanceOf(r.i)) }));
    // Valeur à l'instant de la pose, entre les deux images qui l'encadrent.
    const interp = (list, key) => {
      if (!list.length) return NaN;
      if (list.length < 2) return list[0].p[key];
      const [a, b] = list;
      const w = b.t > a.t ? Math.min(1, Math.max(0, (tTd - a.t) / (b.t - a.t))) : 0.5;
      const va = a.p[key];
      const vb = b.p[key];
      return finite(va) && finite(vb) ? va + w * (vb - va) : finite(va) ? va : vb;
    };
    const i0 = at[at.length - 1];
    const footPx = interp(flat, 'footAhead');
    const scale = pxPerMeter(i0, c.px);
    // Part de l'appui faite devant : distance pied - hanches à la pose / déplacement des hanches pendant l'appui.
    // (Mesurée dans l'image : c'est un rapport de deux distances raccourcies de la même façon par le biais.)
    let footShare = NaN;
    if (c.toKnown) {
      const end = [c.e, c.e + 1].map(hipAt).filter(Boolean);
      const hipTd = interp(flat, 'hipX');
      if (end.length && finite(hipTd)) {
        const travel = dir * (median(end.map((h) => h[0])) - hipTd);
        if (travel > 0.2 * median(flat.map((r) => r.p.leg))) footShare = footPx / travel;
      }
    }
    const in3d = !!fwd;
    if (in3d) used3d++;
    const tech = {
      dir,
      side,
      t: tTd, // instant de la pose retenu pour ces mesures
      trunk: in3d ? interp(reads, 'trunk') : interp(flat, 'trunk'),
      shin: in3d ? interp(reads, 'shin') : interp(flat, 'shin'),
      thigh: in3d ? interp(reads, 'thigh') : interp(flat, 'thigh'),
      // (m) En 3D, la distance est déjà en mètres ; dans l'image, elle passe par l'échelle.
      footAhead: in3d ? interp(reads, 'footAhead') : finite(scale) && scale > 0 ? footPx / scale : NaN,
      footShare,
      pxPerMeter: scale,
      phase: 'all',
      source: in3d ? '3d' : '2d',
      // Biais de la course par rapport au plan de l'image (°) : 0 = pur profil, > 0 = l'athlète s'éloigne.
      yaw: in3d ? deg(Math.atan2(fwd[2], Math.abs(fwd[0]))) : NaN,
      fwd: in3d ? fwd : null, // direction de course en 3D (pour relire une image avec postureIn)
      kneeTd: interp(reads, 'knee'),
      kneeMin: NaN,
      kneeGive: NaN,
      heelRecovery: NaN,
      pelvisDrop: NaN,
      elbow: NaN,
      armSwing: NaN,
    };
    // Les mêmes angles lus à plat dans l'image, pour comparer quand la 3D est utilisée.
    if (in3d) tech.flat = { trunk: interp(flat, 'trunk'), shin: interp(flat, 'shin'), thigh: interp(flat, 'thigh'), footAhead: finite(scale) && scale > 0 ? footPx / scale : NaN };

    // Genou d'appui au plus fléchi pendant l'appui : on ajuste une courbe lisse sur les images de l'appui
    // (degré 2 à 4 selon leur nombre) et on prend son minimum. Le minimum des mesures elles-mêmes, bruitées,
    // serait toujours tiré vers le bas.
    if (c.toKnown && finite(tech.kneeTd)) {
      const ts = [];
      const ks = [];
      const slack = 0.3 / fps;
      for (let i = Math.max(0, ib - 1); i <= Math.min(n - 1, c.e + 1); i++) {
        if (frames[i].t < tTd - slack || frames[i].t > c.to + slack) continue;
        const P = sm[i] && view(i);
        if (!P) continue;
        const st = LEGS[stanceOf(i)];
        if (![st.hip, st.knee, st.ankle].every((q) => sm[i].pts[q * 3 + 2] >= VIS_MIN)) continue;
        const a = kneeAngle(P(st.hip), P(st.knee), P(st.ankle));
        if (finite(a)) {
          ts.push(frames[i].t);
          ks.push(a);
        }
      }
      if (ks.length >= 4) {
        const degree = ks.length >= 14 ? 4 : ks.length >= 8 ? 3 : 2;
        const tm = (ts[0] + ts[ts.length - 1]) / 2;
        const half = Math.max(1e-6, (ts[ts.length - 1] - ts[0]) / 2);
        const basis = Array.from({ length: degree + 1 }, (_, d) => (t) => ((t - tm) / half) ** d);
        const coef = fit(ts, ks, basis);
        if (coef) {
          const curve = (t) => basis.reduce((acc, f, d) => acc + coef[d] * f(t), 0);
          const t0 = Math.max(tTd, ts[0]);
          const t1 = Math.min(c.to, ts[ts.length - 1]);
          let low = Infinity;
          for (let q = 0; q <= 40; q++) low = Math.min(low, curve(t0 + ((t1 - t0) * q) / 40));
          tech.kneeMin = Math.min(tech.kneeTd, low);
          tech.kneeGive = tech.kneeTd - tech.kneeMin;
        }
      }
    }

    // Retour du talon libre pendant le pas qui suit : 0 = talon au niveau du sol (debout), 1 = à hauteur de hanche.
    // Hauteur prise sous la hanche et rapportée à la longueur de la jambe : pas besoin de voir le sol.
    let legView = NaN; // longueur de jambe dans l'unité du plan de course (mètres du modèle 3D, ou pixels)
    let legPx = NaN; // la même dans l'image
    {
      const drops = [];
      const legs = [];
      const legsPx = [];
      for (let i = s0; i <= s1; i++) {
        const P = sm[i] && view(i);
        if (!P) continue;
        const free = LEGS[stanceOf(i) === 'L' ? 'R' : 'L'];
        if (![free.heel, free.hip, free.knee, free.ankle, ...HIPS].every((q) => sm[i].pts[q * 3 + 2] >= VIS_MIN)) continue;
        const hip = mid(P(HIPS[0]), P(HIPS[1]));
        drops.push(hip[1] - P(free.heel)[1]);
      }
      // Longueur de jambe : sur toute la foulée et les deux jambes (75e centile : jambe vue bien à plat).
      for (let i = w0; i <= w1; i++) {
        const P = sm[i] && view(i);
        if (!P) continue;
        for (const L of [LEGS.L, LEGS.R]) {
          if (![L.hip, L.knee, L.ankle].every((q) => sm[i].pts[q * 3 + 2] >= VIS_MIN)) continue;
          legs.push(dist(P(L.hip), P(L.knee)) + dist(P(L.knee), P(L.ankle)));
          const p = sm[i].pts;
          legsPx.push(dist(pt(p, L.hip), pt(p, L.knee)) + dist(pt(p, L.knee), pt(p, L.ankle)));
        }
      }
      const leg = percentile(legs, 0.75);
      legView = leg;
      legPx = percentile(legsPx, 0.75);
      const expected = finite(T) ? T * fps : 0;
      if (drops.length >= Math.max(3, 0.6 * expected) && leg > 0) {
        // (Plus petite distance hanche-talon, lissée sur 3 images pour ne pas retenir un point aberrant.)
        let best = Infinity;
        for (let q = 0; q < drops.length; q++) {
          const a = drops[Math.max(0, q - 1)];
          const b = drops[Math.min(drops.length - 1, q + 1)];
          best = Math.min(best, (a + 2 * drops[q] + b) / 4);
        }
        tech.heelRecovery = 1 - best / (HIP_HEIGHT * leg);
      }
    }

    if (finite(T)) {
      const expected = 2 * T * fps;
      // Oscillation verticale du bassin : composante à la cadence des pas de la hauteur des hanches (image stabilisée).
      {
        const ts = [];
        const ys = [];
        for (let i = w0; i <= w1; i++) {
          const p = frames[i].pts;
          if (!p || p[HIPS[0] * 3 + 2] < VIS_MIN || p[HIPS[1] * 3 + 2] < VIS_MIN) continue;
          ts.push(frames[i].t);
          ys.push((p[HIPS[0] * 3 + 1] + p[HIPS[1] * 3 + 1]) / 2);
        }
        if (ts.length >= 0.6 * expected && ts[ts.length - 1] - ts[0] >= 1.5 * T) {
          const px = periodicRange(ts, ys, T, { trend: true });
          // En 3D, l'échelle verticale vient du squelette lui-même (jambe en pixels ÷ jambe en mètres) : l'échelle
          // le long de la piste, elle, est raccourcie quand l'athlète est vu en biais.
          if (in3d) tech.pelvisDrop = legPx > 0 && legView > 0 ? (px * legView) / legPx : NaN;
          else tech.pelvisDrop = finite(scale) && scale > 0 ? px / scale : NaN;
        }
      }
      // Bras bien vus sur la foulée : angle moyen du coude, et balancement de la main d'avant en arrière
      // par rapport à l'épaule (un aller-retour par foulée), en part de la longueur du bras.
      const arms = { L: { ts: [], xs: [], angles: [] }, R: { ts: [], xs: [], angles: [] } };
      const gapT = [];
      const gap2 = [];
      const lens = [];
      for (let i = w0; i <= w1; i++) {
        const P = sm[i] && view(i);
        if (!P) continue;
        const x = {};
        for (const arm of ['L', 'R']) {
          // (Le même bras d'une image à l'autre, même si le squelette inverse gauche et droite en route.)
          const A = ARMS[sm[i].armFlip ? (arm === 'L' ? 'R' : 'L') : arm];
          if (![A.shoulder, A.elbow, A.wrist].every((q) => sm[i].pts[q * 3 + 2] >= VIS_ARM)) continue;
          const sh = P(A.shoulder);
          const el = P(A.elbow);
          const wr = P(A.wrist);
          const a = angleAt(sh, el, wr);
          if (!finite(a)) continue;
          x[arm] = wr[0] - sh[0];
          arms[arm].ts.push(frames[i].t);
          arms[arm].xs.push(x[arm]);
          arms[arm].angles.push(a);
          lens.push(dist(sh, el) + dist(el, wr));
        }
        if (finite(x.L) && finite(x.R)) {
          gapT.push(frames[i].t);
          gap2.push((x.L - x.R) ** 2);
        }
      }
      const covers = (ts) => ts.length >= 0.6 * expected && ts[ts.length - 1] - ts[0] >= 1.5 * T;
      const seen = ['L', 'R'].filter((arm) => covers(arms[arm].ts));
      const len = percentile(lens, 0.75);
      if (seen.length) {
        const means = seen.map((arm) => arms[arm].angles.reduce((a, b) => a + b, 0) / arms[arm].angles.length);
        tech.elbow = means.reduce((a, b) => a + b, 0) / means.length;
      }
      if (len > 0 && covers(gapT)) {
        // Les deux bras vus : ils balancent en opposition, leur écart d'avant en arrière culmine à chaque pas à
        // l'amplitude d'un bras. Cet écart ne dépend pas de quel bras le squelette appelle « gauche ».
        const top = periodicRange(gapT, gap2, T, { peak: true });
        if (top > 0) tech.armSwing = Math.sqrt(top) / len;
      } else if (len > 0 && seen.length) {
        // Un seul bras vu (l'autre est caché par le buste) : son aller-retour sur la foulée.
        const arm = seen.reduce((a, b) => (arms[b].ts.length > arms[a].ts.length ? b : a));
        const range = periodicRange(arms[arm].ts, arms[arm].xs, 2 * T);
        if (finite(range)) tech.armSwing = range / len;
      }
    }

    // Taille du squelette 3D (voir plus bas) : jambe d'après l'échelle de l'image ÷ jambe du modèle.
    tech.model = in3d && finite(scale) && scale > 0 && legView > 0 && legPx > 0 ? legPx / scale / legView : NaN;
    c.tech = tech;
    per.push(c);
  });

  // Le squelette 3D est en mètres, mais pour une morphologie moyenne : ses distances sont justes à la taille
  // réelle de l'athlète près. On le recale sur l'échelle de l'image (calibration ou taille saisie) avec les
  // appuis vus à peu près de côté (là où cette échelle vaut aussi pour les hauteurs), s'il y en a assez.
  const ratios = per.filter((c) => Math.abs(c.tech.yaw) <= 20).map((c) => c.tech.model).filter(finite);
  const bodyScale = ratios.length >= 3 && median(ratios) > 0.75 && median(ratios) < 1.3 ? median(ratios) : 1;
  for (const c of per) {
    delete c.tech.model;
    if (c.tech.source !== '3d') continue;
    c.tech.footAhead *= bodyScale;
    c.tech.pelvisDrop *= bodyScale;
  }

  for (const c of per) dropImpossible(c.tech);

  const phased = assignPhases(per, { speedAt, coarseSpeed, finishAt });

  // Précision (courses simulées, points bruités de 2 à 3 cm ; écart type d'un appui, la médiane d'une course
  // est 2 à 3 fois plus serrée) :
  //  - tronc ±1 à 2°, part de l'appui devant ±6 points, à toute cadence ;
  //  - tibia ±8°, cuisse libre ±10°, genou à la pose ±9° à 100 i/s et plus : ces angles changent d'environ 1° par
  //    milliseconde autour de la pose, c'est l'instant de la pose qui les limite. En dessous de 100 i/s, pas de
  //    verdict sur tibia et cuisse, et le genou (pose, flexion maximale, écrasement) n'est qu'indicatif ;
  //  - genou au plus fléchi ±3° (100 i/s et plus) ; écrasement ±9° (il hérite du genou à la pose) ;
  //  - retour du talon ±0,02 (surestimé de 0,02), oscillation du bassin ±0,5 à 1 cm, coude ±1°,
  //    balancement des bras ±0,02 (sous-estimé de 0,02), à toute cadence.
  // Vu en biais sans points 3D : tronc redressé de 2 à 3° à 40°, talon +0,06, bassin +25 %, bras −10 %.
  const anglesPrecise = fps >= 100;
  const judged = { footShare: true, trunk: true, shin: anglesPrecise, thigh: anglesPrecise, footAhead: false };
  const other = { G: 'D', D: 'G' };
  const phases = (phased ? ['accel', 'vmax', 'fin'] : ['all'])
    .map((key) => {
      const group = per.filter((c) => c.tech.phase === key);
      const values = {};
      for (const m of [...BASE_KEYS, ...EXTRAS]) {
        // Jambe concernée : celle au sol, sauf pour les mesures de la jambe libre.
        const legOf = (c) => (MESURES[m].leg === 'libre' ? other[c.foot] : c.foot);
        const list = (foot) => group.filter((c) => !foot || legOf(c) === foot).map((c) => c.tech[m]).filter(finite);
        const G = median(list('G'));
        const D = median(list('D'));
        const all = median(list(null));
        const count = list(null).length;
        // Écart gauche / droite : seulement avec au moins 2 appuis mesurés de chaque côté.
        let asym = NaN;
        if (list('G').length >= 2 && list('D').length >= 2) {
          const mean = (Math.abs(G) + Math.abs(D)) / 2;
          asym = MESURES[m].asym === 'deg' ? Math.abs(G - D) : mean > 0 ? Math.abs(G - D) / mean : NaN;
        }
        values[m] = {
          G,
          D,
          all,
          n: count,
          // Repères donnés seulement en vitesse maximale (en accélération, la bonne posture change à chaque appui),
          // et seulement sur au moins 3 appuis : un appui isolé peut être mal mesuré.
          status: key === 'vmax' && judged[m] && count >= 3 ? status(m, all) : null,
          asym,
        };
      }
      return { key, label: PHASES[key], n: group.length, values };
    })
    .filter((p) => p.n > 0);

  let reason = '';
  if (frontal) reason = inLang('Vue de face : les angles ne se mesurent que sur une vidéo filmée de côté.', 'Filmed from the front: angles can only be measured on a video filmed from the side.');
  else if (!per.length) reason = inLang("Aucun appui vu de côté avec la pose du pied visible : filme de profil pour obtenir ces mesures.", 'No contact seen from the side with a visible touchdown: film side-on to get these measurements.');
  return {
    available: per.length > 0,
    measured: per.length,
    phased,
    phases,
    reason,
    anglesPrecise,
    // Nouvelles mesures effectivement obtenues sur cette course, et lesquelles sont fiables à cette cadence :
    // les angles du genou changent vite autour de la pose, comme le tibia (indicatifs en dessous de 100 i/s).
    extras: EXTRAS.filter((m) => per.some((c) => finite(c.tech[m]))),
    precise: Object.fromEntries(EXTRAS.map((m) => [m, m.startsWith('knee') ? anglesPrecise : true])),
    threeD: used3d > 0,
    bodyScale: used3d > 0 ? bodyScale : NaN, // taille réelle ÷ taille du squelette 3D (1 : non recalé)
  };
}

const KEY_LABELS = {
  pose: inLang('Pose du pied', 'Touchdown'),
  milieu: inLang("Milieu d'appui", 'Mid-stance'),
  decollage: inLang('Décollage', 'Toe-off'),
  vol: inLang('Vol', 'Flight'),
  pose_suivante: inLang('Pose suivante', 'Next touchdown'),
};

/**
 * Images clés d'une foulée, pour une planche d'images : la pose du pied, le milieu d'appui (bassin au-dessus
 * du pied), le décollage, le milieu du vol et la pose du pied suivant. L'appui retenu est le plus représentatif
 * de la phase de vitesse maximale (posture la plus proche des valeurs médianes), à défaut celui du milieu de course.
 * À appeler après measureTechnique (qui situe chaque appui dans la course).
 * @returns [{ key, label, t (temps réel, s), i (image la plus proche où l'athlète est vu), foot }] ou []
 *          foot : pied d'appui de l'image (pour le vol : celui qui vient de quitter le sol).
 */
export function keyFrames(frames, contacts, { fps } = {}) {
  const n = frames.length;
  if (!n || contacts.length < 2) return [];
  const dt = fps > 0 ? 1 / fps : median(frames.slice(1).map((f, i) => f.t - frames[i].t));
  const nearest = (t) => {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (frames[m].t < t) lo = m + 1;
      else hi = m;
    }
    if (lo > 0 && t - frames[lo - 1].t < frames[lo].t - t) lo--;
    // Athlète non vu sur cette image : la plus proche où il l'est, à deux images près.
    for (const d of [0, -1, 1, -2, 2]) if (frames[lo + d]?.pts) return lo + d;
    return -1;
  };
  const gaps = [];
  for (let j = 1; j < contacts.length; j++) gaps.push(contacts[j].td - contacts[j - 1].td);
  const usual = median(gaps.filter((g) => g > 0.1 && g < 0.6));
  const build = (j) => {
    const c = contacts[j];
    const next = contacts[j + 1];
    if (!next || !c.tdKnown || !c.toKnown || !next.tdKnown) return null;
    const step = next.td - c.td;
    if (!(step > 0.6 * usual && step < 1.6 * usual) || !(next.td > c.to)) return null;
    const tPose = c.tech?.t ?? c.td;
    // Milieu d'appui : instant où les hanches passent au-dessus du point d'appui.
    let tMid = (tPose + c.to) / 2;
    const hipX = (i) => (frames[i]?.pts ? (frames[i].pts[HIPS[0] * 3] + frames[i].pts[HIPS[1] * 3]) / 2 - c.px : NaN);
    for (let i = Math.max(1, c.s); i <= Math.min(n - 1, c.e); i++) {
      const a = hipX(i - 1);
      const b = hipX(i);
      if (finite(a) && finite(b) && a !== b && a * b <= 0) {
        tMid = frames[i - 1].t + ((frames[i].t - frames[i - 1].t) * a) / (a - b);
        break;
      }
    }
    tMid = Math.min(c.to, Math.max(tPose, tMid));
    const list = [
      ['pose', tPose, c.foot],
      ['milieu', tMid, c.foot],
      ['decollage', c.to, c.foot],
      ['vol', (c.to + next.td) / 2, c.foot],
      ['pose_suivante', next.tech?.t ?? next.td, next.foot],
    ].map(([key, t, foot]) => ({ key, label: KEY_LABELS[key], t, i: nearest(t), foot }));
    return list.every((q) => q.i >= 0 && Math.abs(frames[q.i].t - q.t) <= 2.5 * dt) ? list : null;
  };
  const cands = contacts.map((c, j) => ({ c, j, frames: build(j) })).filter((q) => q.frames);
  if (!cands.length) return [];
  const measured = cands.filter((q) => q.c.tech && q.c.tech.phase !== 'apres');
  const top = measured.filter((q) => q.c.tech.phase === 'vmax');
  const pool = top.length ? top : measured.length ? measured : cands;
  // Le plus représentatif : posture la plus proche des médianes du groupe ; à égalité, le plus au milieu.
  const SCALE = { trunk: 5, shin: 5, thigh: 8, footShare: 0.1, kneeTd: 8 };
  const med = {};
  for (const m of Object.keys(SCALE)) med[m] = median(pool.map((q) => q.c.tech?.[m]));
  const tMidRace = (pool[0].c.td + pool[pool.length - 1].c.td) / 2;
  const span = Math.max(1e-6, pool[pool.length - 1].c.td - pool[0].c.td);
  const score = (q) => {
    let s = 0;
    for (const m of Object.keys(SCALE)) {
      const v = q.c.tech?.[m];
      if (finite(v) && finite(med[m])) s += Math.abs(v - med[m]) / SCALE[m];
    }
    return s + (0.5 * Math.abs(q.c.td - tMidRace)) / span;
  };
  return pool.reduce((a, b) => (score(b) < score(a) ? b : a)).frames;
}

// Course simulée : un sprinteur « virtuel » filmé par une caméra sténopé (tests + exemple du site).
// Produit les mêmes données que MediaPipe (33 points en pixels) + la vérité terrain.

import { LM } from './analysis.js';

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCamera({ C = [40, -12, 1.5], yawDeg = 0, pitchDeg = 0, f = 1500, W = 1920, H = 1080 } = {}) {
  const yaw0 = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  // yawOverride (radians) : orientation de la caméra à cet instant (caméra qui suit l'athlète).
  const project = (X, Y, Z, yawOverride) => {
    const yaw = yawOverride ?? yaw0;
    const dx = X - C[0];
    const dy = Y - C[1];
    const dz = Z - C[2];
    const xr = dx * Math.cos(yaw) - dy * Math.sin(yaw);
    let depth = dx * Math.sin(yaw) + dy * Math.cos(yaw);
    // Inclinaison vers le bas (pitch positif = regarde vers le sol).
    const up = dz * Math.cos(pitch) + depth * Math.sin(pitch);
    depth = -dz * Math.sin(pitch) + depth * Math.cos(pitch);
    return [(f * xr) / depth + W / 2, (f * -up) / depth + H / 2];
  };
  // Coordonnées dans le repère de la caméra, en mètres : [vers la droite, vers le BAS, profondeur].
  const toCamera = (X, Y, Z, yawOverride) => {
    const yaw = yawOverride ?? yaw0;
    const dx = X - C[0];
    const dy = Y - C[1];
    const dz = Z - C[2];
    const xr = dx * Math.cos(yaw) - dy * Math.sin(yaw);
    const depth = dx * Math.sin(yaw) + dy * Math.cos(yaw);
    return [xr, -(dz * Math.cos(pitch) + depth * Math.sin(pitch)), -dz * Math.sin(pitch) + depth * Math.cos(pitch)];
  };
  return { project, toCamera, W, H, C };
}

/** Similitude q_prev ≈ s·q + t (moindres carrés) entre deux nuages de points. */
function fitSimilarity(q, qp) {
  const n = q.length;
  const mq = [0, 0];
  const mp = [0, 0];
  for (let i = 0; i < n; i++) {
    mq[0] += q[i][0] / n; mq[1] += q[i][1] / n;
    mp[0] += qp[i][0] / n; mp[1] += qp[i][1] / n;
  }
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const a = [q[i][0] - mq[0], q[i][1] - mq[1]];
    const b = [qp[i][0] - mp[0], qp[i][1] - mp[1]];
    num += a[0] * b[0] + a[1] * b[1];
    den += a[0] * a[0] + a[1] * a[1];
  }
  const sc = num / den;
  return { s: sc, tx: mp[0] - sc * mq[0], ty: mp[1] - sc * mq[1] };
}

/** Planning des appuis : vitesse croissante, pas de 2,0 → 2,2 m, fréquence ~4,3-4,5 Hz. */
function schedule(nSteps, startX) {
  const out = [];
  let X = startX;
  let td = 0;
  for (let k = 0; k < nSteps; k++) {
    const a = k / (nSteps - 1);
    const len = 2.0 + 0.2 * a;
    const time = 0.235 - 0.015 * a;
    const contact = 0.115 - 0.01 * a;
    out.push({ foot: k % 2 ? 'D' : 'G', td, to: td + contact, X, len, time });
    X += len;
    td += time;
  }
  return out;
}

function lerp(a, b, p) {
  return a + (b - a) * p;
}

/** Position (X, Z) de la pointe d'un pied au temps t (height : hauteur maximale du pied en l'air). */
function toeAt(list, t, height = 0.35) {
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (t >= c.td && t <= c.to) return [c.X, 0];
    const n = list[i + 1];
    if (n && t > c.to && t < n.td) {
      const p = (t - c.to) / (n.td - c.to);
      // Le pied ne s'arrête pas en l'air : ~1,5 m/s vers l'avant au décollage et à la pose.
      const beta = Math.min(0.5, (1.5 * (n.td - c.to)) / (n.X - c.X));
      const ease = (1 - beta) * (1 - Math.cos(Math.PI * p)) / 2 + beta * p;
      return [lerp(c.X, n.X, ease), height * Math.sin(Math.PI * p)];
    }
  }
  return null;
}

function hipAt(all, t) {
  const m = all.map((c) => ({ t: (c.td + c.to) / 2, X: c.X - 0.05 }));
  for (let i = 0; i < m.length - 1; i++) {
    if (t >= m[i].t && t <= m[i + 1].t) return lerp(m[i].X, m[i + 1].X, (t - m[i].t) / (m[i + 1].t - m[i].t));
  }
  return null;
}

/** Où en est la foulée au temps t : entre le milieu de l'appui i et celui de l'appui i + 1, à la fraction p. */
function strideAt(all, t) {
  for (let i = 0; i < all.length - 1; i++) {
    const a = (all[i].td + all[i].to) / 2;
    const b = (all[i + 1].td + all[i + 1].to) / 2;
    if (t >= a && t <= b) return { i, p: (t - a) / (b - a) };
  }
  return null;
}

/** Genou par cinématique inverse (cuisse = jambe = 0,43 m), plié vers l'avant. */
function kneeAt(hx, hz, ax, az) {
  const L = 0.43;
  const dx = ax - hx;
  const dz = az - hz;
  const d = Math.hypot(dx, dz);
  const mx = (hx + ax) / 2;
  const mz = (hz + az) / 2;
  if (d >= 2 * L) return [mx, mz];
  const h = Math.sqrt(L * L - (d / 2) ** 2);
  let nx = -dz / d;
  let nz = dx / d;
  if (nx < 0) { nx = -nx; nz = -nz; }
  return [mx + h * nx, mz + h * nz];
}

/**
 * Erreurs des points 3D de MediaPipe sur de vraies vidéos, mesurées au banc d'essai (200 m à 50 i/s, 2026-12) et
 * reproduites par simulateRun({ world: true, worldNoise: MEDIAPIPE_3D }) :
 * - white : bruit d'une image à l'autre, sur chaque coordonnée (m) ; core : sa part sur épaules et hanches ;
 * - depth, tau : erreur lente en profondeur (m, s), propre à chaque membre, qui pivote à la hanche ou à l'épaule
 *   (genou et coude bougent de moitié) : jambes écartées ou croisées vues de dessus, sur plusieurs images ;
 * - own : part de cette erreur lente propre à chaque point (dont les hanches : le bassin « tourne » tout seul).
 * Au banc comme dans la simulation : le bassin saute de 15° d'une image à l'autre une fois sur dix, une cheville
 * passe de l'autre côté de l'axe sur un tiers à la moitié des images, cuisse et jambe changent de longueur de ±15 %.
 */
export const MEDIAPIPE_3D = Object.freeze({ white: 0.035, core: 0.4, depth: 0.16, tau: 0.2, own: 0.2 });

// Membres pour l'erreur lente en profondeur, et part de cette erreur suivant la distance au pivot.
const LIMBS = [[25, 27, 29, 31], [26, 28, 30, 32], [13, 15, 17, 19, 21], [14, 16, 18, 20, 22]];
const LIMB_OF = new Map(LIMBS.flatMap((ks, j) => ks.map((k) => [k, j])));
const REACH = new Map([[25, 0.5], [26, 0.5], [13, 0.5], [14, 0.5]]);
const CORE = new Set([11, 12, 23, 24]);

/**
 * @returns { frames, truth: [{td, to, X, foot, visible}], H_world: points de calibration, cam }
 */
export function simulateRun({
  fps = 240,
  camera = {},
  noisePx = 3,
  dropRate = 0.02,
  seed = 1,
  swap = null, // [t0, t1] : inversion gauche/droite du squelette (erreur fréquente de MediaPipe)
  follow = false, // la caméra pivote pour suivre l'athlète (téléphone tenu à la main)
  wobble = 0, // tremblement de la main (radians)
  motionNoisePx = 0.15, // bruit de l'estimation du mouvement de caméra
  laneY = 0.61,
  startX = 24,
  nSteps = 16,
  // Technique (les valeurs par défaut ne changent rien aux jambes ni au tronc) :
  bounce = 0, // oscillation verticale du bassin, crête à crête (m) : au plus bas au milieu de l'appui
  swingHeight = 0.35, // hauteur maximale du pied en l'air (m) ; { G, D } pour simuler une asymétrie
  elbowDeg = 90, // angle du coude ; { G, D } possible
  armSwingDeg = 40, // balancement du bras de part et d'autre de la verticale
  world = false, // ajoute frames[i].world : les 33 points en 3D, au format « worldLandmarks » de MediaPipe
  worldNoise = 0, // bruit de ces points 3D : écart type (m), ou modèle d'erreurs réalistes (MEDIAPIPE_3D)
} = {}) {
  const rand = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const cam = makeCamera(camera);
  const all = schedule(nSteps, startX);
  const byFoot = { G: all.filter((c) => c.foot === 'G'), D: all.filter((c) => c.foot === 'D') };

  const perSide = (v) => (typeof v === 'object' ? v : { G: v, D: v });
  const lift = perSide(swingHeight);
  const elbow = perSide(elbowDeg);
  const UPPER_ARM = 0.3;
  const FOREARM = 0.27;

  // Squelette « réel » (en mètres : X le long de la course, Y latéral, Z vertical) au temps t.
  const bodyAt = (t) => {
    const hip = hipAt(all, t);
    const toes = { G: toeAt(byFoot.G, t, lift.G), D: toeAt(byFoot.D, t, lift.D) };
    if (hip === null || !toes.G || !toes.D) return null;
    const st = strideAt(all, t);
    // Bassin : au plus bas au milieu de l'appui, au plus haut au milieu du vol.
    const dz = bounce && st ? bounce * (Math.sin(Math.PI * st.p) ** 2 - 0.5) : 0;
    const hz = 0.88 + dz;
    // Bras : chacun avance avec la jambe opposée (et passe le long du corps au milieu de l'appui).
    const armPhase = st ? Math.sin(Math.PI * (st.i + st.p)) : 0;
    const world = new Array(33).fill(null);
    const side = { G: -1, D: 1 };
    for (const s of ['G', 'D']) {
      const y = laneY + side[s] * 0.08;
      const [tx, tz] = toes[s];
      let ankle = [tx - 0.15, tz + 0.07];
      // Jambe tendue au maximum : la cheville ne peut pas être plus loin que cuisse + jambe (0,86 m).
      const reach = Math.hypot(ankle[0] - hip, ankle[1] - hz);
      if (reach > 0.859) ankle = [hip + ((ankle[0] - hip) * 0.859) / reach, hz + ((ankle[1] - hz) * 0.859) / reach];
      const knee = kneeAt(hip, hz, ankle[0], ankle[1]);
      const L = s === 'G';
      world[L ? LM.L_TOE : LM.R_TOE] = [tx, y, tz];
      world[L ? LM.L_HEEL : LM.R_HEEL] = [tx - 0.22, y, tz + 0.02];
      world[L ? LM.L_ANKLE : LM.R_ANKLE] = [ankle[0], y, ankle[1]];
      world[L ? LM.L_KNEE : LM.R_KNEE] = [knee[0], y, knee[1]];
      world[L ? LM.L_HIP : LM.R_HIP] = [hip, laneY + side[s] * 0.1, hz];
      const sh = [hip + 0.12, laneY + side[s] * 0.18, 1.4 + dz];
      world[L ? LM.L_SHOULDER : LM.R_SHOULDER] = sh;
      // Bras dans le plan de course : coude sous l'épaule quand le bras est le long du corps, avant-bras vers l'avant.
      const th = (L ? 1 : -1) * ((armSwingDeg * Math.PI) / 180) * armPhase;
      const ph = th + Math.PI - (elbow[s] * Math.PI) / 180;
      const el = [sh[0] + UPPER_ARM * Math.sin(th), sh[1], sh[2] - UPPER_ARM * Math.cos(th)];
      world[L ? 13 : 14] = el;
      world[L ? 15 : 16] = [el[0] + FOREARM * Math.sin(ph), sh[1], el[2] - FOREARM * Math.cos(ph)];
    }
    world[LM.NOSE] = [hip + 0.2, laneY, 1.62 + dz];
    for (let k = 0; k < 33; k++) if (!world[k]) world[k] = [hip, laneY, 1.1];
    return world;
  };

  const t0 = all[1].td;
  const t1 = all[all.length - 2].to;
  const frames = [];
  const outOfFrame = [];
  const C = cam.C;
  // (Générateur à part pour le bruit des points 3D : la suite aléatoire des autres bruits ne change pas.)
  const rand3 = mulberry32(seed + 9973);
  const gauss3 = () => Math.sqrt(-2 * Math.log(rand3() + 1e-12)) * Math.cos(2 * Math.PI * rand3());
  // Modèle d'erreurs réalistes (MEDIAPIPE_3D) : erreurs lentes en profondeur, une par membre et une par point,
  // qui évoluent à chaque image (même quand l'athlète n'est pas vu).
  const model = world && worldNoise && typeof worldNoise === 'object' ? worldNoise : null;
  const keep = model ? Math.exp(-1 / (fps * model.tau)) : 0;
  const fresh = Math.sqrt(1 - keep * keep);
  const limbDrift = model ? LIMBS.map(() => model.depth * gauss3()) : null;
  const ownDrift = model ? Array.from({ length: 33 }, () => model.own * model.depth * gauss3()) : null;
  let yaw = null;
  let prevYaw = null;
  let S = 1;
  let U = [0, 0];
  for (let i = 0; t0 + i / fps <= t1; i++) {
    const t = t0 + i / fps;
    const hip = hipAt(all, t);
    if (model) {
      for (let j = 0; j < limbDrift.length; j++) limbDrift[j] = keep * limbDrift[j] + fresh * model.depth * gauss3();
      for (let k = 0; k < 33; k++) ownDrift[k] = keep * ownDrift[k] + fresh * model.own * model.depth * gauss3();
    }

    // Caméra qui suit l'athlète : orientation vers ses hanches + tremblement de la main.
    let camInfo;
    if (follow) {
      if (hip !== null) yaw = Math.atan2(hip - C[0], laneY - C[1]) + wobble * Math.sin(2 * Math.PI * 1.7 * t);
      if (prevYaw !== null && yaw !== null) {
        // Mouvement de caméra « mesuré » sur le sol autour de l'athlète (comme le ferait l'estimation sur l'image).
        const q = [];
        const qp = [];
        for (let dx = -4; dx <= 4; dx += 1) {
          for (const Y of [-1, 0, 1.22, 2.44]) {
            q.push(cam.project(hip + dx, Y, 0, yaw));
            qp.push(cam.project(hip + dx, Y, 0, prevYaw));
          }
        }
        const m = fitSimilarity(q, qp);
        const tx = m.tx + motionNoisePx * gauss();
        const ty = m.ty + motionNoisePx * gauss();
        U = [S * tx + U[0], S * ty + U[1]];
        S *= m.s;
      }
      prevYaw = yaw;
      camInfo = { S, Ux: U[0], Uy: U[1], yaw };
    }

    const world3 = bodyAt(t);
    if (!world3) {
      frames.push({ t, pts: null, cam: camInfo });
      outOfFrame.push(true);
      continue;
    }

    const pts = new Float32Array(99);
    let inside = true;
    for (let k = 0; k < 33; k++) {
      const [u, v] = cam.project(...world3[k], follow ? yaw : undefined);
      pts[k * 3] = u + noisePx * gauss();
      pts[k * 3 + 1] = v + noisePx * gauss();
      pts[k * 3 + 2] = 0.9;
      if ((k === LM.L_HIP || k === LM.L_TOE || k === LM.R_TOE) && (u < 0 || u > cam.W)) inside = false;
    }
    // Points 3D comme les donne MediaPipe : en mètres, origine au milieu des hanches, axes de la caméra
    // (x vers la droite de l'image, y vers le bas, z en profondeur).
    let w3 = null;
    if (world) {
      const camPts = world3.map((p) => cam.toCamera(...p, follow ? yaw : undefined));
      w3 = new Float32Array(99);
      if (model) {
        for (let k = 0; k < 33; k++) {
          const s = CORE.has(k) ? model.core * model.white : model.white;
          for (let c = 0; c < 3; c++) w3[k * 3 + c] = camPts[k][c] + s * gauss3();
          const j = LIMB_OF.get(k);
          w3[k * 3 + 2] += ownDrift[k] + (j === undefined ? 0 : (REACH.get(k) ?? 1) * limbDrift[j]);
        }
        // Origine au milieu des hanches telles que le modèle les voit.
        const o = [0, 1, 2].map((c) => (w3[LM.L_HIP * 3 + c] + w3[LM.R_HIP * 3 + c]) / 2);
        for (let k = 0; k < 33; k++) for (let c = 0; c < 3; c++) w3[k * 3 + c] -= o[c];
      } else {
        const o = [0, 1, 2].map((c) => (camPts[LM.L_HIP][c] + camPts[LM.R_HIP][c]) / 2);
        for (let k = 0; k < 33; k++) for (let c = 0; c < 3; c++) w3[k * 3 + c] = camPts[k][c] - o[c] + worldNoise * gauss3();
      }
    }
    if (swap && t >= swap[0] && t <= swap[1]) {
      for (const [a, b] of [[11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]) {
        for (const arr of w3 ? [pts, w3] : [pts]) {
          for (let c = 0; c < 3; c++) {
            const tmp = arr[a * 3 + c];
            arr[a * 3 + c] = arr[b * 3 + c];
            arr[b * 3 + c] = tmp;
          }
        }
      }
    }
    outOfFrame.push(!inside);
    const kept = inside && rand() >= dropRate;
    frames.push(w3 ? { t, pts: kept ? pts : null, cam: camInfo, world: kept ? w3 : null } : { t, pts: kept ? pts : null, cam: camInfo });
  }

  // Un appui est « visible » si l'athlète est dans le champ pendant tout l'appui (± 40 ms).
  const truth = all.map((c) => {
    let visible = c.td - 0.04 >= t0 && c.to + 0.04 <= t1;
    frames.forEach((f, i) => {
      if (f.t >= c.td - 0.04 && f.t <= c.to + 0.04 && outOfFrame[i]) visible = false;
    });
    return { ...c, visible, speed: c.len / c.time };
  });

  // Instant où les hanches passent à la distance X (pour simuler des temps de passage).
  const passageAt = (X) => {
    for (let t = t0; t <= t1; t += 0.0005) if (hipAt(all, t) >= X) return t;
    return NaN;
  };
  return { frames, truth, cam, passageAt, bodyAt };
}

/** Points de calibration (4 coins du couloir entre x0 et x1) vus par la caméra. */
export function calibrationPoints(cam, x0, x1, width = 1.22) {
  const world = [[x0, 0], [x1, 0], [x1, width], [x0, width]];
  const image = world.map(([X, Y]) => cam.project(X, Y, 0));
  return { world, image };
}

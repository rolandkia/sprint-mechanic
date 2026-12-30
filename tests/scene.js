// Images de synthèse d'une piste vue par une caméra connue (pour les tests du calage sur les couloirs).
// Décor : piste et ses lignes, pelouse, clôture avec ses poteaux et ses fils, ciel ; tout est texturé, comme une vraie
// vidéo, avec des détails à toutes les échelles.

import { project } from '../js/camera.js';

const SIZE = 256;
const grid = (() => {
  const g = new Float32Array(SIZE * SIZE);
  let s = 11;
  for (let i = 0; i < g.length; i++) {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    g[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  }
  return g;
})();

/** Relief aléatoire continu : une valeur par case, lue avec interpolation. */
function noise(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const a = x - x0;
  const b = y - y0;
  const m = SIZE - 1;
  const i = (y0 & m) * SIZE;
  const j = ((y0 + 1) & m) * SIZE;
  const p = x0 & m;
  const q = (x0 + 1) & m;
  return (1 - b) * ((1 - a) * grid[i + p] + a * grid[i + q]) + b * ((1 - a) * grid[j + p] + a * grid[j + q]);
}

/** Somme de reliefs de plus en plus fins, jusqu'à la taille d'un pixel (un vrai capteur moyenne ce qui est plus fin). */
function texture(x, y, pixel) {
  let sum = 0;
  for (let k = 0, f = 0.7; k < 9; k++, f *= 2) {
    const seen = 1 / (f * pixel); // taille d'une case, en pixels
    if (seen < 2) break;
    sum += Math.min(1, (seen - 2) / 2) * noise(x * f + 31 * k, y * f + 17 * k);
  }
  return sum;
}

/** Part d'un pixel couverte par une bande de demi-largeur `half` à la distance `off` de son milieu. */
const cover = (off, half, pixel) => Math.max(0, Math.min(1, (half + pixel / 2 - Math.abs(off)) / pixel));

/**
 * Luminance (0 à 255) de l'image, au format w × h.
 * @param cam    caméra au format de cette image (voir js/camera.js) : Y vers la caméra, piste en Z = 0
 * @param lines  positions latérales Y des lignes blanches (m), de 5 cm de large ; vide : une piste sans ligne
 * @param track  bords de la piste [Y du fond, Y du côté de la caméra]
 * @param wall   clôture : { Y, height }, avec deux fils blancs horizontaux et un poteau tous les 3 m
 */
export function renderTrack(cam, w, h, { lines, track = [-2, 8], wall = { Y: -9, height: 5 }, seed = 0 }) {
  const out = new Float32Array(w * h);
  const { R, C, f, cx, cy, k1 = 0 } = cam;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ex = (x - cx) / f;
      const ey = (y - cy) / f;
      let a = ex;
      let b = ey;
      for (let i = 0; i < 4 && k1; i++) {
        const k = 1 + k1 * (a * a + b * b);
        a = ex / k;
        b = ey / k;
      }
      const dx = R[0] * a + R[3] * b + R[6];
      const dy = R[1] * a + R[4] * b + R[7];
      const dz = R[2] * a + R[5] * b + R[8];
      const ground = dz < 0 ? -C[2] / dz : Infinity;
      const back = dy < 0 ? (wall.Y - C[1]) / dy : Infinity;
      let v;
      if (ground <= back) {
        const X = C[0] + ground * dx + seed;
        const Y = C[1] + ground * dy;
        // Un pixel couvre, en travers de la piste, d'autant plus de sol que la caméra est basse.
        const pixel = (ground / f) * Math.hypot(1, dy / dz);
        if (Y > track[0] && Y < track[1]) {
          v = 95 + 45 * texture(X, Y, pixel);
          for (const L of lines) if (Math.abs(Y - L) < 0.03 + pixel) v += (215 - v) * cover(Y - L, 0.025, pixel);
        } else {
          v = 105 + 90 * texture(X, Y, pixel);
        }
      } else if (back < Infinity && C[2] + back * dz < wall.height) {
        const X = C[0] + back * dx + seed;
        const Z = C[2] + back * dz;
        const pixel = back / f;
        v = 95 + 110 * texture(X, Z, pixel);
        const post = X - 3 * Math.round(X / 3);
        v += (45 - v) * cover(post, 0.05, pixel);
        for (const L of [1.1, 2]) if (Math.abs(Z - L) < 0.03 + pixel) v += (200 - v) * cover(Z - L, 0.02, pixel);
      } else {
        const n = Math.hypot(dx, dy, dz);
        v = 190 + 40 * texture((dx / n) * 12, (dz / n) * 12, 12 / f);
      }
      out[y * w + x] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return out;
}

/**
 * Caméra du simulateur (js/simulate.js) dans le repère de l'app (js/camera.js). Simulateur : X vers la droite, Y vers le
 * fond ; app : X vers la gauche, Y vers la caméra. `flip` : image retournée, l'athlète court dans l'autre sens.
 */
export function appCamera(yaw, pitch, C, flip = false) {
  const [c, s, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const axis = ([x, y, z]) => [flip ? x : -x, -y, z];
  const right = axis([c, -s, 0]).map((v) => (flip ? -v : v));
  return { C: [0, -C[1], C[2]], R: [...right, ...axis([-s * sp, -c * sp, -cp]), ...axis([s * cp, c * cp, -sp])] };
}

/**
 * Course simulée dont la caméra est connue à chaque image, comme après un calage réussi (sans passer par les images).
 * @returns { frames, truth, lanes } : images numérotées, vrais appuis, caméra de chaque image (voir laneCameras)
 */
export function knownRun({ simulateRun, C = [44, -14, 5.5], f = 2600, W = 1920, H = 1080, ...o }) {
  const pitch = Math.atan2(C[2] - 1, 0.61 - C[1]);
  const sim = simulateRun({ ...o, camera: { C, f, W, H, pitchDeg: (pitch * 180) / Math.PI }, follow: true });
  const frames = sim.frames.map((q, i) => ({ ...q, i }));
  const lanes = new Map(frames.map(({ i, cam }) => [i, { ...appCamera(cam.yaw, pitch, C), f, k1: 0, cx: W / 2, cy: H / 2 }]));
  return { frames, truth: sim.truth, lanes };
}

/** Lignes de couloir : de `far` couloirs derrière la course à `near` devant elle (0 : la ligne juste derrière). */
export const laneLines = (far = 1, near = 6) => Array.from({ length: far + near + 1 }, (_, k) => (k - far) * 1.22);

/**
 * Course simulée, filmée par une caméra connue qui pivote pour suivre l'athlète, puis montrée à LaneWatch comme l'app le fait.
 * @param o.C        caméra dans le repère du simulateur : [le long de la course, −distance, hauteur]
 * @param o.f, W, H  focale et format de la vidéo (px)
 * @param o.flip     l'athlète court vers la droite de l'image (sinon vers la gauche)
 * @param o.zoom     grossissement ajouté d'un bout à l'autre ; o.still : la caméra ne pivote pas
 * @param o.rise     hauteur (m) ajoutée à la caméra sur les premières images, jusqu'au quart de la vidéo
 * @param o.wait     nombre d'images d'attente avant le départ, athlète accroupi, caméra immobile
 * @returns { watch, poses, frames, cameraAt(i), render(i, w, h) }
 */
export function filmRun({ LaneWatch, simulateRun, C = [40, -13, 5], f = 1500, W = 1920, H = 1080, fps = 30, steps = 11, startX = 30, k1 = 0, lines = laneLines(), flip = false, zoom = 0, still = false, rise = 0, wait = 0 }) {
  const pitch = Math.atan2(C[2] - 1, 0.61 - C[1]);
  const sim = simulateRun({
    fps, camera: { C, pitchDeg: (pitch * 180) / Math.PI, f, W, H }, follow: true, wobble: 0.004, noisePx: 3, seed: 5, nSteps: steps, startX,
  });
  const { frames } = sim;
  // Attente avant le départ (`wait` images) : accroupi, un pied puis l'autre paraissant le plus bas.
  const start = frames.findIndex((q) => q.pts);
  const first = frames[start];
  const crouched = (k) => {
    const pts = Float32Array.from(first.pts);
    const low = Math.max(pts[94], pts[97]);
    for (const hip of [70, 73]) pts[hip] += 0.6 * (low - pts[hip]);
    [pts[94], pts[97]] = k % 2 ? [low, low - 4] : [low - 4, low];
    return { ...first, pts };
  };
  if (wait) frames.splice(0, start, ...Array.from({ length: wait }, (_, k) => crouched(k)));
  const cameraAt = (i, k = 1) => ({
    ...appCamera(frames[still ? frames.length >> 1 : i].cam.yaw, pitch, C, flip),
    f: f * k * (1 + (zoom * i) / frames.length),
    k1,
    cx: (W / 2) * k,
    cy: (H / 2) * k,
    C: [0, -C[1], C[2] + (i < frames.length / 4 ? rise : 0)],
  });
  const poses = frames.map((q, i) => ({ i, pts: q.pts && (flip ? Float32Array.from(q.pts, (v, k) => (k % 3 ? v : W - v)) : q.pts) }));
  const watch = new LaneWatch(W, H, fps);
  const render = (i, w, h) => renderTrack(cameraAt(i, w / W), w, h, { lines, seed: 500 });
  let box = null;
  poses.forEach(({ pts }, i) => {
    if (pts) {
      box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 33; k++) {
        const [x, y] = [pts[k * 3], pts[k * 3 + 1]];
        box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
      }
    }
    watch.add(i, () => render(i, watch.w / 2, watch.h / 2), () => render(i, watch.w, watch.h), box);
  });
  return { watch, poses, frames, cameraAt, render };
}

/** Morceau de la ligne de couloir j vue sur l'image i, entre deux abscisses (m) ; j = [de, à] : une ligne en travers. */
export function lanePiece({ cameraAt }, i, j, from, to) {
  const [ja, jb] = Array.isArray(j) ? j : [j, j];
  const [a, b] = [[from, ja], [to, jb]].map(([X, k]) => project(cameraAt(i), X, k * 1.22));
  return { i, x0: a[0], y0: a[1], x1: b[0], y1: b[1] };
}

// Caméra à sténopé qui pivote sans se déplacer ni zoomer. Module pur (pas de DOM).
//
// Repère du monde (mètres) : X le long de la course, Y vers la caméra, Z vers le haut ; la piste est en Z = 0.
// cam = { f, k1, cx, cy, C, R } : focale et centre de l'image en pixels, distorsion radiale, position [X, Y, Z],
// rotation monde → caméra (9 nombres, ligne par ligne ; à l'image x va à droite, y vers le bas, z devant).

import { mul3 } from './geometry.js';

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const transpose = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];

/** Matrice de la rotation d'angle |w| (radians) autour de l'axe w. */
export function rotation(w) {
  const t = Math.hypot(w[0], w[1], w[2]);
  if (t < 1e-12) return [...IDENTITY];
  const x = w[0] / t;
  const y = w[1] / t;
  const z = w[2] / t;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = 1 - c;
  return [
    c + x * x * k, x * y * k - z * s, x * z * k + y * s,
    y * x * k + z * s, c + y * y * k, y * z * k - x * s,
    z * x * k - y * s, z * y * k + x * s, c + z * z * k,
  ];
}

/** Inverse de rotation() : le vecteur axe × angle d'une matrice de rotation. */
export function rotationVector(R) {
  const t = Math.acos(Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)));
  const k = t < 1e-9 ? 0.5 : t / (2 * Math.sin(t));
  return [(R[7] - R[5]) * k, (R[2] - R[6]) * k, (R[3] - R[1]) * k];
}

/** Remet d'aplomb une matrice de rotation usée par les produits successifs (Gram-Schmidt). */
export function orthonormal(R) {
  const n1 = Math.hypot(R[0], R[1], R[2]);
  const a = [R[0] / n1, R[1] / n1, R[2] / n1];
  const d = a[0] * R[3] + a[1] * R[4] + a[2] * R[5];
  const b = [R[3] - d * a[0], R[4] - d * a[1], R[5] - d * a[2]];
  const n2 = Math.hypot(b[0], b[1], b[2]);
  for (let k = 0; k < 3; k++) b[k] /= n2;
  return [...a, ...b, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Rotation intermédiaire entre A (u = 0) et B (u = 1). */
export function between(A, B, u) {
  const w = rotationVector(mul3(B, transpose(A)));
  return orthonormal(mul3(rotation([w[0] * u, w[1] * u, w[2] * u]), A));
}

/** Point du monde → [x, y] dans l'image, ou null s'il est derrière la caméra. */
export function project(cam, X, Y, Z = 0) {
  const { C, R } = cam;
  const dx = X - C[0];
  const dy = Y - C[1];
  const dz = Z - C[2];
  const z = R[6] * dx + R[7] * dy + R[8] * dz;
  if (!(z > 0.1)) return null;
  const a = (R[0] * dx + R[1] * dy + R[2] * dz) / z;
  const b = (R[3] * dx + R[4] * dy + R[5] * dz) / z;
  const k = 1 + cam.k1 * (a * a + b * b);
  return [cam.f * a * k + cam.cx, cam.f * b * k + cam.cy];
}

/** Direction, dans le monde, de ce qu'on voit au pixel (x, y). */
export function ray(cam, x, y) {
  const ex = (x - cam.cx) / cam.f;
  const ey = (y - cam.cy) / cam.f;
  let a = ex;
  let b = ey;
  for (let i = 0; i < 5 && cam.k1; i++) {
    const k = 1 + cam.k1 * (a * a + b * b);
    a = ex / k;
    b = ey / k;
  }
  const R = cam.R;
  return [R[0] * a + R[3] * b + R[6], R[1] * a + R[4] * b + R[7], R[2] * a + R[5] * b + R[8]];
}

/** Point de la piste vu au pixel (x, y), pris à la hauteur Z : [X, Y], ou null s'il est au-dessus de l'horizon. */
export function onGround(cam, x, y, Z = 0) {
  const d = ray(cam, x, y);
  const s = (Z - cam.C[2]) / d[2];
  return s > 0 && Number.isFinite(s) ? [cam.C[0] + s * d[0], cam.C[1] + s * d[1]] : null;
}

/** Point du plan vertical de la course (à Y mètres) vu au pixel (x, y) : [X, Z], ou null. */
export function onRunPlane(cam, x, y, Y) {
  const d = ray(cam, x, y);
  const s = (Y - cam.C[1]) / d[1];
  return s > 0 && Number.isFinite(s) ? [cam.C[0] + s * d[0], cam.C[2] + s * d[2]] : null;
}

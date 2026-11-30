// Détection du squelette avec MediaPipe Pose, exécutée dans le navigateur (rien n'est envoyé sur un serveur).
// La vidéo est lue image par image (recherche + capture), pour ne sauter aucune image.

import { toGray, estimateMotion } from './motion.js';

const VERSION = '0.10.21';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL_URL = (name) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${name}/float16/1/pose_landmarker_${name}.task`;

let visionPromise = null;
const landmarkers = {};
let lastTimestamp = 0; // MediaPipe exige des horodatages strictement croissants, même d'une analyse à l'autre

/** Charge (une seule fois) le modèle demandé : 'lite' | 'full' | 'heavy'. */
export async function loadPose(model = 'full') {
  if (landmarkers[model]) return landmarkers[model];
  const { FilesetResolver, PoseLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
  visionPromise ??= FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const vision = await visionPromise;
  const create = (delegate) =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL(model), delegate },
      runningMode: 'VIDEO',
      numPoses: 3, // plusieurs coureurs possibles : on suit ensuite le bon
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  let lm;
  try {
    lm = await create('GPU');
  } catch {
    lm = await create('CPU');
  }
  landmarkers[model] = lm;
  return lm;
}

function seek(video, time) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - time) < 1e-6) {
      resolve();
      return;
    }
    const onSeeked = () => {
      video.removeEventListener('error', onError);
      resolve();
    };
    const onError = () => {
      video.removeEventListener('seeked', onSeeked);
      reject(new Error('Lecture de la vidéo impossible.'));
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.currentTime = time;
  });
}

/** Convertit une pose MediaPipe trouvée dans la fenêtre (sx, sy, côté) en pixels de la vidéo. */
function toPixels(landmarks, sx, sy, side) {
  const pts = new Float32Array(99);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  landmarks.forEach((p, k) => {
    const x = sx + p.x * side;
    const y = sy + p.y * side;
    pts[k * 3] = x;
    pts[k * 3 + 1] = y;
    pts[k * 3 + 2] = p.visibility ?? 1;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  });
  const cx = (pts[23 * 3] + pts[24 * 3]) / 2;
  const cy = (pts[23 * 3 + 1] + pts[24 * 3 + 1]) / 2;
  return { pts, center: [cx, cy], size: y1 - y0, box: [x0, y0, x1, y1] };
}

/** Couleur moyenne du maillot (milieu du buste), lue dans la fenêtre de recherche. */
function shirtColor(ctx, pts, sx, sy, side, cropSize) {
  const k = cropSize / side;
  const sxm = (pts[11 * 3] + pts[12 * 3]) / 2;
  const sym = (pts[11 * 3 + 1] + pts[12 * 3 + 1]) / 2;
  const hxm = (pts[23 * 3] + pts[24 * 3]) / 2;
  const hym = (pts[23 * 3 + 1] + pts[24 * 3 + 1]) / 2;
  const cx = ((sxm + hxm) / 2 - sx) * k;
  const cy = ((sym + hym) / 2 - sy) * k;
  const r = Math.max(2, Math.round(0.12 * Math.hypot(sxm - hxm, sym - hym) * k));
  const x0 = Math.round(cx - r);
  const y0 = Math.round(cy - r);
  if (x0 < 0 || y0 < 0 || x0 + 2 * r >= cropSize || y0 + 2 * r >= cropSize) return null;
  const d = ctx.getImageData(x0, y0, 2 * r, 2 * r).data;
  let R = 0, G = 0, B = 0;
  for (let i = 0; i < d.length; i += 4) {
    R += d[i]; G += d[i + 1]; B += d[i + 2];
  }
  const n = d.length / 4;
  const sum = R + G + B + 1;
  return { r: R / sum, g: G / sum, v: sum / (3 * n) };
}

function colorDistance(a, b) {
  if (!a || !b) return 0;
  return 10 * Math.hypot(a.r - b.r, a.g - b.g) + 0.5 * Math.abs(Math.log((a.v + 5) / (b.v + 5)));
}

/**
 * Parmi les personnes trouvées, l'athlète suivi : proche de sa position prévue (d'après sa vitesse
 * par rapport au décor), de taille et de couleur de maillot semblables.
 */
function pickPose(poses, pred, track, toRef) {
  let best = null;
  let bestCost = Infinity;
  const size = track.size;
  const speed = Math.hypot(track.vel[0], track.vel[1]); // px/image, repère stabilisé
  const moving = speed > 0.03 * track.sizeRef && track.missed < 30;
  for (const p of poses) {
    const d = Math.hypot(p.center[0] - pred[0], p.center[1] - pred[1]) / size;
    if (d > 0.8 * (1 + track.missed)) continue;
    if (moving) {
      // Un coureur lancé ne s'arrête pas net : une personne immobile (officiel, spectateur)
      // qu'il croise est écartée ; on continue sur la trajectoire prévue en attendant de le revoir.
      const ref = toRef(p.center);
      const k = track.missed + 1;
      const v = [(ref[0] - track.pos[0]) / k, (ref[1] - track.pos[1]) / k];
      const along = (v[0] * track.vel[0] + v[1] * track.vel[1]) / speed;
      if (along < 0.35 * speed || along > 3 * speed + 0.05 * track.sizeRef) continue;
    }
    // La taille change vite au départ (accroupi puis debout) et la couleur lue est bruitée : poids modérés.
    const cost = d + Math.abs(Math.log(p.size / size)) + 0.6 * Math.min(1.5, colorDistance(p.color, track.color));
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
  }
  return bestCost < 1.6 * (1 + 0.5 * track.missed) ? best : null;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Analyse les images de la vidéo entre t0 et t1 (temps de la vidéo, en s).
 *  - Mouvement de caméra : estimé sur le décor à chaque image (téléphone tenu à la main, panoramique, zoom).
 *  - Zoom sur l'athlète : le squelette est cherché dans une fenêtre carrée qui le suit
 *    (un coureur lointain, petit à l'image, devient détectable).
 * @param target { x, y, size? } position (et taille) de l'athlète sur la première image, en pixels vidéo
 * @returns frames [{ i, mediaTime, t (temps réel), pts | null, cam: { S, Ux, Uy, ok } }]
 *          cam : passage des pixels de cette image au repère de la première (p_ref = S·p + U)
 */
export async function extractPoses(video, { landmarker, fps, slow = 1, t0, t1, target, signal, onFrame }) {
  const W = video.videoWidth;
  const H = video.videoHeight;

  const CROP = 448;
  const crop = document.createElement('canvas');
  crop.width = CROP;
  crop.height = CROP;
  const cctx = crop.getContext('2d', { willReadFrequently: true });

  const mk = Math.min(1, 480 / Math.max(W, H)); // image réduite pour le mouvement de caméra
  const mW = Math.round(W * mk);
  const mH = Math.round(H * mk);
  const mCanvas = document.createElement('canvas');
  mCanvas.width = mW;
  mCanvas.height = mH;
  const mctx = mCanvas.getContext('2d', { willReadFrequently: true });

  const i0 = Math.max(0, Math.ceil(t0 * fps - 1e-6));
  const i1 = Math.min(Math.floor(t1 * fps), Math.floor(video.duration * fps) - 1);
  const total = i1 - i0 + 1;
  // Suivi dans le repère stabilisé (celui de la première image) : position, vitesse (px/image), taille.
  const track = {
    pos: target ? [target.x, target.y] : [W / 2, H / 2],
    vel: [0, 0],
    size: target?.size || 0.35 * H,
    color: null,
    colorN: 0,
    missed: 0,
    boxes: [],
  };
  let prevGray = null;
  let guess = { tx: 0, ty: 0 };
  let S = 1;
  let U = [0, 0];
  const frames = [];
  const base = lastTimestamp + 1000;

  for (let i = i0; i <= i1; i++) {
    if (signal?.aborted) throw new DOMException('Analyse annulée', 'AbortError');
    const mediaTime = (i + 0.5) / fps; // milieu de l'image i : évite les arrondis de recherche
    await seek(video, Math.min(mediaTime, video.duration - 1e-3));

    // 1. Mouvement de caméra, estimé sur le décor (sans les personnes vues à l'image précédente).
    mctx.drawImage(video, 0, 0, mW, mH);
    const gray = toGray(mctx.getImageData(0, 0, mW, mH));
    let ok = true;
    if (prevGray) {
      const exclude = track.boxes.map((b) => {
        const mx = 0.2 * (b[2] - b[0]) + 12 / mk;
        const my = 0.1 * (b[3] - b[1]) + 12 / mk;
        return [(b[0] - mx) * mk, (b[1] - my) * mk, (b[2] + mx) * mk, (b[3] + my) * mk];
      });
      const m = estimateMotion(prevGray, gray, mW, mH, { exclude, guess });
      ok = m.ok;
      if (m.ok) guess = { tx: m.tx, ty: m.ty };
      U = [S * (m.tx / mk) + U[0], S * (m.ty / mk) + U[1]];
      S *= m.s;
    }
    prevGray = gray;
    const toRaw = (p) => [(p[0] - U[0]) / S, (p[1] - U[1]) / S];
    const toRef = (p) => [S * p[0] + U[0], S * p[1] + U[1]];

    // 2. Squelette dans une fenêtre centrée sur la position prévue de l'athlète.
    const predRef = [track.pos[0] + track.vel[0] * (track.missed + 1), track.pos[1] + track.vel[1] * (track.missed + 1)];
    const pred = toRaw(predRef);
    const sizeRaw = track.size / S;
    const side = Math.min(W, H, Math.max(160, sizeRaw * (2.2 + 0.5 * Math.min(track.missed, 6))));
    const sx = clamp(pred[0] - side / 2, 0, W - side);
    const sy = clamp(pred[1] - side / 2, 0, H - side);
    cctx.drawImage(video, sx, sy, side, side, 0, 0, CROP, CROP);
    const ts = Math.max(lastTimestamp + 1, Math.round(base + mediaTime * 1000));
    lastTimestamp = ts;
    const res = landmarker.detectForVideo(crop, ts);
    const poses = (res.landmarks || []).map((l) => {
      const p = toPixels(l, sx, sy, side);
      p.color = shirtColor(cctx, p.pts, sx, sy, side, CROP);
      return p;
    });
    const pose = pickPose(poses, pred, { ...track, size: sizeRaw, sizeRef: track.size }, toRef);
    if (pose) {
      const ref = toRef(pose.center);
      const v = [(ref[0] - track.pos[0]) / (track.missed + 1), (ref[1] - track.pos[1]) / (track.missed + 1)];
      track.vel = frames.length ? [0.6 * track.vel[0] + 0.4 * v[0], 0.6 * track.vel[1] + 0.4 * v[1]] : [0, 0];
      track.pos = ref;
      track.size = frames.length ? 0.6 * track.size + 0.4 * pose.size * S : pose.size * S;
      if (pose.color) {
        // Couleur de référence : moyenne des premières images, puis mise à jour lente.
        const w = track.colorN < 10 ? 1 / (track.colorN + 1) : 0.05;
        track.color = track.color
          ? { r: (1 - w) * track.color.r + w * pose.color.r, g: (1 - w) * track.color.g + w * pose.color.g, v: (1 - w) * track.color.v + w * pose.color.v }
          : pose.color;
        track.colorN++;
      }
      track.missed = 0;
    } else {
      track.missed++;
    }
    track.boxes = poses.map((p) => p.box);

    const frame = { i, mediaTime, t: mediaTime / slow, pts: pose ? pose.pts : null, cam: { S, Ux: U[0], Uy: U[1], ok } };
    frames.push(frame);
    onFrame?.(frame, frames.length, total, { sx, sy, side });
  }
  return frames;
}

/**
 * Estime le nombre d'images/s du fichier en lisant quelques images au ralenti
 * (les navigateurs n'exposent pas directement cette information).
 */
export async function detectFps(video) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return null;
  const start = video.currentTime;
  const rate = video.playbackRate;
  const times = [];
  video.muted = true;
  video.playbackRate = 0.25;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    const cb = (_now, meta) => {
      times.push(meta.mediaTime);
      if (times.length < 16 && !video.ended) video.requestVideoFrameCallback(cb);
      else {
        clearTimeout(timer);
        resolve();
      }
    };
    video.requestVideoFrameCallback(cb);
    video.play().catch(() => {
      clearTimeout(timer);
      resolve();
    });
  });
  video.pause();
  video.playbackRate = rate;
  await seek(video, start).catch(() => {});
  const diffs = [];
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1];
    if (d > 1e-4) diffs.push(d);
  }
  if (diffs.length < 3) return null;
  const fps = 1 / Math.min(...diffs);
  const common = [24, 25, 30, 48, 50, 60, 100, 120, 200, 240, 960];
  const snap = common.find((c) => Math.abs(c - fps) / c < 0.04);
  return snap || Math.round(fps * 100) / 100;
}

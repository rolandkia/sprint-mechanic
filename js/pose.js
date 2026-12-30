// Détection du squelette avec MediaPipe Pose, exécutée dans le navigateur (rien n'est envoyé sur un serveur).
// La vidéo est lue image par image (recherche + capture), pour ne sauter aucune image.

import { toGray, estimateMotion } from './motion.js';
import { hueGap } from './relink.js';
import { wallsForRun, wallsDist } from './obstacles.js';
import { inLang } from './i18n.js';

const VERSION = '0.10.21';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL_URL = (name) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${name}/float16/1/pose_landmarker_${name}.task`;

let visionPromise = null;
const landmarkers = {};
let lastTimestamp = 0; // MediaPipe exige des horodatages strictement croissants, même d'une analyse à l'autre

/**
 * Charge (une seule fois) le modèle demandé : 'lite' | 'full' | 'heavy'.
 * mode 'VIDEO' pour suivre image après image, 'IMAGE' pour chercher les personnes sur une image isolée.
 */
export async function loadPose(model = 'full', mode = 'VIDEO') {
  const key = `${model}:${mode}`;
  // En mode VIDEO, MediaPipe garde en mémoire les personnes suivies à l'image précédente : réutilisé, le détecteur
  // ferait partir une analyse de la dernière image de la précédente (même vidéo ou non), et le suivi changerait
  // d'un passage à l'autre. Chaque analyse a donc le sien.
  if (mode === 'VIDEO' && landmarkers[key]) {
    landmarkers[key].close();
    delete landmarkers[key];
  }
  if (landmarkers[key]) return landmarkers[key];
  const { FilesetResolver, PoseLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
  visionPromise ??= FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const vision = await visionPromise;
  const create = (delegate) =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL(model), delegate },
      runningMode: mode,
      numPoses: mode === 'IMAGE' ? 6 : 3, // plusieurs coureurs possibles : on suit ensuite le bon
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
  landmarkers[key] = lm;
  return lm;
}

export function seek(video, time) {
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
      reject(new Error(inLang('Lecture de la vidéo impossible.', "The video can't be read.")));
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

/**
 * Personnes trouvées par MediaPipe dans la fenêtre (sx, sy, côté), dessinée dans `ctx` : squelette en pixels vidéo,
 * maillot, squelette 3D et score (visibilité moyenne des points).
 */
export function posesIn(res, ctx, sx, sy, side, cropSize) {
  return (res.landmarks || []).map((l, j) => {
    const p = toPixels(l, sx, sy, side);
    p.color = shirtColor(ctx, p.pts, sx, sy, side, cropSize);
    p.score = l.reduce((a, q) => a + (q.visibility ?? 1), 0) / l.length;
    // Squelette en 3D estimé par le modèle (mètres, origine au milieu des hanches, y vers le bas) :
    // sert aux angles indépendants de l'angle de vue.
    const w = res.worldLandmarks?.[j];
    if (w) {
      p.world = new Float32Array(99);
      w.forEach((q, k) => {
        p.world[k * 3] = q.x;
        p.world[k * 3 + 1] = q.y;
        p.world[k * 3 + 2] = q.z;
      });
    }
    return p;
  });
}

/** Personne coupée par le bord d'une fenêtre (et pas par le bord de l'image) : une fenêtre voisine la voit entière. */
function cutByWindow(p, x, y, side, W, H) {
  const m = 0.02 * side;
  return (p.box[0] < x + m && x > 0) || (p.box[1] < y + m && y > 0) ||
    (p.box[2] > x + side - m && x + side < W) || (p.box[3] > y + side - m && y + side < H);
}

/** Ajoute à `poses` les personnes de `extra` qui n'y sont pas déjà (la plus sûre d'abord). */
function mergePoses(poses, extra) {
  for (const p of [...extra].sort((a, b) => b.score - a.score)) {
    const dup = poses.some((q) => Math.hypot(p.center[0] - q.center[0], p.center[1] - q.center[1]) < 0.35 * Math.max(p.size, q.size));
    if (!dup) poses.push(p);
  }
  return poses;
}

// Écart entre deux maillots : hueGap (relink.js), teinte et, pour le blanc, le gris et le noir, clarté.
// Écarts de teinte mesurés sur une vraie course : même maillot ≤ 0,15 selon l'ombre et la posture,
// maillot rouge contre maillot vert ≈ 0,3.
const SHIRT_NEAR = 0.15; // en dessous : sans doute le même maillot
const SHIRT_FAR = 0.25; // au-dessus : sûrement un autre coureur
const SHIRT_READY = 15; // lectures nécessaires avant de se fier à la couleur du maillot
const SHIRT_BACK = 0.18; // écart toléré pour retrouver l'athlète après une perte
// Pendant une perte, la zone où l'athlète peut réapparaître grandit de 0,35 taille par image, mais pas plus vite
// que 17,5 tailles par seconde (sa valeur à 50 i/s) : comptée seulement par image, elle grandissait de 84 tailles
// par seconde à 240 i/s, et le coureur voisin était repris au bout de quelques centièmes de seconde.
// (Plus serrée, elle évite des sauts dans un peloton mais perd l'athlète après une longue occultation ou un zoom.)
const REACH = 17.5;
// L'athlète est parti quand il s'est éloigné d'une taille et demie de sa position de départ (un sprinteur la couvre
// en moins d'une seconde ; un coureur de 50 px qui attend accroupi « tremble » de quelques pixels par image).
const START_MOVE = 1.5;
// Reprise en mosaïque. Pendant une perte, la fenêtre de recherche grandit jusqu'à 5,2 tailles. Le détecteur de
// MediaPipe réduit l'image à 224 px : un coureur de 60 px n'y fait plus qu'une quarantaine de pixels et n'est plus
// trouvé. La même zone est alors aussi balayée par des fenêtres de TILE tailles, où il reste assez grand.
const TILE = 3.2;
const MOSAIC_AFTER = 3; // images perdues avant de balayer la zone
// La mosaïque ne retient personne à plus de MOSAIC_NEAR tailles de la position prévue, plus MOSAIC_DRIFT tailles par
// seconde de perte : dans un peloton, elle voit aussi tous les voisins (au 60 m, une reprise à 2,9 tailles après
// 0,16 s de perte était un autre coureur ; au 300 m, les bonnes tombent à moins de 1,6 taille).
// (Balayer plus large que la fenêtre pendant les longues pertes a été essayé : plus de reprises fausses au 300 m.)
const MOSAIC_NEAR = 1.5;
const MOSAIC_DRIFT = 2;
// Prédiction pendant une perte (voir predictLost) : vitesse ajustée sur les LOST_FIT dernières secondes suivies,
// hypothèses mises à l'épreuve sur les LOST_TRIAL dernières secondes, historique gardé sur LOST_TRAIL secondes.
const LOST_FIT = 0.4;
const LOST_TRIAL = 3;
const LOST_TRAIL = 4;
const LOST_TESTS = 25; // épreuves au plus, des plus récentes aux plus anciennes
// Zone de reprise pendant une perte, en tailles : LOST_ZONE[0] × erreur mesurée de la prévision + LOST_ZONE[1].
// (Hors ligne, sur les 5 vidéos du banc : la vraie position y tombe dans 98 à 100 % des cas jusqu'à 2 s de perte,
// pour un rayon moyen de 1,3 à 2,3 tailles ; au-delà de 3 s, l'erreur n'est plus mesurable et l'ancienne zone reste.)
// Elle ne borne que les personnes retenues, pas la fenêtre de recherche : resserrer aussi la fenêtre a été essayé, et
// a fait perdre l'athlète bien plus souvent (200 m : 85 instants justes sur 114 au lieu de 102 ; 300 m : 99 sur 147).
const LOST_ZONE = [1.5, 0.8];
// Obstacles peints sur la vidéo (js/obstacles.js), en tailles d'athlète. Perdu à moins de WALL_NEAR d'un obstacle
// (sa dernière position vue ou sa position prévue), l'athlète est derrière : il n'est repris qu'à moins de WALL_EXIT
// d'un obstacle, en plus des règles ordinaires. Quand sa position prévue s'éloigne des obstacles de plus de
// WALL_LEAVE, ou après WALL_MAX secondes, il devrait en être sorti et les règles ordinaires reviennent seules.
// (Le suivi en peloton, js/peloton.js, suit les mêmes.)
export const WALL_NEAR = 0.75;
export const WALL_EXIT = 1;
export const WALL_LEAVE = 2;
export const WALL_MAX = 4;

/**
 * Position de l'athlète (repère stabilisé) à l'image i, prolongée depuis l'observation n de `trail` : droite des
 * moindres carrés sur les observations des `fit` dernières images (moins sensible au tangage des hanches à chaque
 * foulée qu'une moyenne glissante). null si trop peu d'observations.
 */
function extend(trail, n, i, fit) {
  const from = trail[n].i - fit;
  let m = 0, mi = 0, m0 = 0, m1 = 0;
  for (let q = n; q >= 0 && trail[q].i > from; q--) {
    m++;
    mi += trail[q].i;
    m0 += trail[q].ref[0];
    m1 += trail[q].ref[1];
  }
  if (m < 3) return null;
  mi /= m; m0 /= m; m1 /= m;
  let sii = 0, s0 = 0, s1 = 0;
  for (let q = n; q > n - m; q--) {
    const di = trail[q].i - mi;
    sii += di * di;
    s0 += di * (trail[q].ref[0] - m0);
    s1 += di * (trail[q].ref[1] - m1);
  }
  if (!(sii > 0)) return null;
  return [m0 + (s0 / sii) * (i - mi), m1 + (s1 / sii) * (i - mi)];
}

const camToRaw = (cam, p) => [(p[0] - cam.U[0]) / cam.S, (p[1] - cam.U[1]) / cam.S];

/**
 * Où chercher l'athlète perdu, à l'écran, à l'image i ? Deux hypothèses :
 *  - « sur sa lancée » : il garde sa vitesse sur la piste (repère stabilisé, la caméra étant mesurée sur le décor) ;
 *  - « gardé dans l'image » : la personne qui filme le suit, il est resté là où il était à l'écran.
 * La première vaut pour une perte courte ou une caméra fixe ; la seconde pour une longue perte quand la caméra le
 * suit (virage, mouvement de caméra mal mesuré). Laquelle croire dépend de la vidéo et de la durée de la perte : sur
 * ce qui vient d'être suivi, chacune est mise à l'épreuve à la même échéance (qu'aurait-elle prévu, autant d'images
 * plus tôt, pour les dernières positions vues ?) et pèse à l'inverse de son erreur.
 * trail : positions vues récemment [{ i, ref, raw, size, cam: { S, U } }], la dernière étant la dernière vue.
 * perSec : images par seconde réelle (fps × facteur de ralenti).
 * @returns { raw: [x, y], w, err } position à l'écran, poids de l'hypothèse « sur sa lancée », et erreur de cette
 *          prévision à la même échéance sur ce qui vient d'être suivi (en tailles, la plus grande des épreuves ;
 *          null quand l'historique ne permet pas de la mesurer)
 */
export function predictLost(trail, i, cam, perSec) {
  const last = trail[trail.length - 1];
  const fit = Math.max(3, Math.round(LOST_FIT * perSec));
  const ahead = extend(trail, trail.length - 1, i, fit);
  if (!ahead) return { raw: last.raw, w: 0, err: null };
  const a = camToRaw(cam, ahead);
  const b = last.raw;
  const H = i - last.i;
  let eA = 0, eB = 0;
  const tests = [];
  const oldest = last.i - LOST_TRIAL * perSec;
  for (let q = trail.length - 1, o = q; q >= 0 && trail[q].i >= oldest && tests.length < LOST_TESTS; q--) {
    const t = trail[q];
    while (o >= 0 && trail[o].i > t.i - H) o--;
    if (o < 4 || trail[o].i !== t.i - H) continue; // pas vu exactement H images plus tôt
    const p = extend(trail, o, t.i, fit);
    if (!p) continue;
    const pa = camToRaw(t.cam, p);
    const pb = trail[o].raw;
    eA += Math.hypot(pa[0] - t.raw[0], pa[1] - t.raw[1]) / t.size;
    eB += Math.hypot(pb[0] - t.raw[0], pb[1] - t.raw[1]) / t.size;
    tests.push({ pa, pb, t });
  }
  const n = tests.length;
  let w;
  if (n >= 3) w = (eB / n + 0.02) / (eA / n + eB / n + 0.04);
  else {
    // Pas assez d'historique pour juger : sur sa lancée jusqu'à 0,3 s, puis peu à peu là où il était à l'écran.
    const s = H / perSec;
    w = s <= 0.3 ? 1 : s >= 1 ? 0 : (1 - s) / 0.7;
  }
  // Erreur de la prévision mélangée, à cette échéance, sur les dernières secondes suivies.
  let err = null;
  if (n >= 3) {
    err = 0;
    for (const { pa, pb, t } of tests) {
      const e = Math.hypot(w * pa[0] + (1 - w) * pb[0] - t.raw[0], w * pa[1] + (1 - w) * pb[1] - t.raw[1]) / t.size;
      err = Math.max(err, e);
    }
  }
  return { raw: [w * a[0] + (1 - w) * b[0], w * a[1] + (1 - w) * b[1]], w, err };
}

/**
 * Parmi les personnes trouvées, l'athlète suivi : proche de sa position prévue (d'après sa vitesse
 * par rapport au décor), de taille et de couleur de maillot semblables.
 */
function pickPose(poses, pred, track, toRef, why = [], out = {}) {
  let best = null;
  let bestCost = Infinity;
  let bestD = 0;
  let occluder = Infinity; // distance du plus proche coureur au maillot différent
  out.occluder = null;
  const size = track.size;
  // Vitesse de course récente (médiane, px/image dans le repère stabilisé) : robuste aux à-coups.
  const hist = [...track.speedHist].sort((a, b) => a - b);
  const speed = hist.length ? hist[hist.length >> 1] : 0;
  // Le filtre ne sert que juste après une détection sûre ; au-delà, on se fie à la position,
  // à la taille et à la couleur pour retrouver l'athlète (sinon le suivi s'enferme dans ses pertes).
  // (Pas avant le départ : sur un coureur accroupi qui attend, le tremblement de la détection passe pour une
  // vitesse, et l'image où il tremble moins le fait écarter comme immobile.)
  const moving = track.started && hist.length >= 3 && speed > 0.03 * track.sizeRef && track.missed <= 2;
  // Maillot : un écart moyen n'écarte un coureur que si un autre maillot correspond mieux ;
  // un écart franc l'écarte toujours (on préfère perdre l'athlète un instant que suivre quelqu'un d'autre).
  const shirtKnown = track.colorN >= SHIRT_READY;
  const someoneMatches = shirtKnown && poses.some((p) => p.color && hueGap(p.color, track.color) <= SHIRT_NEAR);
  for (const p of poses) {
    const d = Math.hypot(p.center[0] - pred[0], p.center[1] - pred[1]) / size;
    // D'une image à l'autre, l'athlète bouge peu par rapport à sa position prévue : un saut d'une demi-taille,
    // c'est un voisin. Pendant une perte, la zone acceptée s'élargit peu à peu (voir REACH).
    if (d > track.reach) {
      why.push('loin');
      continue;
    }
    if (moving) {
      // Un coureur lancé ne s'arrête pas net : une personne quasi immobile (officiel, spectateur)
      // qu'il croise est écartée. Seule la vitesse compte, pas sa direction (virages, zoom).
      const ref = toRef(p.center);
      const k = track.missed + 1;
      const v = Math.hypot(ref[0] - track.pos[0], ref[1] - track.pos[1]) / k;
      if (v < 0.3 * speed) {
        why.push('immobile');
        continue;
      }
    }
    // Un maillot d'une autre couleur, c'est un autre coureur (quand celui de l'athlète est bien connu).
    // Pour retrouver l'athlète après une perte, on exige un maillot bien lisible et bien semblable :
    // c'est là que les confusions arrivent (bras d'un voisin devant le buste, coureur à moitié caché).
    const gap = shirtKnown && p.color ? hueGap(p.color, track.color) : 0;
    const lost = shirtKnown && track.missed > 2;
    if (gap > SHIRT_FAR || (someoneMatches && gap > SHIRT_NEAR) || (lost && (!p.color || gap > SHIRT_BACK))) {
      why.push('maillot');
      if (d < occluder) {
        occluder = d;
        out.occluder = p;
      }
      continue;
    }
    // La taille change vite au départ (accroupi puis debout) : poids modéré.
    const cost = d + Math.abs(Math.log(p.size / size)) + 6 * hueGap(p.color, track.color);
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
      bestD = d;
    }
  }
  if (best && bestCost >= 1.6 * (1 + 0.5 * track.missed)) {
    why.push('ressemblance');
    return null;
  }
  out.occD = occluder;
  // Un autre coureur se trouve là où l'athlète devrait être : l'athlète est sans doute caché derrière lui.
  // On n'accepte pas pour autant un coureur plus loin au maillot semblable (deux maillots rouges, par exemple) :
  // l'athlète réapparaîtra à côté de celui qui le cache.
  if (best && bestD > occluder + 1.4) {
    why.push('masqué');
    return null;
  }
  return best;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Positions régulièrement espacées de fenêtres de taille `side` couvrant [from, to]. */
export function spread(from, to, side, overlap = 0.4) {
  const span = to - from;
  if (span <= side) return [from + (span - side) / 2];
  const n = Math.ceil((span - side) / (side * (1 - overlap))) + 1;
  return Array.from({ length: n }, (_, i) => from + ((span - side) * i) / (n - 1));
}

/**
 * Cherche toutes les personnes visibles sur l'image courante de la vidéo (dans `region`, la zone
 * affichée quand on a zoomé). La zone est balayée par fenêtres de deux tailles : les grandes trouvent
 * les coureurs proches, les petites les coureurs lointains, petits à l'image.
 * @returns [{ box: [x0, y0, x1, y1], center: [x, y], size, color, score }] triés de gauche à droite
 */
export async function detectPeople(video, { model = 'full', region } = {}) {
  const lm = await loadPose(model, 'IMAGE');
  const W = video.videoWidth;
  const H = video.videoHeight;
  const [rx0, ry0, rx1, ry1] = region || [0, 0, W, H];
  const CROP = 448;
  const canvas = document.createElement('canvas');
  canvas.width = CROP;
  canvas.height = CROP;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const found = [];
  const base = Math.min(rx1 - rx0, ry1 - ry0);
  for (const f of [1, 0.5]) {
    const side = Math.min(W, H, Math.round(base * f));
    for (const sy of spread(ry0, ry1, side)) {
      for (const sx of spread(rx0, rx1, side)) {
        const x = clamp(sx, 0, W - side);
        const y = clamp(sy, 0, H - side);
        ctx.drawImage(video, x, y, side, side, 0, 0, CROP, CROP);
        for (const p of posesIn(lm.detect(canvas), ctx, x, y, side, CROP)) {
          if (!cutByWindow(p, x, y, side, W, H)) found.push(p);
        }
      }
    }
  }

  // La même personne vue dans plusieurs fenêtres : on garde la détection la plus sûre.
  return mergePoses([], found)
    .sort((a, b) => a.center[0] - b.center[0])
    .map(({ box, center, size, color, score }) => ({ box, center, size, color, score }));
}

/**
 * Analyse les images de la vidéo entre t0 et t1 (temps de la vidéo, en s).
 *  - Mouvement de caméra : estimé sur le décor à chaque image (téléphone tenu à la main, panoramique, zoom).
 *  - Zoom sur l'athlète : le squelette est cherché dans une fenêtre carrée qui le suit
 *    (un coureur lointain, petit à l'image, devient détectable).
 * @param target { x, y, size? } position (et taille) de l'athlète sur la première image, en pixels vidéo
 * @returns frames [{ i, mediaTime, t (temps réel), pts | null, cam: { S, Ux, Uy, ok } }]
 *          cam : passage des pixels de cette image au repère de la première (p_ref = S·p + U)
 */
/**
 * Squelette de l'athlète image par image, de t0 à t1.
 * anchors : corrections « c'est moi, là » ({ mediaTime, x, y, size?, color? } en pixels vidéo), appliquées à
 * l'image correspondante ; la liste peut grandir pendant l'analyse (toucher la vidéo pour corriger le suivi).
 * startCam : position de la caméra à la première image, pour reprendre une analyse en cours de vidéo.
 * finder : détecteur en mode IMAGE (loadPose(modèle, 'IMAGE')), pour la reprise en mosaïque ; sans lui, pas de mosaïque.
 * target.others / anchor.others : les autres coureurs repérés sur l'image de départ (ou de la correction).
 * obstacles : obstacles peints sur la vidéo ({ mediaTime, dabs: [{ x, y, r }] } en pixels vidéo, voir js/obstacles.js).
 */
export async function extractPoses(video, { landmarker, finder, fps, slow = 1, t0, t1, target, anchors = [], obstacles = [], startCam, signal, onFrame, debug }) {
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
    speedHist: [],
    size: target?.size || 0.35 * H,
    // Athlète choisi parmi les coureurs détectés : la couleur de son maillot sert de point de départ,
    // complétée par les premières images suivies (la lecture varie un peu d'une fenêtre à l'autre).
    color: target?.color || null,
    colorN: target?.color ? 8 : 0,
    missed: 0,
    boxes: [],
    hide: null, // athlète caché derrière un autre coureur : { pos, vel, off, lost } de ce coureur (repère stabilisé)
    wall: null, // athlète caché derrière un obstacle peint (voir WALL_NEAR) : { since } (image où il y est entré)
    lastRaw: target ? [target.x, target.y] : null, // dernière position de l'athlète à l'écran
    trail: [], // dernières positions vues (LOST_TRAIL s), pour prédire où il est pendant une perte (predictLost)
    cruise: 0, // vitesse de course habituelle (tailles par seconde, repère stabilisé)
    // Départ : tant que l'athlète reste près de sa position de départ (repère stabilisé), il attend ou s'élance à
    // peine ; vitesse de course et règle « immobile » n'ont pas encore de sens (voir START_MOVE).
    home: null,
    started: false,
    probation: null, // reprise après une perte, en période d'essai
  };
  let prevGray = null;
  let guess = { tx: 0, ty: 0 };
  let S = startCam?.S ?? 1;
  let U = [startCam?.Ux ?? 0, startCam?.Uy ?? 0];
  const applied = new Set();
  const frames = [];
  const wallsAt = wallsForRun(obstacles, { tolerance: 0.5 / fps });
  const base = lastTimestamp + 1000;

  // Coureurs voisins au maillot semblable : chacun a sa trace (position et vitesse dans le repère stabilisé,
  // taille, maillot), mise à jour avec ce que voit la fenêtre de recherche autour de l'athlète. Un voisin vu
  // récemment « garde » sa détection : quand l'athlète est caché, le suivi ne peut pas la lui attribuer.
  let others = null;
  const freshLimit = Math.max(3, Math.round(0.15 * fps)); // vu il y a moins de 0,15 s : voisin « frais »
  const newOther = (pos, size, color) => ({ pos, vel: [0, 0], size, color: color || null, missed: 0, seen: 1 });
  // Seuls comptent les voisins au maillot semblable à celui de l'athlète (les autres sont déjà écartés
  // par leur couleur) : ce sont eux qui peuvent prendre sa place quand il est caché.
  const lookAlike = (color) => color && track.color && hueGap(color, track.color) <= SHIRT_FAR - 0.03;
  // Verdict de la période d'essai : 'rejected' (trop lent : ses images sont écartées, il devient un voisin),
  // 'accepted', ou null (pas encore assez vu). forced : on juge avec ce qu'on a (au moins 4 mesures).
  const settleProbation = (forced) => {
    const pr = track.probation;
    const need = forced ? 4 : Math.max(4, Math.round(0.3 * fps));
    if (!pr) return forced ? 'accepted' : null;
    if (pr.speeds.length < need) {
      if (!forced) return null;
      // Reprise de quelques images seulement, puis de nouveau perdu : trop peu pour en juger, on ne la garde pas.
      for (let k = pr.from; k < frames.length; k++) frames[k] = { ...frames[k], pts: null, world: null };
      return 'dropped';
    }
    const med = [...pr.speeds].sort((a, b) => a - b)[pr.speeds.length >> 1];
    // (Prudent : vu de face ou de dos, un sprinteur paraît lui aussi plus lent à l'image.)
    if (!(med < 0.4 * track.cruise)) return 'accepted';
    for (let k = pr.from; k < frames.length; k++) frames[k] = { ...frames[k], pts: null, world: null };
    others.push({ pos: track.pos, vel: track.vel, size: track.size, color: track.color, missed: 0, seen: 5 });
    return 'rejected';
  };
  const otherAhead = (o) => {
    const a = Math.min(o.missed + 1, 8);
    return [o.pos[0] + o.vel[0] * a, o.pos[1] + o.vel[1] * a];
  };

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
    others ??= (target?.others || []).filter((o) => lookAlike(o.color)).map((o) => newOther(toRef([o.x, o.y]), o.size * S, o.color));
    const walls = wallsAt(mediaTime, toRef, S);

    // 2. Squelette dans une fenêtre centrée sur la position prévue de l'athlète.
    // Prédiction : trajectoire prolongée, mais pas indéfiniment pendant une perte (virage, zoom).
    // Correction de l'utilisateur pour cette image : on cherche l'athlète là où il a été touché.
    const anchor = anchors.find((a) => !applied.has(a) && a.mediaTime >= t0 - 1 / fps && a.mediaTime <= mediaTime + 0.5 / fps);
    if (anchor) applied.add(anchor);
    // Caché derrière un autre coureur : l'athlète avance avec lui.
    const ahead = Math.min(track.missed + 1, 8);
    const hide = anchor ? null : track.hide;
    // Perte courte : trajectoire prolongée (8 images au plus). Au-delà : sur sa lancée ou resté là où il était à
    // l'écran, selon ce qui a le mieux prédit sur cette vidéo (predictLost) ; sans historique, là où il était à l'écran.
    // (Dès la première image perdue, la prévision n'était guère meilleure, mais chaque pixel de décalage de la fenêtre
    // change ce que voit le détecteur : au banc, des suivis entiers changeaient de cours sans raison.)
    const lostAt = !anchor && !hide && track.missed > 8 && track.trail.length >= 2
      ? predictLost(track.trail, i, { S, U }, fps * slow)
      : null;
    const predRef = anchor
      ? toRef([anchor.x, anchor.y])
      : hide
        ? [hide.pos[0] + hide.vel[0] + hide.off[0], hide.pos[1] + hide.vel[1] + hide.off[1]]
        : lostAt
          ? toRef(lostAt.raw)
          : track.missed > 8 && track.lastRaw
            ? toRef(track.lastRaw)
            : [track.pos[0] + track.vel[0] * ahead, track.pos[1] + track.vel[1] * ahead];
    const pred = toRaw(predRef);
    const sizeRaw = anchor?.size || track.size / S;
    // Derrière un obstacle peint : jusqu'à ce que sa position prévue s'en éloigne (ou trop longtemps caché).
    if (track.wall && (anchor || wallsDist(walls, predRef) > WALL_LEAVE * track.size || i - track.wall.since > WALL_MAX * fps * slow)) {
      track.wall = null;
    }
    const wall = !!track.wall;
    // Il ne peut reparaître qu'au bord de l'obstacle : les personnes vues ailleurs sont écartées.
    const behind = (list) =>
      wall
        ? list.filter((p) => {
            const ok = wallsDist(walls, toRef(p.center)) <= WALL_EXIT * track.size;
            if (!ok) why.push('obstacle');
            return ok;
          })
        : list;
    // Zone où l'athlète perdu peut réapparaître (en tailles), d'après l'erreur mesurée de la prévision : au 300 m,
    // elle écarte un coureur à 2 tailles de la position prévue après 1 à 1,5 s de perte, que l'ancienne zone (qui
    // grandit de 10 à 17,5 tailles par seconde) laissait reprendre.
    const zone = lostAt?.err != null ? LOST_ZONE[0] * lostAt.err + LOST_ZONE[1] : Infinity;
    // Fenêtre élargie pendant une perte, sauf quand on sait derrière qui l'athlète est caché.
    const grow = hide || anchor ? 1 : Math.min(track.missed, 6);
    const side = Math.min(W, H, Math.max(160, sizeRaw * (2.2 + 0.5 * grow)));
    const sx = clamp(pred[0] - side / 2, 0, W - side);
    const sy = clamp(pred[1] - side / 2, 0, H - side);
    cctx.drawImage(video, sx, sy, side, side, 0, 0, CROP, CROP);
    const ts = Math.max(lastTimestamp + 1, Math.round(base + mediaTime * 1000));
    lastTimestamp = ts;
    const poses = posesIn(landmarker.detectForVideo(crop, ts), cctx, sx, sy, side, CROP);
    // Reprise en mosaïque (voir TILE) : athlète perdu, fenêtre devenue grande devant lui. La même zone est balayée
    // par des fenêtres plus petites, sans mémoire d'une image à l'autre (mode IMAGE). Ces détections ne servent
    // qu'à retrouver l'athlète : voisins, coureur qui le cache, mouvement de caméra et relecture ne voient que
    // celles de la fenêtre principale (rien ne change quand la mosaïque ne le retrouve pas).
    let tiles = 0;
    let extra = [];
    const near = Math.min(zone, MOSAIC_NEAR + (MOSAIC_DRIFT * track.missed) / (fps * slow)); // en tailles
    const mosaic = () => {
      if (!finder || anchor || hide || track.missed < MOSAIC_AFTER) return [];
      // (Perdu depuis plus de 2 s, caché ou hors champ : une image sur trois suffit. Au 300 m, les reprises de la
      // mosaïque arrivent toutes avant 1,5 s de perte, et une perte jusqu'à la fin allongeait l'analyse de 60 %.)
      if (track.missed > 2 * fps * slow && track.missed % 3) return [];
      const tile = Math.min(W, H, Math.max(160, TILE * sizeRaw));
      if (side <= 1.25 * tile) return []; // la fenêtre principale le voit assez grand
      const found = [];
      for (const ty of spread(sy, sy + side, tile, 0.35)) {
        for (const tx of spread(sx, sx + side, tile, 0.35)) {
          const x = clamp(tx, 0, W - tile);
          const y = clamp(ty, 0, H - tile);
          cctx.drawImage(video, x, y, tile, tile, 0, 0, CROP, CROP);
          tiles++;
          for (const p of posesIn(finder.detect(crop), cctx, x, y, tile, CROP)) {
            p.tile = true;
            if (!cutByWindow(p, x, y, tile, W, H)) found.push(p);
          }
        }
      }
      return mergePoses([...poses], found).slice(poses.length);
    };
    const why = [];
    const seen = {};
    const missedBefore = track.missed;
    const nbPred = others.map(otherAhead);
    let pose;
    if (anchor) {
      // Le coureur suivi jusqu'ici (par erreur) devient un voisin ; les coureurs repérés à la correction aussi.
      const ptRef = toRef([anchor.x, anchor.y]);
      if (frames.length && track.missed <= 2 && Math.hypot(track.pos[0] - ptRef[0], track.pos[1] - ptRef[1]) > 0.5 * track.size) {
        others.push(newOther(track.pos, track.size, track.color));
      }
      for (const o of anchor.others || []) {
        if (!lookAlike(o.color)) continue;
        const r = toRef([o.x, o.y]);
        if (!others.some((q) => Math.hypot(q.pos[0] - r[0], q.pos[1] - r[1]) < 0.4 * q.size)) others.push(newOther(r, o.size * S, o.color));
      }
      // La personne touchée (cadre qui contient le point, sinon la plus proche) devient l'athlète :
      // le suivi repart d'elle, avec son maillot.
      const pt = [anchor.x, anchor.y];
      const m = 0.1 * sizeRaw;
      const inside = poses.filter((p) => pt[0] >= p.box[0] - m && pt[0] <= p.box[2] + m && pt[1] >= p.box[1] - m && pt[1] <= p.box[3] + m);
      const near = (inside.length ? inside : poses).sort(
        (a, b) => Math.hypot(a.center[0] - pt[0], a.center[1] - pt[1]) - Math.hypot(b.center[0] - pt[0], b.center[1] - pt[1])
      )[0];
      pose = near && Math.hypot(near.center[0] - pt[0], near.center[1] - pt[1]) < 0.8 * near.size ? near : null;
      const c = pose ? toRef(pose.center) : predRef;
      Object.assign(track, {
        pos: c,
        vel: [0, 0],
        speedHist: [],
        // (Désigné peut-être pendant qu'il attend au départ : il n'est réputé parti qu'après s'être éloigné de là.)
        home: c,
        started: false,
        size: (pose ? pose.size : sizeRaw) * S,
        missed: 0,
        hide: null,
        wall: null,
        trail: [],
        color: anchor.color || pose?.color || null,
        colorN: anchor.color || pose?.color ? 8 : 0,
      });
      why.push('correction');
    } else {
      // Athlète perdu : une détection qui prolonge la trace d'un voisin au maillot semblable lui revient.
      // (Un voisin au maillot bien différent reste candidat : il sera écarté par sa couleur, et sert à savoir
      // derrière qui l'athlète est caché.)
      const free = (list) =>
        track.missed > 0
          ? list.filter((p) => {
              if (track.color && p.color && hueGap(p.color, track.color) > SHIRT_FAR) return true;
              const r = toRef(p.center);
              const dA = Math.hypot(r[0] - predRef[0], r[1] - predRef[1]) / track.size;
              const taken = others.some(
                (o, j) => o.seen >= 3 && o.missed <= freshLimit && Math.hypot(r[0] - nbPred[j][0], r[1] - nbPred[j][1]) / o.size < Math.min(0.45, dA)
              );
              if (taken) why.push('voisin');
              return !taken;
            })
          : list;
      const candidates = behind(free(poses));
      // (En secondes réelles : un ralenti exporté à 30 i/s reste filmé à 240 i/s.)
      const reach = Math.min(zone, 0.45 + Math.min(0.35 * track.missed, (REACH * track.missed) / (fps * slow)));
      const state = { ...track, size: sizeRaw, sizeRef: track.size, reach };
      pose = pickPose(candidates, pred, state, toRef, why, seen);
      if (!pose) {
        extra = mosaic();
        if (extra.length) {
          // Choix parmi tout ce qui est vu (un coureur qui cache l'athlète écarte toujours un sosie plus loin) ;
          // seule une détection de la mosaïque est retenue, la fenêtre principale ayant déjà été jugée.
          const more = pickPose([...candidates, ...behind(free(extra))], pred, state, toRef, why, {});
          if (more?.tile && Math.hypot(more.center[0] - pred[0], more.center[1] - pred[1]) <= near * sizeRaw) pose = more;
        }
      }
    }
    // Période d'essai après une reprise : un sprinteur lancé ne marche pas. Si la personne reprise va
    // nettement moins vite que l'athlète jusque-là (spectateur, officiel qui marche), la reprise est annulée
    // (ses images sont écartées) et cette personne devient un voisin.
    if (pose && !anchor) {
      const r = toRef(pose.center);
      // Vitesse dans le repère stabilisé (tailles par seconde) depuis la dernière image suivie.
      const inst = (Math.hypot(r[0] - track.pos[0], r[1] - track.pos[1]) / (missedBefore + 1) / track.size) * fps;
      if (missedBefore >= 2 && track.cruise > 2) {
        // Nouvelle reprise pendant un essai : l'essai se prolonge par-dessus cette courte perte, et tout le
        // passage sera jugé d'un bloc (quelques images ne suffisent pas à dire si la personne court ou marche).
        track.probation ??= {
          from: frames.length,
          speeds: [],
          saved: {
            pos: track.pos, vel: track.vel, size: track.size, color: track.color, colorN: track.colorN,
            speedHist: track.speedHist, lastRaw: track.lastRaw, trail: track.trail, missed: missedBefore,
          },
        };
      } else if (track.probation) {
        if (Number.isFinite(inst)) track.probation.speeds.push(inst);
        const verdict = settleProbation(false);
        if (verdict === 'rejected') {
          // Retour à l'état d'avant la reprise : l'athlète est de nouveau perdu.
          const { saved, from } = track.probation;
          Object.assign(track, saved, { missed: saved.missed + (frames.length - from), hide: null });
          others[others.length - 1].pos = r; // (le voisin ajouté est à sa position actuelle)
          why.push('trop lent');
          pose = null;
        }
        if (verdict) track.probation = null;
      } else if (missedBefore === 0 && frames.length > 1 && track.started) {
        // Vitesse de course habituelle, apprise seulement quand l'athlète est sûrement suivi, et une fois parti
        // (sinon le tremblement d'un coureur immobile la fausse, et l'essai qui suit une perte le juge trop lent).
        track.cruise = track.cruise ? 0.95 * track.cruise + 0.05 * inst : inst;
      }
    } else if (!pose && track.missed > 10 && track.probation) {
      settleProbation(true); // de nouveau perdu pour de bon : l'essai est jugé avec ce qu'on a vu
      track.probation = null;
    }
    // Diagnostic facultatif : ce qui a été vu à chaque image et pourquoi l'athlète a été retenu ou non.
    debug?.push({
      t: mediaTime, seen: poses.length, ok: !!pose, why, prob: !!track.probation, side: Math.round(side), size: Math.round(sizeRaw), missed: track.missed, hidden: !!hide, wall, tiles,
      px: Math.round(pred[0]), lw: lostAt && +lostAt.w.toFixed(2), zone: Number.isFinite(zone) ? +zone.toFixed(2) : null,
      track: track.color && { r: +track.color.r.toFixed(3), g: +track.color.g.toFixed(3) },
      cands: [...poses, ...extra].map((p) => ({
        chosen: p === pose,
        tile: !!p.tile,
        d: +(Math.hypot(p.center[0] - pred[0], p.center[1] - pred[1]) / sizeRaw).toFixed(2),
        c: p.color && { r: +p.color.r.toFixed(3), g: +p.color.g.toFixed(3), v: Math.round(p.color.v) },
        x: Math.round(p.center[0]),
        s: Math.round(p.size),
      })),
    });
    if (pose) {
      const ref = toRef(pose.center);
      const v = [(ref[0] - track.pos[0]) / (track.missed + 1), (ref[1] - track.pos[1]) / (track.missed + 1)];
      // Après une longue perte, le déplacement moyen sur le trou ne dit rien de la vitesse : on repart de zéro.
      const fresh = !frames.length || track.missed > 8;
      track.vel = fresh ? [0, 0] : [0.6 * track.vel[0] + 0.4 * v[0], 0.6 * track.vel[1] + 0.4 * v[1]];
      if (!fresh) track.speedHist = [...track.speedHist, Math.hypot(v[0], v[1])].slice(-10);
      track.home ??= ref;
      if (!track.started && Math.hypot(ref[0] - track.home[0], ref[1] - track.home[1]) > START_MOVE * track.size) track.started = true;
      track.pos = ref;
      track.size = frames.length ? 0.6 * track.size + 0.4 * pose.size * S : pose.size * S;
      // Couleur de référence : moyenne des premières images, puis mise à jour lente, et seulement avec
      // des lectures proches (un échange de coureur ne doit pas pouvoir la faire dériver).
      if (pose.color && (track.colorN < SHIRT_READY || hueGap(pose.color, track.color) < 0.12)) {
        const w = track.colorN < SHIRT_READY ? 1 / (track.colorN + 1) : 0.04;
        track.color = track.color
          ? { r: (1 - w) * track.color.r + w * pose.color.r, g: (1 - w) * track.color.g + w * pose.color.g, v: (1 - w) * track.color.v + w * pose.color.v }
          : pose.color;
        track.colorN++;
      }
      track.missed = 0;
      track.hide = null;
      track.wall = null;
      track.lastRaw = pose.center;
      // (Nouveau tableau à chaque image : la période d'essai garde l'ancien pour revenir en arrière.)
      const obs = { i, ref, raw: pose.center, size: pose.size, cam: { S, U } };
      const keep = i - LOST_TRAIL * fps * slow;
      track.trail = [...track.trail.filter((o) => o.i >= keep), obs];
    } else {
      track.missed++;
      // Disparu contre un obstacle peint : il est derrière (et non caché par un coureur qui passe).
      if (!track.wall && walls.length && Math.min(wallsDist(walls, track.pos), wallsDist(walls, predRef)) < WALL_NEAR * track.size) {
        track.wall = { since: i };
      }
      if (track.wall) {
        track.hide = null;
      } else if (hide) {
        // On garde la trace du coureur qui cache l'athlète (le plus proche de sa position attendue).
        const exp = [hide.pos[0] + hide.vel[0], hide.pos[1] + hide.vel[1]];
        let near = null;
        let nd = Infinity;
        for (const p of poses) {
          const r = toRef(p.center);
          const dd = Math.hypot(r[0] - exp[0], r[1] - exp[1]);
          if (dd < nd) {
            nd = dd;
            near = r;
          }
        }
        if (near && nd < 0.8 * track.size) {
          hide.vel = [0.7 * hide.vel[0] + 0.3 * (near[0] - hide.pos[0]), 0.7 * hide.vel[1] + 0.3 * (near[1] - hide.pos[1])];
          hide.pos = near;
          hide.lost = 0;
        } else if (++hide.lost > 10) {
          track.hide = null;
        } else {
          // Coureur masquant pas détecté sur cette image : il continue sur sa lancée.
          hide.pos = exp;
          hide.vel = [0.8 * hide.vel[0], 0.8 * hide.vel[1]];
        }
      } else if (seen.occluder && seen.occD < 0.7) {
        // L'athlète vient de disparaître et un coureur au maillot différent est à sa place : il le cache.
        const r = toRef(seen.occluder.center);
        track.hide = { pos: r, vel: [...track.vel], off: [predRef[0] - r[0], predRef[1] - r[1]], lost: 0 };
      }
    }
    // Voisins : tout ce que voit la fenêtre de recherche autour de l'athlète.
    // (Le détecteur renvoie parfois l'athlète en double : une détection collée à lui n'est pas un voisin.)
    const nearAthlete = (p) => pose && Math.hypot(p.center[0] - pose.center[0], p.center[1] - pose.center[1]) < 0.5 * sizeRaw;
    const obs = poses.filter((p) => p !== pose && !nearAthlete(p));
    const used = new Set();
    // Athlète pas sûrement identifié sur cette image : ce qui est près de sa position prévue pourrait être lui,
    // aucun voisin ne doit le récupérer.
    const sure = pose && (anchor || (missedBefore === 0 && !track.probation));
    if (!sure) {
      for (const p of obs) {
        const r = toRef(p.center);
        if (Math.hypot(r[0] - predRef[0], r[1] - predRef[1]) < 0.8 * track.size) used.add(p);
      }
    }
    others
      .map((o, j) => j)
      .sort((a, b) => others[a].missed - others[b].missed)
      .forEach((j) => {
        const o = others[j];
        const pr = nbPred[j] || otherAhead(o); // (voisin ajouté sur cette image : pas encore de prévision)
        let best = null;
        let bd = Infinity;
        for (const p of obs) {
          if (used.has(p)) continue;
          const r = toRef(p.center);
          const d = Math.hypot(r[0] - pr[0], r[1] - pr[1]) / o.size;
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
        const sameShirt = !o.color || !best?.color || hueGap(best.color, o.color) < SHIRT_FAR;
        if (best && bd < Math.min(1.2, 0.6 + 0.1 * o.missed) && sameShirt) {
          used.add(best);
          const r = toRef(best.center);
          const v = [(r[0] - o.pos[0]) / (o.missed + 1), (r[1] - o.pos[1]) / (o.missed + 1)];
          o.vel = o.missed > 8 ? [0, 0] : [0.6 * o.vel[0] + 0.4 * v[0], 0.6 * o.vel[1] + 0.4 * v[1]];
          o.pos = r;
          o.size = 0.7 * o.size + 0.3 * best.size * S;
          if (best.color) {
            o.color = o.color
              ? { r: 0.9 * o.color.r + 0.1 * best.color.r, g: 0.9 * o.color.g + 0.1 * best.color.g, v: 0.9 * o.color.v + 0.1 * best.color.v }
              : best.color;
          }
          o.missed = 0;
          o.seen++;
        } else {
          o.missed++;
        }
      });
    // Suivi sûr depuis combien d'images (les pertes d'une ou deux images, fréquentes, ne remettent pas à zéro).
    if (sure) track.sureRun = (track.sureRun || 0) + 1;
    else if (!pose && track.missed > 5) track.sureRun = 0;
    else if (track.probation) track.sureRun = 0;
    // Nouveaux voisins : seulement quand l'athlète est sûrement identifié sur cette image (sinon on risquerait
    // de prendre l'athlète lui-même pour un voisin). Une trace de voisin posée sur l'athlète (fantôme) est supprimée.
    if (sure) {
      const a = toRef(pose.center);
      others = others.filter((o) => Math.hypot(o.pos[0] - a[0], o.pos[1] - a[1]) > 0.4 * track.size);
      // Nouveau voisin seulement après une demi-seconde de suivi sûr (pas juste après une reprise),
      // et nettement à l'écart de l'athlète.
      if (anchor || track.sureRun >= Math.round(0.5 * fps)) {
        for (const p of obs) {
          if (used.has(p) || !lookAlike(p.color)) continue;
          if (Math.hypot(p.center[0] - pose.center[0], p.center[1] - pose.center[1]) < 0.8 * sizeRaw) continue;
          others.push(newOther(toRef(p.center), p.size * S, p.color));
        }
      }
    }
    others = others.filter((o) => o.missed <= 3 * fps);
    if (debug?.length) {
      const d = debug[debug.length - 1];
      d.nb = others.filter((o) => o.missed <= freshLimit).length;
      d.nbx = others.map((o) => [Math.round(toRaw(o.pos)[0]), o.missed]);
      d.ax = pose ? Math.round(pose.center[0]) : null;
    }
    // (L'athlète retrouvé par la mosaïque compte parmi les personnes vues.)
    const viewed = pose?.tile ? [...poses, pose] : poses;
    track.boxes = viewed.map((p) => p.box);

    // dets : toutes les personnes vues dans la fenêtre (position et taille dans le repère stabilisé), gardées
    // pour relire le suivi après coup dans les deux sens (js/relink.js).
    const dets = viewed.map((p) => ({ pts: p.pts, world: p.world || null, ref: toRef(p.center), size: p.size * S, color: p.color }));
    const frame = { i, mediaTime, t: mediaTime / slow, pts: pose ? pose.pts : null, world: pose?.world || null, cam: { S, Ux: U[0], Uy: U[1], ok }, fixed: !!anchor, dets };
    frames.push(frame);
    onFrame?.(frame, frames.length, total, { sx, sy, side });
  }
  settleProbation(true); // reprise encore à l'essai à la fin de la zone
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

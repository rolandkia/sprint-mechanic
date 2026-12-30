// Suivi en peloton, image par image : un détecteur de personnes et une piste par coureur (js/pack.js) disent où est
// l'athlète, puis MediaPipe lit son squelette dans une image où tout le reste est masqué.
//
// Même rôle que extractPoses (js/pose.js), pour les courses où d'autres coureurs passent tout près. C'est plus lent et
// il faut WebGPU (js/people.js) : le suivi simple reste celui par défaut. Une correction faite après coup ne refait que ce
// qu'elle change (correctPack).

import { seek, posesIn, clamp, spread, WALL_NEAR, WALL_EXIT, WALL_LEAVE, WALL_MAX } from './pose.js';
import { toGray, estimateMotion } from './motion.js';
import { wallsForRun, wallsDist } from './obstacles.js';
import { Pack, Retrace, boxToRef, cover, ghostAt, hiddenBy, iou, personAt, pointed, poseIn, toRaw, toRef } from './pack.js';

// Fenêtre du détecteur, en tailles de l'athlète : ordinaire, et quand il est perdu depuis plus de 3 images. (Plus
// large, les coureurs y deviennent trop petits pour lui ; plus étroite, un voisin n'est vu qu'en arrivant.)
const WINDOW = 3.4;
const WINDOW_LOST = 4.5;
const ROOM = 0.8; // autour de l'athlète, en tailles : une fenêtre déjà lue qui en montre autant n'est pas relue
// Lecture du squelette : fenêtre carrée (en hauteurs du cadre), et marge laissée visible autour du cadre. Le reste est
// gris : sans cela, MediaPipe lit souvent un voisin, ou personne (au 60 m, un squelette sur 35 % des images où le cadre
// était bon ; masqué, sur 90 %). À défaut, le cadre est relu à d'autres échelles, et en dernier sans masque.
const CROP = 448;
const READ = [2, 0.1];
const REREAD = [[1.6, 0.15], [2.4, 0.06], [2.2, Infinity]];
const FILL = 0.35; // s : trou entre deux cadres sûrs comblé par un cadre intermédiaire

const SHOW = 0.35; // score à partir duquel une personne est proposée à l'écran

const middle = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const height = (b) => b[3] - b[1];
// MediaPipe lisse le squelette d'une image à l'autre quand on ne lui demande qu'une personne, d'autant plus que les images
// sont proches dans le temps : les pieds se posaient alors une image trop tard. On lui annonce donc des images très
// espacées (ms), il ne lisse plus rien.
const TICK = 100000;
let clock = 0;

/**
 * Personnes visibles sur l'image affichée (dans `region`, la zone affichée quand on a zoomé), pour désigner l'athlète.
 * Même balayage et même résultat que detectPeople (js/pose.js), sans la couleur du maillot. Ce détecteur sépare des
 * coureurs côte à côte que MediaPipe réunit en un seul squelette.
 */
export async function detectRunners(video, models, region, min = SHOW) {
  const W = video.videoWidth;
  const H = video.videoHeight;
  const [rx0, ry0, rx1, ry1] = region || [0, 0, W, H];
  const still = document.createElement('canvas'); // (copie : la vidéo peut avancer pendant la recherche)
  still.width = W;
  still.height = H;
  still.getContext('2d').drawImage(video, 0, 0, W, H);
  const found = [];
  const base = Math.min(rx1 - rx0, ry1 - ry0);
  for (const f of [1, 0.5]) {
    const side = Math.min(W, H, Math.round(base * f));
    const edge = 0.01 * side;
    for (const sy of spread(ry0, ry1, side)) {
      for (const sx of spread(rx0, rx1, side)) {
        const x = clamp(sx, 0, W - side);
        const y = clamp(sy, 0, H - side);
        for (const { raw, score } of await models.detect(still, x, y, side)) {
          // Coupé par le bord de la fenêtre : il est entier dans une autre.
          const cut =
            (x > 0 && raw[0] < x + edge) || (y > 0 && raw[1] < y + edge) || (x + side < W && raw[2] > x + side - edge) || (y + side < H && raw[3] > y + side - edge);
          if (score >= min && !cut) found.push({ box: raw, center: middle(raw), size: height(raw), score });
        }
      }
    }
  }
  // La même personne vue dans plusieurs fenêtres, ou en partie seulement : on garde la détection la plus sûre.
  const people = [];
  const same = (a, b) => iou(a, b) > 0.5 || (iou(a, b) > 0.3 && cover(a, b) > 0.9);
  for (const p of found.sort((a, b) => b.score - a.score)) if (!people.some((q) => same(p.box, q.box))) people.push(p);
  return people.sort((a, b) => a.center[0] - b.center[0]);
}

/**
 * Caméra suivie sur le décor. À chaque image : camera(cadres des personnes à ignorer) → { S, Ux, Uy, ok }.
 * Petite marge autour des cadres : ils contiennent déjà tout le corps. Celle du suivi simple, faite pour des squelettes
 * (sans le haut de la tête ni les pieds), ne laissait plus assez de décor dans un peloton : l'échelle dérivait.
 */
function createCamera(video, start) {
  const k = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * k);
  const h = Math.round(video.videoHeight * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let prev = null;
  let guess = { tx: 0, ty: 0 };
  let cam = { S: start?.S ?? 1, Ux: start?.Ux ?? 0, Uy: start?.Uy ?? 0, ok: true };
  return (boxes) => {
    ctx.drawImage(video, 0, 0, w, h);
    const gray = toGray(ctx.getImageData(0, 0, w, h));
    if (prev) {
      const exclude = boxes.map(([x0, y0, x1, y1]) => {
        const mx = 0.1 * (x1 - x0) + 4 / k;
        const my = 0.05 * (y1 - y0) + 4 / k;
        return [(x0 - mx) * k, (y0 - my) * k, (x1 + mx) * k, (y1 + my) * k];
      });
      const m = estimateMotion(prev, gray, w, h, { exclude, guess });
      if (m.ok) guess = { tx: m.tx, ty: m.ty };
      const { S, Ux, Uy } = cam;
      cam = { S: S * m.s, Ux: S * (m.tx / k) + Ux, Uy: S * (m.ty / k) + Uy, ok: m.ok };
    }
    prev = gray;
    return cam;
  };
}

/** Lecture du squelette de l'athlète dans son cadre, les autres étant masqués. */
function createReader(video, landmarker, finder) {
  const W = video.videoWidth;
  const H = video.videoHeight;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CROP;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const look = (raw, [zoom, margin], others, run) => {
    const h = raw[3] - raw[1];
    const side = Math.min(W, H, Math.max(100, zoom * h));
    const [cx, cy] = middle(raw);
    const x = clamp(cx - side / 2, 0, W - side);
    const y = clamp(cy - side / 2, 0, H - side);
    const x0 = Math.max(x, raw[0] - margin * h);
    const y0 = Math.max(y, raw[1] - margin * h);
    const w = Math.min(x + side, raw[2] + margin * h) - x0;
    const t = Math.min(y + side, raw[3] + margin * h) - y0;
    const k = CROP / side;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, CROP, CROP);
    ctx.drawImage(video, x0, y0, w, t, (x0 - x) * k, (y0 - y) * k, w * k, t * k);
    return poseIn(posesIn(run(canvas), ctx, x, y, side, CROP), raw, others);
  };
  /** Image isolée, à trois échelles. */
  const reread = (raw, others) => {
    for (const scale of REREAD) {
      const pose = look(raw, scale, others, (c) => finder.detect(c));
      if (pose) return pose;
    }
    return null;
  };
  /** Image suivante de l'analyse : MediaPipe s'aide de la précédente. */
  const read = (raw, others) => {
    clock += TICK;
    return look(raw, READ, others, (c) => landmarker.detectForVideo(c, clock)) || reread(raw, others);
  };
  return { read, reread };
}

/** Champs d'une image tirés d'un squelette (ou de son absence), comme dans extractPoses. */
const skeleton = (pose, cam) => ({
  pts: pose?.pts || null,
  world: pose?.world || null,
  dets: pose ? [{ pts: pose.pts, world: pose.world || null, ref: toRef(cam, pose.center), size: pose.size * cam.S, color: pose.color }] : [],
});

/** Fenêtre du détecteur pour un athlète de taille `size`, attendu en `at` et perdu depuis `lost` images. */
function zoneAt(video, at, size, lost) {
  const W = video.videoWidth;
  const H = video.videoHeight;
  const side = Math.min(W, H, Math.max(160, size * (lost > 3 ? WINDOW_LOST : WINDOW)));
  return { sx: clamp(at[0] - side / 2, 0, W - side), sy: clamp(at[1] - side / 2, 0, H - side), side };
}

/**
 * Personnes vues dans cette fenêtre de l'image affichée, avec leur signature. (Un cadre deux fois plus grand que l'athlète
 * est au premier plan : inutile d'en lire une.)
 */
async function look(video, models, cam, { sx, sy, side }, size) {
  const people = (await models.detect(video, sx, sy, side)).filter((p) => height(p.raw) > 0.35 * size);
  for (const p of people) p.box = boxToRef(cam, p.raw);
  const close = people.filter((p) => height(p.raw) < 2.2 * size);
  const looks = await models.embed(video, close.map((p) => p.raw));
  close.forEach((p, j) => (p.e = looks[j]));
  return people;
}

/**
 * Désigné d'un simple toucher, ou pas désigné du tout (le plus grand à l'image) : l'athlète est cherché sur l'image
 * affichée. size : sa taille d'après le suivi, s'il y en a un.
 */
async function findTouched(video, models, touched, size) {
  const all = (await detectRunners(video, models, null, 0.25)).map((p) => ({ ...p, raw: p.box }));
  const q = touched.x == null ? all.filter((p) => p.score > 0.5).sort((a, b) => b.size - a.size)[0] : personAt(all, { ...touched, size });
  const [x, y] = q ? q.center : touched.x == null ? [video.videoWidth / 2, video.videoHeight / 2] : [touched.x, touched.y];
  return { x, y, size: q?.size || size || 0.35 * video.videoHeight, box: q?.box };
}

/**
 * Obstacles peints, mêmes règles que dans extractPoses : perdu contre l'un d'eux, l'athlète est derrière et ne reparaît qu'à
 * son bord, jusqu'à ce qu'il doive en être sorti.
 */
function createHiding(wallsAt, real) {
  let since = null; // image où il est passé derrière
  let walls;
  let ahead;
  let h;
  return {
    /** Avant l'image i : cadres où l'athlète peut être, ou null (partout). */
    allow(pack, i, mediaTime, cam) {
      h = pack.me.h;
      walls = wallsAt(mediaTime, (p) => toRef(cam, p), cam.S);
      ahead = toRef(cam, pack.spots(cam)[0]);
      if (since != null && (wallsDist(walls, ahead) > WALL_LEAVE * h || Math.abs(i - since) > WALL_MAX * real)) since = null;
      const here = walls;
      return since != null ? (box) => wallsDist(here, middle(box)) <= WALL_EXIT * h : null;
    },
    /** Après l'image i. @returns true si l'athlète est derrière un obstacle */
    note(pack, i) {
      if (pack.me.det) since = null;
      else if (since == null && Math.min(wallsDist(walls, middle(pack.me.last)), wallsDist(walls, ahead)) < WALL_NEAR * h) since = i;
      return since != null;
    },
  };
}

/** Ce qui sert à la fois à l'analyse et aux corrections. */
function setup(video, { landmarker, finder, models, fps, slow = 1, obstacles = [], signal, onReread }) {
  const real = fps * slow; // images par seconde réelle
  const view = { fps: real, width: video.videoWidth, height: video.videoHeight };
  const reader = createReader(video, landmarker, finder);
  const wallsAt = wallsForRun(obstacles, { tolerance: 0.5 / fps });
  const seekTo = (mediaTime) => {
    if (signal?.aborted) throw new DOMException('Analyse annulée', 'AbortError');
    return seek(video, Math.min(mediaTime, video.duration - 1e-3));
  };
  const hiding = () => createHiding(wallsAt, real);

  /** Remonte le temps depuis l'image n, où l'athlète est `me`, parmi les personnes déjà vues, jusqu'à l'image `first`. */
  const back = (frames, who, n, me, first) => {
    const trace = new Retrace(view, n, me, frames[n].people, who, -1, pointedIn(frames, who));
    const hid = hiding();
    for (let k = n - 1; k >= first; k--) {
      const { cam, mediaTime, people: seen } = frames[k];
      const met = trace.step(k, cam, seen, { allow: hid.allow(trace.pack, k, mediaTime, cam) });
      hid.note(trace.pack, k);
      if (met) break;
    }
    return trace;
  };

  /** Met à jour les cadres des images à partir de `first`, et relit le squelette de celles où il a changé. */
  const update = async (frames, boxes, first) => {
    const filled = fillGaps(boxes, frames, Math.max(1, first), FILL * real);
    const todo = [...frames.keys()].filter((k) => boxes[k] !== frames[k].box);
    for (const [n, k] of todo.entries()) {
      const f = frames[k];
      const raw = boxes[k];
      let pose = null;
      if (raw && !hiddenBy(raw, f.people)) {
        await seekTo(f.mediaTime);
        pose = reader.reread(raw, f.people.filter((p) => p.score >= 0.4 && iou(p.raw, raw) < 0.6).map((p) => p.raw));
      }
      frames[k] = { ...f, ...skeleton(pose, f.cam), box: raw, relinked: !!pose, doubt: false };
      onReread?.(n + 1, todo.length, frames[k]);
    }
    return { changed: todo.length, filled };
  };
  return { real, view, reader, seekTo, hiding, back, update, models };
}

/** Sur chaque image, la personne suivie, ou null. (Un cadre intermédiaire, tracé dans un trou, n'est la vue de personne.) */
const followed = (frames) => frames.map((f) => f.people?.find((p) => p.raw === f.box) || null);
/** Ce que l'utilisateur a désigné : au départ, puis à chaque correction. */
const pointedIn = (frames, who) => pointed(who.filter((p, k) => p && (k === 0 || frames[k].fixed)));

/** Une seule personne est visible dans chaque fenêtre de lecture : en chercher plusieurs serait trois fois plus long. */
async function alone({ landmarker, finder }, work) {
  await landmarker.setOptions({ numPoses: 1 });
  await finder.setOptions({ numPoses: 1 });
  try {
    return await work();
  } finally {
    await finder.setOptions({ numPoses: 6 }); // (partagé avec la recherche des coureurs, voir loadPose)
  }
}

/**
 * Squelette de l'athlète image par image, de t0 à t1. Mêmes paramètres et mêmes images en sortie que extractPoses
 * (js/pose.js), avec en plus :
 *   models : détecteur et signature (loadPeople, js/people.js) ;
 *   past : images d'une analyse précédente à garder devant celles-ci. Elles sont rendues en tête, corrigées là où un autre
 *     avait été pris pour l'athlète (celles d'un suivi simple restent telles quelles) ;
 *   onReread(faites, total, image) : avancement de la relecture finale.
 * Chaque image porte aussi `box` (cadre de l'athlète, en pixels vidéo), `people` (toutes les personnes vues) et `zone` (la
 * fenêtre où elles ont été cherchées) ; relinked : squelette relu après coup, comme dans relinkTrack (js/relink.js).
 */
export const extractPack = (video, options) => alone(options, () => track(video, options));

/**
 * Correction après coup d'une analyse faite par extractPack : l'athlète est `target` (désigné comme au départ) à l'instant
 * target.mediaTime. Il est suivi à partir de là dans les deux sens, jusqu'aux désignations voisines, en reprenant les
 * personnes déjà vues ; seules les images où ce nouveau suivi fait mieux que l'ancien changent, et sont relues.
 *   frames : les images de l'analyse. Les autres paramètres sont ceux d'extractPack ;
 *   onTrace(faites, total, fenêtre) : avancement du nouveau suivi.
 * @returns les images, corrigées
 */
export const correctPack = (video, options) => alone(options, () => correct(video, options));

async function track(video, options) {
  const { models, fps, slow = 1, t0, t1, target, anchors = [], startCam, past = [], onFrame, debug } = options;
  const { real, view, reader, seekTo, hiding, back, update } = setup(video, options);
  const camera = createCamera(video, startCam);
  const i0 = Math.max(0, Math.ceil(t0 * fps - 1e-6));
  const i1 = Math.min(Math.floor(t1 * fps), Math.floor(video.duration * fps) - 1);
  const applied = new Set();
  const frames = [...past];
  const start = frames.length;
  const runs = []; // suivis successifs { pack, from, me } : chaque correction en commence un
  let pack = null;
  let hid = hiding();
  let boxes = []; // personnes de l'image précédente, à ignorer pour mesurer la caméra

  for (let i = i0; i <= i1; i++) {
    const mediaTime = (i + 0.5) / fps; // milieu de l'image i : évite les arrondis de recherche
    await seekTo(mediaTime);
    const cam = camera(boxes);
    const anchor = anchors.find((a) => !applied.has(a) && a.mediaTime >= t0 - 1 / fps && a.mediaTime <= mediaTime + 0.5 / fps);
    if (anchor) applied.add(anchor);
    let touched = anchor || (pack ? null : target || {});
    if (touched && !touched.size) touched = await findTouched(video, models, touched, pack && pack.me.h / cam.S);

    // 1. Personnes autour de l'endroit où l'athlète est attendu, avec leur signature.
    const size = touched ? touched.size : pack.me.h / cam.S;
    const at = touched ? [touched.x, touched.y] : pack.expect(cam);
    const zone = zoneAt(video, at, size, pack && !anchor ? pack.me.miss : 0);
    const people = await look(video, models, cam, zone, size);

    // 2. L'athlète : désigné sur cette image, sinon suivi.
    let mine;
    let behind = false;
    if (touched) {
      const me = personAt(people, touched) || ghostAt(cam, touched.tap || at, size);
      pack = new Pack(view, i, me, people);
      runs.push({ pack, from: frames.length, me });
      mine = me.ghost ? null : me;
      hid = hiding();
    } else {
      mine = pack.step(i, cam, people, { allow: hid.allow(pack, i, mediaTime, cam) });
      behind = hid.note(pack, i);
    }

    // 3. Son squelette, sauf si quelqu'un passe devant lui.
    const others = pack.folk.filter((k) => k.det).map((k) => k.det.raw);
    const pose = mine && !hiddenBy(mine.raw, people) ? reader.read(mine.raw, others) : null;
    boxes = people.filter((p) => p.score > 0.3).map((p) => p.raw);
    const frame = { i, mediaTime, t: mediaTime / slow, ...skeleton(pose, cam), cam, fixed: !!anchor, box: mine ? mine.raw : null, people, zone };
    frames.push(frame);
    debug?.push({ t: mediaTime, ok: !!pose, why: mine ? (pose ? '' : 'squelette') : behind ? 'obstacle' : 'perdu', people: people.length, missed: pack.me.miss, like: pack.me.like });
    onFrame?.(frame, frames.length - start, i1 - i0 + 1, zone);
  }

  // 4. Après coup : qui était l'athlète à chaque image ? Un échange reconnu plus tard a pu changer la réponse.
  const who = followed(frames);
  runs.forEach(({ pack: { path }, from }, j) => {
    for (let k = from; k < (runs[j + 1]?.from ?? frames.length); k++) {
      const p = path.get(frames[k].i);
      who[k] = p && !p.ghost ? p : null;
    }
  });
  // Une correction faite pendant l'analyse dit aussi que le suivi d'avant était faux : on remonte le temps depuis elle,
  // jusqu'à la désignation précédente. (Les images d'un suivi simple n'ont pas les personnes vues : là, c'est l'app qui
  // efface.)
  let first = start; // première image à revoir
  for (const { from: n, me } of runs) {
    let a = n;
    while (a > 1 && frames[a - 1].people && !frames[a - 1].fixed) a--;
    if (!frames[n]?.fixed || a === n) continue;
    const trace = back(frames, who, n, me, a);
    const to = trace.until();
    for (let k = to; k < n; k++) who[k] = trace.at(k);
    first = Math.min(first, to);
  }
  const done = await update(frames, who.map((p, k) => (k < first ? frames[k].box : p?.raw || null)), first);
  if (debug) debug.pack = { events: runs.flatMap((r) => r.pack.events), ...done, stats: { ...models.stats } };
  return frames;
}

async function correct(video, options) {
  const { models, target, frames: before, signal, onTrace, debug } = options;
  const { view, seekTo, hiding, back, update } = setup(video, options);
  const W = video.videoWidth;
  const H = video.videoHeight;
  const frames = before.slice();
  const who = followed(frames);
  const far = (f) => Math.abs(f.mediaTime - target.mediaTime);
  const n = frames.reduce((best, f, k) => (far(f) < far(frames[best]) ? k : best), 0);

  // 1. La personne touchée, sur son image.
  const { cam } = frames[n];
  await seekTo(frames[n].mediaTime);
  const touched = target.size ? target : await findTouched(video, models, target, who[n] && height(who[n].raw));
  const at = [touched.x, touched.y];
  const zone = zoneAt(video, at, touched.size, 0);
  const people = await look(video, models, cam, zone, touched.size);
  const me = personAt(people, touched) || ghostAt(cam, touched.tap || at, touched.size);
  frames[n] = { ...frames[n], people, zone, fixed: true };
  who[n] = me.ghost ? null : me;

  // 2. Le nouveau suivi, vers la fin. Il s'écarte souvent de l'ancien : une fenêtre déjà lue ne suffit alors plus, et la
  // vidéo est relue autour de lui.
  let stop = n + 1;
  while (frames[stop]?.people && !frames[stop].fixed) stop++;
  const next = new Retrace(view, n, me, people, who, 1, pointedIn(frames, who));
  const { pack } = next;
  const seen = []; // personnes relues : image → { people, zone }
  const hid = hiding();
  for (let k = n + 1; k < stop; k++) {
    if (signal?.aborted) throw new DOMException('Analyse annulée', 'AbortError');
    const f = frames[k];
    const [x, y] = pack.expect(f.cam);
    const size = pack.me.h / f.cam.S;
    const { sx, sy, side } = f.zone;
    const [mx, my] = [ROOM * size, 0.7 * ROOM * size];
    const shown = Math.max(0, x - mx) >= sx - 1 && Math.min(W, x + mx) <= sx + side + 1 && Math.max(0, y - my) >= sy - 1 && Math.min(H, y + my) <= sy + side + 1;
    if (!shown) {
      await seekTo(f.mediaTime);
      const z = zoneAt(video, [x, y], size, pack.me.miss);
      seen[k] = { people: await look(video, models, f.cam, z, size), zone: z };
    }
    const met = next.step(k, f.cam, (seen[k] || f).people, { allow: hid.allow(pack, k, f.mediaTime, f.cam) });
    hid.note(pack, k);
    onTrace?.(k - n, stop - n, (seen[k] || f).zone);
    if (met) break;
  }

  // 3. Vers le début, parmi les personnes déjà vues : relire la vidéo à reculons serait très lent, et n'apporte rien.
  let a = n;
  while (a > 1 && frames[a - 1].people && !frames[a - 1].fixed) a--;
  const prev = back(frames, who, n, me, a);

  // 4. Là où il fait mieux que l'ancien, il le remplace.
  const [from, to] = [prev.until(), next.until()];
  for (let k = from; k <= to; k++) {
    if (k === n) continue;
    const p = (k < n ? prev : next).at(k);
    if (p !== who[k] && seen[k]) frames[k] = { ...frames[k], ...seen[k] };
    who[k] = p;
  }
  // Images que cette désignation confirme : si la relecture les disait douteuses, elles ne le sont plus.
  for (let k = prev.end; k <= next.end; k++) {
    if (frames[k].doubt && who[k] === (k < n ? prev : next).at(k)) frames[k] = { ...frames[k], doubt: false };
  }
  const done = await update(frames, frames.map((f, k) => (k < from || k > to ? f.box : who[k]?.raw || null)), from);
  if (debug) debug.pack = { events: [prev, next].flatMap((r) => r.pack.events), ...done, n, from, to, traced: [prev.end, next.end], reread: seen.filter(Boolean).length, stats: { ...models.stats } };
  return frames;
}

/** Trous courts entre deux cadres : cadres intermédiaires, en ligne droite dans le repère stabilisé. Modifie `raws`. */
function fillGaps(raws, frames, first, max) {
  let filled = 0;
  for (let k = first; k < raws.length; k++) {
    if (raws[k] || !raws[k - 1]) continue;
    let e = k;
    while (e < raws.length && !raws[e]) e++;
    if (e < raws.length && e - k <= max) {
      const a = boxToRef(frames[k - 1].cam, raws[k - 1]);
      const b = boxToRef(frames[e].cam, raws[e]);
      for (let j = k; j < e; j++) {
        const w = (j - k + 1) / (e - k + 1);
        const c = a.map((v, q) => v + w * (b[q] - v));
        raws[j] = [...toRaw(frames[j].cam, [c[0], c[1]]), ...toRaw(frames[j].cam, [c[2], c[3]])];
        filled++;
      }
    }
    k = e;
  }
  return filled;
}

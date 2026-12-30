// Suivi en peloton, image par image : un détecteur de personnes et une piste par coureur (js/pack.js) disent où est
// l'athlète, puis MediaPipe lit son squelette dans une image où tout le reste est masqué.
//
// Même rôle que extractPoses (js/pose.js), pour les courses où d'autres coureurs passent tout près. C'est plus lent et
// il faut WebGPU (js/people.js) : le suivi simple reste celui par défaut.

import { seek, posesIn, clamp, spread, WALL_NEAR, WALL_EXIT, WALL_LEAVE, WALL_MAX } from './pose.js';
import { toGray, estimateMotion } from './motion.js';
import { wallsForRun, wallsDist } from './obstacles.js';
import { Pack, boxToRef, cover, ghostAt, hiddenBy, iou, personAt, poseIn, toRaw, toRef, traceBack } from './pack.js';

// Fenêtre du détecteur, en tailles de l'athlète : ordinaire, et quand il est perdu depuis plus de 3 images. (Plus
// large, les coureurs y deviennent trop petits pour lui ; plus étroite, un voisin n'est vu qu'en arrivant.)
const WINDOW = 3.4;
const WINDOW_LOST = 4.5;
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
let clock = 0; // MediaPipe exige des horodatages strictement croissants, même d'une analyse à l'autre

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
  const base = clock + 1000;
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
  const read = (raw, others, mediaTime) => {
    clock = Math.max(clock + 1, Math.round(base + mediaTime * 1000));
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

/**
 * Squelette de l'athlète image par image, de t0 à t1. Mêmes paramètres et mêmes images en sortie que extractPoses
 * (js/pose.js), avec en plus :
 *   models : détecteur et signature (loadPeople, js/people.js) ;
 *   past : images d'une analyse précédente à garder devant celles-ci, pour une reprise après une correction. Elles sont
 *     rendues en tête, corrigées là où un autre avait été pris pour l'athlète ;
 *   onReread(faites, total, image) : avancement de la relecture finale.
 * Chaque image porte aussi `box` (cadre de l'athlète, en pixels vidéo) et `people` (toutes les personnes vues) ; relinked :
 * squelette relu après coup, comme dans relinkTrack (js/relink.js).
 */
export async function extractPack(video, options) {
  const { landmarker, finder } = options;
  // Une seule personne est visible dans chaque fenêtre : en chercher plusieurs serait trois fois plus long.
  await landmarker.setOptions({ numPoses: 1 });
  await finder.setOptions({ numPoses: 1 });
  try {
    return await track(video, options);
  } finally {
    await finder.setOptions({ numPoses: 6 }); // (partagé avec la recherche des coureurs, voir loadPose)
  }
}

async function track(video, { landmarker, finder, models, fps, slow = 1, t0, t1, target, anchors = [], obstacles = [], startCam, past = [], signal, onFrame, onReread, debug }) {
  const W = video.videoWidth;
  const H = video.videoHeight;
  const real = fps * slow; // images par seconde réelle
  const view = { fps: real, width: W, height: H };
  const camera = createCamera(video, startCam);
  const reader = createReader(video, landmarker, finder);
  const wallsAt = wallsForRun(obstacles, { tolerance: 0.5 / fps });
  const seekTo = (mediaTime) => {
    if (signal?.aborted) throw new DOMException('Analyse annulée', 'AbortError');
    return seek(video, Math.min(mediaTime, video.duration - 1e-3));
  };
  const i0 = Math.max(0, Math.ceil(t0 * fps - 1e-6));
  const i1 = Math.min(Math.floor(t1 * fps), Math.floor(video.duration * fps) - 1);
  const applied = new Set();
  const frames = [...past];
  const start = frames.length;
  const runs = []; // suivis successifs { pack, from, me } : chaque correction en commence un
  let pack = null;
  let wall = null; // athlète caché derrière un obstacle peint : { since }
  let boxes = []; // personnes de l'image précédente, à ignorer pour mesurer la caméra

  for (let i = i0; i <= i1; i++) {
    const mediaTime = (i + 0.5) / fps; // milieu de l'image i : évite les arrondis de recherche
    await seekTo(mediaTime);
    const cam = camera(boxes);
    const anchor = anchors.find((a) => !applied.has(a) && a.mediaTime >= t0 - 1 / fps && a.mediaTime <= mediaTime + 0.5 / fps);
    if (anchor) applied.add(anchor);
    let touched = anchor || (pack ? null : target || {});
    // Désigné d'un simple toucher (à peu près de la taille suivie jusque-là), ou pas désigné du tout (le plus grand à
    // l'image) : on le cherche.
    if (touched && !touched.size) {
      const all = (await detectRunners(video, models, null, 0.25)).map((p) => ({ ...p, raw: p.box }));
      const q =
        touched.x == null
          ? all.filter((p) => p.score > 0.5).sort((a, b) => b.size - a.size)[0]
          : personAt(all, { ...touched, size: pack && pack.me.h / cam.S });
      const [x, y] = q ? q.center : touched.x == null ? [W / 2, H / 2] : [touched.x, touched.y];
      touched = { x, y, size: q?.size || (pack ? pack.me.h / cam.S : 0.35 * H), box: q?.box };
    }

    // 1. Personnes autour de l'endroit où l'athlète est attendu, avec leur signature. (Un cadre deux fois plus grand
    // que lui est au premier plan : inutile d'en lire une.)
    const size = touched ? touched.size : pack.me.h / cam.S;
    const at = touched ? [touched.x, touched.y] : pack.expect(cam);
    const lost = pack && !anchor ? pack.me.miss : 0;
    const side = Math.min(W, H, Math.max(160, size * (lost > 3 ? WINDOW_LOST : WINDOW)));
    const sx = clamp(at[0] - side / 2, 0, W - side);
    const sy = clamp(at[1] - side / 2, 0, H - side);
    const people = (await models.detect(video, sx, sy, side)).filter((p) => height(p.raw) > 0.35 * size);
    for (const p of people) p.box = boxToRef(cam, p.raw);
    const close = people.filter((p) => height(p.raw) < 2.2 * size);
    const looks = await models.embed(video, close.map((p) => p.raw));
    close.forEach((p, j) => (p.e = looks[j]));

    // 2. L'athlète : désigné sur cette image, sinon suivi.
    const walls = wallsAt(mediaTime, (p) => toRef(cam, p), cam.S);
    let mine;
    if (touched) {
      const me = personAt(people, touched) || ghostAt(cam, touched.tap || at, size);
      pack = new Pack(view, i, me, people);
      runs.push({ pack, from: frames.length, me });
      mine = me.ghost ? null : me;
      wall = null;
    } else {
      // Obstacle peint, mêmes règles que dans extractPoses : perdu contre lui, l'athlète est derrière et ne reparaît
      // qu'à son bord, jusqu'à ce qu'il doive en être sorti.
      const ahead = toRef(cam, pack.spots(cam)[0]);
      const { h } = pack.me;
      if (wall && (wallsDist(walls, ahead) > WALL_LEAVE * h || i - wall.since > WALL_MAX * real)) wall = null;
      mine = pack.step(i, cam, people, { allow: wall && ((box) => wallsDist(walls, middle(box)) <= WALL_EXIT * h) });
      if (mine) wall = null;
      else if (!wall && Math.min(wallsDist(walls, middle(pack.me.last)), wallsDist(walls, ahead)) < WALL_NEAR * h) wall = { since: i };
    }

    // 3. Son squelette, sauf si quelqu'un passe devant lui.
    const others = pack.folk.filter((k) => k.det).map((k) => k.det.raw);
    const pose = mine && !hiddenBy(mine.raw, people) ? reader.read(mine.raw, others, mediaTime) : null;
    boxes = people.filter((p) => p.score > 0.3).map((p) => p.raw);
    const frame = { i, mediaTime, t: mediaTime / slow, ...skeleton(pose, cam), cam, fixed: !!anchor, box: mine ? mine.raw : null, people };
    frames.push(frame);
    debug?.push({ t: mediaTime, ok: !!pose, why: mine ? (pose ? '' : 'squelette') : wall ? 'obstacle' : 'perdu', people: people.length, missed: pack.me.miss, like: pack.me.like });
    onFrame?.(frame, frames.length - start, i1 - i0 + 1, { sx, sy, side });
  }

  // 4. Après coup : qui était l'athlète à chaque image ? Un échange reconnu plus tard a pu changer la réponse.
  const who = frames.map((f) => f.people?.find((p) => p.raw === f.box) || null);
  runs.forEach(({ pack: { path }, from }, j) => {
    for (let k = from; k < (runs[j + 1]?.from ?? frames.length); k++) {
      const p = path.get(frames[k].i);
      who[k] = p && !p.ghost ? p : null;
    }
  });
  // Une correction dit aussi que le suivi d'avant était faux : on remonte le temps depuis elle, jusqu'à la correction
  // précédente. (Les images d'un suivi simple n'ont pas les personnes vues : là, c'est l'app qui efface.)
  let first = start; // première image à revoir
  for (const { from: n, me } of runs) {
    let a = n;
    while (a > 1 && frames[a - 1].people && !frames[a - 1].fixed) a--;
    if (!frames[n]?.fixed || a === n) continue;
    const back = traceBack(view, frames.map((f) => f.people), frames.map((f) => f.cam), who, n, me, a);
    for (let k = back.from; k < n; k++) who[k] = back.path[k];
    first = Math.min(first, back.from);
  }
  const raws = who.map((p, k) => (k < first ? frames[k].box : p?.raw || null));
  const filled = fillGaps(raws, frames, Math.max(1, first), FILL * real);

  // 5. Les images dont le cadre a changé sont relues.
  const todo = frames.map((_, k) => k).filter((k) => raws[k] !== frames[k].box);
  for (const [n, k] of todo.entries()) {
    const f = frames[k];
    const raw = raws[k];
    let pose = null;
    if (raw && !hiddenBy(raw, f.people)) {
      await seekTo(f.mediaTime);
      pose = reader.reread(raw, f.people.filter((p) => p.score >= 0.4 && iou(p.raw, raw) < 0.6).map((p) => p.raw));
    }
    frames[k] = { ...f, ...skeleton(pose, f.cam), box: raw, relinked: !!pose };
    onReread?.(n + 1, todo.length, frames[k]);
  }
  if (debug) debug.pack = { events: runs.flatMap((r) => r.pack.events), changed: todo.length, filled, stats: { ...models.stats } };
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

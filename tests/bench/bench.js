// Banc d'essai du suivi : rejoue l'analyse d'une vraie vidéo et la compare à une vérité annotée à la main.
// S'utilise depuis la console (ou un outil d'automatisation) : await bench.run(0)

import { loadPose, extractPoses, detectPeople } from '../../js/pose.js';
import { correctPack, detectRunners, extractPack } from '../../js/peloton.js';
import { loadPeople } from '../../js/people.js';
import { relinkTrack } from '../../js/relink.js';
import { strokeDabs } from '../../js/obstacles.js';

const video = document.getElementById('video');
const log = (s) => (document.getElementById('log').textContent = s);
const cases = await (await fetch('cases.json', { cache: 'no-store' })).json();

function seek(t) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-6) return resolve();
    video.addEventListener('seeked', resolve, { once: true });
    video.currentTime = t;
  });
}

async function load(i) {
  const c = cases[i];
  if (video.dataset.src !== c.video) {
    // (En mémoire : le petit serveur local ne sait pas servir un morceau de fichier, la vidéo ne serait pas
    // positionnable image par image.)
    const blob = await (await fetch(`../../${c.video}`)).blob();
    video.src = URL.createObjectURL(blob);
    video.dataset.src = c.video;
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error(`Vidéo introuvable : ${c.video}`)), { once: true });
    });
  }
  return c;
}

/** Coureurs proposés sur l'image courante, comme dans l'app : le suivi en peloton a son propre détecteur. */
const findPeople = async ({ model, region, pack }) => (pack ? detectRunners(video, await loadPeople(), region) : detectPeople(video, { model, region }));

const hip = (pts) => [(pts[69] + pts[72]) / 2, (pts[70] + pts[73]) / 2];
const height = (pts) => {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let k = 0; k < 33; k++) {
    y0 = Math.min(y0, pts[k * 3 + 1]);
    y1 = Math.max(y1, pts[k * 3 + 1]);
  }
  return y1 - y0;
};
const frameAt = (frames, t) => frames.reduce((a, b) => (Math.abs(b.mediaTime - t) < Math.abs(a.mediaTime - t) ? b : a));

// Mur simulé : un rectangle opaque posé sur le décor, peint sur chaque image que lit le suivi. Il cache l'athlète
// comme un vrai mur (les vidéos du banc n'en ont pas) : sert à juger les obstacles peints (js/obstacles.js).
// wall : { t, rect: [x0, y0, x1, y1] en pixels de l'image t, cams: [{ mediaTime, cam }] d'un suivi sans mur }.
let fake = null;
let comp = null;
let compAt = -1;
/** Rectangle du mur sur l'image `m`, déplacé avec le décor d'après la caméra mesurée par le suivi sans mur. */
function wallRect(wall, m) {
  const a = frameAt(wall.cams, wall.t).cam;
  const b = frameAt(wall.cams, m).cam;
  const [x0, y0, x1, y1] = wall.rect;
  const map = (x, y) => [(a.S * x + a.Ux - b.Ux) / b.S, (a.S * y + a.Uy - b.Uy) / b.S];
  return [...map(x0, y0), ...map(x1, y1)];
}
const drawImage = CanvasRenderingContext2D.prototype.drawImage;
CanvasRenderingContext2D.prototype.drawImage = function (src, ...args) {
  if (src !== video || !fake) return drawImage.call(this, src, ...args);
  if (compAt !== video.currentTime) {
    compAt = video.currentTime;
    comp ??= document.createElement('canvas');
    comp.width = video.videoWidth;
    comp.height = video.videoHeight;
    const g = comp.getContext('2d');
    drawImage.call(g, video, 0, 0);
    const [x0, y0, x1, y1] = wallRect(fake, video.currentTime);
    g.fillStyle = '#6f6a63';
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  return drawImage.call(this, comp, ...args);
};

/**
 * Note un suivi contre la vérité : à chaque instant annoté, bon coureur, mauvais coureur, manqué ou à tort.
 * wall : mur simulé ; un instant où les hanches de l'athlète sont derrière compte comme caché.
 */
function score(frames, truth, wall = null) {
  const out = { coverage: +(frames.filter((f) => f.pts).length / frames.length).toFixed(3), ok: 0, wrong: 0, missed: 0, hiddenOk: 0, hiddenTracked: 0, wrongAt: [], missedAt: [], trackedAt: [] };
  for (const g of truth) {
    const f = frameAt(frames, g.t);
    const r = wall && !g.hidden && wallRect(wall, g.t);
    if (g.hidden || (r && g.x > r[0] && g.x < r[2] && g.y > r[1] && g.y < r[3])) {
      if (f.pts && !g.hidden) out.trackedAt.push(g.t);
      if (f.pts) out.hiddenTracked++;
      else out.hiddenOk++;
    } else if (!f.pts) {
      out.missed++;
      out.missedAt.push(g.t);
    } else {
      const [x, y] = hip(f.pts);
      // (Tolérance serrée : deux coureurs côte à côte sont à moins d'une demi-taille l'un de l'autre.)
      if (Math.hypot(x - g.x, y - g.y) < 0.35 * Math.max(height(f.pts), g.size || 0)) out.ok++;
      else {
        out.wrong++;
        out.wrongAt.push(g.t);
      }
    }
  }
  return out;
}

/** Vignette autour d'un point de l'image courante. */
function crop(x, y, size, label) {
  const TW = 150;
  const TH = 200;
  const c = document.createElement('canvas');
  c.width = TW;
  c.height = TH;
  const h = Math.max(60, 1.5 * size);
  const w = (h * TW) / TH;
  c.getContext('2d').drawImage(video, x - w / 2, y - h / 2, w, h, 0, 0, TW, TH);
  const fig = document.createElement('figure');
  const cap = document.createElement('figcaption');
  cap.textContent = label;
  fig.append(c, cap);
  return fig;
}

const bench = {
  cases,
  last: null,
  load,
  /** Personnes trouvées à l'instant t (vignettes numérotées dans la page) : sert à annoter la vérité. */
  async people(i, t) {
    await load(i);
    await seek(t);
    const people = await detectPeople(video, { model: 'full' });
    document.getElementById('sheet').replaceChildren(...people.map((p, k) => crop(p.center[0], p.center[1], p.size, `${k} · x${Math.round(p.center[0])}`)));
    return people.map((p, k) => ({ k, x: Math.round(p.center[0]), y: Math.round(p.center[1]), size: Math.round(p.size) }));
  },
  /**
   * Correction « c'est moi, là » comme dans l'app : toucher le point `at` ({ x, y }) à l'instant t. Le coureur dont
   * le cadre contient le point (le plus proche) est désigné, avec sa taille, son maillot et les autres coureurs vus.
   */
  async touch(i, t, at, { model = 'full', pack = false } = {}) {
    await load(i);
    await seek(t);
    const people = await findPeople({ model, pack });
    const hits = people.filter((p) => at.x >= p.box[0] && at.x <= p.box[2] && at.y >= p.box[1] && at.y <= p.box[3]);
    const q = hits.sort((a, b) => Math.hypot(a.center[0] - at.x, a.center[1] - at.y) - Math.hypot(b.center[0] - at.x, b.center[1] - at.y))[0];
    const others = people.filter((p) => p !== q).map((p) => ({ x: p.center[0], y: p.center[1], size: p.size, color: p.color }));
    return q
      ? { mediaTime: t, x: q.center[0], y: q.center[1], size: q.size, color: q.color, box: q.box, tap: [at.x, at.y], others }
      : { mediaTime: t, x: at.x, y: at.y, size: null, others };
  },
  /**
   * Combien de corrections faut-il ? Rejoue le cas i, touche l'athlète (d'après la vérité) au premier instant
   * annoté où le suivi est faux, sinon perdu, puis rejoue, jusqu'à `max` touches. pack : suivi en peloton, où une
   * correction ne refait que ce qu'elle change (bench.fix), comme dans l'app.
   */
  async correct(i, { max = 6, model = 'full', pack = false } = {}) {
    const c = await load(i);
    const anchors = [];
    const steps = [];
    for (;;) {
      const r = pack && anchors.length ? await bench.fix(anchors[anchors.length - 1], { model }) : await bench.run(i, { model, anchors, pack });
      steps.push({ touches: anchors.length, at: anchors.map((a) => a.mediaTime), ok: r.relu.ok, wrong: r.relu.wrongAt, missed: r.relu.missedAt, coverage: r.relu.coverage, seconds: r.seconds });
      log(JSON.stringify(steps, null, 1));
      const done = new Set(anchors.map((a) => a.mediaTime));
      const next = [...r.relu.wrongAt, ...r.relu.missedAt].find((t) => !done.has(t));
      if (next === undefined || anchors.length >= max) return steps;
      const g = c.truth.find((p) => p.t === next);
      anchors.push(await bench.touch(i, g.t, g, { model, pack }));
      if (!pack) anchors.sort((a, b) => a.mediaTime - b.mediaTime);
    }
  },
  /** Correction après coup du dernier suivi en peloton, comme dans l'app. anchor : rendu par bench.touch. */
  async fix(anchor, { model = 'full', obstacles = [], wall = null } = {}) {
    const { c, relinked, report: last } = bench.last;
    const [landmarker, finder, models] = [await loadPose(model), await loadPose(model, 'IMAGE'), await loadPeople()];
    const debug = [];
    const t0 = performance.now();
    fake = wall;
    compAt = -1;
    let frames;
    try {
      frames = await correctPack(video, { landmarker, finder, models, fps: c.fps, slow: 1, frames: relinked, target: anchor, obstacles, debug });
    } finally {
      fake = null;
    }
    const seconds = +((performance.now() - t0) / 1000).toFixed(1);
    const re = relinkTrack(frames, { fps: c.fps });
    const truth = (c.truth || []).filter((g) => g.t >= frames[0].mediaTime - 1 / c.fps);
    const report = { ...last, seconds, brut: score(frames, truth, wall), relu: score(re.frames, truth, wall) };
    bench.last = { c, frames, relinked: re.frames, debug, report };
    log(JSON.stringify(report, null, 1));
    return report;
  },
  /**
   * Mur simulé devant l'athlète, d'après un suivi sans mur (bench.last, même cas) : il couvre, sur toute sa hauteur,
   * le chemin de ses hanches de l'instant t à t + ahead (s), plus `pad` taille de chaque côté.
   * @returns { t, rect, cams } à passer à bench.run(i, { wall })
   */
  wallFor(t, { ahead = 0.8, pad = 0.6 } = {}) {
    const { frames } = bench.last;
    const seen = frames.filter((f) => f.pts && f.mediaTime >= t - 1e-6 && f.mediaTime <= t + ahead + 1e-6);
    if (seen.length < 2) throw new Error(`Athlète trop peu suivi entre ${t} et ${t + ahead} s`);
    const a = seen[0];
    const cams = frames.map((f) => ({ mediaTime: f.mediaTime, cam: f.cam }));
    // Hanches et hauteur de l'athlète, ramenées dans l'image t.
    const toA = (f, x, y) => [(f.cam.S * x + f.cam.Ux - a.cam.Ux) / a.cam.S, (f.cam.S * y + f.cam.Uy - a.cam.Uy) / a.cam.S];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, size = 0;
    for (const f of seen) {
      const [x, y] = toA(f, ...hip(f.pts));
      const h = (height(f.pts) * f.cam.S) / a.cam.S;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y - 0.75 * h); y1 = Math.max(y1, y + 0.65 * h);
      size = Math.max(size, h);
    }
    return { t: a.mediaTime, rect: [x0 - pad * size, y0, x1 + pad * size, y1].map(Math.round), cams };
  },
  /** Le mur simulé tel qu'on le peindrait au pinceau sur l'image tp (s) : obstacles à passer à bench.run. */
  paint(wall, tp = wall.t, { r = 12 } = {}) {
    const [x0, y0, x1, y1] = wallRect(wall, tp);
    const path = [];
    for (let y = y0 + r, k = 0; y <= y1 - r + 1e-9 || k === 0; y += 1.5 * r, k++) path.push(...(k % 2 ? [[x1 - r, y], [x0 + r, y]] : [[x0 + r, y], [x1 - r, y]]));
    return [{ mediaTime: frameAt(wall.cams, tp).mediaTime, dabs: strokeDabs(path, r) }];
  },
  /** Rejoue le suivi du cas i et le note, avant et après la relecture dans les deux sens. pack : suivi en peloton. */
  async run(i, { model = 'full', anchors = [], mosaic = true, start, obstacles = [], wall = null, pack = false } = {}) {
    const c = await load(i);
    // start : autre instant de départ (une seule décision du suivi peut changer toute la suite : un score se juge
    // sur plusieurs départs). L'athlète y est désigné d'après l'instant annoté le plus proche.
    const s0 = start ?? c.start;
    const near = c.truth.filter((g) => !g.hidden).reduce((a, b) => (Math.abs(b.t - s0) < Math.abs(a.t - s0) ? b : a));
    const at = start == null ? c.target : near;
    await seek(s0);
    // (region : la zone zoomée dans l'app pour désigner un athlète trop petit à l'image, [x0, y0, x1, y1].)
    const people = await findPeople({ model, region: c.region, pack });
    // Comme dans l'app (personAt) : le point touché tombe dans le cadre du coureur, à une marge près ; plusieurs
    // cadres : celui dont le centre est le plus proche, en tailles.
    const hits = people.filter((q) => {
      const m = Math.max(10, 0.06 * q.size);
      return at.x >= q.box[0] - m && at.x <= q.box[2] + m && at.y >= q.box[1] - m && at.y <= q.box[3] + m;
    });
    const dist = (p) => Math.hypot(p.center[0] - at.x, p.center[1] - at.y) / p.size;
    const me = hits.sort((a, b) => dist(a) - dist(b))[0] || null;
    const others = (q) => people.filter((p) => p !== q).map((p) => ({ x: p.center[0], y: p.center[1], size: p.size, color: p.color }));
    // Athlète que la détection n'a pas trouvé : désigné comme dans l'app par un cadre tracé autour de lui (position et
    // taille, sans maillot), et non par le coureur trouvé le plus proche, qui peut être un voisin.
    const target = me
      ? { x: me.center[0], y: me.center[1], size: me.size, color: me.color, box: me.box, tap: [at.x, at.y], others: others(me) }
      : { x: at.x, y: at.y, size: at.size || near.size, others: others(null) };
    const landmarker = await loadPose(model);
    const finder = mosaic || pack ? await loadPose(model, 'IMAGE') : null;
    const models = pack ? await loadPeople() : null;
    const t0 = performance.now();
    const debug = [];
    fake = wall;
    compAt = -1;
    let frames;
    try {
      frames = await (pack ? extractPack : extractPoses)(video, {
        landmarker, finder, models, fps: c.fps, slow: 1, t0: s0, t1: c.end ?? video.duration, target, anchors, obstacles, debug,
        onFrame: (f, done, total) => done % 25 === 0 && log(`${c.name} : image ${done} / ${total}`),
      });
    } finally {
      fake = null;
    }
    const seconds = (performance.now() - t0) / 1000;
    const re = relinkTrack(frames, { fps: c.fps });
    const truth = (c.truth || []).filter((g) => g.t >= s0 - 0.5 / c.fps);
    const report = {
      name: c.name,
      // Athlète désigné au départ : coureur détecté (avec sa taille), ou cadre tracé faute de détection.
      target: { x: Math.round(target.x), y: Math.round(target.y), size: Math.round(target.size), drawn: !me },
      frames: frames.length,
      seconds: +seconds.toFixed(1),
      brut: score(frames, truth, wall),
      relu: score(re.frames, truth, wall),
      relink: { filled: re.filled, joined: re.joined, removed: re.removed, doubts: re.doubts.map((d) => [frames[d.from].mediaTime, frames[d.to].mediaTime].map((v) => +v.toFixed(2))) },
    };
    bench.last = { c, frames, relinked: re.frames, debug, report };
    log(JSON.stringify(report, null, 1));
    return report;
  },
  /** Positions du dernier suivi à intervalle régulier (base d'une vérité à vérifier à l'œil). */
  track(step = 0.5, which = 'relinked') {
    const { c, [which]: frames } = bench.last;
    const out = [];
    for (let t = c.start; t <= frames[frames.length - 1].mediaTime; t += step) {
      const f = frameAt(frames, t);
      out.push(f.pts ? { t: +f.mediaTime.toFixed(2), x: Math.round(hip(f.pts)[0]), y: Math.round(hip(f.pts)[1]), size: Math.round(height(f.pts)), re: !!f.relinked } : { t: +f.mediaTime.toFixed(2), lost: true });
    }
    return out;
  },
  /** Planche de vignettes du dernier suivi aux instants donnés (pour vérifier à l'œil qui est suivi). */
  async sheet(times, which = 'relinked') {
    const frames = bench.last[which];
    const figs = [];
    for (const t of times) {
      const f = frameAt(frames, t);
      await seek(f.mediaTime);
      if (f.pts) figs.push(crop(...hip(f.pts), height(f.pts), `${f.mediaTime.toFixed(2)}${f.relinked ? ' R' : ''}${f.doubt ? ' ?' : ''}`));
    }
    document.getElementById('sheet').replaceChildren(...figs);
    return figs.length;
  },
};
window.bench = bench;
log(`Prêt : ${cases.length} cas. Lance bench.run(0).`);

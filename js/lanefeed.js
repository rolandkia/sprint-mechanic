// Lecture de la vidéo pour le calage sur les couloirs : donne à LaneWatch (js/lanes.js) les images qu'il attend.
//
// Pendant l'analyse, chaque image affichée pour le squelette lui est montrée au passage. Quand l'analyse a déjà été faite
// dans un autre mode, `scan` relit seulement les images, sans refaire le squelette.

import { LaneWatch } from './lanes.js';
import { seek } from './pose.js';
import { toeWindows } from './toe.js';

function surface(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high'; // vidéo 4K réduite d'un facteur 4 : sans cela, les lignes fines clignotent
  return ctx;
}

/** Cadre d'un squelette, en pixels de la vidéo. */
function boxOf(pts) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 33; k++) {
    b[0] = Math.min(b[0], pts[k * 3]);
    b[1] = Math.min(b[1], pts[k * 3 + 1]);
    b[2] = Math.max(b[2], pts[k * 3]);
    b[3] = Math.max(b[3], pts[k * 3 + 1]);
  }
  return b;
}

export class LaneFeed {
  /** @param fps  images par seconde de la course (ralenti compris) */
  constructor(video, fps) {
    this.video = video;
    this.fps = fps;
    this.watch = new LaneWatch(video.videoWidth, video.videoHeight, fps);
    this.small = surface(this.watch.w / 2, this.watch.h / 2);
    this.large = surface(this.watch.w, this.watch.h);
    this.cut = surface(8, 8);
    this.toes = new Map(); // image → morceaux autour des pieds, pour y lire la pointe des chaussures (js/toe.js)
    this.box = null; // dernier cadre connu de l'athlète : il masque le décor même quand le squelette est perdu
  }

  read(ctx) {
    const { width, height } = ctx.canvas;
    ctx.drawImage(this.video, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  }

  /** Luminance au demi-format. */
  gray() {
    const d = this.read(this.small);
    const g = new Float32Array(d.length / 4);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }

  /** Canal vert au format entier : sur une piste rouge, bleue ou noire, c'est là que le blanc ressort le mieux. */
  green() {
    const d = this.read(this.large);
    const g = new Uint8Array(d.length / 4);
    for (let i = 0; i < g.length; i++) g[i] = d[4 * i + 1];
    return g;
  }

  /** Morceaux de l'image affichée autour des deux pieds. */
  feet(pts) {
    const { video, cut } = this;
    return toeWindows(pts, video.videoWidth, video.videoHeight).map((p) => {
      const [cols, rows] = [Math.round(p.w * p.k), Math.round(p.h * p.k)];
      if (cut.canvas.width < cols) cut.canvas.width = cols;
      if (cut.canvas.height < rows) cut.canvas.height = rows;
      cut.drawImage(video, p.x, p.y, p.w, p.h, 0, 0, cols, rows);
      return { x: p.x, y: p.y, w: p.w, h: p.h, cols, rows, data: cut.getImageData(0, 0, cols, rows).data };
    });
  }

  /** L'image i est affichée par la vidéo ; pts : squelette de l'athlète, ou null. */
  add(i, pts) {
    if (pts) this.box = boxOf(pts);
    if (pts && this.watch.wants(i)) this.toes.set(i, this.feet(pts));
    this.watch.add(i, () => this.gray(), () => this.green(), this.box);
  }

  /** Image déjà lue, de nouveau affichée, dont le squelette a changé : les morceaux autour de ses nouveaux pieds, ou null. */
  again(i, pts) {
    return pts && this.watch.frames.includes(i) ? this.feet(pts) : null;
  }

  /** Les images de ce suivi ont-elles toutes été lues ? */
  covers(frames) {
    const seen = this.watch.frames;
    return seen.length > 0 && seen[0] <= frames[0].i && seen[seen.length - 1] > frames[frames.length - 1].i - this.watch.every;
  }

  /** Relit les images d'un suivi déjà fait. */
  async scan(frames, { signal, onProgress }) {
    for (let k = 0; k < frames.length; k++) {
      if (signal?.aborted) throw new DOMException('Analyse annulée', 'AbortError');
      const f = frames[k];
      if (!this.watch.wants(f.i)) continue;
      await seek(this.video, Math.min(f.mediaTime, this.video.duration - 1e-3));
      this.add(f.i, f.pts);
      onProgress?.(k + 1, frames.length);
    }
  }

  /** Ligne blanche touchée au point (x, y) de l'image affichée, à `reach` pixels au plus (pixels de la vidéo) ; ou null. */
  lineAt(x, y, reach) {
    return this.watch.lineAt(this.gray(), this.green(), x, y, reach);
  }
}

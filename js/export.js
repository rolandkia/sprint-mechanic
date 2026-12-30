// Export de la vidéo annotée : chaque image de la zone analysée est redessinée avec le squelette, les appuis, les
// angles et la fiche du pas, puis encodée en H.264 par le navigateur (WebCodecs) et rangée dans un fichier MP4.
// Rien ne quitte l'appareil.

import { muxMp4, splitAnnexB, lengthPrefixed, avcConfig } from './mux.js';
import { inLang } from './i18n.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const even = (v) => Math.max(2, 2 * Math.round(v / 2));
const DISPLAY = '"Big Shoulders Display", Barlow, system-ui, sans-serif';
// La fiche reprend le dossard de l'app : chiffres noirs sur blanc, bandeau jaune fluo pour le pas en cours et le chrono.
const BIB = { bg: '#ffffff', lit: '#e3ff2b', ink: '#0b0c0e', ink2: '#474c54', off: '#767c85', line: '#cfd3d8' };
const FOOT = { G: '#1f66d1', D: '#d45b00' }; // (couleurs de la page, plus foncées que celles posées sur l'image)

/** Le navigateur sait-il encoder une vidéo image par image ? (Safari 16.4, Chrome 94, Firefox 130 et plus récents) */
export const canEncode = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

/**
 * Ralentis proposés pour une vidéo à `realFps` images par seconde réelles : ceux qui gardent au moins 7,5 images
 * par seconde à l'écran. Par défaut, le plus fort qui reste fluide (25 i/s ou plus).
 */
export function speedChoices(realFps) {
  const all = [1, 2, 4, 8].filter((r) => r === 1 || realFps / r >= 7.5);
  const fluid = all.filter((r) => realFps / r >= 24);
  return { choices: all, preferred: fluid[fluid.length - 1] ?? 1 };
}

/**
 * Images à exporter, de la première à la dernière image analysée : au ralenti `slowdown` (1 = temps réel), une
 * image sur `step` quand la cadence dépasserait 60 i/s (un téléphone ne les affiche pas).
 */
export function planFrames({ first, last, realFps, slowdown }) {
  const raw = realFps / slowdown;
  const step = Math.max(1, Math.ceil(raw / 60 - 1e-9));
  const indices = [];
  for (let i = first; i <= last; i += step) indices.push(i);
  const fps = raw / step;
  return { indices, step, fps, duration: indices.length / fps };
}

/**
 * Arrêts sur image : pour chaque pose du pied (instant en images de la vidéo source, fractionnaire), la première
 * image exportée qui la montre (l'appui est alors affiché, angles compris) est répétée `copies` fois.
 * Rend, pour chaque image exportée, le nombre de copies à ajouter après elle.
 */
export function holdFrames(indices, poses, copies) {
  const holds = new Array(indices.length).fill(0);
  if (!copies || !indices.length) return holds;
  const step = indices.length > 1 ? indices[1] - indices[0] : 1;
  for (const p of poses) {
    const i = Math.round(p); // image où tombe la pose
    let lo = 0;
    let hi = indices.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (indices[mid] < i) lo = mid + 1;
      else hi = mid;
    }
    if (lo < indices.length && indices[lo] - i < step) holds[lo] = copies; // sinon : hors de l'extrait
  }
  return holds;
}

/** Moyenne glissante centrée (rayon r), appliquée deux fois : un lissage en triangle, sans retard. */
function smooth(values, r) {
  if (r < 1) return values.slice();
  let v = values;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) {
      let s = 0;
      let n = 0;
      for (let k = Math.max(0, i - r); k <= Math.min(v.length - 1, i + r); k++) {
        s += v[k];
        n++;
      }
      out[i] = s / n;
    }
    v = out;
  }
  return v;
}

/** Comble les trous (null) d'une série par interpolation linéaire, et prolonge ses bouts. */
function fill(values) {
  const known = values.flatMap((v, i) => (v == null ? [] : [i]));
  if (!known.length) return null;
  const out = values.slice();
  for (let i = 0; i < known[0]; i++) out[i] = values[known[0]];
  for (let q = 0; q + 1 < known.length; q++) {
    const a = known[q];
    const b = known[q + 1];
    for (let i = a + 1; i < b; i++) out[i] = values[a] + ((values[b] - values[a]) * (i - a)) / (b - a);
  }
  for (let i = known[known.length - 1] + 1; i < values.length; i++) out[i] = values[known[known.length - 1]];
  return out;
}

/**
 * Cadrage qui suit l'athlète : pour chaque image exportée, la partie de la vidéo à garder ({ x, y, w, h }, pixels
 * vidéo, aux proportions de la vidéo). L'athlète y occupe environ `share` de la hauteur ; le centre est lissé sur
 * `r` images de part et d'autre (pas de secousse à chaque foulée), la taille plus lentement encore (un zoom doux
 * quand il s'approche de la caméra). poses : { x, y, size } par image exportée, ou null quand il n'est pas vu.
 */
export function followCrop(poses, { vw, vh, r, share = 0.42, zmax = 4 }) {
  const xs = fill(poses.map((p) => p?.x ?? null));
  if (!xs) return null;
  const ys = fill(poses.map((p) => p?.y ?? null));
  const logs = fill(poses.map((p) => (p?.size > 0 ? Math.log(p.size) : null)));
  const sx = smooth(xs, r);
  const sy = smooth(ys, r);
  const ss = smooth(logs, 3 * r);
  return sx.map((x, i) => {
    const z = clamp((share * vh) / Math.exp(ss[i]), 1, zmax);
    const w = vw / z;
    const h = vh / z;
    return { x: clamp(x - w / 2, 0, vw - w), y: clamp(sy[i] - h / 2, 0, vh - h), w, h };
  });
}

/**
 * Dimensions du fichier : celles de la partie gardée, ramenées entre 960 et 1920 pixels sur le grand côté (assez
 * fin pour le squelette et les chiffres, encore lisible sur un téléphone), paires pour l'encodeur.
 * La fiche du pas (`fields` mesures) se range là où un téléphone a de la place : à droite d'une vidéo en largeur
 * (le tout prend la forme d'un écran de téléphone couché), sous une vidéo en hauteur (celle d'un téléphone debout).
 * @returns {{ W, H, uo, band, width, height }} W × H : l'image ; width × height : le fichier, fiche comprise.
 */
export function layout({ vw, vh, cropW, fields = 0, band = true }) {
  const long = (Math.max(vw, vh) * cropW) / vw;
  const L = clamp(Math.round(long), 960, 1920);
  const W = even(vw >= vh ? L : (L * vw) / vh);
  const H = even(vw >= vh ? (L * vh) / vw : L);
  const base = { W, H, uo: Math.sqrt(W * H) / 600 };
  if (!band) return { ...base, band: null, width: W, height: H };
  if (W / H >= 1.2) {
    const b = sidePanel(W, H, fields);
    return { ...base, band: b, width: W + b.w, height: H };
  }
  const b = bottomBand(W, H, fields);
  return { ...base, band: b, width: W, height: H + b.h };
}

const PHONE = 19.5 / 9; // proportions d'un écran de téléphone récent

/** Colonne à droite : 470 « pixels d'écran » de haut, assez large pour compléter l'image en 19,5:9. */
function sidePanel(W, H, n) {
  const u = H / 470;
  const cssW = clamp((H * PHONE - W) / u, 190, 250);
  return { side: 'right', u, w: even(cssW * u), n };
}

/** Bande du bas : 400 « pixels d'écran » de large, les mesures sur une ligne ou deux. */
function bottomBand(W, H, n) {
  const u = W / 400;
  const maxCols = Math.floor((400 - 28 + 12) / 76);
  const rows = n === 0 ? 0 : n <= maxCols ? 1 : 2;
  const cols = rows ? Math.ceil(n / rows) : 0;
  const h = even(u * (12 + 18 + (rows ? 10 + rows * 44 + (rows - 1) * 10 : 0) + 14));
  return { side: 'bottom', u, cols, rows, h };
}

function text(ctx, s, x, y, { font, color, spacing = 0, align = 'left', baseline = 'alphabetic', maxWidth }) {
  ctx.font = font;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  if (maxWidth) ctx.fillText(s, x, y, maxWidth);
  else ctx.fillText(s, x, y);
  const w = ctx.measureText(s).width;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  return maxWidth ? Math.min(w, maxWidth) : w;
}

function dot(ctx, x, y, r, foot) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = FOOT[foot];
  ctx.fill();
}

/** Valeur (gros chiffres) et unité qui tiennent dans `room` pixels : la taille baisse au besoin. */
function valueFit(ctx, value, unit, room, size, unitSize) {
  ctx.font = `800 ${size}px ${DISPLAY}`;
  let vw = ctx.measureText(value).width;
  ctx.font = `700 ${unitSize}px ${DISPLAY}`;
  const uw = unit ? ctx.measureText(unit).width + 0.12 * size : 0;
  if (vw + uw > room) {
    size *= Math.max(0.55, (room - uw) / vw);
    ctx.font = `800 ${size}px ${DISPLAY}`;
    vw = ctx.measureText(value).width;
  }
  return { size, vw, uw };
}

/** Colonne à droite de l'image : chrono en grand et appui en cours dans le bandeau, puis une ligne par mesure. */
function drawSide(ctx, x0, H, panel, info) {
  const { u, w } = panel;
  const edge = Math.max(2, Math.round(2.5 * u)); // trait noir du dossard
  ctx.fillStyle = BIB.bg;
  ctx.fillRect(x0, 0, w, H);
  const px = x0 + 14 * u;
  const right = x0 + w - 14 * u;
  const inner = right - px;
  const clockBase = 48 * u;
  const titleBase = (info.clock ? clockBase + 16 * u : 14 * u) + 14 * u;
  const band = titleBase + 30 * u;
  ctx.fillStyle = BIB.lit;
  ctx.fillRect(x0, 0, w, band);
  ctx.fillStyle = BIB.ink;
  ctx.fillRect(x0, band, w, edge);
  ctx.fillRect(x0, 0, edge, H);
  if (info.clock) {
    const cw = text(ctx, info.clock[0], px, clockBase, { font: `800 ${42 * u}px ${DISPLAY}`, color: BIB.ink });
    text(ctx, info.clock[1], px + cw + 5 * u, clockBase, { font: `700 ${18 * u}px ${DISPLAY}`, color: BIB.ink });
  }
  // Appui en cours : « APPUI 12 », le pied dessous.
  let x = px;
  if (info.foot && FOOT[info.foot]) {
    dot(ctx, x + 5 * u, titleBase - 5 * u, 5 * u, info.foot);
    x += 16 * u;
  }
  text(ctx, (info.step || inLang('Pas d’appui', 'No contact')).toUpperCase(), x, titleBase, { font: `700 ${16 * u}px ${DISPLAY}`, color: BIB.ink, spacing: 1.9 * u, maxWidth: right - x });
  text(ctx, info.step ? info.sub : inLang('à cet instant', 'at this moment'), px, titleBase + 19 * u, { font: `600 ${14 * u}px Barlow, system-ui, sans-serif`, color: BIB.ink, maxWidth: inner });
  // Mesures : libellé à gauche, valeur à droite, un filet entre deux lignes.
  const y = band + edge;
  const n = info.cells.length;
  if (!n) return;
  const rowH = Math.min(46 * u, (H - 8 * u - y) / n);
  const big = Math.min(26 * u, 0.62 * rowH);
  info.cells.forEach(([label, value, unit], k) => {
    const top = y + k * rowH;
    if (k) {
      ctx.fillStyle = BIB.line;
      ctx.fillRect(px, top, inner, Math.max(1, Math.round(u)));
    }
    const base = top + rowH / 2 + 0.36 * big;
    const unitSize = 0.5 * big;
    // Valeur à droite d'abord : le libellé prend la place qui reste.
    const fit = valueFit(ctx, value, unit, 0.62 * inner, big, unitSize);
    const vx = right - fit.uw - fit.vw;
    text(ctx, value, vx, base, { font: `800 ${fit.size}px ${DISPLAY}`, color: value === '—' ? BIB.off : BIB.ink });
    if (unit) text(ctx, unit, right, base, { font: `700 ${unitSize}px ${DISPLAY}`, color: BIB.ink2, align: 'right' });
    text(ctx, label.toUpperCase(), px, top + rowH / 2 + 4.5 * u, {
      font: `700 ${12.5 * u}px ${DISPLAY}`,
      color: BIB.ink2,
      spacing: 1.2 * u,
      maxWidth: Math.max(10, vx - px - 8 * u),
    });
  });
}

/** Bande sous l'image : l'appui et le chrono dans le bandeau, puis les mesures en cases. */
function drawBottom(ctx, y0, W, band, info) {
  const { u, cols } = band;
  const edge = Math.max(2, Math.round(2 * u));
  const px = 14 * u;
  const head = 36 * u;
  const titleY = y0 + 25 * u;
  ctx.fillStyle = BIB.bg;
  ctx.fillRect(0, y0, W, band.h);
  ctx.fillStyle = BIB.lit;
  ctx.fillRect(0, y0, W, head);
  ctx.fillStyle = BIB.ink;
  ctx.fillRect(0, y0, W, edge);
  ctx.fillRect(0, y0 + head, W, edge);
  let x = px;
  if (info.foot && FOOT[info.foot]) {
    dot(ctx, x + 5 * u, titleY - 5.5 * u, 5 * u, info.foot);
    x += 17 * u;
  }
  // Le chrono à droite, le titre dans la place qui reste.
  let right = W - px;
  if (info.clock) {
    right -= text(ctx, info.clock[1], right, titleY, { font: `700 ${13 * u}px ${DISPLAY}`, color: BIB.ink, align: 'right' }) + 4 * u;
    right -= text(ctx, info.clock[0], right, titleY, { font: `800 ${22 * u}px ${DISPLAY}`, color: BIB.ink, align: 'right' }) + 16 * u;
  }
  const title = info.step ? `${info.step}${info.sub ? ` · ${info.sub}` : ''}` : inLang('Pas d’appui à cet instant', 'No contact at this moment');
  text(ctx, title.toUpperCase(), x, titleY, { font: `700 ${15 * u}px ${DISPLAY}`, color: BIB.ink, spacing: 1.8 * u, maxWidth: Math.max(10, right - x) });
  const gap = 12 * u;
  const cellW = (W - 2 * px - (cols - 1) * gap) / Math.max(1, cols);
  info.cells.forEach(([label, value, unit], k) => {
    const cx = px + (k % cols) * (cellW + gap);
    const top = y0 + (12 + 18 + 12) * u + Math.floor(k / cols) * 54 * u;
    text(ctx, label.toUpperCase(), cx, top + 11 * u, { font: `700 ${11 * u}px ${DISPLAY}`, color: BIB.ink2, spacing: 1.1 * u, maxWidth: cellW });
    const fit = valueFit(ctx, value, unit, cellW, 27 * u, 13 * u);
    const base = top + 42 * u;
    text(ctx, value, cx, base, { font: `800 ${fit.size}px ${DISPLAY}`, color: value === '—' ? BIB.off : BIB.ink });
    if (unit) text(ctx, unit, cx + fit.vw + 3 * u, base, { font: `700 ${13 * u}px ${DISPLAY}`, color: BIB.ink2, maxWidth: Math.max(4, cellW - fit.vw - 3 * u) });
  });
}

/**
 * Fiche du pas. info : { step: « Appui 12 » ou null, sub: « pied droit », foot: 'G' | 'D' | null,
 * cells: [[libellé, valeur, unité]], clock: [valeur, unité] }.
 */
export function drawBand(ctx, lay, info) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (lay.band.side === 'right') drawSide(ctx, lay.W, lay.H, lay.band, info);
  else drawBottom(ctx, lay.H, lay.W, lay.band, info);
  ctx.restore();
}

/** Pendant un arrêt sur image : « ❚❚ POSE DU PIED » en haut à gauche, pour qu'on ne croie pas la vidéo bloquée. */
function pauseBadge(c, u) {
  c.save();
  c.setTransform(u, 0, 0, u, 0, 0);
  const label = inLang('POSE DU PIED', 'TOUCHDOWN');
  c.font = `700 15px ${DISPLAY}`;
  if ('letterSpacing' in c) c.letterSpacing = '1.8px';
  const w = c.measureText(label).width + 44;
  c.fillStyle = 'rgba(11, 12, 14, 0.86)';
  c.beginPath();
  c.roundRect(12, 12, w, 32, 8);
  c.fill();
  c.fillStyle = BIB.lit;
  c.fillRect(24, 21, 4, 14);
  c.fillRect(31, 21, 4, 14);
  c.textBaseline = 'middle';
  c.fillText(label, 44, 28.5);
  c.restore();
}

/** Toile de l'image seule (sans la fiche) : les dessins y voient exactement la partie visible de la vidéo. */
let stage = null;

/** Une image du fichier : la partie gardée de la vidéo, les dessins par-dessus, puis la fiche du pas. */
export function composeFrame(ctx, { video, crop, lay, overlays, info, frozen = false }) {
  const { W, H, uo, band } = lay;
  stage ??= document.createElement('canvas');
  if (stage.width !== W || stage.height !== H) Object.assign(stage, { width: W, height: H });
  const sc = stage.getContext('2d');
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.fillStyle = '#000';
  sc.fillRect(0, 0, W, H);
  sc.drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H);
  // Même repère que le dessin à l'écran : uo joue le rôle de la densité de pixels, k celui de l'agrandissement.
  const s = W / crop.w; // pixels vidéo → pixels du fichier
  sc.setTransform(uo, 0, 0, uo, -crop.x * s, -crop.y * s);
  overlays(sc, s / uo);
  if (frozen) pauseBadge(sc, uo);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(stage, 0, 0);
  if (band) drawBand(ctx, lay, info);
}

function seek(video, time) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - time) < 1e-6 && !video.seeking) return resolve();
    const done = () => {
      video.removeEventListener('error', fail);
      resolve();
    };
    const fail = () => {
      video.removeEventListener('seeked', done);
      reject(new Error(inLang('Lecture de la vidéo impossible.', "The video can't be read.")));
    };
    video.addEventListener('seeked', done, { once: true });
    video.addEventListener('error', fail, { once: true });
    video.currentTime = time;
  });
}

// H.264 : profil High d'abord (meilleure image à débit égal), puis Main et Baseline ; niveaux élevés d'abord
// (une vidéo de 1080 × 2300 dépasse le niveau 4).
const CODECS = ['avc1.640034', 'avc1.640033', 'avc1.64002a', 'avc1.4d0034', 'avc1.4d0033', 'avc1.4d002a', 'avc1.420034', 'avc1.420033', 'avc1.42002a', 'avc1.42001f'];

/** Réglages d'encodage acceptés par ce navigateur pour cette taille, ou null. */
export async function encoderConfig(width, height, fps) {
  if (!canEncode()) return null;
  // Débit : environ 0,08 bit par pixel et par image (deux images voisines d'un ralenti se ressemblent beaucoup).
  const bitrate = Math.round(clamp(width * height * fps * 0.08, 1.5e6, 16e6));
  for (const codec of CODECS) {
    const config = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' } };
    try {
      const s = await VideoEncoder.isConfigSupported(config);
      if (s.supported) return config;
    } catch {
      /* chaîne de codec inconnue de ce navigateur : on essaie la suivante */
    }
  }
  return null;
}

/** Échantillon déjà au format MP4 : unités NAL précédées de leur longueur, jusqu'au dernier octet. */
function isLengthPrefixed(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let p = 0;
  while (p + 4 <= data.length) {
    const n = v.getUint32(p);
    if (n === 0) return false;
    p += 4 + n;
  }
  return p === data.length;
}

/** Échantillons encodés au format Annex B (codes de début) → format MP4, avec la configuration avcC. */
function fromAnnexB(samples) {
  let sps = null;
  let pps = null;
  const out = samples.map((s) => {
    const nalus = splitAnnexB(s.data).filter((n) => {
      const type = n[0] & 31;
      if (type === 7) sps ??= n.slice();
      if (type === 8) pps ??= n.slice();
      return type !== 7 && type !== 8 && type !== 9; // paramètres rangés dans avcC, délimiteurs inutiles en MP4
    });
    return { ...s, data: lengthPrefixed(nalus) };
  });
  if (!sps || !pps) throw new Error(inLang("L'encodeur n'a pas donné les paramètres de la vidéo.", "The encoder didn't provide the video parameters."));
  return { samples: out, description: avcConfig(sps, pps) };
}

/**
 * Encode `plan.indices` (numéros d'images de la vidéo source) en MP4. `holds[j]` : copies de l'image j ajoutées
 * juste après elle (arrêt sur image ; la cadence reste constante, ce que tous les lecteurs acceptent).
 * draw(ctx, j, mediaTime, frozen) dessine l'image j dans `canvas` (la vidéo est déjà sur la bonne image).
 * @returns {Promise<Blob>}
 */
export async function encodeVideo({ video, canvas, config, plan, holds = null, fps, draw, onProgress, signal }) {
  const ctx = canvas.getContext('2d');
  const chunks = [];
  let description = null;
  let failure = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d && !description) description = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, timestamp: chunk.timestamp, key: chunk.type === 'key' });
    },
    error: (e) => (failure = e),
  });
  const frameUs = 1e6 / plan.fps;
  const gop = Math.max(1, Math.round(plan.fps * 2)); // une image clé toutes les 2 s : on peut avancer dans la vidéo
  const n = plan.indices.length;
  let k = 0; // images écrites, copies comprises
  const put = async () => {
    const frame = new VideoFrame(canvas, { timestamp: Math.round(k * frameUs), duration: Math.round(frameUs) });
    encoder.encode(frame, { keyFrame: k % gop === 0 });
    frame.close();
    k++;
    // L'encodeur garde au plus quelques images d'avance (sinon la mémoire monte sur les longues vidéos).
    while (encoder.encodeQueueSize > 3 && !failure) await new Promise((r) => setTimeout(r, 4));
  };
  try {
    encoder.configure(config);
    for (let j = 0; j < n; j++) {
      if (signal?.aborted) throw new DOMException('Export annulé', 'AbortError');
      if (failure) throw failure;
      const mediaTime = (plan.indices[j] + 0.5) / fps; // milieu de l'image : pas d'erreur d'arrondi
      await seek(video, Math.min(mediaTime, video.duration - 1e-3));
      draw(ctx, j, mediaTime, false);
      await put();
      if (holds?.[j]) {
        draw(ctx, j, mediaTime, true);
        for (let c = 0; c < holds[j]; c++) await put();
      }
      onProgress?.(j + 1, n);
    }
    await encoder.flush();
    if (failure) throw failure;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }

  const timescale = 90000;
  let samples = chunks.map((c) => ({ data: c.data, time: Math.round((c.timestamp * timescale) / 1e6), key: c.key }));
  if (!description || !samples.slice(0, 3).every((s) => isLengthPrefixed(s.data))) ({ samples, description } = fromAnnexB(samples));
  return muxMp4({ width: config.width, height: config.height, description, samples, timescale, frameDuration: Math.round(timescale / plan.fps) });
}

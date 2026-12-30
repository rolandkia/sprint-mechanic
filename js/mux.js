// Fichier MP4 (une piste vidéo H.264, sans son) à partir des images encodées par WebCodecs.
// Tout est en mémoire : l'index (moov) est placé avant les données, la vidéo se lit avant d'être entièrement chargée.

import { inLang } from './i18n.js';

const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const zeros = (n) => new Array(n).fill(0);
const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(u32);

function concat(parts) {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrays) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

function box(type, ...parts) {
  const body = concat(parts);
  return concat([u32(8 + body.length), ascii(type), body]);
}

const fullBox = (type, version, flags, ...parts) => box(type, [version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255], ...parts);

/** Unités NAL d'un flux « Annex B » (séparées par 00 00 01 ou 00 00 00 01). */
export function splitAnnexB(data) {
  const starts = [];
  for (let i = 0; i + 2 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
      starts.push(i + 3);
      i += 2;
    }
  }
  return starts.map((s, k) => {
    let end = k + 1 < starts.length ? starts[k + 1] - 3 : data.length;
    while (end > s && data[end - 1] === 0) end--; // zéro de tête du code suivant (00 00 00 01)
    return data.subarray(s, end);
  });
}

/** Le flux commence-t-il par un code de début Annex B ? */
export const isAnnexB = (data) => data.length > 4 && data[0] === 0 && data[1] === 0 && (data[2] === 1 || (data[2] === 0 && data[3] === 1));

/** Unités NAL → échantillon MP4 (chaque unité précédée de sa longueur sur 4 octets). */
export const lengthPrefixed = (nalus) => concat(nalus.flatMap((n) => [u32(n.length), n]));

/** Enregistrement de configuration « avcC » à partir des paramètres de séquence (SPS) et d'image (PPS). */
export function avcConfig(sps, pps) {
  return concat([
    [1, sps[1], sps[2], sps[3], 0xff, 0xe0 | 1],
    u16(sps.length),
    sps,
    [1],
    u16(pps.length),
    pps,
  ]);
}

/**
 * Fichier MP4 d'une piste vidéo H.264.
 * samples : dans l'ordre de décodage, { data: Uint8Array (unités NAL précédées de leur longueur), time: instant
 * d'affichage en unités de `timescale`, key: image clé }. description : enregistrement avcC.
 * frameDuration : durée de la dernière image, en unités de `timescale`.
 * @returns {Blob} video/mp4
 */
export function muxMp4({ width, height, description, samples, timescale = 90000, frameDuration }) {
  const n = samples.length;
  if (!n) throw new Error(inLang('Aucune image à enregistrer.', 'No frames to save.'));
  // Instants de décodage : les instants d'affichage dans l'ordre (identiques s'il n'y a pas d'images réordonnées).
  const pts = samples.map((s) => s.time);
  const sorted = [...pts].sort((a, b) => a - b);
  const reordered = pts.some((t, i) => t !== sorted[i]);
  // Avec réordonnancement, le décodage commence un peu avant l'affichage : décalage d'affichage toujours positif.
  const shift = reordered ? Math.max(0, ...pts.map((t, i) => sorted[i] - t)) : 0;
  const dts = sorted.map((t) => t - shift);
  const durations = dts.map((t, i) => (i + 1 < n ? dts[i + 1] - t : frameDuration));
  const total = dts[n - 1] + frameDuration - dts[0];
  const movieDuration = Math.round((total * 1000) / timescale);

  const runs = (values) => {
    const out = [];
    for (const v of values) {
      const last = out[out.length - 1];
      if (last && last[1] === v) last[0]++;
      else out.push([1, v]);
    }
    return out;
  };

  const stbl = (chunkOffset) => {
    const stts = runs(durations);
    const parts = [
      fullBox(
        'stsd',
        0,
        0,
        u32(1),
        box(
          'avc1',
          zeros(6),
          u16(1), // index de référence des données
          zeros(16),
          u16(width),
          u16(height),
          u32(0x00480000), // 72 ppp
          u32(0x00480000),
          u32(0),
          u16(1), // une image par échantillon
          zeros(32), // nom du compresseur
          u16(0x18), // profondeur
          u16(0xffff),
          box('avcC', description)
        )
      ),
      fullBox('stts', 0, 0, u32(stts.length), stts.flatMap(([count, delta]) => [...u32(count), ...u32(delta)])),
    ];
    if (reordered) {
      const ctts = runs(pts.map((t, i) => t - dts[i]));
      parts.push(fullBox('ctts', 0, 0, u32(ctts.length), ctts.flatMap(([count, off]) => [...u32(count), ...u32(off)])));
    }
    const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
    if (keys.length < n) parts.push(fullBox('stss', 0, 0, u32(keys.length), keys.flatMap(u32)));
    parts.push(
      fullBox('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)), // un seul bloc contient toutes les images
      fullBox('stsz', 0, 0, u32(0), u32(n), samples.flatMap((s) => u32(s.data.length))),
      fullBox('stco', 0, 0, u32(1), u32(chunkOffset))
    );
    return box('stbl', ...parts);
  };

  const moov = (chunkOffset) =>
    box(
      'moov',
      fullBox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDuration), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2)),
      box(
        'trak',
        fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieDuration), zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width * 65536), u32(height * 65536)),
        // Avec réordonnancement : l'affichage commence à la première image affichée, pas au premier décodage.
        ...(shift
          ? [box('edts', fullBox('elst', 0, 0, u32(1), u32(movieDuration), u32(shift), u32(0x00010000)))]
          : []),
        box(
          'mdia',
          fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(total), u16(0x55c4), u16(0)),
          fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('Sprint Video\0')),
          box(
            'minf',
            fullBox('vmhd', 0, 1, zeros(8)),
            box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
            stbl(chunkOffset)
          )
        )
      )
    );

  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));
  const size = moov(0).length; // la taille ne dépend pas de la position des données
  const head = moov(ftyp.length + size + 8);
  const dataSize = samples.reduce((s, x) => s + x.data.length, 0);
  return new Blob([ftyp, head, Uint8Array.from([...u32(8 + dataSize), ...ascii('mdat')]), ...samples.map((s) => s.data)], { type: 'video/mp4' });
}

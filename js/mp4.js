// Cadence exacte (images/s) lue dans l'en-tête d'un fichier MP4 / MOV (téléphones, caméras).
// On ne lit que les en-têtes (quelques Mo au plus), pas toute la vidéo.

async function readBytes(file, start, length) {
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

function type(view, offset) {
  return String.fromCharCode(view.getUint8(offset + 4), view.getUint8(offset + 5), view.getUint8(offset + 6), view.getUint8(offset + 7));
}

/** Boîtes enfants d'une boîte déjà en mémoire : [{ type, start, end }] (contenu entre start et end). */
function children(view, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = view.getUint32(p);
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(p + 8));
      header = 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < header) break;
    out.push({ type: type(view, p), start: p + header, end: Math.min(end, p + size) });
    p += size;
  }
  return out;
}

const find = (view, box, name) => children(view, box.start, box.end).find((b) => b.type === name);

/** @returns images/s de la piste vidéo, ou null si le fichier n'est pas un MP4/MOV lisible. */
export async function mp4Fps(file) {
  // 1. Trouver la boîte « moov » parmi les boîtes de premier niveau (elle peut être à la fin du fichier).
  let offset = 0;
  let moov = null;
  while (offset + 16 <= file.size) {
    const h = await readBytes(file, offset, 16);
    let size = h.getUint32(0);
    if (size === 1) size = Number(h.getBigUint64(8));
    else if (size === 0) size = file.size - offset;
    if (size < 8) return null;
    if (type(h, 0) === 'moov') {
      moov = { offset, size };
      break;
    }
    offset += size;
  }
  if (!moov || moov.size > 200e6) return null;

  // 2. Dans moov : la piste vidéo (hdlr = « vide »), son échelle de temps (mdhd) et la durée des images (stts).
  const view = await readBytes(file, moov.offset, moov.size);
  const root = { start: 8, end: moov.size };
  for (const trak of children(view, root.start, root.end).filter((b) => b.type === 'trak')) {
    const mdia = find(view, trak, 'mdia');
    if (!mdia) continue;
    const hdlr = find(view, mdia, 'hdlr');
    if (!hdlr) continue;
    // hdlr : version/drapeaux (4 octets), pre_defined (4), puis le type de piste (4).
    const handler = String.fromCharCode(...[0, 1, 2, 3].map((k) => view.getUint8(hdlr.start + 8 + k)));
    if (handler !== 'vide') continue;
    const mdhd = find(view, mdia, 'mdhd');
    const minf = find(view, mdia, 'minf');
    const stbl = minf && find(view, minf, 'stbl');
    if (!mdhd || !stbl) continue;
    const version = view.getUint8(mdhd.start);
    const timescale = view.getUint32(mdhd.start + (version === 1 ? 20 : 12));
    const stts = find(view, stbl, 'stts');
    if (!stts || !timescale) continue;
    const n = view.getUint32(stts.start + 4);
    // Durée d'image la plus fréquente (robuste aux vidéos à cadence légèrement variable).
    let best = { count: 0, delta: 0 };
    for (let i = 0; i < n; i++) {
      const count = view.getUint32(stts.start + 8 + 8 * i);
      const delta = view.getUint32(stts.start + 12 + 8 * i);
      if (count > best.count && delta > 0) best = { count, delta };
    }
    if (!best.delta) continue;
    return Math.round((timescale / best.delta) * 100) / 100;
  }
  return null;
}

// Tests de l'export de la vidéo annotée : fichier MP4 (js/mux.js), images retenues et cadrage (js/export.js).
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { muxMp4, splitAnnexB, lengthPrefixed, avcConfig, isAnnexB } from '../js/mux.js';
import { planFrames, holdFrames, followCrop, layout, speedChoices } from '../js/export.js';
import { mp4Fps } from '../js/mp4.js';

/** Boîtes d'un fichier MP4 : { type: { start, end, children } } par chemin « moov/trak/mdia ». */
function boxes(buf) {
  const v = new DataView(buf);
  const out = {};
  const walk = (start, end, path) => {
    let p = start;
    while (p + 8 <= end) {
      const size = v.getUint32(p);
      const type = String.fromCharCode(...new Uint8Array(buf, p + 4, 4));
      const key = path ? `${path}/${type}` : type;
      out[key] = { start: p + 8, end: p + size };
      const containers = ['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf', 'edts'];
      if (containers.includes(type)) walk(p + 8, p + size, key);
      if (type === 'stsd') walk(p + 16, p + size, key); // version, drapeaux, nombre d'entrées
      if (type === 'avc1') walk(p + 8 + 78, p + size, key); // champs fixes de l'entrée vidéo
      assert.ok(size >= 8, `boîte ${key} de taille ${size}`);
      p += size;
    }
    assert.equal(p, end, `boîtes de ${path || 'fichier'} jointives`);
  };
  walk(0, buf.byteLength, '');
  return { out, v };
}

const SPS = Uint8Array.from([0x67, 0x64, 0x00, 0x33, 0xac, 0x2b]);
const PPS = Uint8Array.from([0x68, 0xee, 0x3c, 0x80]);
const sample = (k, key) => lengthPrefixed([Uint8Array.from([key ? 0x65 : 0x41, k, k + 1, k + 2, 7, 7, 7].slice(0, 3 + (k % 5)))]);

test('MP4 : boîtes jointives, index avant les données, échantillons à leur place', async () => {
  const timescale = 90000;
  const fps = 30;
  const samples = Array.from({ length: 70 }, (_, k) => ({ data: sample(k, k % 30 === 0), time: Math.round((k * timescale) / fps), key: k % 30 === 0 }));
  const blob = muxMp4({ width: 1080, height: 2296, description: avcConfig(SPS, PPS), samples, timescale, frameDuration: timescale / fps });
  assert.equal(blob.type, 'video/mp4');
  const buf = await blob.arrayBuffer();
  const { out, v } = boxes(buf);
  assert.deepEqual(Object.keys(out).filter((k) => !k.includes('/')), ['ftyp', 'moov', 'mdat']);
  const stbl = 'moov/trak/mdia/minf/stbl';
  // Tailles et position des images : stco pointe sur le début des données, stsz donne chaque taille.
  const offset = v.getUint32(out[`${stbl}/stco`].start + 8);
  assert.equal(offset, out.mdat.start);
  const stsz = out[`${stbl}/stsz`].start;
  assert.equal(v.getUint32(stsz + 8), samples.length);
  let p = offset;
  samples.forEach((s, k) => {
    assert.equal(v.getUint32(stsz + 12 + 4 * k), s.data.length);
    assert.deepEqual(new Uint8Array(buf, p, s.data.length), s.data);
    p += s.data.length;
  });
  assert.equal(p, out.mdat.end);
  // Images clés : 1, 31, 61 (numérotées à partir de 1).
  const stss = out[`${stbl}/stss`].start;
  assert.equal(v.getUint32(stss + 4), 3);
  assert.deepEqual([0, 1, 2].map((k) => v.getUint32(stss + 8 + 4 * k)), [1, 31, 61]);
  // Dimensions dans l'entrée avc1 et dans tkhd (16.16), configuration avcC recopiée telle quelle.
  const avc1 = out[`${stbl}/stsd/avc1`].start;
  assert.equal(v.getUint16(avc1 + 24), 1080);
  assert.equal(v.getUint16(avc1 + 26), 2296);
  const tkhd = out['moov/trak/tkhd'].start;
  assert.equal(v.getUint32(tkhd + 76) / 65536, 1080);
  assert.equal(v.getUint32(tkhd + 80) / 65536, 2296);
  const avcC = out[`${stbl}/stsd/avc1/avcC`];
  assert.deepEqual(new Uint8Array(buf, avcC.start, avcC.end - avcC.start), avcConfig(SPS, PPS));
  assert.equal(out[`${stbl}/ctts`], undefined);
  // Durée : 70 images à 30 i/s, et la cadence relue comme pour une vidéo de téléphone.
  assert.equal(v.getUint32(out['moov/mvhd'].start + 16), Math.round((70 / 30) * 1000));
  assert.equal(await mp4Fps(blob), 30);
});

test('MP4 : images réordonnées (B) → décalages d\'affichage positifs et liste d\'édition', async () => {
  // Ordre de décodage I0 P3 B1 B2 P6 B4 B5 (affichage 0..6), 1000 unités par image.
  const order = [0, 3, 1, 2, 6, 4, 5];
  const samples = order.map((t, k) => ({ data: sample(k, k === 0), time: t * 1000, key: k === 0 }));
  const buf = await muxMp4({ width: 64, height: 64, description: avcConfig(SPS, PPS), samples, timescale: 25000, frameDuration: 1000 }).arrayBuffer();
  const { out, v } = boxes(buf);
  const stbl = 'moov/trak/mdia/minf/stbl';
  const ctts = out[`${stbl}/ctts`].start;
  const entries = v.getUint32(ctts + 4);
  const offsets = [];
  for (let e = 0; e < entries; e++) for (let c = 0; c < v.getUint32(ctts + 8 + 8 * e); c++) offsets.push(v.getUint32(ctts + 12 + 8 * e));
  assert.equal(offsets.length, order.length);
  // Décodage tous les 1000 ; affichage = décodage + décalage = l'instant voulu, retardé d'une image (le plus petit
  // retard qui garde tous les décalages positifs), retard que la liste d'édition retire.
  offsets.forEach((o, k) => assert.equal(k * 1000 + o, order[k] * 1000 + 1000));
  assert.equal(Math.min(...offsets), 0);
  const elst = out['moov/trak/edts/elst'].start;
  assert.equal(v.getUint32(elst + 12), 1000);
});

test('Annex B : unités NAL séparées puis remises au format MP4', () => {
  const stream = Uint8Array.from([0, 0, 0, 1, 0x67, 1, 2, 0, 0, 1, 0x68, 3, 0, 0, 0, 1, 0x65, 4, 5, 6]);
  assert.ok(isAnnexB(stream));
  const nalus = splitAnnexB(stream);
  assert.deepEqual(nalus.map((n) => Array.from(n)), [[0x67, 1, 2], [0x68, 3], [0x65, 4, 5, 6]]);
  assert.deepEqual(Array.from(lengthPrefixed(nalus.slice(2))), [0, 0, 0, 4, 0x65, 4, 5, 6]);
  assert.ok(!isAnnexB(lengthPrefixed(nalus.slice(2))));
});

test('images retenues : ralenti, et une image sur n au-delà de 60 i/s', () => {
  // 240 i/s en temps réel : une image sur quatre, à 60 i/s.
  let p = planFrames({ first: 100, last: 339, realFps: 240, slowdown: 1 });
  assert.equal(p.step, 4);
  assert.equal(p.fps, 60);
  assert.deepEqual(p.indices.slice(0, 3), [100, 104, 108]);
  assert.equal(p.indices.length, 60);
  // Ralenti ×8 : toutes les images, à 30 i/s ; la vidéo dure 8 fois la course.
  p = planFrames({ first: 0, last: 239, realFps: 240, slowdown: 8 });
  assert.equal(p.step, 1);
  assert.equal(p.fps, 30);
  assert.equal(p.duration, 8);
  // 50 i/s au ralenti ×2 : 25 i/s.
  p = planFrames({ first: 0, last: 49, realFps: 50, slowdown: 2 });
  assert.equal(p.fps, 25);
  assert.equal(p.indices.length, 50);
});

test('arrêts sur image : la première image exportée qui montre chaque pose, rien hors de l\'extrait', () => {
  // Toutes les images de 100 à 199 : la pose à 140,3 tombe sur l'image 140 ; celles à 20 et 250 sont hors extrait.
  let indices = Array.from({ length: 100 }, (_, k) => 100 + k);
  let holds = holdFrames(indices, [140.3, 160.6, 20, 250], 18);
  assert.equal(holds[40], 18);
  assert.equal(holds[61], 18);
  assert.equal(holds.filter(Boolean).length, 2);
  // Une image sur quatre (240 i/s en temps réel) : la pose à l'image 141 est montrée par l'image 144, pas 140.
  indices = Array.from({ length: 25 }, (_, k) => 100 + 4 * k);
  holds = holdFrames(indices, [141, 199.6], 12);
  assert.equal(holds[11], 12);
  assert.equal(holds.filter(Boolean).length, 1, 'pose après la dernière image : ignorée');
  assert.deepEqual(holdFrames(indices, [141], 0), new Array(25).fill(0));
});

test('ralentis proposés selon la cadence', () => {
  assert.deepEqual(speedChoices(240), { choices: [1, 2, 4, 8], preferred: 8 });
  assert.deepEqual(speedChoices(60), { choices: [1, 2, 4, 8], preferred: 2 });
  assert.deepEqual(speedChoices(30), { choices: [1, 2, 4], preferred: 1 });
});

test('cadrage qui suit : athlète centré, fenêtre dans l\'image, lissée sur la foulée', () => {
  const vw = 1920;
  const vh = 1080;
  // L'athlète traverse l'image de gauche à droite en oscillant à chaque foulée, caché un moment au milieu.
  const poses = Array.from({ length: 200 }, (_, k) =>
    k >= 90 && k < 110 ? null : { x: 100 + 8.6 * k + 25 * Math.sin(k / 3), y: 600, size: 180 }
  );
  const crops = followCrop(poses, { vw, vh, r: 12 });
  assert.equal(crops.length, 200);
  for (const c of crops) {
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= vw + 1e-6 && c.y + c.h <= vh + 1e-6);
    assert.ok(Math.abs(c.w / c.h - vw / vh) < 1e-9, 'proportions de la vidéo');
  }
  // L'athlète occupe environ 42 % de la hauteur gardée.
  assert.ok(Math.abs(180 / crops[50].h - 0.42) < 0.01);
  // Loin des bords, il reste près du centre malgré les 25 px d'oscillation ; caché, le cadre file droit entre
  // l'image où il disparaît et celle où il réapparaît.
  for (const [k, tol] of [[60, 5], [100, 20], [140, 5]]) {
    const c = crops[k];
    assert.ok(Math.abs(c.x + c.w / 2 - (100 + 8.6 * k)) < tol, `image ${k}`);
  }
  // D'une image à l'autre, le cadre avance régulièrement (pas de secousse de la foulée).
  const steps = crops.slice(41, 160).map((c, k) => c.x - crops[40 + k].x);
  assert.ok(Math.max(...steps) - Math.min(...steps) < 4, `pas du cadre : ${Math.min(...steps)} à ${Math.max(...steps)}`);
  assert.equal(followCrop([null, null], { vw, vh, r: 3 }), null);
});

test('dimensions du fichier : paires, entre 960 et 1920 px, fiche là où le téléphone a de la place', () => {
  // 4K en largeur, image entière : ramenée à 1920 × 1080, fiche en colonne à droite (format d'un téléphone couché).
  let l = layout({ vw: 3840, vh: 2160, cropW: 3840, fields: 10 });
  assert.deepEqual([l.W, l.H], [1920, 1080]);
  assert.equal(l.band.side, 'right');
  assert.equal(l.height, 1080);
  assert.equal(l.width, 1920 + l.band.w);
  assert.ok(l.width / l.height > 2.1 && l.width / l.height < 2.3, `${l.width} × ${l.height}`);
  // Téléphone en hauteur : 1080 × 1920, fiche dessous sur deux lignes (format d'un téléphone debout).
  l = layout({ vw: 1080, vh: 1920, cropW: 1080, fields: 10 });
  assert.deepEqual([l.W, l.H], [1080, 1920]);
  assert.equal(l.band.side, 'bottom');
  assert.equal(l.band.rows, 2);
  assert.equal(l.width, 1080);
  assert.ok(l.height / l.width > 2.1 && l.height / l.width < 2.2, `${l.width} × ${l.height}`);
  // WhatsApp 848 × 478, suivi zoomé ×3, sans fiche : agrandi jusqu'à 960 px de large.
  l = layout({ vw: 848, vh: 478, cropW: 848 / 3, fields: 4, band: false });
  assert.equal(l.W, 960);
  assert.equal(l.H % 2, 0);
  assert.equal(l.band, null);
  assert.deepEqual([l.width, l.height], [l.W, l.H]);
  for (const v of [l.W, l.H]) assert.equal(v % 2, 0);
});

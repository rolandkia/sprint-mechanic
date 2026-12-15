// Validation de l'app contre une référence : annotation image par image d'une vidéo à 240 i/s, cellules
// photoélectriques ou Freelap, Optojump. Protocole complet : docs/validation.md.
//
// Lancer : npm run validation -- samples/validation/<date>/essais.json [--detail] [--csv ecarts.csv]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const finite = Number.isFinite;

const median = (a) => {
  const s = a.filter(finite).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Nombre écrit à la française (« 0,215 ») ou à l'anglaise (« 0.215 ») ; case vide = NaN. */
export const num = (s) => {
  const t = String(s ?? '').trim().replace(',', '.');
  return t === '' ? NaN : Number(t);
};

const footOf = (s) => {
  const c = String(s ?? '').trim().toUpperCase()[0];
  return c === 'G' || c === 'L' ? 'G' : c === 'D' || c === 'R' ? 'D' : '';
};

/** CSV de l'app (« ; » et virgule décimale) ou d'un tableur (« , » ou tabulation). Lignes « # » ignorées. */
export function parseCSV(text) {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((l) => l.replace(/[;,\t]/g, '').trim() && !l.trim().startsWith('#'));
  if (!lines.length) return [];
  const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((l) => {
    const cells = l.split(sep);
    return Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()]));
  });
}

/** Appuis de l'export CSV de l'app (une ligne par appui ; le pas décrit est celui qui arrive sur l'appui). */
export function appContacts(rows) {
  return rows
    .map((r) => ({
      index: num(r.appui),
      foot: footOf(r.pied),
      td: num(r.pose_s),
      contact: num(r.contact_ms),
      flight: num(r.vol_avant_ms),
      stepTime: num(r.duree_pas_s) * 1000,
      stepLen: num(r.longueur_pas_m),
      X: num(r.position_m),
      footAhead: num(r.pied_devant_cm) / 100,
    }))
    .filter((c) => finite(c.td))
    .sort((a, b) => a.td - b.td);
}

/**
 * Appuis de référence : numéros d'image (image_pose, image_decollage) divisés par la cadence réelle, ou
 * instants en secondes (pose_s, decollage_s) ; position_m = pointe du pied à la pose, depuis le départ.
 */
export function refContacts(rows, fps) {
  const at = (r, img, sec) => {
    const s = num(r[sec]);
    if (finite(s)) return s;
    const i = num(r[img]);
    if (finite(i) && !finite(fps)) {
      throw new Error('Référence en numéros d’image : indique fps_ref (la cadence réelle de la vidéo de référence).');
    }
    return i / fps;
  };
  const cs = rows
    .map((r) => ({
      foot: footOf(r.pied),
      td: at(r, 'image_pose', 'pose_s'),
      to: at(r, 'image_decollage', 'decollage_s'),
      X: num(r.position_m),
    }))
    .filter((c) => finite(c.td))
    .sort((a, b) => a.td - b.td);
  const g0 = median(cs.slice(1).map((c, i) => c.td - cs[i].td));
  cs.forEach((c, i) => {
    c.contact = (c.to - c.td) * 1000;
    // Le pas qui arrive sur cet appui, seulement si aucun appui n'a été sauté depuis le précédent.
    const p = cs[i - 1];
    const next = p && c.td - p.td < 1.5 * g0;
    c.flight = next ? (c.td - p.to) * 1000 : NaN;
    c.stepTime = next ? (c.td - p.td) * 1000 : NaN;
    c.stepLen = next ? c.X - p.X : NaN;
  });
  return cs;
}

/** Position x à l'instant t, entre deux points [{ t, x }] triés par t (NaN en dehors). */
function interp(pts, t) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (t >= a.t && t <= b.t) return b.t === a.t ? a.x : a.x + ((b.x - a.x) * (t - a.t)) / (b.t - a.t);
  }
  return NaN;
}

/** Premier instant où x atteint la distance d. */
function timeAt(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (b.x > a.x && d >= a.x && d <= b.x) return a.t + ((b.t - a.t) * (d - a.x)) / (b.x - a.x);
  }
  return NaN;
}

/**
 * Ramène les positions de l'app aux distances de la piste (m depuis le départ) grâce aux passages saisis dans
 * l'app. Un passage, comme une cellule, se lit au buste : on se cale sur les hanches, estimées d'après la pointe
 * à la pose et « pied devant le bassin ». Ajoute c.Xa (pointe) et c.Xh (hanches) à chaque appui.
 */
export function anchorApp(app, passages = []) {
  for (const c of app) c.Xa = c.Xh = NaN;
  const withX = app.filter((c) => finite(c.X));
  if (withX.length < 2 || !passages.length) return false;
  const sign = withX[withX.length - 1].X >= withX[0].X ? 1 : -1;
  const typical = median(app.map((c) => c.footAhead));
  const ahead = (c) => (finite(c.footAhead) ? c.footAhead : finite(typical) ? typical : 0);
  const hips = withX.map((c) => ({ t: c.td, x: sign * c.X - ahead(c) }));
  const shift = median(passages.map((p) => p.d - interp(hips, p.t)));
  if (!finite(shift)) return false;
  for (const c of withX) {
    c.Xa = sign * c.X + shift;
    c.Xh = c.Xa - ahead(c);
  }
  return true;
}

/**
 * Appariement un à un des appuis : ref[i].td + offset doit tomber à moins de tol de app[j].td (le plus proche
 * d'abord). maxDX écarte les paires trop éloignées sur la piste quand les deux positions sont connues.
 */
export function matchContacts(app, ref, offset, tol, maxDX = Infinity) {
  const cand = [];
  ref.forEach((r, i) =>
    app.forEach((a, j) => {
      const dt = a.td - (r.td + offset);
      if (Math.abs(dt) > tol) return;
      if (finite(r.X) && finite(a.Xa) && Math.abs(a.Xa - r.X) > maxDX) return;
      cand.push({ i, j, dt });
    }),
  );
  cand.sort((p, q) => Math.abs(p.dt) - Math.abs(q.dt));
  const ofRef = new Array(ref.length).fill(-1);
  const used = new Set();
  let sum = 0;
  for (const p of cand) {
    if (ofRef[p.i] >= 0 || used.has(p.j)) continue;
    ofRef[p.i] = p.j;
    used.add(p.j);
    sum += Math.abs(p.dt);
  }
  return { ofRef, n: used.size, sum };
}

/** Décalage à ajouter aux instants de la référence pour les mettre sur l'horloge de la vidéo analysée. */
export function alignment(app, ref, sync, fps, tol) {
  if (sync && finite(sync.app_s)) {
    const r = finite(sync.ref_s) ? sync.ref_s : sync.ref_image / fps;
    if (finite(r)) return { offset: sync.app_s - r, how: 'clap' };
  }
  if (sync && finite(sync.appui)) {
    const a = app.find((c) => c.index === sync.appui);
    if (a && ref.length) return { offset: a.td - ref[0].td, how: `appui ${sync.appui}` };
  }
  // Sans repère commun : le décalage qui met le plus d'appuis en face, au même endroit de la piste (à 1 m
  // près ; sans les positions, deux pas plus tôt ou plus tard collerait aussi bien).
  if (!ref.some((r) => finite(r.X)) || !app.some((c) => finite(c.Xa))) {
    return { offset: NaN, how: 'impossible : ni clap, ni appui repère, ni positions (position_m et passages_app)' };
  }
  let best = { offset: NaN, n: 0, sum: Infinity };
  for (const r of ref) {
    for (const a of app) {
      const offset = a.td - r.td;
      const m = matchContacts(app, ref, offset, tol, 1);
      if (m.n > best.n || (m.n === best.n && m.sum < best.sum)) best = { offset, n: m.n, sum: m.sum };
    }
  }
  return { offset: best.offset, how: 'positions' };
}

/**
 * Compare un essai. Renvoie les paires { mesure, app, ref } et le compte des appuis de la zone.
 * cells : [{ d, t }] ; passages : ceux saisis dans l'app, [{ d, t }] en temps réel.
 */
export function compareEssai({ app, ref = [], cells = [], passages = [], sync = null, fps = NaN }) {
  anchorApp(app, passages);
  const pairs = [];
  const counts = { ref: ref.length, retrouves: 0, manques: ref.length, enTrop: 0, piedsCompares: 0, bonPied: 0 };
  let how = null;
  const add = (mesure, a, r, extra = {}) => {
    if (finite(a) && finite(r)) pairs.push({ mesure, app: a, ref: r, ...extra });
  };

  if (ref.length) {
    const g = median(ref.slice(1).map((c, i) => c.td - ref[i].td));
    const tol = 0.4 * (finite(g) ? g : 0.22);
    const al = alignment(app, ref, sync, fps, tol);
    how = al.how;
    if (finite(al.offset)) {
      const { ofRef } = matchContacts(app, ref, al.offset, tol, al.how === 'positions' ? 1 : Infinity);
      ref.forEach((r, i) => {
        const j = ofRef[i];
        if (j < 0) return;
        const a = app[j];
        counts.retrouves++;
        if (a.foot && r.foot) {
          counts.piedsCompares++;
          if (a.foot === r.foot) counts.bonPied++;
        }
        add('contact', a.contact, r.contact);
        // Le pas qui arrive sur l'appui : comparable si l'appui d'avant est le même des deux côtés.
        if (i > 0 && j > 0 && ofRef[i - 1] === j - 1) {
          add('vol', a.flight, r.flight);
          add('pas_duree', a.stepTime, r.stepTime);
          add('pas_longueur', a.stepLen * 100, r.stepLen * 100);
        }
      });
      counts.manques = ref.length - counts.retrouves;
      const lo = ref[0].td + al.offset - tol;
      const hi = ref[ref.length - 1].td + al.offset + tol;
      counts.enTrop = app.filter((a, j) => a.td >= lo && a.td <= hi && !ofRef.includes(j)).length;
    }
  }

  if (cells.length) {
    const hips = app.filter((c) => finite(c.Xh)).map((c) => ({ t: c.td, x: c.Xh }));
    const pts = cells
      .map((c) => ({ d: c.d, tRef: c.t, tApp: timeAt(hips, c.d) }))
      .filter((p) => finite(p.tRef) && finite(p.tApp))
      .sort((a, b) => a.d - b.d);
    for (let k = 1; k < pts.length; k++) {
      const [p0, q, p] = [pts[0], pts[k - 1], pts[k]];
      add('temps_inter', (p.tApp - p0.tApp) * 1000, (p.tRef - p0.tRef) * 1000, { de: p0.d, a: p.d });
      add('vitesse_troncon', (p.d - q.d) / (p.tApp - q.tApp), (p.d - q.d) / (p.tRef - q.tRef), { de: q.d, a: p.d });
    }
  }
  return { pairs, counts, how };
}

export const MESURES = [
  { key: 'contact', label: 'Temps de contact', unit: 'ms', d: 0 },
  { key: 'vol', label: 'Temps de vol', unit: 'ms', d: 0 },
  { key: 'pas_duree', label: 'Durée du pas', unit: 'ms', d: 0 },
  { key: 'pas_longueur', label: 'Longueur du pas', unit: 'cm', d: 1, pct: true },
  { key: 'temps_inter', label: 'Temps intermédiaire', unit: 'ms', d: 0 },
  { key: 'vitesse_troncon', label: 'Vitesse par tronçon', unit: 'm/s', d: 2, pct: true },
];

/** Biais, écart-type, limites à 95 % (Bland-Altman) et erreur moyenne des écarts app − référence. */
export function stats(pairs) {
  const n = pairs.length;
  const of = (diffs) => {
    const bias = diffs.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(diffs.reduce((a, b) => a + (b - bias) ** 2, 0) / (n - 1)) : NaN;
    return { bias, sd, lo: bias - 1.96 * sd, hi: bias + 1.96 * sd, mae: diffs.reduce((a, b) => a + Math.abs(b), 0) / n };
  };
  if (!n) return { n };
  return { n, ...of(pairs.map((p) => p.app - p.ref)), pct: of(pairs.map((p) => (100 * (p.app - p.ref)) / p.ref)) };
}

// ---------- Ligne de commande ----------

const fmt = (v, d = 0, sign = false) =>
  finite(v) ? `${sign && v > 0 ? '+' : ''}${v.toFixed(d).replace('.', ',').replace('-', '−')}` : '–';

function table(rows, widths) {
  return rows.map((r) => r.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join('  ')).join('\n');
}

function statRows(pairs) {
  const out = [];
  for (const m of MESURES) {
    const s = stats(pairs.filter((p) => p.mesure === m.key));
    if (!s.n) continue;
    out.push([`${m.label} (${m.unit})`, s.n, fmt(s.bias, m.d, true), `${fmt(s.lo, m.d, true)} à ${fmt(s.hi, m.d, true)}`, fmt(s.mae, m.d)]);
    if (m.pct) out.push(['  en %', s.n, fmt(s.pct.bias, 1, true), `${fmt(s.pct.lo, 1, true)} à ${fmt(s.pct.hi, 1, true)}`, fmt(s.pct.mae, 1)]);
  }
  return out;
}

function countLine(c) {
  return `${c.ref} appuis de référence, ${c.retrouves} retrouvés, ${c.manques} manqués, ${c.enTrop} en trop · bon pied ${c.bonPied}/${c.piedsCompares}`;
}

function main(argv) {
  const args = argv.filter((a) => !a.startsWith('--'));
  const file = args[0];
  if (!file) {
    console.error('Usage : npm run validation -- samples/validation/<date>/essais.json [--detail] [--csv ecarts.csv]');
    process.exit(1);
  }
  const csvOut = argv.includes('--csv') ? argv[argv.indexOf('--csv') + 1] : null;
  const dir = dirname(resolve(file));
  const { essais = [] } = JSON.parse(readFileSync(file, 'utf8'));
  const read = (f) => parseCSV(readFileSync(resolve(dir, f), 'utf8'));
  const all = [];
  const total = { ref: 0, retrouves: 0, manques: 0, enTrop: 0, piedsCompares: 0, bonPied: 0 };
  const details = [];

  for (const e of essais) {
    const res = compareEssai({
      app: appContacts(read(e.app)),
      ref: e.appuis ? refContacts(read(e.appuis), e.fps_ref) : [],
      cells: e.cellules ? read(e.cellules).map((r) => ({ d: num(r.distance_m), t: num(r.temps_s) })) : [],
      passages: e.passages_app || [],
      sync: e.sync || null,
      fps: e.fps_ref,
    });
    for (const k of Object.keys(total)) total[k] += res.counts[k];
    for (const p of res.pairs) all.push({ ...p, essai: e.nom, conditions: e.conditions || {} });
    const c = stats(res.pairs.filter((p) => p.mesure === 'contact'));
    details.push(`${e.nom} · ${res.how ?? 'pas d’appuis de référence'} · ${countLine(res.counts)} · contact ${fmt(c.bias, 0, true)} ms`);
  }

  const widths = [26, 4, 8, 20, 15];
  const head = ['Mesure', 'n', 'biais', '95 % des écarts', 'erreur moyenne'];
  console.log(`\nValidation : ${essais.length} vidéos analysées (${file})\n`);
  console.log(`Appuis de la zone : ${countLine(total)}\n`);
  console.log(table([head, ...statRows(all)], widths));

  const keys = [...new Set(all.flatMap((p) => Object.keys(p.conditions)))];
  for (const k of keys) {
    for (const v of [...new Set(all.map((p) => p.conditions[k]).filter((x) => x != null))]) {
      console.log(`\n${k} = ${v}\n`);
      console.log(table([head, ...statRows(all.filter((p) => p.conditions[k] === v))], widths));
    }
  }
  if (argv.includes('--detail')) console.log(`\nPar vidéo :\n${details.join('\n')}`);

  if (csvOut) {
    const f = (v) => (finite(v) ? String(Math.round(v * 1000) / 1000).replace('.', ',') : '');
    const lines = [['essai', ...keys, 'mesure', 'de_m', 'a_m', 'app', 'reference', 'ecart'].join(';')];
    for (const p of all) {
      lines.push([p.essai, ...keys.map((k) => p.conditions[k] ?? ''), p.mesure, f(p.de), f(p.a), f(p.app), f(p.ref), f(p.app - p.ref)].join(';'));
    }
    writeFileSync(csvOut, '﻿' + lines.join('\n'));
    console.log(`\nÉcarts écrits dans ${csvOut}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));

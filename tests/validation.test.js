// Tests de l'outil de validation (tests/validation/compare.js) : appariement des appuis, recalage des
// horloges, cellules, puis le chemin complet sur une course simulée exportée en CSV comme dans l'app.
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, appContacts, refContacts, compareEssai, stats } from './validation/compare.js';
import { analyzeRun, stabilizeFrames, toCSV } from '../js/analysis.js';
import { simulateRun } from '../js/simulate.js';

const VERBOSE = process.env.VERBOSE === '1';
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what} : ${v} au lieu de ${want} ± ${tol}`);
const fr = (v) => String(v).replace('.', ',');

// Référence : 10 appuis, un pas de 0,225 s (54 images à 240 i/s), 100 ms de contact, 2,00 m par pas dès 40 m.
const REF_CSV = [
  'pied;image_pose;image_decollage;position_m;remarques',
  ...Array.from({ length: 10 }, (_, k) => `${k % 2 ? 'G' : 'D'};${480 + 54 * k};${504 + 54 * k};${fr(40 + 2 * k)};`),
].join('\n');

// L'app : horloge décalée de 5 s, contact +8 ms, pas de 2,03 m, origine des positions quelconque.
// Elle manque l'appui 4 et en voit un de trop entre le 7 et le 8.
function appCSV() {
  const rows = ['appui;pied;pose_s;decollage_s;contact_ms;position_m;vol_avant_ms;longueur_pas_m;duree_pas_s'];
  const line = (i, foot, td, X) => rows.push([i, foot, fr(td), fr(td + 0.108), 108, fr(X), 117, '2,03', '0,225'].join(';'));
  let i = 1;
  for (let k = 0; k < 10; k++) {
    if (k === 4) continue;
    line(i++, k % 2 ? 'G' : 'D', 7 + 0.225 * k, 7 + 2.03 * k);
    if (k === 7) line(i++, 'D', 7 + 0.225 * 7.5, 7 + 2.03 * 7.5); // à plus de 0,4 pas des deux voisins
  }
  return rows.join('\n');
}

const essai = (extra) => ({ app: appContacts(parseCSV(appCSV())), ref: refContacts(parseCSV(REF_CSV), 240), fps: 240, ...extra });

function checkContacts(res) {
  assert.deepEqual(
    { ...res.counts },
    { ref: 10, retrouves: 9, manques: 1, enTrop: 1, piedsCompares: 9, bonPied: 9 },
  );
  const contact = stats(res.pairs.filter((p) => p.mesure === 'contact'));
  assert.equal(contact.n, 9);
  near(contact.bias, 8, 1e-6, 'biais du contact');
  // Le pas n'est comparé que si l'appui d'avant est le même des deux côtés : ni après l'appui manqué,
  // ni après l'appui en trop.
  const len = stats(res.pairs.filter((p) => p.mesure === 'pas_longueur'));
  assert.equal(len.n, 6);
  near(len.bias, 3, 1e-6, 'biais de longueur (cm)');
  near(len.pct.bias, 1.5, 1e-6, 'biais de longueur (%)');
  near(stats(res.pairs.filter((p) => p.mesure === 'vol')).bias, -8, 1e-6, 'biais du vol');
  near(stats(res.pairs.filter((p) => p.mesure === 'pas_duree')).bias, 0, 1e-6, 'biais de la durée du pas');
}

test('validation : clap, numéros d’image et appariement', () => {
  const res = compareEssai(essai({ sync: { app_s: 6, ref_image: 240 } }));
  assert.equal(res.how, 'clap');
  checkContacts(res);
});

test('validation : recalage par le numéro d’appui de l’app', () => {
  checkContacts(compareEssai(essai({ sync: { appui: 1 } })));
});

test('validation : recalage automatique par les positions', () => {
  // Sans repère commun : les passages saisis dans l'app placent ses appuis sur la piste, et seul le bon
  // décalage met les appuis face à face au même endroit (deux pas plus tôt, ils seraient 4 m plus loin).
  const res = compareEssai(essai({ passages: [{ d: 40, t: 7 }] }));
  assert.equal(res.how, 'positions');
  checkContacts(res);
});

test('validation : sans repère ni positions, rien n’est apparié', () => {
  const res = compareEssai(essai({}));
  assert.match(res.how, /impossible/);
  assert.equal(res.counts.retrouves, 0);
  assert.equal(res.pairs.length, 0);
});

test('validation : temps intermédiaires et vitesse par tronçon', () => {
  // Cellules sur l'horloge de la référence (hanches à 40 m à 2,0 s, 2,00 m par pas de 0,225 s).
  const cells = [42, 50, 56].map((d) => ({ d, t: 2 + ((d - 40) / 2) * 0.225 }));
  const res = compareEssai(essai({ sync: { appui: 1 }, passages: [{ d: 40, t: 7 }], cells }));
  const inter = res.pairs.filter((p) => p.mesure === 'temps_inter');
  assert.equal(inter.length, 2);
  const last = inter.find((p) => p.a === 56);
  near(last.ref, 1575, 1e-6, 'temps de référence 42 → 56 m');
  near(last.app, (14 / 2.03) * 225, 1e-6, "temps de l'app 42 → 56 m");
  const v = stats(res.pairs.filter((p) => p.mesure === 'vitesse_troncon'));
  near(v.pct.bias, 1.5, 1e-6, 'biais de vitesse (%)');
});

test('validation : course simulée, export CSV de l’app comparé à la vérité', () => {
  const sim = simulateRun({ fps: 120, camera: { C: [40, -12, 1.5] }, follow: true, wobble: 0.01, noisePx: 2, seed: 22 });
  const passages = [30, 50].map((d) => ({ t: sim.passageAt(d), d }));
  const r = analyzeRun(stabilizeFrames(sim.frames), { H: null, athleteHeight: 0.86 / 0.49, passages });
  assert.ok(r.ok, r.error);

  // La référence comme on l'annoterait : chaque appui de la zone 30–40 m, au 240e de seconde près.
  const img = (t) => Math.round(t * 240);
  const ref = sim.truth
    .filter((g) => g.visible && g.X >= 30 && g.X <= 40)
    .map((g) => ({ pied: g.foot, image_pose: img(g.td), image_decollage: img(g.to), position_m: g.X.toFixed(2) }));
  const cells = [30, 35, 40, 45, 50].map((d) => ({ d, t: sim.passageAt(d) }));
  const res = compareEssai({
    app: appContacts(parseCSV(toCSV(r))),
    ref: refContacts(ref, 240),
    cells,
    passages,
    sync: { app_s: 0, ref_s: 0 },
    fps: 240,
  });
  const s = (m) => stats(res.pairs.filter((p) => p.mesure === m));
  if (VERBOSE) {
    console.log(res.counts);
    for (const m of ['contact', 'vol', 'pas_duree', 'pas_longueur', 'temps_inter', 'vitesse_troncon']) console.log(m, s(m));
  }
  assert.equal(res.counts.manques, 0);
  assert.equal(res.counts.enTrop, 0);
  assert.equal(res.counts.bonPied, res.counts.piedsCompares);
  assert.ok(s('pas_longueur').n >= 3);
  assert.ok(Math.abs(s('contact').bias) < 15, `contact ${s('contact').bias} ms`);
  assert.ok(Math.abs(s('pas_longueur').bias) < 8, `longueur ${s('pas_longueur').bias} cm`);
  assert.ok(s('temps_inter').n >= 3 && s('temps_inter').mae < 40, `temps intermédiaires ${s('temps_inter').mae} ms`);
});

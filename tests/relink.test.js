// Tests de la relecture du suivi dans les deux sens (js/relink.js), sur des scènes fabriquées.
// Lancer : npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { relinkTrack, hueGap } from '../js/relink.js';

const FPS = 50;
const RED = { r: 0.55, g: 0.25, v: 120 };
const GREEN = { r: 0.3, g: 0.45, v: 120 };

/** Squelette réduit à ce que lit le module : hanches en (x, y), tête et pieds pour la taille. */
function pose(x, y, size = 100) {
  const pts = new Float32Array(99);
  for (let i = 0; i < 33; i++) {
    pts[i * 3] = x;
    pts[i * 3 + 1] = y;
    pts[i * 3 + 2] = 0.9;
  }
  pts[1] = y - size / 2;
  pts[31 * 3 + 1] = y + size / 2;
  return pts;
}
const det = (x, y, color, size = 100) => ({ pts: pose(x, y, size), ref: [x, y], size, color });

/**
 * Scène : n images, des personnes { x(k), y, color, seen(k) } ; `tracked(k)` dit quelle personne le suivi
 * d'origine a retenue à l'image k (indice, ou -1 si l'athlète est perdu).
 */
function scene(n, people, tracked) {
  return Array.from({ length: n }, (_, k) => {
    const dets = [];
    const byPerson = people.map((p) => {
      if (p.seen && !p.seen(k)) return null;
      const d = det(p.x(k), p.y, p.color);
      dets.push(d);
      return d;
    });
    const who = tracked(k);
    return { i: k, t: k / FPS, pts: who >= 0 && byPerson[who] ? byPerson[who].pts : null, cam: { S: 1, Ux: 0, Uy: 0 }, dets, fixed: k === 0 };
  });
}
const hipX = (f) => (f.pts[69] + f.pts[72]) / 2;

test('trou où l’athlète était visible : comblé d’un bout à l’autre', () => {
  const athlete = { x: (k) => 100 + 12 * k, y: 500, color: RED };
  const frames = scene(200, [athlete], (k) => (k >= 60 && k < 140 ? -1 : 0));
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.joined, 1);
  assert.equal(r.filled, 80);
  assert.ok(r.frames.every((f) => f.pts));
  assert.ok(r.frames.slice(60, 140).every((f) => f.relinked && Math.abs(hipX(f) - (100 + 12 * f.i)) < 1e-6));
  assert.equal(r.doubts.length, 0);
});

test('athlète vraiment caché au milieu du trou : seul le bout relié à la reprise est gardé', () => {
  // Caché de 60 à 109, visible de 110 à 139 mais pas repris par le suivi d'origine.
  const athlete = { x: (k) => 100 + 12 * k, y: 500, color: RED, seen: (k) => k < 60 || k >= 110 };
  const frames = scene(200, [athlete], (k) => (k >= 60 && k < 140 ? -1 : 0));
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.joined, 0);
  assert.equal(r.filled, 30);
  assert.ok(r.frames.slice(60, 110).every((f) => !f.pts));
  assert.ok(r.frames.slice(110, 140).every((f) => f.pts && f.relinked));
});

test('un coureur au maillot différent ou un passant qui marche ne comblent pas le trou', () => {
  const athlete = { x: (k) => 100 + 12 * k, y: 500, color: RED, seen: (k) => k < 60 || k >= 140 };
  // Un coureur en vert à la même place, et une personne en rouge qui marche près de la reprise.
  const green = { x: (k) => 100 + 12 * k, y: 505, color: GREEN, seen: (k) => k >= 60 && k < 140 };
  const walker = { x: (k) => 1750 + 1.5 * (k - 139), y: 510, color: RED, seen: (k) => k >= 60 && k < 140 };
  const frames = scene(200, [athlete, green, walker], (k) => (k >= 60 && k < 140 ? -1 : 0));
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.filled, 0, 'aucune image ne doit être attribuée à l’athlète');
});

test('coureur d’une autre couleur qui cache l’athlète, lecture du maillot qui glisse : pas suivi', () => {
  // L'athlète est caché de 60 à 139 par un coureur en vert qui court à la même place. Près de la reprise, les
  // deux se chevauchent : la couleur lue passe peu à peu du rouge au vert (cas vu sur une vraie course).
  const mix = (k) => {
    const w = Math.min(1, Math.max(0, (139 - k) / 20)); // 0 = rouge à la reprise, 1 = vert 20 images plus tôt
    return { r: RED.r + w * (GREEN.r - RED.r), g: RED.g + w * (GREEN.g - RED.g), v: 120 };
  };
  const frames = Array.from({ length: 200 }, (_, k) => {
    const hidden = k >= 60 && k < 140;
    const d = det(100 + 12 * k, 500, hidden ? mix(k) : RED);
    return { i: k, t: k / FPS, pts: hidden ? null : d.pts, cam: { S: 1, Ux: 0, Uy: 0 }, dets: [d], fixed: k === 0 };
  });
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.joined, 0, 'la chaîne ne doit pas traverser le trou sur le coureur en vert');
  assert.ok(r.filled <= 12, `${r.filled} images attribuées à l'athlète`);
  assert.ok(r.frames.slice(60, 125).every((f) => !f.pts));
});

test('reprise sur un sosie : signalée, car il était ailleurs quand l’athlète était encore suivi', () => {
  // Le sosie court 3 tailles derrière, même maillot. L'athlète est caché de 100 à 139 ;
  // le suivi d'origine repart sur le sosie à 140.
  const athlete = { x: (k) => 400 + 12 * k, y: 500, color: RED, seen: (k) => k < 100 };
  const twin = { x: (k) => 100 + 12 * k, y: 500, color: RED };
  const frames = scene(220, [athlete, twin], (k) => (k < 100 ? 0 : k < 140 ? -1 : 1));
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.doubts.length, 1);
  assert.equal(r.doubts[0].from, 140);
  assert.ok(r.frames.slice(140).every((f) => f.doubt));
  assert.ok(r.frames.slice(0, 100).every((f) => !f.doubt));
  // (Rien n'est supprimé : c'est à l'utilisateur de trancher sur les vignettes.)
  assert.ok(r.frames.slice(140).every((f) => f.pts));
});

test('reprise sur le bon coureur, sosie à côté : aucun signalement', () => {
  const athlete = { x: (k) => 400 + 12 * k, y: 500, color: RED, seen: (k) => k < 100 || k >= 140 };
  const twin = { x: (k) => 100 + 12 * k, y: 500, color: RED };
  const frames = scene(220, [athlete, twin], (k) => (k >= 100 && k < 140 ? -1 : 0));
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.doubts.length, 0);
  assert.equal(r.filled, 0);
});

test('croisement avec un sosie : les images tombées sur lui sont écartées, les autres gardées', () => {
  // Le sosie, plus rapide, double l'athlète un peu en dessous à l'image. De 108 à 131, le détecteur n'en voit
  // qu'un sur deux images : l'athlète aux images paires, le sosie aux images impaires ; le suivi d'origine
  // prend ce qu'on lui donne.
  const ax = (k) => 400 + 10 * k;
  const tx = (k) => 400 + 10 * 120 + 15 * (k - 120); // même abscisse à l'image 120
  const merged = (k) => k >= 108 && k < 132;
  const frames = Array.from({ length: 220 }, (_, k) => {
    const a = det(ax(k), 500, RED);
    const t = det(tx(k), 545, RED);
    const dets = merged(k) ? [k % 2 ? t : a] : [a, t];
    return { i: k, t: k / FPS, pts: merged(k) ? dets[0].pts : a.pts, cam: { S: 1, Ux: 0, Uy: 0 }, dets, fixed: k === 0 };
  });
  const r = relinkTrack(frames, { fps: FPS });
  const y = (f) => (f.pts[70] + f.pts[73]) / 2;
  for (let k = 108; k < 132; k++) {
    if (k % 2) assert.equal(r.frames[k].pts, null, `image ${k} (sosie) gardée`);
    else assert.ok(r.frames[k].pts && y(r.frames[k]) === 500, `image ${k} (athlète) écartée`);
  }
  assert.equal(r.removed, 12);
  assert.equal(r.doubts.length, 0);
  assert.ok(r.frames.slice(132).every((f) => f.pts && !f.doubt));
});

test('croisement avec un sosie, suivi reparti sur lui à la sortie : la suite est signalée', () => {
  const ax = (k) => 400 + 10 * k;
  const tx = (k) => 400 + 10 * 120 + 15 * (k - 120);
  const merged = (k) => k >= 108 && k < 132;
  const frames = Array.from({ length: 220 }, (_, k) => {
    const a = det(ax(k), 500, RED);
    const t = det(tx(k), 545, RED);
    const dets = merged(k) ? [t] : [a, t];
    // Après le croisement, le suivi d'origine reste sur le sosie.
    return { i: k, t: k / FPS, pts: k < 108 ? a.pts : t.pts, cam: { S: 1, Ux: 0, Uy: 0 }, dets, fixed: k === 0 };
  });
  const r = relinkTrack(frames, { fps: FPS });
  assert.equal(r.doubts.length, 1);
  assert.equal(r.doubts[0].from, 132);
  assert.ok(r.frames.slice(132).every((f) => f.doubt));
  assert.ok(r.frames.slice(108, 132).every((f) => !f.pts), 'les images du croisement, sur le sosie, sont écartées');
});

test('maillots : la teinte sépare les couleurs, la clarté sépare un haut blanc d\'un t-shirt noir', () => {
  // Lectures réelles (300 m de nuit) : haut blanc de l'athlète, joggeurs en noir.
  const white = { r: 0.344, g: 0.335, v: 205 };
  const whiteShade = { r: 0.35, g: 0.333, v: 95 }; // même haut, buste penché ou bras devant (jusqu'à ×2,2)
  const black = { r: 0.31, g: 0.33, v: 60 };
  const darkGrey = { r: 0.33, g: 0.34, v: 85 };
  assert.ok(hueGap(white, whiteShade) < 0.05, 'un même maillot plus sombre reste le même');
  assert.ok(hueGap(white, black) > 0.25, 'un t-shirt noir est un autre coureur');
  assert.ok(hueGap(white, { ...black, v: 25 }) > 0.5, 'très sombre : sûrement un autre');
  assert.ok(hueGap(black, darkGrey) < 0.05, 'deux t-shirts sombres restent semblables');
  // Crépuscule (t-shirts noirs lus de 13 à 115) : entre deux lectures sombres, la clarté ne départage pas.
  const dusk = { r: 0.374, g: 0.27, v: 30 };
  assert.ok(hueGap(dusk, { r: 0.411, g: 0.311, v: 115 }) < 0.06);
  // Couleurs franches : la clarté ne compte pas (ombre, soleil), seule la teinte.
  assert.equal(hueGap(RED, { ...RED, v: 40 }), 0);
  assert.ok(Math.abs(hueGap(RED, GREEN) - Math.hypot(0.25, 0.2)) < 1e-9);
  assert.equal(hueGap(null, white), 0);
});

// Tests de la prédiction pendant une perte (predictLost, js/pose.js) : où chercher l'athlète perdu, sur sa lancée
// ou là où il était à l'écran. Lancer : node --test tests/lost.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { predictLost } from '../js/pose.js';

const FPS = 30;

/**
 * Historique de suivi : l'athlète (taille 80 px à l'écran) à la position `ref(t)` dans le repère stabilisé, filmé par
 * une caméra dont le décalage vaut `U(t)` (p_ref = p_écran + U, sans zoom). Hanches qui tanguent à chaque foulée.
 */
function trailOf(ref, U, frames) {
  const trail = [];
  for (let i = 0; i < frames; i++) {
    const t = i / FPS;
    const sway = 3 * Math.sin(2 * Math.PI * 2.2 * t); // ±3 px, 2,2 foulées par seconde
    const r = ref(t);
    const u = U(t);
    trail.push({ i, ref: [r[0], r[1] + sway], raw: [r[0] - u[0], r[1] + sway - u[1]], size: 80, cam: { S: 1, U: u } });
  }
  return trail;
}

const err = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) / 80;

test('caméra fixe : l\'athlète perdu est attendu sur sa lancée', () => {
  const ref = (t) => [100 + 600 * t, 500]; // 7,5 tailles par seconde
  const U = () => [0, 0];
  const trail = trailOf(ref, U, 4 * FPS);
  for (const gap of [0.3, 1, 2]) {
    const i = trail.length - 1 + Math.round(gap * FPS);
    const { raw, w, err: announced } = predictLost(trail, i, { S: 1, U: U() }, FPS);
    const truth = ref(i / FPS);
    assert.ok(w > 0.9, `poids « sur sa lancée » ${w} après ${gap} s`);
    // L'erreur annoncée (mesurée sur l'historique) borne la zone de reprise : la vraie position doit y tomber.
    assert.ok(announced != null && err(raw, truth) <= 1.5 * announced + 0.8, `erreur ${err(raw, truth)}, annoncée ${announced}`);
    // (Là où il était à l'écran, il serait à 7,5 tailles par seconde de perte. Le tangage des hanches fausse un peu
    // la vitesse ajustée sur 0,4 s ; l'ajuster plus longtemps est pire sur les vraies vidéos, qui accélèrent.)
    assert.ok(err(raw, truth) < 0.5, `erreur ${err(raw, truth)} taille après ${gap} s`);
  }
});

test('caméra qui suit dans un virage : l\'athlète perdu est attendu là où il était à l\'écran', () => {
  // Virage de 40 m de rayon couru à 9 m/s, 1 m = 20 px ; la caméra le garde au milieu de l'image (à 2 px près).
  const R = 40 * 20;
  const om = 9 / 40;
  const ref = (t) => [R * Math.sin(om * t), R * (1 - Math.cos(om * t))];
  const U = (t) => {
    const r = ref(t);
    return [r[0] - 540 + 2 * Math.sin(5 * t), r[1] - 960];
  };
  const trail = trailOf(ref, U, 4 * FPS);
  const gap = 1.5;
  const i = trail.length - 1 + Math.round(gap * FPS);
  const cam = { S: 1, U: U(i / FPS) };
  // La caméra a continué de suivre, mais sa mesure a dérivé : de quoi tromper la trajectoire prolongée.
  cam.U = [cam.U[0] + 120, cam.U[1]];
  const { raw, w } = predictLost(trail, i, cam, FPS);
  assert.ok(w < 0.5, `poids « sur sa lancée » ${w}`);
  assert.ok(err(raw, [540, 960]) < 0.8, `erreur ${err(raw, [540, 960])} taille`);
});

test('historique trop court : sur sa lancée d\'abord, puis à l\'écran', () => {
  const ref = (t) => [100 + 600 * t, 500];
  const trail = trailOf(ref, () => [0, 0], 6);
  const short = predictLost(trail, trail.length + 2, { S: 1, U: [0, 0] }, FPS);
  const long = predictLost(trail, trail.length + 2 * FPS, { S: 1, U: [0, 0] }, FPS);
  assert.equal(short.w, 1);
  assert.equal(long.w, 0);
  assert.equal(long.err, null); // erreur pas mesurable : la zone de reprise ne se resserre pas
  assert.deepEqual(long.raw, trail[trail.length - 1].raw);
});

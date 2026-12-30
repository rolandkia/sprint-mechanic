// Calage de la caméra sur les lignes des couloirs, sur des images de synthèse (caméra connue) : ce qui doit être retrouvé.
// (Ce qui doit être refusé : lanes-refusals.test.js, à part pour que les deux tournent en même temps.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { LaneWatch, checkPicks, laneCameras, solveLanes } from '../js/lanes.js';
import { analyzeRun, stabilizeFrames } from '../js/analysis.js';
import { onGround, project } from '../js/camera.js';
import { drawLanes } from '../js/overlay.js';
import { simulateRun } from '../js/simulate.js';
import { filmRun, knownRun, laneLines, lanePiece } from './scene.js';

const film = (o) => filmRun({ LaneWatch, simulateRun, ...o });

/**
 * Erreur d'échelle : trajet de l'athlète le long de la piste, mesuré avec la caméra trouvée, contre le vrai. (Une erreur
 * sur le rang du couloir ne change rien aux distances.)
 */
function scaleError({ watch, poses, cameraAt }, sol) {
  const cams = laneCameras(watch, sol.keys, sol.best);
  const at = [];
  for (const { i, pts } of poses) {
    if (!pts || !cams.has(i)) continue;
    const real = onGround(cameraAt(i), pts[93], pts[94]);
    const p = real && project(cameraAt(i), real[0], -0.61);
    const found = p && onGround(cams.get(i), p[0], p[1]);
    if (found) at.push([real[0], found[0]]);
  }
  const [a, b] = [at[1], at[at.length - 2]];
  return (b[1] - a[1]) / (b[0] - a[0]) - 1;
}

const percent = (v) => `${(100 * v).toFixed(1)} %`;

test('couloirs : téléphone au zoom ×2, athlète vers la gauche ; puis réglage à la main', async () => {
  const run = film({ f: 3000, k1: 0.1, C: [40, -14, 5.5], steps: 8, startX: 33 });
  const { watch, poses } = run;
  const sol = await solveLanes(watch, { poses, height: 1.75 });
  assert.ok(sol.ok, `refusé : ${sol.reason}`);
  assert.ok(Math.abs(scaleError(run, sol)) < 0.02, `échelle : ${percent(scaleError(run, sol))}`);
  assert.ok(Math.abs(sol.best.h - 5.5) < 0.15, `hauteur ${sol.best.h.toFixed(2)} m`);
  assert.ok(sol.best.first <= -1 && sol.best.last >= 2, `lignes ${sol.best.first} à ${sol.best.last}`);

  // Quatre lignes touchées sur l'image du milieu, à quelques pixels près : la même caméra.
  const i = watch.frames[watch.frames.length >> 1];
  const { w, h, scale } = watch;
  const [gray, green] = [run.render(i, w / 2, h / 2), run.render(i, w, h)];
  const picks = [-1, 0, 1, 2].map((j) => {
    const [x, y] = project(run.cameraAt(i), 0.5 * j - 1, j * 1.22);
    const line = watch.lineAt(gray, green, x + 5, y - 6, 40 / scale);
    assert.ok(line, `ligne ${j} non trouvée sous le doigt`);
    return { i, ...line };
  });
  assert.equal(checkPicks(picks), null);
  const hand = await solveLanes(watch, { poses, height: 1.75, picks });
  assert.ok(hand.ok, `refusé : ${hand.reason}`);
  assert.ok(Math.abs(hand.best.h - sol.best.h) < 0.05, `hauteur ${hand.best.h.toFixed(2)} m`);
  // Une ligne sur deux : tout serait deux fois trop petit. La taille de l'athlète trahit l'erreur.
  const skipped = [-1, 1, 3, 5].map((j) => lanePiece(run, i, j, -2, 2));
  assert.equal((await solveLanes(watch, { poses, height: 1.75, picks: skipped })).reason, 'corps');
});

test('couloirs : trois secondes d’attente, accroupi, avant une course courte', async () => {
  const run = film({ f: 2600, C: [40, -14, 5.5], steps: 7, startX: 34, wait: 90 });
  const sol = await solveLanes(run.watch, { poses: run.poses, height: 1.75 });
  assert.ok(sol.ok, `refusé : ${sol.reason}`);
  assert.ok(Math.abs(scaleError(run, sol)) < 0.02, `échelle : ${percent(scaleError(run, sol))}`);
});

test('couloirs : grand angle, athlète vers la droite, lignes derrière lui aussi', async () => {
  const run = film({ f: 1500, C: [40, -9, 4], flip: true, steps: 9, startX: 32, lines: laneLines(2, 5) });
  const sol = await solveLanes(run.watch, { poses: run.poses, height: 1.75 });
  assert.ok(sol.ok, `refusé : ${sol.reason}`);
  assert.ok(Math.abs(scaleError(run, sol)) < 0.02, `échelle : ${percent(scaleError(run, sol))}`);
});

test('couloirs : une distance écrite seulement là où son repère se voit', () => {
  // Vue en biais : derrière l'athlète, les repères se resserrent.
  const { frames, lanes } = knownRun({ simulateRun, C: [64, -14, 5.5], fps: 30, nSteps: 14, startX: 30 });
  const { summary } = analyzeRun(stabilizeFrames(frames), { athleteHeight: 1.75, width: 1920, lanes });
  let written = 0;
  for (const [i, cam] of lanes) {
    const at = [];
    const tools = {
      canvas: { width: 1920, height: 1080 },
      getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }),
      measureText: (text) => ({ width: 7 * text.length }),
      fillText: (text, x) => at.push(x),
    };
    const ctx = new Proxy(tools, { get: (o, k) => o[k] ?? (() => {}), set: () => true });
    drawLanes(ctx, 1, { cam, lane: 1.22, first: -2, last: 4, run: summary.lanes, length: summary.distance });
    written += at.length;
    at.sort((a, b) => a - b).forEach((x, j) => assert.ok(!j || x - at[j - 1] > 40, `image ${i} : distances empilées en ${at.map(Math.round)}`));
  }
  assert.ok(written > lanes.size, `${written} distances écrites sur ${lanes.size} images`);
});

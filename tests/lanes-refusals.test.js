// Calage de la caméra sur les lignes des couloirs : ce qui doit être refusé, plutôt que de donner des distances fausses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LaneWatch, checkPicks, solveLanes } from '../js/lanes.js';
import { simulateRun } from '../js/simulate.js';
import { filmRun, lanePiece } from './scene.js';

const film = (o) => filmRun({ LaneWatch, simulateRun, ...o });
const solve = ({ watch, poses }) => solveLanes(watch, { poses, height: 1.75 });

test('couloirs refusés : caméra fixe, zoom, caméra déplacée, piste sans lignes', async () => {
  assert.equal((await solve(film({ steps: 5, still: true }))).reason, 'fixe');

  const zoom = film({ steps: 7, startX: 34, zoom: 0.3 });
  const { reason, at } = await solve(zoom);
  assert.equal(reason, 'zoom');
  const n = zoom.watch.frames.length;
  assert.ok(at > 0.3 * n && at < 0.7 * n, `zoom situé à l'image ${at} sur ${n}`); // il grandit d'un bout à l'autre
  // Un zoom de 10 % suffit : le calcul s'en accommode avec une caméra fausse de 5 % sur la distance.
  assert.equal((await solve(film({ f: 2600, C: [40, -14, 5.5], steps: 9, startX: 32, zoom: 0.1 }))).reason, 'zoom');

  // La caméra trouvée explique presque toute la course, mais pas le début : distances fausses à cet endroit.
  const moved = await solve(film({ f: 2600, C: [40, -14, 5.5], steps: 9, startX: 32, rise: 0.6 }));
  assert.equal(moved.reason, 'perdue');
  assert.ok(moved.at < 15, `déplacement situé à l'image ${moved.at}, et non au début`);

  const bare = await solve(film({ f: 3000, C: [40, -14, 5.5], steps: 7, startX: 34, lines: [] }));
  assert.ok(!bare.ok && ['lignes', 'doute'].includes(bare.reason), `sans lignes : ${bare.reason}`);
});

test('couloirs : contrôle des lignes touchées', () => {
  const run = film({ steps: 4 });
  const lane = (j) => lanePiece(run, 0, j, -3, 2 + 0.3 * j);
  const start = lanePiece(run, 0, [0, 2], 0.5, 0.5); // ligne de départ, en travers
  assert.equal(checkPicks([0, 1, 2, 3].map(lane)), null);
  assert.equal(checkPicks([3, 1, 2, 0].map(lane)), null); // l'ordre ne compte pas
  assert.equal(checkPicks([1, 2, 3].map(lane)), null);
  assert.deepEqual(checkPicks([lane(0), start, lane(1), lane(2)]), { odd: 1 });
  assert.deepEqual(checkPicks([0, 1, 3, 4].map(lane)), { gap: true });
  assert.deepEqual(checkPicks([0, 1, 2, 4].map(lane)), { gap: true });
});

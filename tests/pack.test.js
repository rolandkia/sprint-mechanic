// Tests du suivi en peloton (js/pack.js), sur des coureurs simulés. Lancer : node --test tests/pack.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { Pack, Retrace, assign, boxToRef, ghostAt, hiddenBy, iou, personAt, pointed, poseIn, unit } from '../js/pack.js';

const FPS = 50;
const VIEW = { fps: FPS, width: 1280, height: 720 };
const STILL = { S: 1, Ux: 0, Uy: 0 };

/** Bruit reproductible, entre −1 et 1. */
function noise(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (2 * s) / 2147483647 - 1;
  };
}

/** Signature d'un coureur : `like` = ressemblance attendue avec la tenue de référence (1 : la même). */
const DIM = 32;
function outfit(like, axis) {
  const v = new Float32Array(DIM);
  v[0] = like;
  v[axis] = Math.sqrt(1 - like * like);
  return v;
}

/**
 * Peloton filmé pendant n images. Chaque coureur : { x(k), y(k), h, look, seen(k) } ; x, y : milieu du cadre, h : taille.
 * cam(k) : caméra de l'image k. Rend, par image, les personnes vues ; who(p) dit de qui il s'agit.
 */
function film(runners, n, { cam = () => STILL, seed = 7 } = {}) {
  const r = noise(seed);
  const names = new Map();
  const images = Array.from({ length: n }, (_, k) => {
    const c = cam(k);
    const people = [];
    runners.forEach((q, j) => {
      if (q.seen && !q.seen(k)) return;
      const w = 0.42 * q.h * (1 + 0.15 * r());
      const h = q.h * (1 + 0.03 * r());
      const x = q.x(k) + 0.03 * q.h * r();
      const top = q.y(k) - q.h / 2 + 0.015 * q.h * r();
      const raw = [x - w / 2, top, x + w / 2, top + h];
      const e = unit(q.look.map((v) => v + 0.05 * r()));
      const p = { raw, box: boxToRef(c, raw), score: 0.8 + 0.1 * r(), e };
      names.set(p, j);
      people.push(p);
    });
    return people;
  });
  return { images, who: (p) => (p ? names.get(p) : null) };
}

function follow({ images, who }, me, { from = 0, to = images.length, cam = () => STILL, step = () => ({}) } = {}) {
  const first = images[from].find((p) => who(p) === me);
  const pack = new Pack(VIEW, from, first, images[from]);
  const live = [me];
  for (let k = from + 1; k < to; k++) live.push(who(pack.step(k, cam(k), images[k], step(k))));
  return { pack, live, path: Array.from({ length: to - from }, (_, k) => who(pack.path.get(from + k))) };
}

test('attribution : coût total minimal, et rien plutôt qu’un cadre interdit', () => {
  // (Prendre le meilleur pour la première ligne laisserait la seconde sans rien.)
  assert.deepEqual(assign([[-10, -9], [-9.5, Infinity]]), [1, 0]);
  assert.deepEqual(assign([[Infinity, Infinity], [-3, -5]]), [-1, 1]);
  assert.deepEqual(assign([[2, 4]]), [-1], 'un coût positif ne rapporte rien');
  assert.deepEqual(assign([]), []);
});

test('recouvrement de deux cadres', () => {
  assert.equal(iou([0, 0, 10, 10], [20, 0, 30, 10]), 0);
  assert.equal(iou([0, 0, 10, 10], [0, 0, 10, 10]), 1);
  assert.ok(Math.abs(iou([0, 0, 10, 10], [5, 0, 15, 10]) - 1 / 3) < 1e-9);
});

test('peloton : chacun garde sa piste quand un voisin plus rapide, à la même tenue, passe à côté', () => {
  const look = outfit(1, 1);
  const scene = film(
    [
      { x: (k) => 200 + 4 * k, y: () => 360, h: 160, look },
      { x: (k) => 100 + 5 * k, y: () => 392, h: 170, look }, // le rattrape et le dépasse, un couloir plus près
      { x: (k) => 330 + 4 * k, y: () => 330, h: 150, look: outfit(0.6, 2) },
    ],
    180
  );
  const { live } = follow(scene, 0);
  assert.ok(live.filter((j) => j === 0).length > 170, `suivi sur ${live.filter((j) => j === 0).length} images`);
  assert.equal(live.filter((j) => j != null && j !== 0).length, 0);
});

test('athlète caché : sa place n’est pas donnée à un voisin déjà vu à côté de lui, et il est repris à sa sortie', () => {
  const scene = film(
    [
      { x: (k) => 200 + 4 * k, y: () => 350, h: 160, look: outfit(1, 1), seen: (k) => k < 60 || k > 95 },
      { x: (k) => 310 + 4 * k, y: () => 352, h: 160, look: outfit(0.97, 2) }, // juste devant lui, même tenue ou presque
      { x: (k) => 60 + 6 * k, y: () => 372, h: 175, look: outfit(0.7, 3) }, // passe devant lui pendant ce temps
    ],
    170
  );
  const { live } = follow(scene, 0);
  assert.deepEqual([...new Set(live.slice(60, 95))], [null], 'compté comme non vu');
  assert.deepEqual([...new Set(live.slice(105))], [0], 'repris');
});

test('échange : confondu avec un voisin pendant un croisement, il est retrouvé à sa tenue et les images sont corrigées', () => {
  // Quelqu'un qui était caché derrière l'athlète le cache à son tour, exactement sur sa lancée. L'athlète a ralenti, et
  // réapparaît derrière lui.
  const cross = 70;
  const out = cross + 14;
  const scene = film(
    [
      { x: (k) => 200 + 4 * Math.min(k, cross) + 2 * Math.max(0, k - cross), y: () => 350, h: 160, look: outfit(1, 1), seen: (k) => k < cross || k >= out },
      { x: (k) => 200 + 4 * k, y: () => 352, h: 160, look: outfit(0.75, 2), seen: (k) => k >= cross },
      { x: (k) => 320 + 4 * k, y: () => 345, h: 158, look: outfit(0.75, 3) }, // un voisin, vu tout du long
    ],
    200
  );
  const { live, path, pack } = follow(scene, 0);
  const wrong = live.filter((j) => j === 1).length;
  assert.ok(wrong > 20, `le suivi se trompe d'abord (${wrong} images)`);
  assert.deepEqual([...new Set(path.slice(out))], [0], 'corrigé après coup');
  assert.ok(!path.includes(1));
  assert.deepEqual(pack.events.map((e) => e.what), ['échange']);
});

const person = (cx, w, top, h, score) => {
  const raw = [cx - w / 2, top, cx + w / 2, top + h];
  return { raw, box: raw, score };
};

test('cadre douteux qui réunit deux personnes : servi après les autres, l’athlète garde son vrai cadre', () => {
  // Géométrie du 300 m du banc, à 5,6 s : l'athlète, en pleine foulée, passe devant quelqu'un d'arrêté.
  const runner = (k) => person(490 + 15 * k, 120, 104, 140, 0.55);
  const still = () => person(590, 48, 92, 138, 0.5);
  const pack = new Pack(VIEW, 0, runner(0), []);
  for (let k = 1; k < 10; k++) pack.step(k, STILL, [runner(k), still()]);
  // À cette image, le détecteur ne sépare plus celui de derrière : il donne le cadre de l'athlète, foulée fermée, et un
  // cadre peu sûr autour des deux, placé juste là où l'athlète était attendu.
  const mine = person(617, 82, 96, 142, 0.51);
  const both = person(640, 124, 88, 146, 0.27);
  assert.equal(pack.step(10, STILL, [mine, both]), mine);
});

test('cadre douteux, mais seul à montrer l’athlète à moitié caché : il continue sa piste', () => {
  // Un coureur plus proche de la caméra passe devant l'athlète : le détecteur ne voit plus bien que lui.
  const front = (k) => person(420 - 8 * k, 90, 100, 160, 0.7);
  const mine = (k) => person(300 + 4 * k, 60, 110, 130, k < 9 ? 0.6 : 0.35);
  const pack = new Pack(VIEW, 0, mine(0), [front(0)]);
  for (let k = 1; k <= 14; k++) {
    const me = mine(k);
    assert.equal(pack.step(k, STILL, [front(k), me]), me, `image ${k}`);
  }
});

test('sans signature (non lue), le suivi marche encore sur les positions', () => {
  const scene = film(
    [
      { x: (k) => 200 + 4 * k, y: () => 360, h: 160, look: outfit(1, 1) },
      { x: (k) => 320 + 4 * k, y: () => 350, h: 160, look: outfit(1, 1) },
    ],
    100
  );
  for (const people of scene.images) for (const p of people) delete p.e;
  assert.deepEqual([...new Set(follow(scene, 0).live)], [0]);
});

test('caméra : les positions sont comparées dans le décor, et un à-coup commun à tous ne perd personne', () => {
  // Panoramique de 9 px par image ; à l'image 80, la caméra mesurée se trompe de 40 px d'un coup.
  const cam = (k) => ({ S: 1, Ux: 9 * k + (k >= 80 ? 40 : 0), Uy: 0 });
  const runner = (x0, y, h, like, axis) => ({ x: (k) => x0 - 2 * k, y: () => y, h, look: outfit(like, axis) });
  const scene = film([runner(700, 360, 120, 1, 1), runner(760, 350, 118, 0.8, 2), runner(630, 372, 124, 0.8, 3), runner(840, 345, 115, 0.8, 4)], 160, { cam });
  const { live } = follow(scene, 0, { cam });
  assert.deepEqual([...new Set(live)], [0]);
});

test('obstacle peint : perdu contre lui, l’athlète n’est repris qu’à l’endroit permis', () => {
  const runners = [
    { x: (k) => 200 + 4 * k, y: () => 350, h: 160, look: outfit(1, 1), seen: (k) => k < 50 || k > 110 },
    // Un autre, à la tenue proche, apparaît en plein milieu du mur juste après la perte.
    { x: (k) => 430 + 2 * (k - 55), y: () => 352, h: 160, look: outfit(0.97, 2), seen: (k) => k > 54 },
  ];
  const scene = film(runners, 160);
  const free = follow(scene, 0);
  assert.ok(free.live.slice(60, 105).includes(1), 'sans obstacle, il est confondu avec le nouveau venu');
  const allow = (box) => box[0] > 600; // sortie du mur
  const { live } = follow(scene, 0, { step: (k) => (k > 50 && k < 112 ? { allow } : {}) });
  assert.deepEqual([...new Set(live.slice(55, 110))], [null]);
  assert.deepEqual([...new Set(live.slice(125))], [0]);
});

test('sorti de l’image : attendu par le même bord, et au milieu si celui qui filme l’a rattrapé', () => {
  // Il sort par la gauche, et revient 1 s plus tard en x = back.
  const runner = (back) => ({ x: (k) => (k < 60 ? 320 - 8 * k : back + k - 90), y: () => 360, h: 120, look: outfit(1, 1), seen: (k) => k < 36 || k > 90 });
  for (const back of [60, 640]) {
    const { live } = follow(film([runner(back)], 130), 0);
    assert.ok(live.slice(50, 90).every((v) => v == null));
    assert.ok(live.slice(100).every((v) => v === 0), `revenu en x = ${back}`);
  }
  // La fenêtre de recherche regarde aux deux endroits.
  const { pack } = follow(film([runner(60)], 50), 0);
  const looked = new Set();
  for (let k = 50; k < 90; k++) {
    looked.add(pack.expect(STILL)[0]);
    pack.step(k, STILL, []);
  }
  assert.deepEqual([...looked].sort((a, b) => a - b), [0, VIEW.width / 2]);
});

/**
 * Correction comme dans js/peloton.js : l'athlète (coureur 0) est touché à l'image n. was : qui était suivi à chaque image
 * (numéro du coureur, ou null) ; first, last : images où s'arrêter ; all : tous les coureurs, si le nouveau suivi ne les voit pas
 * tous. Rend le coureur suivi ensuite, et les images parcourues et remplacées de chaque côté.
 */
function fix({ images, who, all = images }, was, n, { first = 1, last = images.length - 1, marks = [0] } = {}) {
  const of = (k, j) => all[k].find((p) => who(p) === j) || null;
  const path = was.map((j, k) => (j == null ? null : of(k, j)));
  const me = of(n, 0);
  const looks = pointed([...marks.map((k) => of(k, 0)), me]);
  const out = [...was];
  out[n] = 0;
  const ends = [-1, 1].map((dir) => {
    const trace = new Retrace(VIEW, n, me, images[n], path, dir, looks);
    for (let k = n + dir; k >= first && k <= last; k += dir) if (trace.step(k, STILL, images[k])) break;
    const to = trace.until();
    for (let k = n + dir; (to - k) * dir >= 0; k += dir) out[k] = who(trace.at(k));
    return { end: trace.end, to };
  });
  return { out, before: ends[0], after: ends[1] };
}
// Deux coureurs qui se croisent à l'image `cross` ; le coureur 1 ressemble à l'athlète à `like`.
const crossing = (cross, n, { like = 0.8, hidden = () => false } = {}) =>
  film(
    [
      { x: (k) => 150 + 4 * k, y: () => 350, h: 160, look: outfit(1, 1), seen: (k) => !hidden(k) },
      { x: (k) => 150 + 4 * cross + 5.5 * (k - cross), y: () => 368, h: 166, look: outfit(like, 2) },
    ],
    n
  );
const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));

test('correction : le passage où un autre était suivi est repris des deux côtés, pas plus', () => {
  // L'ancien suivi : l'athlète, son voisin entre les images 90 (croisement) et 200, puis de nouveau l'athlète.
  const scene = crossing(90, 330);
  const was = range(330, (k) => (k >= 90 && k < 200 ? 1 : 0));
  const { out, before, after } = fix(scene, was, 150);
  assert.ok(Math.abs(before.to - 90) <= 6, `corrigé depuis l'image ${before.to}`);
  assert.deepEqual(out.slice(96), range(330 - 96, () => 0));
  assert.deepEqual(out.slice(0, 84), was.slice(0, 84));
  // Les deux suivis se sont rejoints : inutile d'aller jusqu'au bout.
  assert.ok(after.end >= 200 + 2 * FPS - 2 && after.end <= 200 + 2 * FPS + 2, `arrêté à l'image ${after.end}`);
  // Un suivi déjà juste n'est pas modifié.
  const good = range(330, () => 0);
  assert.deepEqual(fix(scene, good, 150).out, good);
});

test('correction : le nouveau suivi se trompe plus loin, la suite de l’ancien est gardée', () => {
  // Au croisement (image 150), l'athlète est caché une seconde : le nouveau suivi repart avec son voisin, très ressemblant.
  // L'ancien, lui, avait retrouvé l'athlète.
  const hidden = (k) => k >= 146 && k < 196;
  const scene = crossing(150, 420, { like: 0.9, hidden });
  const was = range(420, (k) => (k < 60 ? 1 : hidden(k) ? null : 0));
  const alone = new Retrace(VIEW, 40, scene.images[40].find((p) => scene.who(p) === 0), scene.images[40], range(420, () => null), 1, pointed([]));
  for (let k = 41; k < 420; k++) alone.step(k, STILL, scene.images[k]);
  assert.equal(scene.who(alone.at(300)), 1, 'sans cela, ce test ne prouve rien');
  const { out, after } = fix(scene, was, 40);
  assert.deepEqual(out.slice(1, 140), range(139, () => 0));
  assert.deepEqual(out.slice(200), range(220, () => 0));
  // Il ne rattrapera plus l'ancien : inutile de le suivre jusqu'au bout.
  assert.ok(after.end < 280, `arrêté à l'image ${after.end}`);
});

test('correction : le nouveau suivi a perdu l’athlète, l’ancien n’est pas effacé', () => {
  // Touché à l'image 210 ; avant l'image 150, le nouveau suivi ne voit plus personne. L'ancien était alors sur l'athlète.
  const scene = crossing(150, 220);
  const was = range(220, (k) => (k < 150 ? 0 : 1));
  const { out, before } = fix({ ...scene, images: scene.images.map((seen, k) => (k < 150 ? [] : seen)), all: scene.images }, was, 210);
  assert.deepEqual(out.slice(0, 150), was.slice(0, 150));
  assert.ok(before.end > 1, 'inutile de le chercher jusqu’au bout');
  assert.deepEqual(out.slice(156), range(64, () => 0));
});

test('correction : un trou n’est pas comblé par quelqu’un qui ne lui ressemble pas', () => {
  // L'athlète sort de la vue à l'image 100, exactement là où passe un inconnu : le nouveau suivi continue sur lui.
  const path = { x: (k) => 150 + 4 * k, y: () => 350, h: 160 };
  const scene = film([{ ...path, look: outfit(1, 1), seen: (k) => k < 100 }, { ...path, look: outfit(0.3, 2), seen: (k) => k >= 100 }], 200);
  const was = range(200, (k) => (k < 60 ? 0 : null));
  const trace = new Retrace(VIEW, 40, scene.images[40][0], scene.images[40], range(200, () => null), 1, pointed([]));
  for (let k = 41; k < 200; k++) trace.step(k, STILL, scene.images[k]);
  assert.equal(scene.who(trace.at(150)), 1, 'sans cela, ce test ne prouve rien');
  assert.deepEqual(fix(scene, was, 40).out, range(200, (k) => (k < 100 ? 0 : null)));
});

test('correction : à ressemblance égale, l’ancien suivi reste', () => {
  // Deux maillots identiques, côte à côte et mêlés d'un bout à l'autre : rien ne dit lequel est l'athlète. L'ancien suivi,
  // perdu jusque-là, est sur l'autre coureur depuis l'image 100.
  const pair = [0, 26].map((dx, j) => ({ x: (k) => 150 + 3 * k + dx, y: () => 350, h: 160, look: outfit(1, 1 + j) }));
  const was = range(300, (k) => (k < 100 ? null : 1));
  for (let seed = 1; seed <= 12; seed++) {
    const { out } = fix(film(pair, 300, { seed }), was, 40);
    assert.ok(out.slice(1, 90).every((v) => v != null), 'images perdues retrouvées');
    assert.deepEqual(out.slice(115), was.slice(115), `tirage ${seed}`);
  }
});

test('correction : images où l’athlète était compté comme perdu, retrouvées ; désignations voisines respectées', () => {
  const scene = film(
    [
      { x: (k) => 150 + 4 * k, y: () => 350, h: 160, look: outfit(1, 1) },
      { x: (k) => 300 + 4 * k, y: () => 340, h: 160, look: outfit(0.7, 2) },
    ],
    160
  );
  const was = range(160, (k) => (k < 40 ? 0 : null));
  assert.deepEqual(fix(scene, was, 100).out, range(160, () => 0));
  const { out, before, after } = fix(scene, was, 100, { first: 70, last: 130 });
  assert.equal(before.to, 70);
  assert.equal(after.to, 130);
  assert.deepEqual([out[69], out[131]], [null, null]);
});

test('personne désignée : son cadre, sinon celui qui contient le point touché, à la bonne taille', () => {
  const p = (raw, score = 0.8) => ({ raw, score });
  const small = p([100, 100, 150, 220]);
  const tall = p([80, 40, 190, 330]);
  assert.equal(personAt([tall, small], { x: 128, y: 160, size: 125 }), small);
  assert.equal(personAt([tall, small], { x: 128, y: 160, size: 280 }), tall);
  assert.equal(personAt([tall, small], { x: 128, y: 160 }), small, 'taille inconnue : le mieux centré');
  assert.equal(personAt([tall, small], { x: 400, y: 160, size: 125 }), null);
  // Désigné par son cadre : le point n'est qu'à peu près au milieu.
  assert.equal(personAt([tall, small], { x: 135, y: 180, size: 290, box: [82, 42, 188, 328] }), tall);
  // Deux coureurs côte à côte réunis en un seul par la recherche : c'est le point touché qui tranche.
  const left = p([175, 160, 230, 249]);
  const right = p([216, 170, 271, 264]);
  const both = { x: 221, y: 204, size: 92, box: [173, 163, 261, 254] };
  assert.equal(personAt([left, right], { ...both, tap: [240, 212] }), right);
  assert.equal(personAt([left, right], { ...both, tap: [200, 205] }), left);
  // 60 m du banc, à 3 s : le doigt est au milieu du corps de l'athlète, aux pieds d'un autre. La taille suivie jusque-là,
  // celle d'un mauvais coureur, ne doit pas l'emporter.
  const behind = p([264, 121, 305, 210], 0.46);
  const me = p([268, 166, 308, 230], 0.42);
  assert.equal(personAt([behind, me], { x: 299, y: 203, size: 110 }), me);
});

test('personne non détectée : un cadre tracé autour du point touché', () => {
  const g = ghostAt({ S: 2, Ux: 10, Uy: 0 }, [100, 100], 80);
  assert.deepEqual(g.raw, [80, 60, 120, 140]);
  assert.deepEqual(g.box, [170, 120, 250, 280]);
});

test('caché : quelqu’un passe devant (pieds plus bas), et non derrière', () => {
  const me = { raw: [100, 100, 150, 220], score: 0.8 };
  const over = (dy) => ({ raw: [95, 95 + dy, 165, 235 + dy], score: 0.8 });
  assert.ok(hiddenBy(me.raw, [me, over(10)]));
  assert.ok(!hiddenBy(me.raw, [me, over(-25)]));
  assert.ok(!hiddenBy(me.raw, [me]));
});

test('squelette lu : gardé s’il remplit le cadre de l’athlète, écarté s’il remplit mieux celui d’un voisin', () => {
  const raw = [100, 100, 150, 220];
  const pose = (box) => ({ box, center: [(box[0] + box[2]) / 2, box[1] + 0.52 * (box[3] - box[1])] });
  const mine = pose([104, 104, 148, 216]);
  const next = pose([128, 104, 176, 216]);
  assert.equal(poseIn([next, mine], raw), mine);
  assert.equal(poseIn([next], raw, [[126, 102, 178, 220]]), null);
  assert.equal(poseIn([], raw), null);
});

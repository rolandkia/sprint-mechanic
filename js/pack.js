// Suivi en peloton : une piste par coureur vu, et l'athlète est l'une d'elles.
//
// Le suivi simple (js/pose.js) choisit l'athlète à chaque image parmi les squelettes vus près de l'endroit où on
// l'attend. Dans un peloton, c'est ce choix qui échoue : caché un instant, l'athlète est remplacé par un voisin au
// maillot semblable. Ici, un détecteur donne le cadre de chaque personne, et chacune garde sa piste :
//  - quelqu'un vu en même temps que l'athlète, à côté de lui, n'est pas lui. Quand il disparaît, sa place ne peut
//    donc plus être prise par un voisin déjà suivi ;
//  - une signature d'apparence dit qui lui ressemble. Elle sert à le reprendre après une perte et, quand il a été
//    confondu avec un voisin, à s'en rendre compte un peu plus tard et à corriger les images passées.
//
// Module pur, testé dans tests/pack.test.js. Une personne vue : { box, raw, score, e }, avec son cadre [x0, y0, x1, y1]
// dans le repère stabilisé (décor fixe) et en pixels vidéo, le score du détecteur, et sa signature (vecteur de
// longueur 1 ; absente quand elle n'a pas été lue). cam = { S, Ux, Uy } : passage des pixels au repère stabilisé.
// Les distances sont en « tailles » : la hauteur du coureur.

const SCORE_KEEP = 0.25; // score à partir duquel un cadre prolonge une piste…
const SCORE_NEW = 0.4; // … et en crée une
// Quand des coureurs se croisent, le détecteur donne aussi des cadres douteux qui en réunissent deux, ou n'en montrent
// qu'un morceau. Un cadre au score inférieur à DOUBT, couvert à plus de DOUBLE par un cadre plus sûr, passe après les
// autres : il ne sert qu'à une piste restée sans cadre. Servi avec eux, il serait pris par une piste qui laisserait le
// bon à un voisin (189 suivis ratés sur 3 475 départs rejoués avec des cadres bruités, au lieu de 163). Il ne faut pas
// l'ignorer pour autant : dans un peloton très serré, c'est souvent tout ce qu'on voit d'un coureur à moitié caché
// (sur une vidéo gardée à l'écart des réglages, 38 % de suivis ratés au lieu de 35).
const DOUBT = 0.45;
const DOUBLE = 0.8;
// Écart d'un cadre à sa position prévue, d'une image à l'autre, mesuré sur les vidéos du banc (en tailles, et en
// logarithme pour la hauteur et la largeur) : la tête est stable, les bras et les jambes non. Un cadre plus court est
// courant (jambes cachées), un cadre plus haut l'est moins.
const SPREAD = { x: 0.11, top: 0.045, taller: 0.18, shorter: 0.4, width: 0.45 };
const SPREAD_GROW = 0.12; // part ajoutée à chaque image perdue
const GATE = 4.2; // écart maximal accepté, en nombre de ces écarts types
const GATE_DRIFT = 3; // tolérance de plus pour mesurer la dérive commune (voir drift)
const MATCH = 12; // ce que rapporte une attribution : mieux vaut un cadre imparfait que pas de cadre
// Corrections de la position et de la vitesse à chaque cadre (part de l'écart au prévu), réduites quand cet écart
// dépasse SOFT : un cadre douteux ne doit pas emmener la piste.
const GAIN = { x: 0.35, top: 0.45, speed: 0.07 };
const SOFT = 2;
const KEEP = 0.8; // s : durée d'une piste qui n'est plus vue
const NOT_ME = 0.25; // s vues à côté de l'athlète pour être sûrement quelqu'un d'autre
const MET = 2; // s : après une correction, deux suivis restés ensemble depuis ce temps ne se quitteront plus
const CAUTION = 0.02; // ressemblance de plus qu'il faut au nouveau suivi pour changer une image : à égalité, rien ne bouge
const STRANGER = 0.2; // ressemblance en dessous de l'habituelle à laquelle il ne comble pas un trou : ce n'est pas l'athlète
const HOPELESS = 0.1; // ressemblance perdue sur l'ancien, cumulée (× s), après laquelle il ne le rattrapera plus
const TOUCH = 0.3; // recouvrement au-delà duquel deux cadres sont mêlés : on ne sait plus qui est qui
// Reprise après une perte : zone où l'athlète peut réapparaître (tailles, tailles par seconde, maximum).
const REACH = [0.7, 1.6, 3.5];
const HOLD = 8; // images perdues au-delà desquelles il est attendu là où il était à l'écran, et non plus sur sa lancée
const LIKE_FLOOR = 0.12; // ressemblance tolérée en dessous de l'habituelle pour reprendre quelqu'un
// Signature : poids dans l'attribution des cadres (nul à LIKE_SAME de ressemblance, plein LIKE_STEP plus bas par cran).
const LIKE_SAME = 0.85;
const LIKE_STEP = 0.06;
const LIKE_MAX = 3;
const LIKE_WEIGHT = 0.5;
const ALONE = 0.12; // recouvrement en dessous duquel un coureur est seul dans son cadre : sa signature est la sienne
const LOOK_EVERY = 0.5; // s : la mémoire garde une moyenne par demi-seconde (l'angle de vue change)
const LOOK_SLOTS = 8;
const LEARN = 1; // s : au début, tout est appris (l'athlète vient d'être désigné)
const STANDS_OUT = 0.06; // écart au plus ressemblant des autres qui suffit pour apprendre
// Échange : un voisin ressemble plus à l'athlète que la personne suivie (écart), pendant assez longtemps (s).
const SWAP_GAP = 0.04;
const SWAP_FOR = 0.3;

const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
const overlap = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
};
/** Recouvrement de deux cadres : 0 (séparés) à 1 (confondus). */
export function iou(a, b) {
  const i = overlap(a, b);
  return i ? i / (area(a) + area(b) - i) : 0;
}
/** Part du plus petit des deux cadres couverte par l'autre. */
export const cover = (a, b) => overlap(a, b) / Math.min(area(a), area(b));

export const toRef = (cam, [x, y]) => [cam.S * x + cam.Ux, cam.S * y + cam.Uy];
export const toRaw = (cam, [x, y]) => [(x - cam.Ux) / cam.S, (y - cam.Uy) / cam.S];
/** Cadre en pixels vidéo ramené dans le repère stabilisé. */
export const boxToRef = (cam, b) => [...toRef(cam, [b[0], b[1]]), ...toRef(cam, [b[2], b[3]])];
const middle = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
/** Vecteur ramené à la longueur 1. */
export function unit(a) {
  const n = Math.sqrt(dot(a, a)) || 1;
  return Float32Array.from(a, (v) => v / n);
}
const median = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
};

/**
 * Attribution de coût total minimal (méthode hongroise) : cost[i][j], Infinity = interdit. Une ligne peut rester sans
 * colonne, pour un coût nul : seuls les coûts négatifs sont donc attribués.
 * @returns pour chaque ligne, sa colonne, ou -1
 */
export function assign(cost) {
  const n = cost.length;
  if (!n) return [];
  const real = cost[0].length;
  const BIG = 1e6;
  const m = real + n; // une colonne fictive par ligne : « rien »
  const a = cost.map((row, i) => [
    ...row.map((v) => (Number.isFinite(v) ? v : BIG)),
    ...Array.from({ length: n }, (_, k) => (k === i ? 0 : BIG)),
  ]);
  const u = new Array(n + 1).fill(0);
  const v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0);
  const way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const min = new Array(m + 1).fill(Infinity);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let d = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const c = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (c < min[j]) {
          min[j] = c;
          way[j] = j0;
        }
        if (min[j] < d) {
          d = min[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += d;
          v[j] -= d;
        } else min[j] -= d;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const out = new Array(n).fill(-1);
  for (let j = 1; j <= real; j++) if (p[j] && a[p[j] - 1][j - 1] < BIG / 2) out[p[j] - 1] = j - 1;
  return out;
}

/** Mémoire d'apparence d'un coureur : la moyenne de ses signatures, par tranche de temps. */
export class Looks {
  constructor() {
    this.slots = [];
  }
  add(e, t) {
    let s = this.slots[this.slots.length - 1];
    if (!s || t - s.t0 >= LOOK_EVERY) {
      s = { t0: t, sum: new Float32Array(e.length), n: 0, mean: null };
      this.slots.push(s);
      // (Les deux premières tranches, sûres, sont gardées ; la plus ancienne des suivantes laisse sa place.)
      if (this.slots.length > LOOK_SLOTS) this.slots.splice(2, 1);
    }
    for (let i = 0; i < e.length; i++) s.sum[i] += e[i];
    s.n++;
    s.mean = null;
  }
  /** Nombre de signatures apprises. */
  get n() {
    return this.slots.reduce((a, s) => a + s.n, 0);
  }
  /** Ressemblance d'une signature à cette mémoire (moyenne des deux tranches les plus proches), ou null. */
  sim(e) {
    if (!this.slots.length || !e) return null;
    const v = this.slots.map((s) => dot((s.mean ??= unit(s.sum)), e)).sort((a, b) => b - a);
    return v.length > 1 ? (v[0] + v[1]) / 2 : v[0];
  }
}

/** Piste d'un coureur : position (milieu, haut de la tête), vitesse par image, hauteur et largeur de son cadre. */
class Track {
  constructor(i, det) {
    const [x0, y0, x1, y1] = det.box;
    this.cx = (x0 + x1) / 2;
    this.top = y0;
    this.h = y1 - y0;
    this.w = x1 - x0;
    this.vx = 0;
    this.vt = 0;
    this.born = i;
    this.seen = 1; // images où il a été vu
    this.miss = 0; // images depuis la dernière
    this.det = det; // la personne vue sur l'image courante, ou null
    this.last = det.box; // son dernier cadre
    this.hist = [[i, det]];
    this.apart = 0; // images où il a été vu à côté de l'athlète
    this.looks = new Looks();
    this.over = 0; // recouvrement par un autre coureur
    this.sim = null; // ressemblance à l'athlète, sur la dernière image où il était seul dans son cadre…
    this.like = null; // … et lissée
    this.more = 0; // images où il a plus ressemblé à l'athlète que la personne suivie
    this.fresh = null; // dernière image où sa signature a été comparée
    this.p = null; // position prévue sur l'image courante
  }
  predict() {
    return { cx: this.cx + this.vx, top: this.top + this.vt };
  }
  /** Écart d'un cadre à la position prévue, en écarts types. */
  cost(det) {
    const [x0, y0, x1, y1] = det.box;
    const g = 1 + SPREAD_GROW * this.miss;
    const dx = ((x0 + x1) / 2 - this.p.cx) / this.h / SPREAD.x;
    const dt = (y0 - this.p.top) / this.h / SPREAD.top;
    const lh = Math.log((y1 - y0) / this.h);
    const lw = Math.log((x1 - x0) / this.w);
    return Math.sqrt((dx * dx + dt * dt) / (g * g) + (lh / (lh > 0 ? SPREAD.taller : SPREAD.shorter)) ** 2 + (lw / SPREAD.width) ** 2);
  }
  hit(i, det, cost) {
    const [x0, y0, x1, y1] = det.box;
    const trust = Math.min(1, SOFT / Math.max(1e-6, cost));
    const young = this.seen < 10 ? 1.8 : 1; // vitesse encore mal connue
    const late = Math.min(2, 1 + 0.15 * this.miss);
    const gv = (GAIN.speed * young * trust) / (1 + 0.2 * this.miss);
    const rx = (x0 + x1) / 2 - this.p.cx;
    const rt = y0 - this.p.top;
    this.cx = this.p.cx + Math.min(1, GAIN.x * young * late * trust) * rx;
    this.top = this.p.top + Math.min(1, GAIN.top * young * late * trust) * rt;
    this.vx += gv * rx;
    this.vt += gv * rt;
    // Hauteur : un cadre bien plus court montre un coureur à moitié caché, un cadre plus haut dans la mêlée en réunit
    // souvent deux. Ils comptent peu.
    const lh = Math.log((y1 - y0) / this.h);
    this.h += (lh < -0.15 ? 0.04 : lh > 0.2 && this.over > ALONE ? 0.02 : 0.15) * trust * (y1 - y0 - this.h);
    this.w += 0.1 * trust * (x1 - x0 - this.w);
    this.miss = 0;
    this.seen++;
    this.det = det;
    this.last = det.box;
    this.hist.push([i, det]);
  }
  /** Pas vu sur cette image : il continue sur sa lancée. */
  coast() {
    this.cx = this.p.cx;
    this.top = this.p.top;
    this.miss++;
    if (this.miss > 6) this.vt *= 0.9;
    this.det = null;
  }
  get box() {
    return [this.cx - this.w / 2, this.top, this.cx + this.w / 2, this.top + this.h];
  }
  get middle() {
    return [this.cx, this.top + this.h / 2];
  }
}

/**
 * Suivi de l'athlète et de ses voisins.
 *   me : piste de l'athlète ; folk : pistes des autres ;
 *   path : image → personne vue qui est l'athlète. Les images passées peuvent changer (échange reconnu plus tard).
 */
export class Pack {
  /**
   * view : { fps (images par seconde réelle), width, height } ; i : numéro de la première image ;
   * first : l'athlète, désigné parmi les personnes vues `seen` (les autres ne sont donc pas lui), ou à défaut un cadre
   * tracé autour du point touché (voir ghostAt).
   */
  constructor(view, i, first, seen = []) {
    this.view = view;
    this.fps = view.fps;
    this.i0 = i;
    this.me = new Track(i, first);
    this.screen = middle(first.raw); // dernière position de l'athlète à l'écran (pixels vidéo)
    this.folk = seen
      .filter((p) => p !== first && p.score > 0.35 && iou(p.box, first.box) < 0.35)
      .map((p) => {
        const k = new Track(i, p);
        k.apart = Infinity;
        return k;
      });
    this.path = new Map([[i, first]]);
    this.good = []; // ressemblances de l'athlète à sa mémoire, quand il est sûrement suivi
    this.okAt = i; // dernière image où il l'était
    this.events = []; // reprises et échanges, pour le diagnostic
    if (first.e) this.me.looks.add(first.e, 0);
  }

  /** Ressemblance habituelle de l'athlète à sa mémoire. */
  usual() {
    const v = this.good.slice(-80);
    return v.length ? median(v) : 0.75;
  }

  /**
   * Où l'athlète est attendu sur l'image suivante (pixels vidéo) : sur sa lancée, puis là où il était à l'écran. Sorti de
   * l'image, il peut revenir par le même bord, ou au milieu si celui qui filme l'a rattrapé : les deux sont gardés.
   */
  spots(cam) {
    const { cx, vx, top, vt, h, miss } = this.me;
    if (miss <= HOLD) return [toRaw(cam, [cx + vx, top + vt + h / 2])];
    const [x, y] = this.screen;
    const { width, height } = this.view;
    const inside = x > 0 && x < width && y > 0 && y < height;
    return inside ? [this.screen] : [this.screen, [width / 2, height / 2]];
  }

  /** Où regarder sur l'image suivante : à chacun de ces endroits tour à tour, HOLD images de suite. */
  expect(cam) {
    const spots = this.spots(cam);
    return spots[Math.floor(this.me.miss / HOLD) % spots.length];
  }

  /**
   * Image suivante : les personnes vues sont attribuées aux pistes.
   * allow(box) : cadres où l'athlète peut être (derrière un obstacle peint : à son bord) ; partout si absent.
   * @returns la personne vue qui est l'athlète, ou null
   */
  step(i, cam, seen, { allow = null } = {}) {
    const t = (i - this.i0) / this.fps;
    const me = this.me;
    const lost = me.miss;
    const tracks = [me, ...this.folk];
    const dets = seen.filter((d) => d.score > SCORE_KEEP);
    const double = dets.map((d) => d.score < DOUBT && dets.some((q) => q.score > d.score + 0.05 && cover(q.box, d.box) > DOUBLE));
    for (const k of tracks) k.p = k.predict();
    const free = (k, d) => k !== me || !allow || allow(d.box);
    const looks = tracks.map((k) =>
      dets.map((d) => (d.e && k.looks.n >= 3 ? Math.min(LIKE_MAX, Math.max(0, (LIKE_SAME - k.looks.sim(d.e)) / LIKE_STEP)) : 1))
    );
    const match = (gate) => {
      const to = tracks.map(() => -1);
      for (const late of [false, true]) {
        const js = [...dets.keys()].filter((j) => double[j] === late);
        const qs = [...tracks.keys()].filter((q) => to[q] < 0);
        if (!js.length || !qs.length) continue;
        const costs = qs.map((q) =>
          js.map((j) => {
            const c = tracks[q].cost(dets[j]);
            if (c > gate || !free(tracks[q], dets[j])) return Infinity;
            return Math.hypot(c, LIKE_WEIGHT * looks[q][j]) - MATCH - Math.min(1, dets[j].score);
          })
        );
        assign(costs).forEach((n, k) => n >= 0 && (to[qs[k]] = js[n]));
      }
      return to;
    };
    this.drift(tracks, dets, match(GATE + GATE_DRIFT));
    const to = match(GATE);
    const used = new Set();
    tracks.forEach((k, q) => {
      if (to[q] < 0) return k.coast();
      used.add(to[q]);
      k.hit(i, dets[to[q]], k.cost(dets[to[q]]));
    });

    // Nouvelle piste : un cadre net que personne n'explique (ni un double, ni un coureur perdu à l'instant).
    dets.forEach((d, j) => {
      if (used.has(j) || d.score < SCORE_NEW) return;
      const known = tracks.some((k) =>
        k.det ? iou(k.det.box, d.box) > 0.4 || cover(k.det.box, d.box) > 0.65 : k.miss < 4 && iou(k.box, d.box) > 0.3
      );
      if (!known) this.folk.push(new Track(i, d));
    });

    this.compare(i, t, allow);
    // Vu à côté de l'athlète sûrement suivi : quelqu'un d'autre. S'ils se touchent, on ne sait plus : le compte repart.
    if (this.me === me && me.det) {
      for (const k of this.folk) {
        if (!k.det) continue;
        if (iou(k.det.box, me.det.box) > TOUCH) k.apart = Math.min(k.apart, 0);
        else if (this.gap(k, me) > 0.3 && i - this.okAt < 0.1 * this.fps) k.apart++;
      }
    }
    if (!this.me.det && this.me.miss > 2) this.recover(i, cam, allow);
    this.folk = this.folk.filter((k) => k !== this.me && k.miss <= (k.seen < 4 ? 1 : KEEP * this.fps));
    const { det } = this.me;
    if (det) {
      this.path.set(i, det);
      this.screen = middle(det.raw);
    } else if (lost <= HOLD) {
      const [x, y] = toRaw(cam, this.me.middle);
      this.screen = [clamp(x, 0, this.view.width), clamp(y, 0, this.view.height)];
    }
    return det;
  }

  gap(a, b) {
    return Math.hypot(a.middle[0] - b.middle[0], a.middle[1] - b.middle[1]) / this.me.h;
  }

  /** Tout le peloton s'écarte d'autant de sa position prévue : c'est la caméra qui est mal mesurée, pas les coureurs. */
  drift(tracks, dets, to) {
    const off = [];
    tracks.forEach((k, q) => {
      if (to[q] < 0 || k.seen <= 5 || k.miss >= 2) return;
      const [x0, y0, x1] = dets[to[q]].box;
      off.push([((x0 + x1) / 2 - k.p.cx) / k.h, (y0 - k.p.top) / k.h]);
    });
    if (off.length < 3) return;
    const mx = median(off.map((o) => o[0]));
    const my = median(off.map((o) => o[1]));
    const scatter = median(off.map((o) => Math.hypot(o[0] - mx, o[1] - my)));
    const d = Math.hypot(mx, my);
    if (d <= 0.06 || scatter >= 0.5 * d + 0.03) return;
    for (const k of tracks) {
      k.p.cx += mx * k.h;
      k.p.top += my * k.h;
    }
  }

  /** Signatures : comparées à la mémoire de l'athlète, et apprises quand un coureur est seul dans son cadre. */
  compare(i, t, allow) {
    const me = this.me;
    const seen = [me, ...this.folk].filter((k) => k.det?.e);
    let rival = -1; // le plus ressemblant des autres
    let near = 9; // le plus proche de l'athlète
    for (const k of seen) {
      const rest = seen.filter((q) => q !== k);
      k.over = Math.max(0, ...rest.map((q) => iou(q.det.box, k.det.box)));
      if (k === me) near = Math.min(9, ...rest.map((q) => Math.abs(q.cx - k.cx) / k.h + Math.abs(q.top - k.top) / k.h));
      if (k.over >= ALONE) continue;
      k.sim = me.looks.sim(k.det.e);
      k.fresh = i;
      if (k.sim == null) continue;
      k.like = k.like == null ? k.sim : 0.85 * k.like + 0.15 * k.sim;
      if (k !== me && k.like > rival) rival = k.like;
    }
    // L'athlète n'est appris que s'il est sûrement lui : au début, à l'écart des autres, ou bien ressemblant.
    if (me.det?.e && me.over < ALONE) {
      if (t < LEARN || near > 1 || me.sim > this.usual() - 0.06 || (me.sim != null && me.sim - rival > STANDS_OUT)) {
        me.looks.add(me.det.e, t);
        this.good.push(me.sim ?? 1);
        this.okAt = i;
      }
    }
    for (const k of this.folk) if (k.det?.e && k.over < ALONE && k.seen > 2) k.looks.add(k.det.e, t);

    // Échange : un voisin ressemble durablement plus à l'athlète que la personne suivie, qui ne lui ressemble plus.
    if (t < 0.6 || me.like == null) return;
    const usual = this.usual();
    const stale = i - (me.fresh ?? i) > 0.16 * this.fps; // jamais seul dans son cadre depuis un moment
    const mine = stale ? Math.min(me.like, usual - 0.09) : me.like;
    for (const k of this.folk) {
      if (!k.det || k.like == null || (allow && !allow(k.det.box))) continue;
      if (k.fresh === i) k.more = k.like - mine > SWAP_GAP && mine < usual - 0.04 ? k.more + 1 : Math.max(0, k.more - 1);
      if (k.more >= SWAP_FOR * this.fps && k.apart < 4 * NOT_ME * this.fps) {
        this.events.push({ i, what: 'échange', from: this.okAt + 1, like: [mine, k.like] });
        this.become(k, i, this.okAt + 1);
        return;
      }
    }
  }

  /** L'athlète est la piste k, depuis l'image `from` ; avant, rien ne change. */
  become(k, i, from) {
    const old = this.me;
    for (const [q] of old.hist) if (q >= from) this.path.delete(q);
    for (const [q, det] of k.hist) if (q >= from) this.path.set(q, det);
    k.looks = old.looks;
    k.more = 0;
    Object.assign(old, { looks: new Looks(), apart: 0, like: null, more: 0 });
    this.folk = this.folk.filter((q) => q !== k);
    if (old.miss < 5) this.folk.push(old);
    this.me = k;
    this.okAt = i;
  }

  /**
   * Athlète perdu : parmi les personnes qui n'ont jamais été vues à côté de lui, celle qui apparaît près de l'endroit
   * où on l'attend et qui lui ressemble plus que les autres.
   */
  recover(i, cam, allow) {
    const me = this.me;
    const lost = me.miss / this.fps;
    const reach = Math.min(REACH[2], REACH[0] + REACH[1] * lost);
    const spots = me.miss > HOLD ? this.spots(cam).map((p) => toRef(cam, p)) : [me.middle];
    const usual = this.usual();
    const seen = this.folk.filter((k) => k.det && k.seen >= 2);
    const like = (k) => (me.looks.n > 5 ? (k.like ?? me.looks.sim(k.det.e)) : null);
    let best = null;
    let bestCost = Infinity;
    let bestSure = false;
    for (const k of seen) {
      if (k.apart >= NOT_ME * this.fps || (allow && !allow(k.det.box))) continue;
      const s = like(k);
      const second = Math.max(-1, ...seen.filter((q) => q !== k).map((q) => like(q) ?? -1));
      const sure = s != null && k.seen > 5 && s > usual - LIKE_FLOOR && s - second > 0.03;
      if (s != null && (s < usual - LIKE_FLOOR - 0.04 || s < second - 0.02)) continue;
      // Déjà là avant la perte : c'est un voisin, sauf s'il se détache nettement des autres.
      if (k.born < i - me.miss - 3 && s != null && !sure) continue;
      const d = Math.min(...spots.map(([x, y]) => Math.hypot(k.cx - x, k.top + me.h / 2 - y))) / me.h;
      const dh = Math.abs(Math.log(k.h / me.h));
      if (d > reach + (sure ? 1.2 : 0) || dh > (sure ? 0.7 : 0.35) + 0.15 * lost) continue;
      const c = d + 0.5 * dh + (s != null ? 3 * (usual - s) : 0);
      if (c < bestCost) {
        best = k;
        bestCost = c;
        bestSure = sure;
      }
    }
    if (!best) return;
    // Sûr de lui : les images où il était déjà visible, avant la perte constatée, lui reviennent aussi.
    const from = (bestSure ? Math.min(this.okAt, i - me.miss) : i - me.miss) + 1;
    this.events.push({ i, what: 'reprise', from, lost: me.miss, like: best.like });
    this.become(best, i, from);
  }
}

/**
 * Correction de l'utilisateur : à l'image n, l'athlète est `me`. L'ancien suivi (was : image → personne, ou null) y était donc
 * sur quelqu'un d'autre, mais depuis quand, et jusqu'à quand ? L'athlète est suivi à partir de là, image par image, vers la
 * fin (dir = 1) ou en remontant le temps (dir = −1). Ce nouveau suivi peut se tromper à son tour, au croisement suivant :
 * il ne remplace donc pas tout, `until` dit jusqu'où il fait mieux que l'ancien.
 */
export class Retrace {
  /** view, n, me, seen : voir Pack ; looks : ce que l'utilisateur a désigné (voir pointed). */
  constructor(view, n, me, seen, was, dir, looks) {
    this.fps = view.fps;
    this.pack = new Pack(view, dir * n, me, seen);
    this.was = was;
    this.looks = looks;
    this.n = n;
    this.dir = dir;
    this.end = n; // dernière image parcourue
    this.old = []; // l'ancien suivi, parmi les personnes vues à chaque image parcourue
    this.met = 0; // images depuis que les deux suivis sont sur la même personne
    this.lead = 0; // avance du nouveau sur l'ancien, en ressemblance cumulée
    this.peak = 0; // sa plus grande avance
  }

  /**
   * Image k : cam, sa caméra ; seen, les personnes vues ; allow : voir Pack.step.
   * @returns true quand il est inutile d'aller plus loin : les deux suivis sont ensemble depuis assez longtemps, ou le
   *   nouveau est nettement moins ressemblant que l'ancien
   */
  step(k, cam, seen, { allow = null } = {}) {
    const { pack, was } = this;
    const mine = pack.step(this.dir * k, cam, seen, { allow });
    // (Image relue : deux passages du détecteur ne donnent pas tout à fait le même cadre.)
    const old = was[k] && (seen.includes(was[k]) ? was[k] : seen.find((p) => iou(p.raw, was[k].raw) > 0.6));
    this.old[k] = old || null;
    this.end = k;
    this.met = mine && mine === old ? this.met + 1 : 0;
    if (this.at(k) !== was[k]) this.lead += this.gain(mine, was[k]);
    this.peak = Math.max(this.peak, this.lead);
    return this.met >= MET * this.fps || this.peak - this.lead > HOPELESS * this.fps;
  }

  /** La personne suivie à l'image k, ou null. (Celle de l'ancien suivi si c'est la même : rien n'est alors à refaire.) */
  at(k) {
    const p = this.pack.path.get(this.dir * k);
    if (!p || p.ghost) return null;
    return p === this.old[k] ? this.was[k] : p;
  }

  like(p) {
    return this.looks.sim(p.e) ?? 0.6;
  }

  /**
   * Ce que rapporte une image à la personne a (ou null) contre b, celle de l'ancien suivi. Quand le nouveau a perdu
   * l'athlète, il n'en sait pas plus que l'ancien : il ne l'efface pas. usual : ressemblance habituelle de l'athlète.
   */
  gain(a, b, usual = 0) {
    if (a && b) return this.like(a) - this.like(b) - CAUTION;
    if (a) return this.like(a) > usual - STRANGER ? 0.02 : -0.02;
    return -0.05;
  }

  /**
   * Dernière image, à partir de n, où ce suivi remplace l'ancien : celle qui donne, au total, les personnes les plus
   * ressemblantes à celles que l'utilisateur a désignées. (Calculé à la fin : un échange reconnu plus loin a pu changer les
   * images d'avant.)
   */
  until() {
    const { n, dir, was } = this;
    // Ressemblance habituelle de l'athlète : le haut de celles des deux suivis (l'un au moins est sur lui, à un moment).
    const likes = [];
    for (let k = n + dir; (this.end - k) * dir >= 0; k += dir) for (const p of [this.at(k), was[k]]) if (p) likes.push(this.like(p));
    const usual = likes.sort((x, y) => x - y)[Math.floor(0.75 * likes.length)];
    let sum = 0;
    let best = 0;
    let to = n;
    for (let k = n + dir; (this.end - k) * dir >= 0; k += dir) {
      const a = this.at(k);
      const b = was[k];
      if (a === b) continue;
      sum += this.gain(a, b, usual);
      // (Tout près de la correction, c'est sûr : la personne suivie n'était pas l'athlète.)
      if (sum > best || (k - n) * dir <= NOT_ME * this.fps) {
        best = sum;
        to = k;
      }
    }
    return to;
  }
}

/**
 * Mémoire de ce que l'utilisateur a désigné du doigt, au départ et à chaque correction, et de rien d'autre : même juste
 * après, dans une mêlée, le suivi peut déjà être passé sur un voisin.
 */
export function pointed(people) {
  const looks = new Looks();
  people.forEach((p, j) => p?.e && looks.add(p.e, j));
  return looks;
}

/** Cadre supposé de l'athlète quand le détecteur ne voit personne au point touché : un rectangle autour de ce point. */
export function ghostAt(cam, [x, y], size) {
  const raw = [x - size / 4, y - size / 2, x + size / 4, y + size / 2];
  return { raw, box: boxToRef(cam, raw), score: 1, ghost: true };
}

/**
 * La personne désignée parmi celles vues, en pixels vidéo : { x, y, size?, box?, tap? }. Son cadre s'il est connu ; sinon
 * (ou s'il ne correspond à personne : MediaPipe réunit parfois deux coureurs), le cadre qui contient le point touché, le
 * mieux centré dessus (on touche un corps en son milieu, pas aux pieds) et plutôt à la taille suivie jusque-là : elle
 * compte peu, puisqu'on touche souvent parce que quelqu'un d'autre était suivi.
 */
export function personAt(people, { x, y, size, box, tap }) {
  const same = box && people.map((p) => [iou(p.raw, box), p]).sort((a, b) => b[0] - a[0])[0];
  if (same && same[0] > 0.75) return same[1];
  if (tap) [x, y] = tap;
  let best = null;
  let bestCost = Infinity;
  for (const p of people) {
    const [x0, y0, x1, y1] = p.raw;
    const want = size || y1 - y0;
    const m = 0.05 * want;
    if (!(x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m)) continue;
    const off = Math.abs((x0 + x1) / 2 - x) / (x1 - x0) + Math.abs((y0 + y1) / 2 - y) / (y1 - y0);
    const c = off + 0.25 * Math.abs(Math.log((y1 - y0) / want)) - 0.3 * p.score;
    if (c < bestCost) {
      best = p;
      bestCost = c;
    }
  }
  return best;
}

/**
 * Quelqu'un passe-t-il devant l'athlète (cadre `raw`) ? Ses pieds sont plus bas à l'image, et il couvre plus de 60 % de
 * son cadre : un squelette lu là serait le sien. (Au 200 m, un coureur en vert suivi pendant 1,5 s à sa place.)
 */
export function hiddenBy(raw, people) {
  const h = raw[3] - raw[1];
  return people.some(
    (p) => p.raw !== raw && p.score >= 0.4 && p.raw[3] >= raw[3] + 0.03 * h && iou(p.raw, raw) <= 0.8 && overlap(p.raw, raw) / area(raw) > 0.6
  );
}

/** Parmi les squelettes lus, celui qui remplit le cadre de l'athlète, et pas mieux celui d'un autre (`others`). */
export function poseIn(poses, raw, others = []) {
  const h = raw[3] - raw[1];
  const w = raw[2] - raw[0];
  let best = null;
  let bestScore = 0.3;
  for (const p of poses) {
    const [x, y] = p.center; // milieu des hanches
    if (x < raw[0] - 0.05 * h || x > raw[2] + 0.05 * h || y < raw[1] + 0.12 * h || y > raw[3] - 0.1 * h) continue;
    const fit = iou(p.box, raw);
    const s = fit - 0.3 * Math.min(1, Math.abs(x - (raw[0] + raw[2]) / 2) / Math.max(w, 0.3 * h));
    if (s <= bestScore || others.some((o) => iou(p.box, o) > fit + 0.08)) continue;
    best = p;
    bestScore = s;
  }
  return best;
}

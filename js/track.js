// Position de l'athlète le long de son couloir quand la caméra, posée à un endroit fixe, pivote (et zoome)
// pour le suivre : 100, 200 ou 400 m filmés à la main depuis la tribune ou la pelouse.
//
// Idée : la piste a une forme connue. Vue d'un point fixe, chaque position sur le couloir correspond à une
// direction (azimut) et à une distance. Le repère stabilisé de l'app se comporte comme un panorama :
//   abscisse stabilisée des hanches ≈ x0 + f · azimut        (f : focale effective en pixels, signée)
//   échelle de l'athlète (px/m)     ≈ k · |f| / distance      (k : facteur d'échelle global, proche de 1)
// On cherche l'emplacement de la caméra (2 inconnues) qui explique le mieux ces deux séries ; f et x0 se
// déduisent des temps de passage, et la position s(t) de l'athlète d'une programmation dynamique
// (il avance toujours, à une allure plausible, et passe aux repères aux instants indiqués).
// C'est l'échelle qui situe la caméra : quel que soit l'endroit, l'azimut peut toujours être expliqué par
// un s(t) adapté ; seule la façon dont l'athlète grossit et rapetisse le long du tracé départage.
//
// Limites connues :
//  - un zoom en cours de course fait varier la focale effective de quelques % (×1,5 : ~5 %) ; un passage
//    intermédiaire absorbe l'essentiel de l'erreur ;
//  - quand l'athlète court droit vers la caméra ou s'en éloigne, sa position ne tient plus qu'à l'échelle
//    (quelques %) : la courbe y est plus lisse que juste, à 1 à 3 m près ;
//  - 400 m filmé de l'extérieur de la piste avec seulement départ et arrivée : focale mal connue (quality
//    basse, hint) ; il faut un passage intermédiaire ;
//  - en ligne droite, la caméra et son symétrique par rapport au couloir sont équivalents (même s(t)) ;
//  - caméra fixe qui ne pivote pas : ce n'est pas ce modèle (utiliser la calibration au sol).
//
// Module pur, sans dépendance : testé par tests/track.test.js sur une simulation de la vraie géométrie.

import { inLang } from './i18n.js';

const TWO_PI = 2 * Math.PI;
const finite = Number.isFinite;

/** Piste standard de 400 m. */
export const TRACK = Object.freeze({ straight: 84.39, radius: 36.5, laneWidth: 1.22 });

const V_MAX = 13; // m/s : aucun sprinteur ne va plus vite
const SIGMA_A = 0.01; // rad : écart toléré sur l'azimut (≈ 0,4 m à 40 m)
const SIGMA_S = 0.15; // écart toléré sur le logarithme de l'échelle (≈ 15 %)
const SIGMA_S_LOOSE = 0.4; // première passe : l'échelle ne sert qu'à départager
const HUBER = 2; // au-delà de 2 σ, un écart compte linéairement…
const CAP = 4; // … et au-delà de 4 σ il ne compte plus davantage : mesure aberrante (suivi sur un autre coureur)
const RHO_CAP = 2 * HUBER * CAP - HUBER * HUBER;
const LN_K_MAX = Math.log(1.7); // facteur d'échelle global accepté : 0,59 à 1,7 (grand-angle, taille mal saisie…)
const NOISE_A = 0.004; // rad : bruit réel de l'azimut mesuré, pour pondérer la courbe finale
const NOISE_S = 0.03; // bruit du logarithme de l'échelle (lissée), au mieux
const BLOCKS_S = 1.5; // s : durée après un départ arrêté pendant laquelle l'échelle de l'athlète est ignorée

/**
 * Tracé d'une course dans le repère de la piste (mètres) : origine au centre de la pelouse, ligne droite
 * d'arrivée en bas (y = −rayon du couloir), courue vers les x croissants, arrivée en x = +42,195.
 * Ligne de mesure : à 0,30 m de la lice pour le couloir 1, à 0,20 m de la ligne intérieure pour les autres.
 * @param race 100 | 200 | 400 (ou toute distance : départ décalé selon le couloir, arrivée commune),
 *             ou { straight: D } pour une ligne droite de D m finissant sur la ligne d'arrivée.
 * @returns { D, point(d) -> [X, Y], bendExit, lane, radius }
 *          d : distance depuis le départ (bornée à 0..D) ; bendExit : distance du départ à la sortie du
 *          dernier virage (null en ligne droite).
 */
export function racePath(race, lane = 1, opts = {}) {
  const L = opts.straightLength ?? TRACK.straight;
  const R = opts.radius ?? TRACK.radius;
  const w = opts.laneWidth ?? TRACK.laneWidth;
  const n = Math.max(1, Math.round(lane) || 1);
  const r = R + (n - 1) * w + (n === 1 ? 0.3 : 0.2);
  const arc = Math.PI * r;
  const lap = 2 * L + 2 * arc;
  const isLine = typeof race === 'object' && race !== null;
  const D = isLine ? Number(race.straight) : Number(race);
  // Jusqu'à 110 m, la course se fait en ligne droite (le 100 m part d'un prolongement de la ligne droite).
  const straightOnly = isLine || D <= 110;
  if (!(D > 0)) throw new Error(inLang('Distance de course invalide.', 'Invalid race distance.'));
  if (!straightOnly && D > lap + 1e-6) throw new Error(inLang("La course dépasse un tour de piste : ce cas n'est pas géré.", "The race is longer than one lap of the track: this case isn't supported."));

  /** Point situé u mètres avant l'arrivée, le long du couloir. */
  const before = (u) => {
    if (straightOnly || u <= L) return [L / 2 - u, -r];
    u -= L;
    if (u <= arc) {
      const phi = -Math.PI / 2 - u / r; // virage de gauche, parcouru à rebours depuis sa sortie
      return [-L / 2 + r * Math.cos(phi), r * Math.sin(phi)];
    }
    u -= arc;
    if (u <= L) return [-L / 2 + u, r]; // ligne droite opposée
    u -= L;
    const phi = Math.PI / 2 - u / r; // virage de droite (le premier d'un 400 m)
    return [L / 2 + r * Math.cos(phi), r * Math.sin(phi)];
  };
  const point = (d) => before(D - Math.min(D, Math.max(0, d)));
  return { D, point, bendExit: straightOnly || D <= L ? null : D - L, lane: n, radius: r };
}

// ---------- Outils ----------

/** Coût d'un écart (en σ) : quadratique, puis linéaire, puis plafonné. */
function rho(e) {
  e = Math.abs(e);
  return e <= HUBER ? e * e : e >= CAP ? RHO_CAP : 2 * HUBER * e - HUBER * HUBER;
}

function medianOf(values) {
  const a = values.filter(finite).sort((p, q) => p - q);
  if (!a.length) return NaN;
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
}

/** Premier indice i tel que t[i] >= v. */
function lowerBound(t, v) {
  let a = 0;
  let b = t.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (t[m] < v) a = m + 1;
    else b = m;
  }
  return a;
}

/**
 * Valeur de y à l'instant t0, par droite ajustée sur les mesures valides à ±half. Les mesures doivent
 * entourer t0 (ou presque) : on n'extrapole pas loin d'un seul côté.
 */
function fitAt(t, y, t0, half) {
  let n = 0, st = 0, sy = 0, stt = 0, sty = 0;
  let tMin = Infinity, tMax = -Infinity;
  for (let i = lowerBound(t, t0 - half); i < t.length && t[i] <= t0 + half; i++) {
    if (!finite(y[i])) continue;
    const dt = t[i] - t0;
    n++; st += dt; sy += y[i]; stt += dt * dt; sty += dt * y[i];
    if (dt < tMin) tMin = dt;
    if (dt > tMax) tMax = dt;
  }
  if (!n) return NaN;
  const den = n * stt - st * st;
  // Mesures d'un seul côté et loin de t0 : trop incertain.
  if (tMin > 0.5 * half || tMax < -0.5 * half) return NaN;
  // (Une seule mesure, ou plusieurs au même instant : elle vaut si elle est assez proche de t0.)
  if (n < 2 || !(den > 1e-12)) return Math.abs(st / n) <= 0.25 * half ? sy / n : NaN;
  const slope = (n * sty - st * sy) / den;
  return (sy - slope * st) / n;
}

/** Abscisse de l'athlète à un temps de passage : ajustement local, sinon interpolation entre voisins proches. */
function valueAtPassage(t, y, t0) {
  const local = fitAt(t, y, t0, 0.2);
  if (finite(local)) return local;
  const k = lowerBound(t, t0);
  let a = k - 1;
  while (a >= 0 && !finite(y[a])) a--;
  let b = k;
  while (b < t.length && !finite(y[b])) b++;
  const okA = a >= 0 && t0 - t[a] <= 1;
  const okB = b < t.length && t[b] - t0 <= 1;
  if (okA && okB) return y[a] + ((y[b] - y[a]) * (t0 - t[a])) / (t[b] - t[a]);
  if (okA && t0 - t[a] <= 0.15) return y[a];
  if (okB && t[b] - t0 <= 0.15) return y[b];
  return NaN;
}

/**
 * Courbe lisse passant près des valeurs y (poids w : confiance en chaque valeur, 0 = aucune), avec une
 * accélération limitée (acc : accélération plausible à chaque instant, m/s²). Minimise
 *   Σ w·(s − y)²  +  Σ (s″ / acc)²
 * Là où les mesures sont précises, la courbe les suit ; là où elles ne disent rien (athlète caché, ou
 * courant droit vers la caméra), elle prolonge l'allure voisine. Système à 5 diagonales, résolu directement.
 */
function smoothWeighted(tau, y, w, acc) {
  const n = y.length;
  const d0 = Float64Array.from(w);
  const d1 = new Float64Array(n);
  const d2 = new Float64Array(n);
  const b = new Float64Array(n);
  for (let i = 0; i < n; i++) b[i] = w[i] * y[i];
  for (let i = 1; i < n - 1; i++) {
    const h = (tau[i + 1] - tau[i - 1]) / 2;
    const c = 1 / (h ** 4 * acc[i] ** 2);
    d0[i - 1] += c; d0[i] += 4 * c; d0[i + 1] += c;
    d1[i - 1] -= 2 * c; d1[i] -= 2 * c;
    d2[i - 1] += c;
  }
  // Factorisation L·D·Lᵀ d'une matrice symétrique à 5 diagonales (d1[i] relie i et i+1, d2[i] relie i et i+2).
  const D = new Float64Array(n);
  const l1 = new Float64Array(n);
  const l2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let d = d0[i];
    if (i >= 1) d -= l1[i - 1] ** 2 * D[i - 1];
    if (i >= 2) d -= l2[i - 2] ** 2 * D[i - 2];
    D[i] = d;
    if (i + 1 < n) l1[i] = (d1[i] - (i >= 1 ? l1[i - 1] * l2[i - 1] * D[i - 1] : 0)) / d;
    if (i + 2 < n) l2[i] = d2[i] / d;
  }
  const z = new Float64Array(n);
  for (let i = 0; i < n; i++) z[i] = b[i] - (i >= 1 ? l1[i - 1] * z[i - 1] : 0) - (i >= 2 ? l2[i - 2] * z[i - 2] : 0);
  const out = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) out[i] = z[i] / D[i] - (i + 1 < n ? l1[i] * out[i + 1] : 0) - (i + 2 < n ? l2[i] * out[i + 2] : 0);
  return out;
}

// ---------- Évaluation d'un emplacement de caméra ----------

/**
 * Prépare tout ce qui ne dépend pas de la caméra (cases le long du couloir, instants de calcul et leurs
 * mesures, bornes imposées par les passages), puis renvoie evaluate(cx, cy).
 * ds : taille d'une case le long du couloir (m) ; h : pas de temps du calcul (s).
 */
function makeEvaluator({ t, x, ls, ps, xp, path, width, ds, h }) {
  const D = path.D;
  const K = Math.max(4, Math.round(D / ds));
  const step = D / K;
  const W1 = K + 1;
  // Centres des cases (d = j · step) et leurs bords (les mesures sont comparées à l'intervalle d'azimut
  // couvert par la case : le résultat ne dépend plus de la finesse du découpage).
  const px = new Float64Array(W1), py = new Float64Array(W1);
  const ex = new Float64Array(K + 2), ey = new Float64Array(K + 2), ed = new Float64Array(K + 2);
  for (let j = 0; j <= K; j++) [px[j], py[j]] = path.point(j * step);
  for (let m = 0; m <= K + 1; m++) {
    ed[m] = Math.min(D, Math.max(0, (m - 0.5) * step));
    [ex[m], ey[m]] = path.point(ed[m]);
  }

  // Instants de calcul : chaque passage en est un, les autres sont régulièrement espacés entre eux.
  const tau = [];
  const passageOf = []; // indice du passage, ou −1
  for (let k = 0; k < ps.length - 1; k++) {
    const span = ps[k + 1].t - ps[k].t;
    const nSteps = Math.max(1, Math.round(span / h));
    for (let m = 0; m < nSteps; m++) {
      tau.push(ps[k].t + (m * span) / nSteps);
      passageOf.push(m === 0 ? k : -1);
    }
  }
  tau.push(ps[ps.length - 1].t);
  passageOf.push(ps.length - 1);
  const T = tau.length;

  // Mesures ramenées à chaque instant de calcul.
  const xm = new Float64Array(T).fill(NaN);
  const lsm = new Float64Array(T).fill(NaN);
  for (let i = 0; i < T; i++) {
    const before = i > 0 ? tau[i] - tau[i - 1] : tau[1] - tau[0];
    const after = i < T - 1 ? tau[i + 1] - tau[i] : before;
    const half = Math.max(before, after) / 2;
    xm[i] = passageOf[i] >= 0 && finite(xp[passageOf[i]]) ? xp[passageOf[i]] : fitAt(t, x, tau[i], half);
    // Départ des starting-blocks : jambes pliées, l'échelle tirée de leur longueur est fausse pendant les
    // premières foulées. Elle n'est utilisée qu'ensuite.
    if (ps[0].d < 1 && tau[i] < ps[0].t + BLOCKS_S) continue;
    let n = 0, sum = 0;
    for (let q = lowerBound(t, tau[i] - half); q < t.length && t[q] <= tau[i] + half; q++) {
      if (finite(ls[q])) { n++; sum += ls[q]; }
    }
    if (n) lsm[i] = sum / n;
  }
  const hasX = Uint8Array.from(xm, (v) => (finite(v) ? 1 : 0));
  const hasS = Uint8Array.from(lsm, (v) => (finite(v) ? 1 : 0));
  const nX = hasX.reduce((a, b) => a + b, 0);
  const nS = hasS.reduce((a, b) => a + b, 0);

  // Vitesses permises entre deux instants, d'après la vitesse moyenne du tronçon (connue par les passages) :
  // jamais plus de 13 m/s ni beaucoup plus que la moyenne ; et, une fois lancé, jamais beaucoup moins
  // (un sprinteur ne s'arrête pas en course). Sans cela, le parcours pourrait « suivre » une série de mesures
  // aberrantes en bondissant puis en attendant sur place.
  const jmin = new Int32Array(T);
  const jmax = new Int32Array(T);
  const lo = new Int32Array(T);
  const hi = new Int32Array(T);
  const pBin = ps.map((p) => Math.min(K, Math.max(0, Math.round(p.d / step))));
  let JMAX = 1;
  const bands = (withMin) => {
    let k = 0;
    for (let i = 1; i < T; i++) {
      if (passageOf[i - 1] >= 0) k = passageOf[i - 1];
      const mean = (ps[k + 1].d - ps[k].d) / (ps[k + 1].t - ps[k].t);
      const dt = tau[i] - tau[i - 1];
      const vMax = Math.min(V_MAX, Math.max(1.45 * mean, mean + 4));
      const launched = !(k === 0 && ps[0].d < 1 && tau[i] < ps[0].t + 2.5);
      jmin[i] = withMin && launched ? Math.floor((0.55 * mean * dt) / step) : 0;
      jmax[i] = Math.max(jmin[i] + 1, Math.ceil((vMax * dt) / step));
      if (jmax[i] > JMAX) JMAX = jmax[i];
    }
    lo.fill(0);
    hi.fill(K);
    lo[0] = hi[0] = pBin[0];
    for (let i = 1; i < T; i++) {
      if (passageOf[i] >= 0) lo[i] = hi[i] = pBin[passageOf[i]];
      else {
        hi[i] = Math.min(K, hi[i - 1] + jmax[i]);
        lo[i] = Math.min(K, lo[i - 1] + jmin[i]);
      }
    }
    for (let i = T - 2; i >= 0; i--) {
      if (passageOf[i] >= 0) continue;
      hi[i] = Math.min(hi[i], hi[i + 1] - jmin[i + 1]);
      lo[i] = Math.max(lo[i], lo[i + 1] - jmax[i + 1]);
    }
    // Chaque passage doit rester atteignable depuis le précédent.
    for (let i = 1; i < T; i++) {
      if (lo[i] > hi[i] || lo[i] > hi[i - 1] + jmax[i] || hi[i] < lo[i - 1] + jmin[i]) return false;
    }
    return true;
  };
  // (Si l'arrondi des cases rend la vitesse minimale intenable, on y renonce.)
  const feasible = bands(true) || bands(false);

  // Préférence très légère pour une allure régulière : elle ne pèse rien face aux mesures, mais décide
  // là où il n'y en a pas (athlète caché) ou quand elles ne disent rien (il court droit vers la caméra).
  const pen = new Float64Array(T * (JMAX + 1));
  {
    let k = 0;
    for (let i = 1; i < T; i++) {
      if (passageOf[i - 1] >= 0) k = passageOf[i - 1];
      const mean = (ps[k + 1].d - ps[k].d) / (ps[k + 1].t - ps[k].t);
      const dt = tau[i] - tau[i - 1];
      for (let q = 0; q <= JMAX; q++) pen[i * (JMAX + 1) + q] = 0.05 * (((q * step) / dt - mean) / 4) ** 2;
    }
  }

  const ae = new Float64Array(K + 2); // azimut déroulé aux bords des cases
  const lr = new Float64Array(W1); // ln de la distance caméra-athlète au centre des cases
  const am = new Float64Array(T); // azimut mesuré (d'après x, f et x0)
  let bufA = new Float64Array(W1);
  let bufB = new Float64Array(W1);
  const back = new Uint8Array(T * W1);
  const pathIdx = new Int32Array(T);
  const alphaP = new Float64Array(ps.length);
  const invA = 1 / SIGMA_A;
  const H2 = HUBER * HUBER;

  /** Programmation dynamique : meilleur parcours de case en case. Renvoie son coût (pathIdx est rempli). */
  function runDP(lnK, lnf, sigS) {
    const invS = 1 / sigS;
    let prev = bufA;
    let cur = bufB;
    const cost0 = (i, j) => {
      let c = 0;
      if (hasX[i]) {
        const a = am[i], a0 = ae[j], a1 = ae[j + 1];
        const e = (a0 < a1 ? (a < a0 ? a0 - a : a > a1 ? a - a1 : 0) : a < a1 ? a1 - a : a > a0 ? a - a0 : 0) * invA;
        c += e <= HUBER ? e * e : e >= CAP ? RHO_CAP : 2 * HUBER * e - H2;
      }
      if (hasS[i]) {
        const e = Math.abs(lsm[i] - lnK - lnf + lr[j]) * invS;
        c += e <= HUBER ? e * e : e >= CAP ? RHO_CAP : 2 * HUBER * e - H2;
      }
      return c;
    };
    prev[lo[0]] = cost0(0, lo[0]);
    for (let i = 1; i < T; i++) {
      const l = lo[i], u = hi[i], pl = lo[i - 1], ph = hi[i - 1], J = jmax[i], Jmin = jmin[i];
      const po = i * (JMAX + 1);
      const row = i * W1;
      for (let j = l; j <= u; j++) {
        const from = j - J < pl ? pl : j - J;
        const to = j - Jmin < ph ? j - Jmin : ph;
        let best = Infinity;
        let arg = 0;
        for (let jp = to; jp >= from; jp--) {
          const c = prev[jp] + pen[po + j - jp];
          if (c < best) {
            best = c;
            arg = j - jp;
          }
        }
        if (best === Infinity) {
          cur[j] = Infinity;
          continue;
        }
        cur[j] = best + cost0(i, j);
        back[row + j] = arg;
      }
      const tmp = prev;
      prev = cur;
      cur = tmp;
    }
    let j = hi[T - 1];
    const total = prev[j];
    if (!(total < Infinity)) return Infinity;
    for (let i = T - 1; i >= 0; i--) {
      pathIdx[i] = j;
      j -= back[i * W1 + j];
    }
    return total;
  }

  /** Facteur d'échelle global (médiane des écarts d'échelle le long du parcours trouvé), borné. */
  function scaleFactor(lnf) {
    const res = [];
    for (let i = 0; i < T; i++) if (hasS[i]) res.push(lsm[i] - lnf + lr[pathIdx[i]]);
    const m = medianOf(res);
    return finite(m) ? Math.min(LN_K_MAX, Math.max(-LN_K_MAX, m)) : 0;
  }

  /** Coût (par mesure) du parcours courant, avec le facteur d'échelle donné. */
  function pathCost(lnK, lnf) {
    let c = 0;
    for (let i = 0; i < T; i++) {
      const j = pathIdx[i];
      if (hasX[i]) {
        const a = am[i], a0 = Math.min(ae[j], ae[j + 1]), a1 = Math.max(ae[j], ae[j + 1]);
        c += rho((a < a0 ? a0 - a : a > a1 ? a - a1 : 0) * invA);
      }
      if (hasS[i]) c += rho((lsm[i] - lnK - lnf + lr[j]) / SIGMA_S);
    }
    return c;
  }

  /**
   * Coût d'une caméra placée en (cx, cy). full : seconde passe avec le facteur d'échelle estimé.
   * @returns { cost, f, x0, lnK } (cost = Infinity si l'emplacement est impossible)
   */
  function evaluate(cx, cy, full = false) {
    const out = { cost: Infinity, f: NaN, x0: NaN, lnK: 0, span: 0 };
    if (!feasible) return out;
    let raw = Math.atan2(ey[0] - cy, ex[0] - cx);
    ae[0] = raw;
    for (let m = 1; m <= K + 1; m++) {
      const a = Math.atan2(ey[m] - cy, ex[m] - cx);
      let d = a - raw;
      d -= TWO_PI * Math.round(d / TWO_PI);
      ae[m] = ae[m - 1] + d;
      raw = a;
    }
    for (let j = 0; j <= K; j++) {
      const r = Math.hypot(px[j] - cx, py[j] - cy);
      if (r < 3) return out; // la caméra n'est pas sur le couloir
      lr[j] = Math.log(r);
    }
    // f et x0 : droite « abscisse = x0 + f · azimut » ajustée sur les passages où l'athlète est vu.
    let n = 0, sa = 0, sx = 0;
    for (let k = 0; k < ps.length; k++) {
      const m = Math.min(K, Math.max(0, Math.floor(ps[k].d / step + 0.5)));
      const span = ed[m + 1] - ed[m];
      const u = span > 0 ? (ps[k].d - ed[m]) / span : 0;
      const approx = ae[m] + u * (ae[m + 1] - ae[m]);
      const [qx, qy] = path.point(ps[k].d);
      const exact = Math.atan2(qy - cy, qx - cx);
      alphaP[k] = exact + TWO_PI * Math.round((approx - exact) / TWO_PI);
      if (finite(xp[k])) { n++; sa += alphaP[k]; sx += xp[k]; }
    }
    let saa = 0, sax = 0;
    for (let k = 0; k < ps.length; k++) {
      if (!finite(xp[k])) continue;
      saa += (alphaP[k] - sa / n) ** 2;
      sax += (alphaP[k] - sa / n) * (xp[k] - sx / n);
    }
    if (!(saa > 0.02 * 0.02)) return out; // les passages sont vus sous le même angle : rien à en tirer
    // Part du balayage de la caméra couverte par les passages : faible quand départ et arrivée sont vus
    // presque au même endroit (400 m filmé de l'extérieur) ; la focale est alors mal connue.
    let pMin = Infinity, pMax = -Infinity, sMin = Infinity, sMax = -Infinity;
    for (let k = 0; k < ps.length; k++) {
      if (!finite(xp[k])) continue;
      pMin = Math.min(pMin, alphaP[k]);
      pMax = Math.max(pMax, alphaP[k]);
    }
    for (let m = pBin[0]; m <= pBin[ps.length - 1] + 1; m++) {
      sMin = Math.min(sMin, ae[m]);
      sMax = Math.max(sMax, ae[m]);
    }
    out.span = sMax > sMin ? (pMax - pMin) / (sMax - sMin) : 0;
    const f = sax / saa;
    if (!(Math.abs(f) >= 0.3 * width && Math.abs(f) <= 12 * width)) return out;
    const x0 = sx / n - (f * sa) / n;
    const lnf = Math.log(Math.abs(f));
    for (let i = 0; i < T; i++) am[i] = hasX[i] ? (xm[i] - x0) / f : NaN;

    // Passe 1 : l'azimut décide, l'échelle ne fait que départager ; on en tire le facteur d'échelle.
    if (!(runDP(0, lnf, SIGMA_S_LOOSE) < Infinity)) return out;
    let lnK = scaleFactor(lnf);
    if (full) {
      // Passe 2 : parcours recalculé avec l'échelle à son vrai poids.
      if (!(runDP(lnK, lnf, SIGMA_S) < Infinity)) return out;
      lnK = scaleFactor(lnf);
    }
    // (Un facteur d'échelle très éloigné de 1 est suspect : légère pénalité.)
    out.cost = (pathCost(lnK, lnf) + 5 * (lnK / 0.2) ** 2) / Math.max(1, nX + nS);
    out.f = f;
    out.x0 = x0;
    out.lnK = lnK;
    return out;
  }

  /** Dispersion réelle de l'échelle autour du parcours courant (écart-type robuste du logarithme). */
  function scaleSpread(lnK, lnf) {
    const res = [];
    for (let i = 0; i < T; i++) if (hasS[i]) res.push(Math.abs(lsm[i] - lnK - lnf + lr[pathIdx[i]]));
    return 1.4826 * medianOf(res);
  }

  /** Recalcule le parcours pour la caméra courante avec une autre tolérance sur l'échelle. */
  const rerun = (lnK, lnf, sigS) => runDP(lnK, lnf, sigS) < Infinity;

  return { evaluate, rerun, scaleSpread, T, K, step, tau, passageOf, hasX, hasS, nX, nS, xm, lsm, am, ae, ed, lr, pathIdx, feasible };
}

// ---------- Résolution ----------

/**
 * Position de l'athlète le long de son couloir à chaque image.
 * @param t        Float64Array, temps réels (s), croissants
 * @param x        Float64Array, abscisse stabilisée des hanches (px du repère de la 1re image), NaN si non vu
 * @param scale    Float64Array, pixels par mètre au niveau de l'athlète dans ce même repère (NaN possible)
 * @param passages [{ t, d }], au moins 2 (d en m depuis le départ) ; un 3e au milieu améliore nettement
 * @param path     résultat de racePath
 * @param width    largeur de l'image (px), pour borner la focale
 * @param margin   (facultatif) recherche initiale de la caméra jusqu'à cette distance autour du tracé (60 m) ;
 *                 l'affinage peut ensuite s'en éloigner
 * @returns { ok, reason?, s, v, camera: { x, y, f, x0 }, residual: { x, scale, outliers }, quality, scaleFactor, hint }
 *   s : m depuis le départ, entre le premier et le dernier passage (NaN ailleurs) ; v : m/s, lissée (~0,6 s)
 *   camera : emplacement trouvé (repère de racePath), focale effective signée et décalage du panorama
 *   residual : écarts restants, x en px (rms) et scale en logarithme (rms), sur les mesures expliquées ;
 *     outliers : part des mesures aberrantes (à plus de 4 σ du parcours), écartées
 *   quality 0..1 : netteté du minimum (le coût remonte-t-il quand on déplace la caméra de 10 à 22 m ?),
 *     abaissée quand les mesures collent mal au modèle ou quand les passages contraignent mal la focale
 *   scaleFactor : rapport global entre l'échelle mesurée et celle attendue (taille saisie, zoom…) ; hint : conseil
 */
export function solveTrackPositions({ t, x, scale, passages, path, width, margin = 60 }) {
  const n = t?.length ?? 0;
  const s = new Float64Array(n).fill(NaN);
  const v = new Float64Array(n).fill(NaN);
  const fail = (reason) => ({ ok: false, reason, s, v, camera: null, residual: null, quality: 0 });
  if (!path || !(path.D > 0) || typeof path.point !== 'function') return fail(inLang('Tracé de la course manquant.', 'Race path missing.'));
  if (n < 10 || x?.length !== n || scale?.length !== n) return fail(inLang('Mesures manquantes.', 'Measurements missing.'));
  if (!(width > 0)) return fail(inLang("Largeur de l'image inconnue.", 'Picture width unknown.'));

  // Passages : triés, dans les bornes de la course, compatibles avec une vitesse humaine.
  const ps = (passages || [])
    .filter((p) => p && finite(p.t) && finite(p.d) && p.d >= -0.5 && p.d <= path.D + 0.5)
    .map((p) => ({ t: p.t, d: Math.min(path.D, Math.max(0, p.d)) }))
    .sort((a, b) => a.t - b.t);
  if (ps.length < 2) return fail(inLang('Il faut au moins deux temps de passage (départ et arrivée, par exemple).', 'At least two split times are needed (start and finish, for example).'));
  for (let k = 1; k < ps.length; k++) {
    const dt = ps[k].t - ps[k - 1].t;
    const dd = ps[k].d - ps[k - 1].d;
    if (!(dt > 0.2) || !(dd > 1)) return fail(inLang('Les temps de passage doivent se suivre, à des distances croissantes.', 'Split times must follow one another, at increasing distances.'));
    if (dd / dt > V_MAX) return fail(inLang('Les temps de passage donnent une vitesse impossible (plus de 13 m/s).', 'The split times give an impossible speed (over 13 m/s).'));
  }
  if (ps[ps.length - 1].d - ps[0].d < 20) return fail(inLang('Les passages sont trop rapprochés pour situer la caméra.', 'The splits are too close together to locate the camera.'));

  const ls = Float64Array.from(scale, (q) => (q > 0 && finite(q) ? Math.log(q) : NaN));
  const xp = ps.map((p) => valueAtPassage(t, x, p.t));
  if (xp.filter(finite).length < 2) {
    return fail(inLang("L'athlète doit être visible à au moins deux temps de passage.", 'The athlete must be visible at two or more of the split times.'));
  }

  const i0 = lowerBound(t, ps[0].t - 1e-9);
  const i1 = lowerBound(t, ps[ps.length - 1].t + 1e-9) - 1;
  if (i1 - i0 < 10) return fail(inLang('Trop peu d’images entre les passages.', 'Too few frames between the splits.'));

  const base = { t, x, ls, ps, xp, path, width };
  // Finesse du calcul adaptée à la course (la recherche coûte le même temps pour un 400 m que pour un 200 m)
  // et à la cadence de la vidéo (au moins 2 ou 3 images par instant de calcul).
  const duration = ps[ps.length - 1].t - ps[0].t;
  const frameDt = duration / (i1 - i0);
  const hMin = Math.max(0.1, 2.5 * frameDt);
  const coarse = makeEvaluator({ ...base, ds: Math.max(1, path.D / 200), h: Math.max(2 * hMin, duration / 125) });
  if (!coarse.feasible) return fail(inLang('Les temps de passage donnent une vitesse impossible (plus de 13 m/s).', 'The split times give an impossible speed (over 13 m/s).'));
  if (coarse.nX < 8) return fail(inLang("L'athlète est trop peu visible entre les passages.", 'The athlete is visible too little between the splits.'));
  if (coarse.nS < 8) return fail(inLang("L'échelle de l'athlète (longueur de ses jambes) n'est pas mesurable : impossible de situer la caméra.", "The athlete's scale (leg length) can't be measured, so the camera can't be located."));

  // 1. Recherche grossière : une grille de 8 m couvrant la piste et ses abords.
  let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
  for (let d = 0; d <= path.D; d += 1) {
    const [qx, qy] = path.point(d);
    bx0 = Math.min(bx0, qx); bx1 = Math.max(bx1, qx);
    by0 = Math.min(by0, qy); by1 = Math.max(by1, qy);
  }
  const GRID = 8;
  const cells = [];
  for (let cy = by0 - margin; cy <= by1 + margin; cy += GRID) {
    for (let cx = bx0 - margin; cx <= bx1 + margin; cx += GRID) {
      const e = coarse.evaluate(cx, cy);
      if (e.cost < Infinity) cells.push({ cx, cy, cost: e.cost });
    }
  }
  if (!cells.length) {
    return fail(inLang("Aucun emplacement de caméra ne correspond : vérifie les temps de passage, ou ajoute-en un au milieu de la course.", 'No camera position fits: check the split times, or add one in the middle of the race.'));
  }
  cells.sort((a, b) => a.cost - b.cost);
  const starts = [];
  for (const c of cells) {
    if (starts.length >= 4) break;
    if (starts.every((q) => Math.hypot(q.cx - c.cx, q.cy - c.cy) >= 20)) starts.push(c);
  }

  // 2. Affinage autour des meilleurs emplacements : pas de plus en plus petits (calcul grossier pour les
  //    grands pas, plus fin pour les derniers).
  const mid = makeEvaluator({ ...base, ds: Math.max(0.5, path.D / 400), h: Math.max(hMin, duration / 250) });
  const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const descend = (from, evaluator, steps) => {
    let cur = { cx: from.cx, cy: from.cy, ...evaluator.evaluate(from.cx, from.cy, true) };
    for (const stepM of steps) {
      for (let moves = 0; moves < 8; moves++) {
        let better = null;
        for (const [dx, dy] of NEIGHBOURS) {
          const cx = cur.cx + dx * stepM;
          const cy = cur.cy + dy * stepM;
          const e = evaluator.evaluate(cx, cy, true);
          if (e.cost < (better ? better.cost : cur.cost) - 1e-9) better = { cx, cy, ...e };
        }
        if (!better) break;
        cur = better;
      }
    }
    return cur;
  };
  let best = null;
  for (const st of starts) {
    const cur = descend(descend(st, coarse, [4, 2]), mid, [1, 0.5]);
    if (cur.cost < Infinity && (!best || cur.cost < best.cost)) best = cur;
  }
  if (!best) return fail(inLang("Aucun emplacement de caméra ne correspond aux mesures.", 'No camera position fits the measurements.'));

  // 3. Parcours final, cases de 12,5 cm (les vitesses permises sont alors respectées à 1,25 m/s près).
  const fine = makeEvaluator({ ...base, ds: 0.125, h: hMin });
  const sol = fine.evaluate(best.cx, best.cy, true);
  if (!(sol.cost < Infinity)) return fail(inLang("Aucun emplacement de caméra ne correspond aux mesures.", 'No camera position fits the measurements.'));
  const { T, tau, passageOf, hasX, hasS, am, ae, ed, lr, pathIdx, lsm } = fine;
  const lnf = Math.log(Math.abs(sol.f));
  // L'échelle s'avère souvent plus fiable que la tolérance prudente utilisée pour chercher la caméra : le
  // parcours final est recalculé avec sa dispersion réelle. C'est elle qui situe l'athlète quand il court
  // vers la caméra ou s'en éloigne (l'azimut ne bouge alors presque plus).
  const spread = fine.scaleSpread(sol.lnK, lnf);
  const sigS = finite(spread) ? Math.min(SIGMA_S, Math.max(0.05, 1.5 * spread)) : SIGMA_S;
  if (sigS < 0.9 * SIGMA_S) fine.rerun(sol.lnK, lnf, sigS);
  const noiseS = Math.max(NOISE_S, finite(spread) ? spread : NOISE_S);

  // Position continue à chaque instant de calcul : dans sa case, l'azimut mesuré dit où exactement.
  // Résidus : sur les mesures que le parcours explique ; les autres (à plus de 4 σ) sont comptées à part.
  const sn = new Float64Array(T);
  let sumX = 0, cntX = 0, sumS = 0, cntS = 0, out = 0;
  for (let i = 0; i < T; i++) {
    const j = pathIdx[i];
    let d = j * fine.step;
    if (hasX[i]) {
      const a0 = ae[j], a1 = ae[j + 1];
      const u = Math.abs(a1 - a0) > 1e-9 ? Math.min(1, Math.max(0, (am[i] - a0) / (a1 - a0))) : 0.5;
      d = ed[j] + u * (ed[j + 1] - ed[j]);
      const e = am[i] - (a0 + u * (a1 - a0));
      if (Math.abs(e) > CAP * SIGMA_A) out++;
      else {
        sumX += (e * sol.f) ** 2;
        cntX++;
      }
    }
    if (hasS[i]) {
      const e = lsm[i] - sol.lnK - lnf + lr[j];
      if (Math.abs(e) > CAP * sigS) out++;
      else {
        sumS += e * e;
        cntS++;
      }
    }
    sn[i] = passageOf[i] >= 0 ? ps[passageOf[i]].d : d;
  }
  const outliers = out / Math.max(1, fine.nX + fine.nS);
  // Courbe finale aux instants de calcul. Chaque position pèse selon ce que les mesures en disent vraiment :
  // beaucoup quand l'athlète traverse le champ (l'azimut change vite avec sa position), presque rien quand il
  // court vers la caméra ou s'en éloigne (seule l'échelle parle, à 3 % près), rien quand il est caché.
  // Les passages sont imposés. L'accélération plausible est forte au départ, faible ensuite.
  const wn = new Float64Array(T);
  const acc = new Float64Array(T);
  const fromBlocks = ps[0].d < 1;
  for (let i = 0; i < T; i++) {
    const j = pathIdx[i];
    const span = ed[j + 1] - ed[j] || fine.step;
    // (Une mesure d'azimut qui tombe loin de la case retenue est aberrante — suivi passé un instant sur
    // quelqu'un d'autre : elle ne pèse pas.)
    const a0 = Math.min(ae[j], ae[j + 1]), a1 = Math.max(ae[j], ae[j + 1]);
    const off = hasX[i] ? Math.max(a0 - am[i], am[i] - a1, 0) / SIGMA_A : 0;
    const offS = hasS[i] ? Math.abs(lsm[i] - sol.lnK - lnf + lr[j]) / sigS : 0;
    if (hasX[i] && off <= HUBER) wn[i] += ((ae[j + 1] - ae[j]) / span / NOISE_A) ** 2;
    if (hasS[i] && hasX[i] && off <= HUBER && offS <= HUBER) {
      const jb = Math.min(fine.K, j + 1), ja = Math.max(0, j - 1);
      wn[i] += ((lr[jb] - lr[ja]) / ((jb - ja) * fine.step) / noiseS) ** 2;
    }
    if (passageOf[i] >= 0) wn[i] = 1e9;
    acc[i] = 2 + (fromBlocks ? 8 * Math.exp(-(tau[i] - tau[0]) / 1.0) : 0);
  }
  const ss = smoothWeighted(tau, sn, wn, acc);

  // À chaque image : interpolation entre les instants de calcul.
  for (let i = i0, k = 0; i <= i1; i++) {
    while (k < T - 2 && tau[k + 1] < t[i]) k++;
    const u = Math.min(1, Math.max(0, (t[i] - tau[k]) / (tau[k + 1] - tau[k])));
    s[i] = Math.min(path.D, Math.max(0, ss[k] + u * (ss[k + 1] - ss[k])));
    if (i > i0 && s[i] < s[i - 1]) s[i] = s[i - 1]; // l'athlète ne recule pas
  }
  // Vitesse : pente de la position sur ±0,3 s.
  for (let i = i0, a = i0, b = i0; i <= i1; i++) {
    while (t[a] < t[i] - 0.3 - 1e-9) a++;
    while (b < i1 && t[b + 1] <= t[i] + 0.3 + 1e-9) b++;
    let m = 0, st = 0, sy = 0, stt = 0, sty = 0;
    for (let q = a; q <= b; q++) {
      const dt = t[q] - t[i];
      m++; st += dt; sy += s[q]; stt += dt * dt; sty += dt * s[q];
    }
    const den = m * stt - st * st;
    v[i] = den > 1e-12 ? Math.max(0, (m * sty - st * sy) / den) : NaN;
  }

  const residual = { x: Math.sqrt(sumX / Math.max(1, cntX)), scale: Math.sqrt(sumS / Math.max(1, cntS)), outliers };
  const camera = { x: best.cx, y: best.cy, f: sol.f, x0: sol.x0 };
  // Cohérence des mesures avec le modèle (0 à 1) : au-delà de 8 % d'écart d'échelle, de 0,006 rad d'azimut
  // ou de 5 % de mesures aberrantes, elles collent mal ; un facteur d'échelle global très loin de 1 est suspect.
  const resA = residual.x / Math.abs(sol.f); // écart d'azimut (rad)
  const ramp = (value, good, bad) => Math.min(1, Math.max(0, (bad - value) / (bad - good)));
  const sane =
    ramp(residual.scale, 0.08, 0.25) *
    ramp(resA, 0.006, 0.02) *
    ramp(outliers, 0.05, 0.3) *
    ramp(Math.abs(sol.lnK), 0.35, LN_K_MAX);
  // Mesures incohérentes avec une caméra fixe au bord d'une piste : on ne donne pas de résultat.
  if (sane < 0.05) {
    s.fill(NaN);
    v.fill(NaN);
    return {
      ...fail(inLang("Les mesures ne correspondent pas à une caméra fixe qui suit l'athlète sur ce tracé : vérifie la course, le couloir et les temps de passage.", "The measurements don't match a fixed camera following the athlete along this path: check the race, the lane and the split times.")),
      camera,
      residual,
    };
  }

  // Qualité (0 à 1) : cohérence des mesures × netteté du minimum (le coût remonte-t-il quand on déplace la
  // caméra de 10 à 22 m ?) × part du balayage de la caméra couverte par les passages.
  const here = coarse.evaluate(best.cx, best.cy).cost;
  const ring = cells
    .filter((c) => {
      const d = Math.hypot(c.cx - best.cx, c.cy - best.cy);
      return d >= 10 && d <= 22;
    })
    .map((c) => c.cost)
    .sort((a, b) => a - b);
  const around = ring.length ? ring[Math.floor(0.25 * (ring.length - 1))] : Infinity;
  const sharp = here < Infinity && around > 0 ? Math.min(1, Math.max(0, 1 - here / around)) : 0;
  const quality = sane * sharp * Math.min(1, sol.span / 0.5);
  // Conseil quand la géométrie est mal contrainte par les passages.
  const hint =
    sol.span < 0.5
      ? inLang("Le départ et l'arrivée sont vus presque au même endroit : ajoute un temps de passage au milieu de la course.", 'The start and the finish are seen in almost the same place: add a split time in the middle of the race.')
      : ps.length < 3
        ? inLang('Un temps de passage au milieu de la course (sortie de virage, par exemple) rendrait la courbe plus sûre.', 'A split time in the middle of the race (end of bend, for example) would make the curve more reliable.')
        : null;

  return {
    ok: true,
    s,
    v,
    camera,
    residual,
    quality,
    scaleFactor: Math.exp(sol.lnK),
    hint,
  };
}

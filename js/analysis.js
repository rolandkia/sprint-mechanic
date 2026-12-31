// Moteur d'analyse : à partir des squelettes image par image, détecte les appuis
// et calcule les mesures (longueur de pas, fréquence, vitesse, temps de contact et de vol).
// Module pur (pas de DOM) : il est testé dans tests/analysis.test.js.

import { onGround, onRunPlane, project as seenAt } from './camera.js';
import { applyH, groundBelow } from './geometry.js';
import { measureTechnique } from './technique.js';
import { placeToes } from './toe.js';
import { racePath, solveTrackPositions } from './track.js';
import { inLang, LANG } from './i18n.js';

// Indices des points MediaPipe Pose (33 points).
export const LM = {
  NOSE: 0,
  L_SHOULDER: 11, R_SHOULDER: 12,
  L_HIP: 23, R_HIP: 24,
  L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
  L_HEEL: 29, R_HEEL: 30,
  L_TOE: 31, R_TOE: 32,
};

const VIS_MIN = 0.2; // visibilité minimale d'un point pour l'utiliser
const LEG_RATIO = 0.49; // (cuisse + jambe) ≈ 0,49 × taille (tables anthropométriques de Winter)

// ---------- petits outils numériques ----------

const finite = Number.isFinite;

export function median(values) {
  const a = Array.from(values).filter(finite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function mean(values) {
  const a = values.filter(finite);
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
}

function percentileSorted(a, p) {
  if (!a.length) return NaN;
  const idx = Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))));
  return a[idx];
}

/** Série (x, y) en pixels d'un point du squelette ; NaN si absent ou peu visible. */
function series(frames, idx) {
  const n = frames.length;
  const x = new Float64Array(n).fill(NaN);
  const y = new Float64Array(n).fill(NaN);
  frames.forEach((f, i) => {
    const p = f.pts;
    if (!p || p[idx * 3 + 2] < VIS_MIN) return;
    x[i] = p[idx * 3];
    y[i] = p[idx * 3 + 1];
  });
  return { x, y };
}

/** Comble par interpolation linéaire les trous de NaN de longueur <= maxGap. */
function fillGaps(arr, maxGap) {
  const n = arr.length;
  let i = 0;
  while (i < n) {
    if (finite(arr[i])) { i++; continue; }
    let j = i;
    while (j < n && !finite(arr[j])) j++;
    if (i > 0 && j < n && j - i <= maxGap) {
      const a = arr[i - 1];
      const b = arr[j];
      for (let k = i; k < j; k++) arr[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    }
    i = j;
  }
  return arr;
}

/** Moyenne glissante centrée sur ±k images (ignore les NaN ; NaN si le point central manque). */
function movingAverage(arr, k) {
  if (k < 1) return Float64Array.from(arr);
  const n = arr.length;
  const out = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (!finite(arr[i])) continue;
    let s = 0;
    let m = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(n - 1, i + k); j++) {
      if (finite(arr[j])) { s += arr[j]; m++; }
    }
    out[i] = s / m;
  }
  return out;
}

function averageSeries(a, b) {
  return a.map((v, i) => (finite(v) && finite(b[i]) ? (v + b[i]) / 2 : finite(v) ? v : b[i]));
}

/** Pente locale (régression linéaire sur ±k images) : dérivée robuste au bruit. */
function localSlope(x, t, k) {
  const n = x.length;
  const out = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (!finite(x[i])) continue;
    let st = 0, sx = 0, stt = 0, stx = 0, m = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(n - 1, i + k); j++) {
      if (!finite(x[j])) continue;
      st += t[j]; sx += x[j]; stt += t[j] * t[j]; stx += t[j] * x[j]; m++;
    }
    const den = m * stt - st * st;
    if (m >= 3 || (m === 2 && k === 1)) {
      if (Math.abs(den) > 1e-12) out[i] = (m * stx - st * sx) / den;
    }
  }
  return out;
}

function rollingPercentile(v, half, p) {
  const n = v.length;
  const out = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const w = [];
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) if (finite(v[j])) w.push(v[j]);
    w.sort((a, b) => a - b);
    out[i] = percentileSorted(w, p);
  }
  return out;
}

// ---------- détection des appuis ----------

/** Repère grossièrement les périodes où le pied est quasi immobile (vitesse < seuil). */
function slowSegments(v, thr, fps) {
  const n = v.length;
  const below = Array.from(v, (s, i) => finite(s) && finite(thr[i]) && s < thr[i]);

  // Referme les micro-coupures dues au bruit.
  const gap = Math.max(1, Math.round(fps * 0.012));
  for (let i = 0; i < n; ) {
    if (below[i]) { i++; continue; }
    let j = i;
    while (j < n && !below[j]) j++;
    if (i > 0 && j < n && j - i <= gap) for (let k = i; k < j; k++) below[k] = true;
    i = j;
  }

  const minLen = Math.max(2, Math.round(fps * 0.03));
  const out = [];
  for (let i = 0; i < n; ) {
    if (!below[i]) { i++; continue; }
    let j = i;
    while (j + 1 < n && below[j + 1]) j++;
    if (j - i + 1 >= minLen) {
      const cut = Math.floor((j - i + 1) * 0.2);
      out.push({ s: i, e: j, cs: i + cut, ce: j - cut }); // cs..ce : cœur de l'appui
    }
    i = j + 1;
  }
  return out;
}

const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);

/**
 * Délimite précisément chaque appui : on part du cœur (pied sûrement au sol) et on étend
 * tant que la pointe du pied reste à sa place (horizontalement et verticalement), à la tolérance du bruit près.
 */
function refineContacts(foot, segs, X, Y, V, px, py, t, fps, tol, jump) {
  const n = X.length;
  const ok = (i) => i >= 0 && i < n && finite(X[i]) && finite(V[i]);
  return segs.map(({ cs, ce }) => {
    const core = range(cs, ce);
    const PX = median(core.map((i) => X[i]));
    const PV = median(core.map((i) => V[i]));
    const dist = (i) => Math.hypot((X[i] - PX) / tol.x, (V[i] - PV) / tol.v);
    const on = (i) => ok(i) && !jump[i] && dist(i) < 1;
    // Début (ou fin) connu seulement si l'on voit vraiment le pied en l'air juste avant (ou après).
    // (Un saut de position = le squelette a inversé les jambes : ce n'est pas un vrai mouvement.)
    const m = Math.max(2, Math.round(fps * 0.05));
    const seenInAir = (from, to) => {
      for (let i = from; i <= to; i++) {
        if (!ok(i) || jump[i]) return false;
        if (dist(i) > 2) return true;
      }
      return false;
    };
    const seenInAirBackward = (from, to) => {
      for (let i = from; i >= to; i--) {
        if (!ok(i) || jump[i]) return false;
        if (dist(i) > 2) return true;
      }
      return false;
    };
    let a = cs;
    let b = ce;
    // On tolère une image isolée hors tolérance (bruit) si les deux suivantes sont au sol.
    for (;;) {
      if (on(a - 1)) a--;
      else if (on(a - 2) && on(a - 3)) a -= 2;
      else break;
    }
    for (;;) {
      if (on(b + 1)) b++;
      else if (on(b + 2) && on(b + 3)) b += 2;
      else break;
    }
    const idx = range(a, b);
    return {
      foot,
      s: a, e: b,
      // Le contact commence entre l'image a-1 et l'image a : on prend le milieu.
      td: t[a] - 0.5 / fps,
      to: t[b] + 0.5 / fps,
      tdKnown: seenInAirBackward(a - 1, a - m), // sinon l'appui avait commencé avant la vidéo (ou hors champ)
      toKnown: seenInAir(b + 1, b + m),
      X: median(idx.map((i) => X[i])),
      Y: median(idx.map((i) => Y[i])),
      px: median(idx.map((i) => px[i])),
      py: median(idx.map((i) => py[i])),
      n: b - a + 1,
    };
  });
}

/**
 * Pose et décollage à une fraction d'image près. Le seuil sur la vitesse du pied ne situe l'appui qu'à une
 * image près (20 ms à 50 i/s, pour un contact d'environ 100 ms), et dépend du bruit du squelette.
 * Or, juste avant la pose, la pointe du pied descend vers le sol à vitesse à peu près constante, puis ne bouge
 * plus ; juste après le décollage, elle remonte. On ajuste cette ligne brisée à la hauteur du pied à l'image :
 * la cassure tombe entre la dernière image en l'air et la première au sol.
 * (Seule la hauteur compte : à l'horizontale, le pied freine fortement avant la pose, la ligne serait fausse.)
 * @param y  hauteur de la pointe du pied à l'image (pixels, images stabilisées)
 * @returns { td, to }  NaN quand l'ajustement n'est pas possible : on garde alors la détection à l'image près
 */
function sharpenContact(c, y, t, fps, jump) {
  const n = y.length;
  const ok = (i) => i >= 0 && i < n && finite(y[i]) && !jump[i];
  const stance = range(c.s, c.e).filter(ok);
  if (stance.length < 2) return { td: NaN, to: NaN };
  const P = median(stance.map((i) => y[i])); // hauteur du pied au sol
  const frame = 1 / fps;
  const na = Math.max(2, Math.round(0.04 * fps)); // images d'approche (ou d'envol) : ~40 ms, au moins 2
  const mid = (c.s + c.e) >> 1;
  // À haute cadence, le bruit du squelette dépasse le déplacement du pied d'une image à l'autre : la détection
  // peut se tromper de quelques images. La cassure est alors cherchée un peu plus loin (12 ms en tout).
  const extra = Math.max(0, 0.012 - frame);

  // dir = -1 : pose (h = td - t avant la cassure, 0 après) ; dir = +1 : décollage (h = t - to après, 0 avant).
  const fit = (dir) => {
    const edge = dir < 0 ? c.s : c.e;
    const idx = dir < 0 ? range(edge - na, Math.max(edge, Math.min(mid, edge + na))) : range(Math.min(edge, Math.max(mid, edge - na)), edge + na);
    const pts = idx.filter(ok);
    const lo = (dir < 0 ? t[edge] - frame : t[edge]) - extra;
    const hi = (dir < 0 ? t[edge] : t[edge] + frame) + extra;
    let best = NaN;
    let bestCost = Infinity;
    for (let k = 0; k <= 40; k++) {
      const tc = lo + ((hi - lo) * k) / 40;
      let shh = 0, shy = 0, moving = 0, still = 0;
      for (const i of pts) {
        const h = Math.max(0, dir < 0 ? tc - t[i] : t[i] - tc);
        if (h > 0) moving++;
        else still++;
        shh += h * h;
        shy += h * (y[i] - P);
      }
      if (moving < 2 || still < 2) continue; // au moins deux images de chaque côté de la cassure
      const v = shy / shh;
      let cost = 0;
      for (const i of pts) cost += (y[i] - P - v * Math.max(0, dir < 0 ? tc - t[i] : t[i] - tc)) ** 2;
      if (cost < bestCost) {
        bestCost = cost;
        best = tc;
      }
    }
    return best;
  };
  const td = c.tdKnown ? fit(-1) : NaN;
  const to = c.toKnown ? fit(1) : NaN;
  // (Un appui plus court qu'une demi-image n'a pas de sens : on garde alors la détection.)
  if (finite(td) && finite(to) && to - td < 0.5 * frame) return { td: NaN, to: NaN };
  return { td, to };
}

/** Tolérance de position = 2,5 × bruit du squelette, estimé sur le cœur de tous les appuis. */
function noiseTolerance(list) {
  const rx = [];
  const rv = [];
  for (const { segs, X, V } of list) {
    for (const { cs, ce } of segs) {
      const core = range(cs, ce);
      const mx = median(core.map((i) => X[i]));
      const mv = median(core.map((i) => V[i]));
      for (const i of core) {
        if (finite(X[i])) rx.push(Math.abs(X[i] - mx));
        if (finite(V[i])) rv.push(Math.abs(V[i] - mv));
      }
    }
  }
  const sx = rx.length >= 8 ? 1.4826 * median(rx) : 0.02;
  const sv = rv.length >= 8 ? 1.4826 * median(rv) : 0.02;
  return { x: Math.max(0.01, 2.5 * sx), v: Math.max(0.01, 2.5 * sv) };
}

/** Fusionne les appuis vus par les deux pieds au même endroit (inversions gauche/droite du squelette). */
function mergeContacts(list) {
  const sorted = [...list].sort((a, b) => a.td - b.td);
  const merged = [];
  for (const c of sorted) {
    const last = merged[merged.length - 1];
    // Un pied ne peut pas reprendre appui au même endroit en moins de 0,1 s : c'est le même appui.
    if (last && c.td <= last.to + 0.1 && Math.abs(c.X - last.X) < 0.5) {
      const w = last.n + c.n;
      last.X = (last.X * last.n + c.X * c.n) / w;
      last.Y = (last.Y * last.n + c.Y * c.n) / w;
      last.px = (last.px * last.n + c.px * c.n) / w;
      last.py = (last.py * last.n + c.py * c.n) / w;
      if (c.td < last.td) { last.td = c.td; last.tdFine = c.tdFine; last.tdKnown = c.tdKnown; last.s = c.s; }
      if (c.to > last.to) { last.to = c.to; last.toFine = c.toFine; last.toKnown = c.toKnown; last.e = c.e; }
      last.votes[c.foot] = (last.votes[c.foot] || 0) + c.n;
      last.n = w;
    } else {
      merged.push({ ...c, votes: { [c.foot]: c.n } });
    }
  }
  for (const c of merged) {
    const g = c.votes.G || 0;
    const d = c.votes.D || 0;
    c.foot = g === d ? '?' : g > d ? 'G' : 'D';
    delete c.votes;
  }
  return merged;
}

// ---------- analyse complète ----------

/**
 * @param frames  [{ t: temps réel (s), pts: Float32Array(33*3) [x_px, y_px, visibilité] | null }]
 * @param opts    { H: homographie image->piste (m) ou null, athleteHeight: m, zone: [xMin, xMax],
 *                  lanes: caméra de chaque image (Map numéro d'image i -> cam, voir js/lanes.js) ou null }
 */
export function analyzeRun(frames, opts = {}) {
  const n = frames.length;
  const t = Float64Array.from(frames, (f) => f.t);
  const dts = [];
  for (let i = 1; i < n; i++) dts.push(t[i] - t[i - 1]);
  const fps = opts.fps || 1 / median(dts);
  const calibrated = Array.isArray(opts.H);
  const H = opts.H;
  const warnings = [];
  // Caméra calée sur les lignes des couloirs : elle est connue à chaque image, donc l'échelle aussi.
  const lanes = !calibrated && opts.lanes ? laneFrame(frames, opts.lanes) : null;
  const metric = calibrated || !!lanes; // distances mesurées, et non déduites de la taille de l'athlète

  const detected = frames.filter((f) => f.pts).length;
  // Taux de détection mesuré entre la première et la dernière image où l'athlète est vu
  // (avec une caméra fixe, il est normal qu'il entre et sorte du champ).
  const firstSeen = frames.findIndex((f) => f.pts);
  const lastSeen = frames.length - 1 - [...frames].reverse().findIndex((f) => f.pts);
  const detectedRatio = firstSeen >= 0 ? detected / (lastSeen - firstSeen + 1) : 0;
  if (n < 10 || detected < 10) {
    return {
      ok: false,
      error:
        inLang("L'athlète n'a presque pas été détecté. Vérifie qu'il est bien visible, net et assez grand à l'image (au moins un quart de la hauteur), puis désigne-le avec « Me désigner ».", "The athlete was barely detected. Check that they are clearly visible, sharp and large enough in the picture (at least a quarter of its height), then select them with “Select me”."),
    };
  }

  const maxGap = Math.max(1, Math.round(0.1 * fps));
  const get = (idx) => {
    const s = series(frames, idx);
    fillGaps(s.x, maxGap);
    fillGaps(s.y, maxGap);
    return s;
  };
  const toe = { G: get(LM.L_TOE), D: get(LM.R_TOE) };
  const hipL = get(LM.L_HIP);
  const hipR = get(LM.R_HIP);

  // Mode sans calibration : repère lié au corps de l'athlète, échelle d'après la longueur de ses jambes,
  // recalculée en continu (il peut s'approcher ou s'éloigner de la caméra).
  let body = null;
  if (!metric) {
    const camMoves = frames.filter((f) => f.cam).map((f) => Math.hypot(f.cam.Ux, f.cam.Uy));
    const legPx = median(frames.filter((f) => f.pts).map((f) => Math.abs(f.pts[LM.L_HIP * 3 + 1] - f.pts[LM.L_ANKLE * 3 + 1])));
    const panning = camMoves.length > 0 && Math.max(...camMoves) > 3 * legPx;
    body = bodyFrame(frames, t, fps, hipL, hipR, opts.athleteHeight || 1.75, panning);
    if (!body) {
      return { ok: false, error: inLang("Impossible d'estimer l'échelle : jambes de l'athlète mal détectées.", "The scale can't be estimated: the athlete's legs were poorly detected.") };
    }
  }

  // Pixels par mètre le long de la ligne de course, à l'abscisse x de l'image.
  const pxPerMeter = (x, lane) => {
    const a = groundBelow(H, x, lane);
    const b = groundBelow(H, x + 10, lane);
    return a && b && Math.abs(b[0] - a[0]) > 1e-9 ? 10 / Math.abs(b[0] - a[0]) : NaN;
  };

  // Détection des appuis : la pointe du pied est immobile au sol (dans les 2 directions de l'image).
  // project : (x, y, i) pixels de l'image i -> [X, Y, V] : X le long de la course, Y latéral, V vertical (m).
  const detect = (project) => {
    const feet = {};
    const k = Math.max(1, Math.round(fps * 0.017));
    for (const side of ['G', 'D']) {
      const X = new Float64Array(n).fill(NaN);
      const Y = new Float64Array(n).fill(NaN);
      const V = new Float64Array(n).fill(NaN);
      for (let i = 0; i < n; i++) {
        if (!finite(toe[side].x[i])) continue;
        const g = project(toe[side].x[i], toe[side].y[i], i);
        if (!g) continue;
        [X[i], Y[i], V[i]] = g;
      }
      const vx = localSlope(X, t, k);
      const vz = localSlope(V, t, k);
      const v = vx.map((a, i) => (finite(a) && finite(vz[i]) ? Math.hypot(a, vz[i]) : NaN));
      // Positions légèrement lissées (~20 ms) pour délimiter les appuis malgré le bruit du squelette.
      const ks = Math.round(fps * 0.008);
      // Saut impossible d'une image à l'autre (> 25 m/s) : inversion des jambes par le squelette.
      const maxStep = Math.max(0.15, 25 / fps);
      const jump = new Uint8Array(n);
      for (let i = 1; i < n; i++) {
        if (!(Math.hypot(X[i] - X[i - 1], V[i] - V[i - 1]) > maxStep)) continue;
        // On écarte aussi les images voisines, mélangées par le lissage.
        for (let j = Math.max(0, i - ks - 1); j <= Math.min(n - 1, i + ks); j++) jump[j] = 1;
      }
      feet[side] = { X, Y, V, v, jump, Xs: movingAverage(X, ks), Vs: movingAverage(V, ks) };
    }
    // Seuil adaptatif : 20 % de la vitesse du pied en l'air (environ 2× la vitesse de course).
    const swing = feet.G.v.map((a, i) => {
      const b = feet.D.v[i];
      return finite(a) && finite(b) ? Math.max(a, b) : finite(a) ? a : b;
    });
    const ref = rollingPercentile(swing, Math.max(2, Math.round(0.4 * fps)), 0.8);
    // Bornes en m/s seulement quand l'échelle est fiable (calibration) ; sinon (vue de face, échelle
    // approximative), le seuil reste relatif à la vitesse du pied en l'air.
    const thr = ref.map((r) =>
      finite(r) ? (metric ? Math.min(4, Math.max(0.8, 0.2 * r)) : Math.max(0.05, 0.2 * r)) : NaN
    );
    for (const side of ['G', 'D']) feet[side].segs = slowSegments(feet[side].v, thr, fps);
    const tol = noiseTolerance([feet.G, feet.D].map((f) => ({ segs: f.segs, X: f.Xs, V: f.Vs })));
    const raw = [];
    for (const side of ['G', 'D']) {
      const f = feet[side];
      for (const c of refineContacts(side, f.segs, f.Xs, f.Y, f.Vs, toe[side].x, toe[side].y, t, fps, tol, f.jump)) {
        // Pose et décollage à une fraction d'image près, pour les temps de contact et de vol seulement :
        // le reste (pas, technique) garde la détection à l'image près, plus sûre quand le pied descend lentement.
        // (Positions non lissées : le lissage arrondit la cassure.)
        const sharp = opts.subFrame === false ? {} : sharpenContact(c, toe[side].y, t, fps, f.jump);
        c.tdFine = finite(sharp.td) ? sharp.td : c.td;
        c.toFine = finite(sharp.to) ? sharp.to : c.to;
        raw.push(c);
      }
    }
    return mergeContacts(raw);
  };

  // Ligne de course (Y, en m) : par défaut le milieu du couloir calibré.
  let laneY = finite(opts.laneY) ? opts.laneY : 0.61;
  let project;
  if (calibrated) {
    // Passe 1 : projection complète, pour vérifier dans quel couloir court l'athlète.
    const est = median(
      detect((x, y) => {
        const g = applyH(H, x, y);
        return [g[0], g[1], y / pxPerMeter(x, laneY)];
      }).map((c) => c.Y)
    );
    if (finite(est) && Math.abs(est - laneY) > 0.5) {
      laneY = est;
      warnings.push(inLang("L'athlète ne semble pas courir dans le couloir calibré : calibre de préférence son propre couloir.", "The athlete doesn't seem to be running in the calibrated lane: calibrate their own lane if you can."));
    }
    // Passe 2 : on ramène chaque point sur la ligne de course. Avec une caméra basse, la profondeur
    // est très sensible au bruit vertical du squelette ; seule la position horizontale à l'image est fiable.
    project = (x, y) => {
      const g = groundBelow(H, x, laneY);
      return g ? [g[0], laneY, y / pxPerMeter(x, laneY)] : null;
    };
  } else if (lanes) {
    // Chaque point est lu dans le plan vertical de la course. Sa place en travers de la piste, approximative au départ,
    // est reprise sur les premiers appuis trouvés.
    project = lanes.project;
    lanes.settle(detect(project));
  } else {
    project = body.project;
  }

  // Aucun sprinteur ne reste moins de 70 ms au sol (les plus rapides, à 12 m/s : environ 80 ms). Plus court,
  // même à une demi-image près, la pose ou le décollage est mal placé : pas de temps de contact.
  const minContact = 0.07 - 0.5 / fps;
  const contacts = detect(project).map((c, i) => ({
    ...c,
    index: i + 1,
    immobile: c.to - c.td > 0.6,
    contactTime: c.tdKnown && c.toKnown && c.toFine - c.tdFine >= minContact ? c.toFine - c.tdFine : NaN,
    step: null,
  }));

  const moving = contacts.filter((c) => !c.immobile);
  if (moving.length < 2) {
    return {
      ok: false,
      error: inLang("Moins de deux appuis détectés. Vérifie que l'athlète court bien dans la zone filmée et que ses pieds sont visibles.", 'Fewer than two contacts detected. Check that the athlete really runs in the filmed area and that their feet are visible.'),
    };
  }
  moving.forEach((c, i) => (c.index = i + 1));

  // Les appuis alternent gauche / droite : on les numérote (un appui manqué compte double).
  // Passage caché (athlète derrière un obstacle, suivi perdu) : le nombre de pas faits sans être vus se
  // déduit de la durée du trou et de la durée d'un pas juste avant et juste après.
  const gaps = [];
  for (let i = 1; i < moving.length; i++) gaps.push(moving[i].td - moving[i - 1].td);
  const mg = median(gaps);
  const unitAt = (i) => {
    const near = [];
    for (let d = 1; d <= 8 && near.length < 6; d++) {
      for (const j of [i - d, i + d]) if (gaps[j] > 0.6 * mg && gaps[j] < 1.6 * mg) near.push(gaps[j]);
    }
    return near.length >= 2 ? median(near) : mg;
  };
  const units = gaps.map((g, i) => unitAt(i));
  const counts = gaps.map((g, i) => (finite(units[i]) && finite(g) ? Math.max(1, Math.round(g / units[i])) : 1));
  const checks = gaps.map(() => null);
  const number = () => {
    let p = 0;
    moving.forEach((c, i) => {
      if (i > 0) p += counts[i - 1];
      c.parity = p % 2;
    });
  };
  number();
  // Vérification par l'alternance des pieds : entre deux passages bien vus, le pied vu par le squelette à la
  // reprise dit si le nombre de pas cachés est pair ou impair. S'il contredit le compte, on retient le nombre
  // voisin de la bonne parité.
  for (const c of moving) c.footSeen = c.foot;
  const sign = (c) => (c.footSeen === 'G' ? 1 : c.footSeen === 'D' ? -1 : 0);
  const runs = [[0, 0]];
  counts.forEach((k, i) => {
    if (k >= 3) runs.push([i + 1, i + 1]);
    else runs[runs.length - 1][1] = i + 1;
  });
  const vote = ([a, b]) => {
    let sc = 0;
    for (let i = a; i <= b; i++) sc += sign(moving[i]) * (moving[i].parity ? -1 : 1);
    const len = b - a + 1;
    return len >= 4 && Math.abs(sc) >= 0.5 * len ? Math.sign(sc) : 0;
  };
  let lastSure = -1;
  runs.forEach((run, r) => {
    const v = vote(run);
    if (!v) return;
    if (lastSure >= 0) {
      const between = [];
      for (let q = lastSure + 1; q <= r; q++) between.push(runs[q][0] - 1); // trous entre les deux passages sûrs
      if (v === vote(runs[lastSure])) {
        if (between.length === 1) checks[between[0]] = 'confirmé';
      } else {
        // Le trou dont le compte était le moins net (le plus loin d'un nombre entier) est corrigé.
        const frac = (g) => Math.abs(gaps[g] / units[g] - counts[g]);
        const g = between.reduce((a, b) => (frac(b) > frac(a) ? b : a));
        counts[g] = Math.max(1, counts[g] + (gaps[g] / units[g] > counts[g] ? 1 : -1));
        if (between.length === 1) checks[g] = 'corrigé';
        number();
      }
    }
    lastSure = r;
  });
  // Pied gauche / droit : vote majoritaire du squelette sur toute la course
  // (MediaPipe inverse parfois les jambes vues de profil).
  const score = moving.reduce((s, c) => s + sign(c) * (c.parity ? -1 : 1), 0);
  for (const c of moving) {
    c.foot = score === 0 ? '?' : (score > 0) === (c.parity === 0) ? 'G' : 'D';
  }

  // Position précise des appuis (mode calibré) : on estime l'écart latéral de chaque pied
  // (médiane sur ses appuis), puis on projette chaque appui sur sa ligne.
  // Cela évite l'erreur de ±4 cm par appui due à l'écartement des pieds, sans amplifier le bruit vertical.
  if (calibrated && moving.length >= 4) {
    for (const c of moving) c.Ylat = applyH(H, c.px, c.py)[1];
    for (const cls of [0, 1]) {
      const group = moving.filter((c) => c.parity === cls);
      const ys = group.map((c) => c.Ylat);
      const yc = ys.length >= 2 ? Math.min(laneY + 0.4, Math.max(laneY - 0.4, median(ys))) : laneY;
      for (const c of group) {
        const g = groundBelow(H, c.px, yc);
        if (g) {
          c.X = g[0];
          c.Y = yc;
        }
      }
    }
  }

  // Couloirs : la pointe d'un pied posé est à 3 cm du sol, ce qui donne sa place exacte sur la piste, même s'il est posé
  // à côté de la ligne de course. Les distances partent du premier appui, dans le sens de la course.
  let tipsRead = 0;
  if (lanes) {
    for (const c of moving) Object.assign(c, lanes.foot(c));
    tipsRead = opts.toes ? lanes.tips(moving, opts.toes) : 0;
    lanes.orient(moving);
    for (const c of moving) c.X = lanes.along(c.X);
  }

  const dir = Math.sign(moving[moving.length - 1].X - moving[0].X) || 1;

  // Pas = d'un appui à l'appui suivant (pied opposé).
  for (let i = 0; i < moving.length - 1; i++) {
    const a = moving[i];
    const b = moving[i + 1];
    // Durée du pas mesurée entre les milieux d'appui : les erreurs sur la pose et le décollage
    // du pied se compensent, c'est beaucoup plus stable que l'écart entre deux poses.
    const full = (c) => c.tdKnown && c.toKnown;
    const time = full(a) && full(b) ? (b.td + b.to) / 2 - (a.td + a.to) / 2 : a.tdKnown && b.tdKnown ? b.td - a.td : NaN;
    const length = dir * (b.X - a.X);
    // Le pas est rattaché à l'appui sur lequel il arrive (b) : « appui 5, pied gauche : pas de 2,10 m ».
    b.step = {
      length,
      time,
      freq: 1 / time,
      speed: length / time,
      flightTime: a.toKnown && b.tdKnown ? b.tdFine - a.toFine : NaN, // phase de vol avant cet appui
      span: (b.td + b.to) / 2 - (a.td + a.to) / 2, // durée approchée, même quand la pose ou le décollage est mal vu
      t: ((a.td + a.to) / 2 + (b.td + b.to) / 2) / 2, // instant milieu du pas (pour les graphiques)
      foot: b.foot,
      flags: [],
    };
    // Appuis non vus entre a et b : ce « pas » en contient plusieurs, estimés (durée et longueur partagées).
    if (counts[i] >= 2) b.step.hidden = { n: counts[i], time: a.tdKnown && b.tdKnown ? gaps[i] / counts[i] : finite(time) ? time / counts[i] : units[i], length: NaN, speed: NaN, check: checks[i], t0: a.to, t1: b.td };
  }
  const steps = moving.filter((c) => c.step).map((c) => c.step);

  // Position des hanches le long de la course (m), pour la courbe de vitesse.
  const hipX = new Float64Array(n).fill(NaN);
  if (calibrated) {
    const hx = averageSeries(hipL.x, hipR.x);
    for (let i = 0; i < n; i++) {
      if (!finite(hx[i])) continue;
      const g = groundBelow(H, hx[i], laneY);
      if (g) hipX[i] = g[0];
    }
  } else if (lanes) {
    const hx = averageSeries(hipL.x, hipR.x);
    const hy = averageSeries(hipL.y, hipR.y);
    for (let i = 0; i < n; i++) {
      const g = finite(hx[i]) && finite(hy[i]) && project(hx[i], hy[i], i);
      if (g) hipX[i] = lanes.along(g[0]);
    }
  } else {
    hipX.set(body.HX);
  }

  // Vue de face ou très en biais : la profondeur ne se mesure pas avec la taille de l'athlète.
  // Indice : course verticale à l'image, ou pas mesurés invraisemblablement courts (< 0,45 × la taille).
  const rawMedianStep = median(steps.map((st) => st.length));
  const frontal =
    !metric && (body.frontal || (finite(rawMedianStep) && rawMedianStep < 0.45 * (opts.athleteHeight || 1.75)));
  let distancesKnown = !frontal;

  // Temps de passage à des repères connus : fonctionne sous n'importe quel angle, caméra mobile comprise.
  let splits = null;
  let scaleCorrection = NaN;
  const passages = (opts.passages || []).filter((q) => finite(q.t) && finite(q.d)).sort((a, b) => a.t - b.t);
  if (!metric && passages.length >= 2) {
    splits = [];
    for (let i = 0; i < passages.length - 1; i++) {
      const a = passages[i];
      const b = passages[i + 1];
      const dist = Math.abs(b.d - a.d);
      splits.push({ from: a.d, to: b.d, t0: a.t, t1: b.t, time: b.t - a.t, speed: dist / (b.t - a.t), stepTime: countedStepTime(moving, a.t, b.t) });
    }
    const first = passages[0];
    const last = passages[passages.length - 1];
    const real = Math.abs(last.d - first.d);
    const measured = Math.abs(interpAt(hipX, t, last.t) - interpAt(hipX, t, first.t));
    // Vue de côté : les passages corrigent l'échelle estimée d'après la taille de l'athlète…
    // … à condition que les pas ainsi mesurés soient cohérents entre eux. Sur une longue course filmée
    // en panoramique avec zoom et virage, la mesure pas à pas dérive : on se rabat alors sur la vitesse.
    let k = NaN;
    if (!frontal && finite(measured) && measured > 0.3 * real) {
      k = real / measured;
      const lens = steps.map((st) => st.length * k).filter(finite);
      const med = median(lens);
      const coherent = lens.length ? lens.filter((l) => l > 0.6 * med && l < 1.6 * med).length / lens.length : 0;
      if (!(coherent >= 0.75 && med > 0.5 && med < 3.3)) k = NaN;
    }
    if (finite(k)) {
      scaleCorrection = k;
      for (const c of moving) c.X *= scaleCorrection;
      for (const st of steps) st.length *= scaleCorrection;
      for (let i = 0; i < n; i++) hipX[i] *= scaleCorrection;
    } else {
      // Vue de face, ou mesure pas à pas incohérente : longueur moyenne des pas du tronçon =
      // vitesse du tronçon × durée médiane d'un pas (robuste quel que soit l'angle de vue).
      const segOf = (st) =>
        splits.find((sp) => st.t >= sp.t0 && st.t <= sp.t1) || (st.t < splits[0].t0 ? splits[0] : splits[splits.length - 1]);
      for (const st of steps) {
        const sp = segOf(st);
        st.length = sp.speed * (finite(sp.stepTime) ? sp.stepTime : st.time);
        st.segSpeed = sp.speed;
        st.estimated = true;
      }
      hipX.fill(NaN);
      // Position de chaque appui : interpolée entre les repères, à l'allure de chaque tronçon. (Celle tirée de
      // la taille de l'athlète dérive avec la mesure pas à pas : jusqu'à −234 m sur un 200 m en panoramique.)
      const distAt = (tt) => {
        let a = passages[0];
        let b = passages[1];
        for (let i = 1; i < passages.length - 1 && tt > passages[i].t; i++) [a, b] = [passages[i], passages[i + 1]];
        return a.d + ((b.d - a.d) * (tt - a.t)) / (b.t - a.t);
      };
      for (const c of moving) c.X = distAt(midContact(c));
    }
    distancesKnown = true;
  }
  // Course sur piste filmée d'un point fixe par une caméra qui pivote : la forme connue de la piste et les
  // temps de passage donnent la position de l'athlète le long de son couloir à chaque instant (js/track.js),
  // donc une vitesse continue. La longueur de chaque pas = vitesse à cet instant × durée d'un pas.
  let trackFit = null;
  if (!calibrated && splits && opts.track && body) {
    const path = racePath(opts.track.race, opts.track.lane);
    const hx = averageSeries(hipL.x, hipR.x);
    const fit = solveTrackPositions({
      t,
      x: Float64Array.from(hx, (v, i) => (frames[i].pts ? v : NaN)),
      scale: Float64Array.from(body.scale, (v, i) => (frames[i].pts ? v : NaN)),
      passages,
      path,
      width: opts.width || 1920,
    });
    // Garde-fou : une fois lancé (3 s après le départ), un sprinteur reste proche de son allure de croisière.
    // Une courbe qui monte à 12 m/s puis tombe de moitié trahit un ajustement faux (zoom très fort, athlète
    // longtemps caché, repères approximatifs, piste non standard) : on ne l'affiche pas.
    let plausible = fit.ok;
    if (fit.ok) {
      const launched = [];
      for (let i = 0; i < n; i++) if (finite(fit.v[i]) && t[i] >= passages[0].t + 3) launched.push(fit.v[i]);
      const cruise = median(launched);
      plausible =
        launched.length > fps &&
        cruise > 2 &&
        Math.max(...launched) <= Math.min(12.5, 1.3 * cruise) &&
        Math.min(...launched) >= 0.6 * cruise;
    }
    if (fit.ok && !plausible) {
      warnings.push(
        inLang("Suivi le long de la piste écarté : la courbe de vitesse obtenue n'est pas plausible sur cette vidéo (zoom très fort, passage où tu es caché, repères approximatifs ou piste non standard). Les vitesses restent données par tronçon : ajoute des passages intermédiaires pour les détailler.", "Tracking along the track was discarded: the speed curve it gives isn't plausible on this video (very strong zoom, moments when you are hidden, approximate marks or a non-standard track). Speeds are still given per section: add intermediate splits for more detail.")
      );
    } else if (fit.ok) {
      trackFit = fit;
      hipX.set(fit.s);
      // Durée d'un pas lissée sur 5 pas : à 50 i/s, la durée d'un seul pas est connue à 10 % près.
      const times = steps.map((st, i) => median(steps.slice(Math.max(0, i - 2), i + 3).filter((q) => !q.hidden).map((q) => q.time)));
      steps.forEach((st, i) => {
        const v = interpAt(fit.v, t, st.t);
        if (!(finite(v) && v > 0)) return;
        st.segSpeed = v;
        st.length = v * (st.hidden ? st.time : finite(times[i]) ? times[i] : st.time);
        st.estimated = true;
      });
      for (const c of moving) {
        const d = interpAt(fit.s, t, c.tdKnown && c.toKnown ? (c.td + c.to) / 2 : c.td);
        if (finite(d)) c.X = d; // position = distance depuis le départ
      }
    } else if (fit.reason) {
      warnings.push(inLang(`Suivi le long de la piste impossible : ${fit.reason} Les vitesses restent données par tronçon.`, `Tracking along the track isn't possible: ${fit.reason} Speeds are still given per section.`));
    }
  }
  if (!distancesKnown) {
    for (const st of steps) st.length = NaN;
    hipX.fill(NaN);
  }
  for (const st of steps) st.speed = st.estimated ? st.segSpeed : st.length / st.time;

  const medTime = median(steps.filter((s) => !s.hidden).map((s) => s.time));
  for (const s of steps) {
    if (s.hidden) {
      const h = s.hidden;
      s.flags.push(h.n === 2 ? inLang('1 appui non vu', '1 contact not seen') : inLang(`${h.n - 1} appuis non vus`, `${h.n - 1} contacts not seen`));
      continue;
    }
    if (finite(medTime) && s.time > 1.6 * medTime) s.flags.push(inLang('appui manqué ?', 'missed contact?'));
    if (finite(medTime) && s.time < 0.6 * medTime) s.flags.push(inLang('appui en trop ?', 'extra contact?'));
    if (finite(s.time) && (s.time < 0.12 || s.time > 0.6)) s.flags.push(inLang('durée douteuse', 'doubtful duration'));
  }
  // Couloirs, ou échelle calée sur des temps de passage : la place du bassin est connue à chaque image, et avec elle la
  // vitesse pendant chaque pas. Un pied qui avance bien plus vite ou bien plus lentement que lui trahit un appui vu deux
  // fois, manqué ou mal placé (les couloirs seuls placent les pieds assez bien pour en juger).
  const scaled = !!splits && finite(scaleCorrection) && !trackFit;
  if ((lanes && distancesKnown) || scaled) {
    for (let i = 0; i < moving.length - 1; i++) {
      const s = moving[i + 1].step;
      const [from, to] = [moving[i], moving[i + 1]].map((c) => (c.td + c.to) / 2);
      s.pace = (dir * (interpAt(hipX, t, to) - interpAt(hipX, t, from))) / s.span; // vitesse du bassin pendant ce pas
      if (s.hidden) continue;
      // C'est elle qu'on montre : une durée de pas se lit à une image près, soit déjà 7 % à 60 i/s.
      s.speed = finite(s.pace) ? s.pace : s.length / s.span;
      if (lanes && s.pace > 1 && !(Math.abs(Math.log(s.length / s.span / s.pace)) < 0.3)) s.flags.push(inLang('vitesse douteuse', 'doubtful speed'));
    }
  }
  // Un pas « valide » a une durée fiable (il compte pour la fréquence et les temps) ; sa longueur est
  // jugée à part (lengthOk) : une distance douteuse n'empêche pas de se fier à la cadence.
  const DIST_FLAGS = [inLang('distance douteuse', 'doubtful distance'), inLang('vitesse impossible', 'impossible speed')];
  for (const s of steps) {
    s.valid = finite(s.time) && s.flags.length === 0;
    if (s.hidden) continue;
    if (finite(s.length) && (s.length < 0.5 || s.length > 3.3)) s.flags.push(inLang('distance douteuse', 'doubtful distance'));
    // (Record du monde : environ 12,4 m/s en pointe. Entre des temps de passage, le pied aussi est jugé, pas le bassin seul.)
    else if (s.speed > 12.5 || (scaled && s.length / s.time > 12.5)) s.flags.push(inLang('vitesse impossible', 'impossible speed'));
  }
  // Distances d'après la taille de l'athlète : si une bonne part des pas sortent des longueurs humaines,
  // c'est le modèle qui ne convient pas à cette vidéo (caméra qui suit sur un virage, zoom, vue en biais).
  // On n'affiche alors aucune distance plutôt que des chiffres faux ; les temps de passage les donneront.
  let distanceUnreliable = false;
  if (!calibrated && !splits && distancesKnown) {
    // (Couloirs : seulement les pas de course, pas le piétinement avant le départ.)
    const judged = steps.filter((s) => (lanes ? !s.hidden && s.pace > 1 : s.valid) && finite(s.length));
    const bad = judged.filter((s) => s.flags.some((f) => DIST_FLAGS.includes(f))).length;
    if (judged.length >= 5 && bad > 0.3 * judged.length) {
      distanceUnreliable = true;
      distancesKnown = false;
      for (const s of steps) {
        s.length = NaN;
        s.speed = NaN;
        s.flags = s.flags.filter((f) => !DIST_FLAGS.includes(f));
      }
      hipX.fill(NaN);
    }
  }
  // Couloirs, ou échelle calée sur des temps de passage : la longueur d'un pas est mesurée même quand sa durée ne l'est pas
  // (pose ou décollage mal vus). Les moyennes comptent donc tous ces pas, chacun durant d'un milieu d'appui au suivant :
  // d'un pas à l'autre, les erreurs se compensent. En s'en tenant aux durées sûres, elles ne porteraient que sur une partie
  // de la course, ou sur aucun pas (départ filmé à 60 i/s).
  const medSpan = median(steps.filter((s) => !s.hidden).map((s) => s.span));
  const usual = (s) => s.span > 0.6 * medSpan && s.span < 1.6 * medSpan; // ni appui en trop, ni appui manqué
  for (const s of steps) {
    const seen = !s.hidden && !s.flags.length;
    const known = lanes ? seen && (finite(s.pace) ? s.pace > 1 : s.valid) : scaled ? seen && usual(s) : s.valid;
    s.lengthOk = known && finite(s.length) && !s.flags.some((f) => DIST_FLAGS.includes(f));
  }
  if (scaled) {
    evenOut(moving);
    for (let i = 1; i < moving.length; i++) moving[i].step.length = dir * (moving[i].X - moving[i - 1].X);
  }
  const lasting = lanes || scaled ? (s) => s.span : (s) => s.time;
  // Longueur des pas cachés. Avec une calibration au sol ou des couloirs, la distance parcourue pendant le trou est connue :
  // on la partage entre les pas. Sinon (échelle d'après la taille, caméra qui suit), elle est trop incertaine
  // sans voir l'athlète : on prolonge la vitesse des pas mesurés juste avant et juste après.
  steps.forEach((s, i) => {
    const h = s.hidden;
    if (!h) return;
    let len = NaN;
    if (s.estimated) len = s.segSpeed * h.time;
    else if (metric) len = s.length / h.n;
    else {
      const near = [];
      for (let d = 1; d <= 6 && near.length < 6; d++) {
        for (const q of [steps[i - d], steps[i + d]]) if (q?.lengthOk) near.push(q.length / lasting(q));
      }
      if (near.length >= 2) len = median(near) * h.time;
    }
    if (finite(len) && len > 0.5 && len < 3.3) {
      h.length = len;
      h.speed = len / h.time;
    }
  });
  const hidden = steps.filter((s) => s.hidden).map((s) => s.hidden);
  // Nombre de pas de la course : durée ÷ durée d'un pas, trou par trou. (Compter les appuis détectés
  // gonflerait le total quand le squelette voit deux fois le même appui, ce qui arrive à 50 i/s.)
  const totalSteps = Math.round(gaps.reduce((a, g, i) => a + (counts[i] >= 3 ? counts[i] : finite(units[i]) ? g / units[i] : 1), 0));
  const valid = steps.filter((s) => s.valid);
  const [firstMark, lastMark] = scaled ? [passages[0], passages[passages.length - 1]] : [];
  const measuredSteps = steps.filter((s) => s.lengthOk && (!scaled || (s.t >= firstMark.t && s.t <= lastMark.t)));

  // Vitesse « instantanée » des hanches. Pente sur ~0,2 s (environ un pas) : on garde la tendance,
  // pas l'oscillation à chaque appui.
  const hipV = trackFit ? Array.from(trackFit.v) : localSlope(hipX, t, Math.max(2, Math.round(0.1 * fps))).map((v) => dir * v);
  const speedCurve = Array.from(t, (ti, i) => ({ t: ti, v: hipV[i] })).filter((p) => finite(p.v) && p.v > 0);

  // Vitesse max sur une foulée (2 pas consécutifs : gomme l'asymétrie gauche/droite).
  let vmax = NaN;
  for (let i = 0; i < steps.length - 1; i++) {
    const a = steps[i];
    const b = steps[i + 1];
    if (!a.lengthOk || !b.lengthOk) continue;
    const v = (a.length + b.length) / (lasting(a) + lasting(b));
    if (v > 12.5) continue;
    if (!finite(vmax) || v > vmax) vmax = v;
  }

  // Longueurs estimées d'après les passages : vitesses = celles des tronçons (moyenne pondérée par le temps,
  // max = tronçon le plus rapide, seulement s'il y a plusieurs tronçons).
  const estimated = !!splits && steps.some((st) => st.estimated);
  const splitSpeed = splits ? splits.reduce((a, sp) => a + Math.abs(sp.to - sp.from), 0) / splits.reduce((a, sp) => a + sp.time, 0) : NaN;
  // Pas mesurés un à un : durée d'un pas = longueur ÷ vitesse du bassin pendant ces mêmes pas, l'une et l'autre à la même
  // échelle. (Lue sur les appuis, elle est moins sûre : le premier est souvent coupé par le début de la zone.) Des pas vus au
  // début du tronçon seulement, plus courts mais moins rapides, donnent ainsi la même durée que les autres.
  if (scaled) {
    for (const sp of splits) {
      const inside = measuredSteps.filter((s) => s.t >= sp.t0 && s.t <= sp.t1 && s.pace > 0);
      const sum = (f) => inside.reduce((a, s) => a + f(s), 0);
      if (inside.length) sp.stepTime = ((sum((s) => s.length) / sum((s) => s.pace * s.span)) * sum((s) => s.span)) / inside.length;
    }
  }
  // Durée typique d'un pas sur l'ensemble des tronçons (moyenne pondérée par le temps de chaque tronçon).
  const timed = splits ? splits.filter((sp) => finite(sp.stepTime)) : [];
  const splitStepTime = timed.length
    ? timed.reduce((a, sp) => a + sp.time, 0) / timed.reduce((a, sp) => a + sp.time / sp.stepTime, 0)
    : NaN;
  const fastest = splits ? Math.max(...splits.map((sp) => sp.speed)) : NaN;
  if (estimated || scaled) vmax = splits.length > 1 ? fastest : NaN;
  // Quand la position est connue à chaque image (suivi le long de la piste, couloirs, échelle calée sur des temps de
  // passage) : vitesse max tenue sur 1 s (moyenne glissante de la courbe), plus sûre que deux pas dont la durée n'est connue
  // qu'à une image près.
  let vmaxAt = null;
  if (trackFit || scaled || (lanes && distancesKnown)) {
    // (Entre des repères : mètres parcourus depuis le premier.)
    const x0 = scaled ? interpAt(hipX, t, firstMark.t) : 0;
    const pos = trackFit ? trackFit.s : scaled ? hipX.map((x) => dir * (x - x0)) : hipX;
    const between = (i) => !scaled || (t[i] >= firstMark.t && t[i] <= lastMark.t);
    const w = Math.max(1, Math.round(0.5 * fps));
    let held = null;
    for (let i = w; i < n - w; i++) {
      if (!finite(pos[i - w]) || !finite(pos[i + w]) || !between(i - w) || !between(i + w)) continue;
      const v = (pos[i + w] - pos[i - w]) / (t[i + w] - t[i - w]);
      // (L'athlète peut être caché au milieu de cette seconde.)
      const d = finite(pos[i]) ? pos[i] : (pos[i - w] + pos[i + w]) / 2;
      if (v <= 12.5 && !(held && v <= held.v)) held = { v, at: { t: t[i], d } };
    }
    // (Entre des repères, une vitesse max plus basse que celle d'un tronçon voudrait dire que le plus rapide n'a pas été vu.)
    if (scaled && !(held?.v >= fastest)) held = null;
    if (scaled && held) held.at.d = firstMark.d + Math.sign(lastMark.d - firstMark.d) * held.at.d;
    // (Moins d'une seconde visible : on garde la vitesse sur deux pas, ou celle du tronçon le plus rapide.)
    if (held || trackFit) {
      vmax = held ? held.v : NaN;
      vmaxAt = held ? held.at : null;
    }
  }

  const sumLen = measuredSteps.reduce((s, x) => s + x.length, 0);
  const sumLenTime = measuredSteps.reduce((s, x) => s + lasting(x), 0);
  // Durée des pas : ceux dont elle est sûre ; avec les couloirs, les mêmes que pour la longueur.
  const timedSteps = lanes && measuredSteps.length ? measuredSteps : valid;
  const sumTime = timedSteps.reduce((s, x) => s + lasting(x), 0);
  const summary = {
    calibrated,
    mode: calibrated ? 'repères' : lanes ? 'couloirs' : trackFit ? 'piste' : splits ? 'passages' : 'taille',
    // Suivi le long de la piste : qualité de l'ajustement (0 à 1), caméra retrouvée, où la vitesse max est atteinte.
    track: trackFit
      ? { ...opts.track, quality: trackFit.quality, camera: trackFit.camera, residual: trackFit.residual, hint: trackFit.hint || null, vmaxAt, passages: passages.length }
      : null,
    // Couloirs : où passe la course (m, dans le repère de la caméra), pour dessiner les distances sur la vidéo.
    // tips : nombre d'appuis placés à la pointe de la chaussure, lue dans l'image.
    lanes: lanes ? { ...lanes.run(), vmaxAt, tips: tipsRead } : null,
    frontal,
    fps,
    frames: n,
    detectedRatio,
    contacts: moving.length,
    validSteps: valid.length,
    measuredLengths: measuredSteps.length,
    countedSteps: lanes || scaled ? measuredSteps.length : valid.length, // ceux qui comptent dans les moyennes
    measuredDistance: sumLen, // celle des pas qui comptent dans les moyennes
    distanceUnreliable,
    totalSteps,
    hiddenSteps: hidden.reduce((a, h) => a + h.n, 0),
    hiddenTime: hidden.reduce((a, h) => a + h.n * h.time, 0),
    // (Avec les temps de passage : durée typique des tronçons, la même que pour la longueur des pas. Distance et temps sont
    // connus : la vitesse moyenne ne dépend pas des pas mesurés.)
    stepLength: scaled ? splitSpeed * splitStepTime : measuredSteps.length ? sumLen / measuredSteps.length : NaN,
    stepTime: splits ? splitStepTime : timedSteps.length ? sumTime / timedSteps.length : NaN,
    frequency: splits ? 1 / splitStepTime : timedSteps.length ? timedSteps.length / sumTime : NaN,
    speed: splits ? splitSpeed : sumLenTime ? sumLen / sumLenTime : NaN,
    estimated,
    vmax,
    vmaxAt,
    contactTime: mean(moving.map((c) => c.contactTime)),
    flightTime: mean(valid.map((s) => s.flightTime)),
    distance: splits
      ? Math.abs(passages[passages.length - 1].d - passages[0].d)
      : distancesKnown
        ? Math.abs(moving[moving.length - 1].X - moving[0].X)
        : NaN,
    splits,
    scaleCorrection,
  };

  // Remarques propres à cette course. (Cadence de la vidéo, part de la course où l'athlète est vu, repère
  // de distance : c'est la note de confiance qui les explique, mesure par mesure.)
  if (calibrated && Array.isArray(opts.zone)) {
    const [z0, z1] = opts.zone;
    const out = moving.filter((c) => c.X < Math.min(z0, z1) - 1 || c.X > Math.max(z0, z1) + 1).length;
    if (out) {
      warnings.push(
        out === 1
          ? inLang('1 appui est hors de la zone calibrée : sa distance est moins fiable.', '1 contact is outside the calibrated area: its distance is less reliable.')
          : inLang(`${out} appuis sont hors de la zone calibrée : leurs distances sont moins fiables.`, `${out} contacts are outside the calibrated area: their distances are less reliable.`)
      );
    }
  }
  if (!calibrated) {
    if (frontal && !splits) {
      warnings.push(
        inLang("Vue de face ou en biais : la longueur des pas et la vitesse ne se mesurent pas d'après la taille de l'athlète. Ajoute au moins deux temps de passage à des repères connus (étape 3) pour les obtenir.", "Filmed from the front or at an angle: step length and speed can't be measured from the athlete's height. Add at least two split times at known marks (step 3) to get them.")
      );
    } else if (frontal) {
      warnings.push(inLang("Vue de face : longueur de chaque pas estimée = vitesse moyenne du tronçon × durée du pas.", 'Filmed from the front: the length of each step is estimated as average speed over the section × step time.'));
    } else if (distanceUnreliable) {
      warnings.push(
        lanes
          ? inLang("Longueurs et vitesses non affichées : d'après les couloirs, trop de pas auraient une longueur impossible. Vérifie que les lignes jaunes suivent celles de la piste, ou règle-les à la main (étape 3).", 'Lengths and speeds not shown: according to the lanes, too many steps would have an impossible length. Check that the yellow lines follow those on the track, or set them by hand (step 3).')
          : inLang("Longueurs et vitesses non affichées : sur cette vidéo (caméra qui suit, virage ou zoom), elles ne se mesurent pas d'après ta taille. Ajoute des temps de passage à des repères connus (étape 3) : départ, sortie de virage, arrivée.", "Lengths and speeds not shown: on this video (moving camera, bend or zoom), they can't be measured from your height. Add split times at known marks (step 3): start, end of bend, finish.")
      );
    } else if (finite(scaleCorrection) && Math.abs(scaleCorrection - 1) > 0.1) {
      warnings.push(
        inLang(`Les temps de passage ont corrigé l'échelle de ${Math.round((scaleCorrection - 1) * 100)} % par rapport à la taille de l'athlète : vérifie la taille saisie et les distances des repères.`, `The split times corrected the scale by ${Math.round((scaleCorrection - 1) * 100)}% compared with the athlete's height: check the height you entered and the distances of the marks.`)
      );
    }
  }
  const flagged = steps.filter((s) => s.flags.length && !s.hidden).length;
  if (flagged && !distanceUnreliable) {
    warnings.push(
      flagged === 1
        ? inLang('1 pas douteux est écarté des moyennes (signalé dans le tableau).', '1 doubtful step is left out of the averages (flagged in the table).')
        : inLang(`${flagged} pas douteux sont écartés des moyennes (signalés dans le tableau).`, `${flagged} doubtful steps are left out of the averages (flagged in the table).`)
    );
  }

  // Technique à la pose du pied (vue de côté). Échelle : calibration, ou longueur des jambes corrigée
  // par les temps de passage ; phase de course d'après la vitesse des hanches ou celle des tronçons.
  const kScale = finite(scaleCorrection) ? scaleCorrection : 1;
  const pxPerM = calibrated ? (i, x) => pxPerMeter(x, laneY) : lanes ? lanes.pxPerMeter : (i) => body.scale[i] / kScale;
  const coarseSpeed = !speedCurve.length && !!splits && splits.length >= 2;
  const speedAt = speedCurve.length
    ? (tt) => interpAt(hipV, t, tt)
    : coarseSpeed
      ? (tt) => (splits.find((sp) => tt >= sp.t0 && tt <= sp.t1) || {}).speed ?? NaN
      : () => NaN;
  // Ligne d'arrivée : le repère placé à la distance de la course choisie (bouton « Arrivée »).
  const finishD = opts.track ? racePath(opts.track.race, opts.track.lane).D : NaN;
  const finishAt = passages.find((q) => Math.abs(q.d - finishD) < 0.5)?.t ?? NaN;
  const camShift = frames.filter((f) => f.cam).map((f) => Math.hypot(f.cam.Ux, f.cam.Uy));
  const legRef = median(frames.filter((f) => f.pts).map((f) => Math.abs(f.pts[LM.L_HIP * 3 + 1] - f.pts[LM.L_ANKLE * 3 + 1])));
  const panning = camShift.length > 0 && Math.max(...camShift) > 3 * legRef;
  const technique = measureTechnique(frames, moving, { fps, pxPerMeter: pxPerM, speedAt, coarseSpeed, finishAt, frontal, panning });

  const confidence = rateConfidence({ s: summary, technique, panning, flagged, steps });
  return { ok: true, contacts: moving, allContacts: contacts, steps, hidden, speedCurve, summary, warnings, technique, confidence };
}

/**
 * Les pieds ne suivent pas la même ligne : filmé de biais, l'un paraît toujours plus loin que l'autre, et un pas sur deux
 * semble trop long. La moyenne d'un appui avec ses deux voisins (1-2-1) annule cet écart, sans changer ni la longueur
 * moyenne ni son évolution. Une vraie différence entre gauche et droite disparaît avec lui : elle ne se mesure pas ainsi.
 * (Seulement entre des pas sûrs : un appui en trop ou manqué fausserait ses voisins.)
 */
function evenOut(contacts) {
  const X = contacts.map((c) => c.X);
  const linked = (i) => !!contacts[i]?.step?.lengthOk; // pas sûr entre l'appui i - 1 et l'appui i
  const off = X.map((x, i) => (linked(i) && linked(i + 1) ? (2 * x - X[i - 1] - X[i + 1]) / 4 : NaN));
  contacts.forEach((c, i) => {
    // Au bout d'une suite de pas sûrs : l'écart du voisin, en sens contraire.
    if (finite(off[i])) c.X -= off[i];
    else if (linked(i + 1) && finite(off[i + 1])) c.X += off[i + 1];
    else if (linked(i) && finite(off[i - 1])) c.X += off[i - 1];
  });
}

/** Milieu de l'appui, ou sa pose quand son décollage n'est pas vu. */
const midContact = (c) => (c.tdKnown && c.toKnown ? (c.td + c.to) / 2 : c.td);

/**
 * Durée typique d'un pas entre deux instants, par comptage : temps entre le premier et le dernier appui divisé par le
 * nombre de pas, les pas manqués étant déduits de la durée des trous. Insensible à l'alternance gauche / droite des
 * erreurs de mesure comme aux appuis perdus pendant le suivi. (NaN à moins de trois appuis.)
 */
function countedStepTime(contacts, t0, t1) {
  const ts = contacts.map(midContact).filter((m) => m >= t0 && m <= t1);
  if (ts.length < 3) return NaN;
  const gaps = ts.slice(1).map((m, i) => m - ts[i]);
  const g0 = median(gaps);
  const pairs = [];
  for (let i = 0; i + 1 < gaps.length; i++) {
    if (gaps[i] < 1.6 * g0 && gaps[i + 1] < 1.6 * g0) pairs.push((gaps[i] + gaps[i + 1]) / 2);
  }
  const unit = pairs.length >= 3 ? median(pairs) : g0;
  // Numéro de pas de chaque appui (un trou de 2 pas compte 2), puis pente de la droite instant = f(numéro) : tous les
  // appuis comptent, les erreurs aux extrémités se lissent. (Un appui détecté beaucoup trop tôt après le précédent est un
  // doublon : il ne compte pas.)
  const idx = [0];
  for (const g of gaps) idx.push(idx[idx.length - 1] + Math.round(g / unit));
  const mi = mean(idx);
  const mt = mean(ts);
  let num = 0;
  let den = 0;
  idx.forEach((k, i) => {
    num += (k - mi) * (ts[i] - mt);
    den += (k - mi) ** 2;
  });
  return den > 0 ? num / den : NaN;
}

/**
 * Note de confiance de 1 à 5 pour chaque famille de mesures, avec ce qui la limite.
 * 5 : mesure directe dans de bonnes conditions ; 3 : bon ordre de grandeur ; 1 : indicatif seulement.
 */
function rateConfidence({ s, technique, panning, flagged, steps }) {
  const rate = (label, base, rules) => {
    if (base == null) return { label, score: null, why: [] };
    // 0 : la mesure n'est pas donnée du tout sur cette vidéo (avec la raison).
    if (base === 0) return { label, score: 0, why: rules.filter(([c, , text]) => c && text).map((r) => r[2]) };
    let score = base;
    const why = [];
    for (const [cond, cost, text] of rules) {
      if (!cond) continue;
      score -= cost;
      if (text) why.push(text);
    }
    return { label, score: Math.min(5, Math.max(1, Math.round(score))), why };
  };
  const ms = Math.round(1000 / s.fps);
  const unseen = 1 - s.detectedRatio;
  const lost = [unseen > 0.2, 1, inLang(`athlète non vu sur ${Math.round(unseen * 100)} % de la course`, `athlete not seen for ${Math.round(unseen * 100)}% of the race`)];
  const fewIf = (n) => [n < 6, 1, inLang('peu de pas mesurés', 'few steps measured')];
  const doubtful = [flagged > 0.25 * steps.length, 1, inLang('beaucoup de pas douteux', 'many doubtful steps')];

  const cadence = rate(inLang('Fréquence et durée des pas', 'Step frequency and step time'), 5, [
    [s.fps < 100, 1, inLang(`${Math.round(s.fps)} i/s : chaque appui est daté à ${ms} ms près`, `${Math.round(s.fps)} fps: each contact is timed to within ${ms} ms`)],
    fewIf(s.countedSteps), lost, doubtful,
  ]);
  const timing = rate(inLang('Temps de contact et de vol', 'Contact and flight time'), s.fps >= 200 ? 5 : s.fps >= 100 ? 4 : s.fps >= 60 ? 2 : 1, [
    [s.fps < 100, 0, inLang(`une image dure ${ms} ms pour un contact d'environ 100 ms : filme à 120 ou 240 i/s`, `one frame lasts ${ms} ms for a contact of about 100 ms: film at 120 or 240 fps`)],
    [s.fps >= 100 && s.fps < 200, 0, inLang(`une image dure ${ms} ms`, `one frame lasts ${ms} ms`)],
    fewIf(s.validSteps),
  ]);
  const measured = Number.isFinite(s.stepLength);
  const trackBase = s.track ? (s.track.quality >= 0.5 ? (s.track.passages >= 3 ? 4 : 3) : 2) : null;
  const known = s.calibrated || s.mode === 'couloirs'; // échelle mesurée sur la piste
  const distBase = s.distanceUnreliable ? 0 : !measured ? null : s.calibrated ? 5 : s.mode === 'couloirs' ? 4 : s.track ? trackBase : s.mode === 'passages' ? (s.estimated ? 3 : 4) : panning ? 2 : 3;
  const distWhy = s.calibrated
    ? null
    : s.distanceUnreliable
      ? s.mode === 'couloirs'
        ? inLang('les couloirs trouvés donnent des pas impossibles', 'the lanes found give impossible steps')
        : inLang('non mesurables ici sans temps de passage (caméra qui suit, virage ou zoom)', "can't be measured here without split times (moving camera, bend or zoom)")
      : s.mode === 'couloirs'
        ? inLang('mesurées sur les lignes des couloirs (quelques % près)', 'measured on the lane lines (within a few %)')
      : s.mode === 'piste'
        ? inLang('vitesse suivie le long de la piste, d’après sa géométrie et tes temps de passage (caméra qui pivote d’un point fixe)', 'speed tracked along the track, based on its geometry and your split times (camera turning on one spot)')
      : s.mode === 'passages'
        ? s.estimated
        ? inLang('longueur moyenne par tronçon (vitesse × durée d’un pas), pas mesurée pas à pas', 'average length per section (speed × step time), not measured step by step')
        : inLang('échelle calée sur tes temps de passage', 'scaled from your split times')
      : panning
        ? inLang('caméra qui suit, sans repère de distance : ajoute des temps de passage', 'moving camera with no distance mark: add split times')
        : inLang('échelle d’après ta taille (±5 à 10 %)', 'scaled from your height (±5 to 10%)');
  const distance = rate(inLang('Longueur de pas et vitesse', 'Step length and speed'), distBase, [
    [!!distWhy, 0, distWhy],
    [!s.splits && lost[0], 1, lost[2]],
    fewIf(s.countedSteps),
  ]);
  const bySection = !!s.splits && !s.track && !s.vmaxAt; // vitesse du tronçon le plus rapide
  const onVideo = !s.track && !bySection; // mesurée sur la vidéo elle-même
  const vmax = rate(
    inLang('Vitesse max', 'Top speed'),
    !Number.isFinite(s.vmax) ? null : s.track ? Math.max(2, trackBase - 1) : bySection ? (s.splits.length >= 4 ? 3 : 2) : distBase || null,
    [
      [bySection, 0, inLang('vitesse du tronçon le plus rapide : un pic plus court n’est pas vu', 'speed over the fastest section: a shorter peak is not seen')],
      [!!s.track, 0, inLang('vitesse tenue sur 1 s, lue sur la courbe de la piste : ajoute un passage intermédiaire pour l’affermir', 'speed held for 1 s, read from the track curve: add an intermediate split to make it firmer')],
      [onVideo && !!distWhy, 0, distWhy],
      [onVideo && !s.vmaxAt && s.fps < 100, 1, inLang(`durée de 2 pas connue à ${ms} ms près`, `duration of 2 steps known to within ${ms} ms`)],
      [onVideo && !!s.vmaxAt, 0, inLang('vitesse tenue sur 1 s', 'speed held for 1 s')],
      [onVideo && lost[0], 1, lost[2]],
    ]
  );
  const tech = rate(inLang('Technique à la pose du pied', 'Technique at touchdown'), technique?.available ? (technique.anglesPrecise ? 4 : 2) : null, [
    [!technique?.anglesPrecise, 0, inLang(`à ${Math.round(s.fps)} i/s, l'instant de la pose est flou : angles des jambes indicatifs`, `at ${Math.round(s.fps)} fps, the moment of touchdown is blurred: leg angles are indicative`)],
    [known, -1, null],
    [(technique?.measured ?? 0) < 6, 1, inLang('peu d’appuis mesurés', 'few contacts measured')],
  ]);
  const items = { cadence, timing, distance, vmax, technique: tech };
  const rated = Object.values(items).filter((x) => x.score);
  const global = rated.length ? Math.round(rated.reduce((a, x) => a + x.score, 0) / rated.length) : null;
  return { global, items };
}

/** Valeur d'une série au temps tt (interpolation linéaire entre les images voisines). */
function interpAt(series, t, tt) {
  const n = t.length;
  if (!n || tt < t[0] || tt > t[n - 1]) return NaN;
  let i = 1;
  while (i < n - 1 && t[i] < tt) i++;
  const a = series[i - 1];
  const b = series[i];
  if (!finite(a) || !finite(b)) return finite(a) ? a : b;
  return a + ((b - a) * (tt - t[i - 1])) / (t[i] - t[i - 1]);
}

/** Prolonge les bords d'une série (NaN au début / à la fin) avec la première / dernière valeur connue. */
function extendEdges(arr) {
  const first = arr.findIndex(finite);
  if (first < 0) return arr;
  let last = arr.length - 1;
  while (!finite(arr[last])) last--;
  for (let i = 0; i < first; i++) arr[i] = arr[first];
  for (let i = last + 1; i < arr.length; i++) arr[i] = arr[last];
  return arr;
}

/**
 * Repère lié à l'athlète, pour le mode sans calibration (caméra fixe ou mobile, images déjà stabilisées) :
 *  - échelle image par image d'après la longueur des jambes (cuisse + jambe ≈ 0,49 × taille) ;
 *  - direction de course = déplacement global des hanches à l'image ;
 *  - position des hanches intégrée pas à pas (insensible aux changements d'échelle).
 * Un point (x, y) de l'image i est exprimé par rapport aux hanches, à l'échelle de l'image i.
 */
function bodyFrame(frames, t, fps, hipL, hipR, height, panning) {
  const n = frames.length;
  const leg = new Float64Array(n).fill(NaN);
  frames.forEach((f, i) => {
    const p = f.pts;
    if (!p) return;
    let best = NaN;
    for (const [h, k, a] of [[LM.L_HIP, LM.L_KNEE, LM.L_ANKLE], [LM.R_HIP, LM.R_KNEE, LM.R_ANKLE]]) {
      if (Math.min(p[h * 3 + 2], p[k * 3 + 2], p[a * 3 + 2]) < 0.5) continue;
      const len =
        Math.hypot(p[h * 3] - p[k * 3], p[h * 3 + 1] - p[k * 3 + 1]) +
        Math.hypot(p[k * 3] - p[a * 3], p[k * 3 + 1] - p[a * 3 + 1]);
      if (!finite(best) || len > best) best = len; // la jambe la moins raccourcie par la perspective
    }
    leg[i] = best;
  });
  const legs = Array.from(leg).filter(finite).sort((a, b) => a - b);
  if (legs.length < 5 || percentileSorted(legs, 0.5) < 5) return null;
  // 75e centile sur ±0,4 s : vue en biais, les jambes paraissent souvent raccourcies quand elles
  // balancent ; on retient plutôt les images où elles sont dépliées dans le plan de l'image.
  // (Les longues absences de détection sont comblées par interpolation, sinon tout ce qui suit serait perdu.)
  const smooth = extendEdges(fillGaps(rollingPercentile(leg, Math.max(2, Math.round(0.4 * fps)), 0.75), n));
  const scale = smooth.map((l) => l / (LEG_RATIO * height)); // pixels par mètre

  const hx = extendEdges(fillGaps(averageSeries(hipL.x, hipR.x), n));
  const hy = extendEdges(fillGaps(averageSeries(hipL.y, hipR.y), n));
  const seen = [];
  for (let i = 0; i < n; i++) if (frames[i].pts) seen.push(i);
  const a = seen[0];
  const b = seen[seen.length - 1];
  let u = [1, 0];
  const dx = hx[b] - hx[a];
  const dy = hy[b] - hy[a];
  const L = Math.hypot(dx, dy);
  if (L > 0.5 * percentileSorted(legs, 0.5)) u = [dx / L, dy / L];
  const nrm = [-u[1], u[0]];

  // Caméra qui pivote pour suivre l'athlète depuis un point fixe : quand il n'est pas en face,
  // il est plus loin (il paraît plus petit) ET vu en biais (ses pas paraissent plus courts).
  // Les deux effets valent cos θ : cos θ = échelle / échelle maximale (moment où il passe en face).
  const smax = percentileSorted(Array.from(scale).sort((a, b) => a - b), 0.95);
  const cosT = scale.map((sc) => (panning ? Math.min(1, Math.max(0.4, sc / smax)) : 1));

  const HX = new Float64Array(n);
  const HV = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const ddx = hx[i] - hx[i - 1];
    const ddy = hy[i] - hy[i - 1];
    const dX = (ddx * u[0] + ddy * u[1]) / (scale[i] * cosT[i]);
    const dV = (ddx * nrm[0] + ddy * nrm[1]) / scale[i];
    HX[i] = HX[i - 1] + (finite(dX) ? dX : 0);
    HV[i] = HV[i - 1] + (finite(dV) ? dV : 0);
  }

  // Course surtout verticale à l'image : l'athlète vient vers la caméra (ou s'en éloigne).
  const frontal = Math.abs(u[1]) > 0.6;

  const project = (x, y, i) => {
    if (!finite(hx[i]) || !finite(scale[i])) return null;
    const rx = x - hx[i];
    const ry = y - hy[i];
    return [
      HX[i] + (rx * u[0] + ry * u[1]) / (scale[i] * cosT[i]),
      0,
      HV[i] + (rx * nrm[0] + ry * nrm[1]) / scale[i],
    ];
  };
  return { scale, u, HX, project, frontal };
}

const tipsKnown = new WeakMap(); // morceaux d'image d'une analyse → pointes déjà lues

/**
 * Repère de la piste, quand la caméra est calée sur les couloirs (js/lanes.js) : X le long de la course, Y vers la caméra,
 * Z vers le haut, en mètres. Un point du squelette est lu dans le plan vertical de la course (à `line` mètres de la
 * première ligne) ; un pied posé, à 3 cm du sol.
 */
function laneFrame(frames, cams) {
  const cam = frames.map((f) => cams.get(f.i) || null);
  if (!cam.some(Boolean)) return null;
  // Les squelettes reçus sont stabilisés (voir stabilizeFrames) : retour aux pixels de l'image i.
  const raw = (x, y, i) => {
    const c = frames[i].cam;
    return c ? [(x - c.Ux) / c.S, (y - c.Uy) / c.S] : [x, y];
  };
  const TOE = 0.03;
  // Pied le plus bas de chaque image : au sol une fois sur deux ; en l'air, il paraît plus loin que la course.
  const across = [];
  frames.forEach((f, i) => {
    if (!cam[i] || !f.pts) return;
    const [l, r] = [LM.L_TOE * 3, LM.R_TOE * 3];
    const k = f.pts[l + 1] > f.pts[r + 1] ? l : r;
    const g = onGround(cam[i], ...raw(f.pts[k], f.pts[k + 1], i), TOE);
    if (g) across.push(g[1]);
  });
  let line = percentileSorted(across.sort((a, b) => a - b), 0.65);
  let origin = 0;
  let sense = 1;
  const project = (x, y, i) => {
    const p = cam[i] && onRunPlane(cam[i], ...raw(x, y, i), line);
    return p ? [p[0], line, -p[1]] : null;
  };
  /** Place d'un pied posé : la médiane sur les images de l'appui. */
  const foot = (c) => {
    const at = [];
    for (let i = c.s; i <= c.e; i++) {
      const p = frames[i].pts;
      if (!cam[i] || !p) continue;
      // (Le squelette inverse parfois les jambes : le pied posé est celui qui est à la place de l'appui.)
      const off = (k) => Math.hypot(p[k * 3] - c.px, p[k * 3 + 1] - c.py);
      const k = (off(LM.R_TOE) < off(LM.L_TOE) ? LM.R_TOE : LM.L_TOE) * 3;
      const g = onGround(cam[i], ...raw(p[k], p[k + 1], i), TOE);
      if (g && Math.abs(g[0] - c.X) < 0.5) at.push(g);
    }
    return at.length ? { X: median(at.map((g) => g[0])), Y: median(at.map((g) => g[1])) } : {};
  };
  return {
    project,
    foot,
    /** De la pointe du squelette à celle de la chaussure, lue dans l'image : nombre de pointes lues (voir js/toe.js). */
    tips(contacts, toes) {
      if (!tipsKnown.has(toes)) tipsKnown.set(toes, new Map());
      return placeToes(contacts, (c) => {
        const seen = [];
        for (let i = c.s; i <= c.e; i++) {
          const patches = toes.get(frames[i].i);
          if (cam[i] && patches) seen.push({ cam: cam[i], patches });
        }
        return seen;
      }, tipsKnown.get(toes));
    },
    /** La course passe au milieu des appuis trouvés. */
    settle(contacts) {
      const y = median(contacts.map((c) => foot(c).Y));
      if (finite(y)) line = y;
    },
    orient(contacts) {
      origin = contacts[0].X;
      sense = Math.sign(contacts[contacts.length - 1].X - origin) || 1;
    },
    /** Distance depuis le premier appui, dans le sens de la course. */
    along: (X) => sense * (X - origin),
    run: () => ({ line, origin, sense }),
    /** Pixels (images stabilisées) pour un mètre le long de la course, là où est le point x de l'image i. */
    pxPerMeter(i, x) {
      const c = cam[i];
      if (!c || !frames[i].pts) return NaN;
      const hip = (frames[i].pts[LM.L_HIP * 3 + 1] + frames[i].pts[LM.R_HIP * 3 + 1]) / 2;
      const g = onRunPlane(c, ...raw(x, hip, i), line);
      const a = g && seenAt(c, g[0] - 0.5, line, g[1]);
      const b = g && seenAt(c, g[0] + 0.5, line, g[1]);
      return a && b ? (frames[i].cam?.S ?? 1) * Math.hypot(b[0] - a[0], b[1] - a[1]) : NaN;
    },
  };
}

/**
 * Stabilisation : ramène les points de chaque image dans le repère de l'image de référence,
 * grâce au mouvement de caméra estimé (frame.cam = { S, Ux, Uy } : p_ref = S·p + U).
 */
export function stabilizeFrames(frames) {
  return frames.map((f) => {
    if (!f.pts || !f.cam) return f;
    const { S, Ux, Uy } = f.cam;
    const pts = Float32Array.from(f.pts);
    for (let k = 0; k < 33; k++) {
      pts[k * 3] = S * f.pts[k * 3] + Ux;
      pts[k * 3 + 1] = S * f.pts[k * 3 + 1] + Uy;
    }
    return { ...f, pts };
  });
}

const CSV_HEAD = {
  fr: [
    'appui', 'pied', 'pose_s', 'decollage_s', 'contact_ms', 'position_m', 'vol_avant_ms', 'longueur_pas_m', 'duree_pas_s',
    'frequence_hz', 'vitesse_ms', 'phase', 'pied_devant_cm', 'part_appui_devant_pct', 'tibia_deg', 'tronc_deg', 'cuisse_libre_deg',
    'genou_pose_deg', 'genou_min_deg', 'retour_talon_pct', 'oscillation_bassin_cm', 'coude_deg', 'balancement_bras_pct', 'remarques',
  ],
  en: [
    'contact', 'foot', 'touchdown_s', 'toe_off_s', 'contact_ms', 'position_m', 'flight_before_ms', 'step_length_m', 'step_time_s',
    'frequency_hz', 'speed_ms', 'phase', 'foot_ahead_cm', 'contact_share_ahead_pct', 'shin_deg', 'trunk_deg', 'swing_thigh_deg',
    'knee_touchdown_deg', 'knee_min_deg', 'heel_recovery_pct', 'pelvis_oscillation_cm', 'elbow_deg', 'arm_swing_pct', 'notes',
  ],
};
// (Codes de l'analyse, écrits tels quels dans l'export français.)
const CSV_CODES = { G: 'L', D: 'R', fin: 'end', apres: 'after' };

/** Export CSV, pour Excel dans la langue de l'app : « ; » et virgule décimale en français, « , » et point en anglais. */
export function toCSV(result) {
  const f = (v, d) => (finite(v) ? v.toFixed(d).replace('.', LANG === 'fr' ? ',' : '.') : '');
  // Chaque ligne = un appui ; les colonnes « pas » décrivent le pas qui arrive sur cet appui.
  const rows = [CSV_HEAD[LANG]];
  const code = (v) => (LANG === 'fr' ? v : CSV_CODES[v] ?? v);
  for (const c of result.contacts) {
    const s = c.step;
    rows.push([
      c.index, code(c.foot), f(c.tdFine ?? c.td, 3), f(c.toFine ?? c.to, 3), f(c.contactTime * 1000, 0), f(c.X, 2),
      s ? f(s.flightTime * 1000, 0) : '', s ? f(s.length, 2) : '', s ? f(s.time, 3) : '',
      s ? f(s.freq, 2) : '', s ? f(s.speed, 2) : '',
      c.tech ? code(c.tech.phase) : '', c.tech ? f(c.tech.footAhead * 100, 0) : '', c.tech ? f(c.tech.footShare * 100, 0) : '',
      c.tech ? f(c.tech.shin, 1) : '', c.tech ? f(c.tech.trunk, 1) : '', c.tech ? f(c.tech.thigh, 1) : '',
      c.tech ? f(c.tech.kneeTd, 0) : '', c.tech ? f(c.tech.kneeMin, 0) : '', c.tech ? f(c.tech.heelRecovery * 100, 0) : '',
      c.tech ? f(c.tech.pelvisDrop * 100, 1) : '', c.tech ? f(c.tech.elbow, 0) : '', c.tech ? f(c.tech.armSwing * 100, 0) : '',
      s ? s.flags.join(' / ') : '',
    ]);
  }
  return rows.map((r) => r.join(LANG === 'fr' ? ';' : ',')).join('\n');
}

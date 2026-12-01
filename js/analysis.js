// Moteur d'analyse : à partir des squelettes image par image, détecte les appuis
// et calcule les mesures (longueur de pas, fréquence, vitesse, temps de contact et de vol).
// Module pur (pas de DOM) : il est testé dans tests/analysis.test.js.

import { applyH, groundBelow } from './geometry.js';
import { measureTechnique } from './technique.js';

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
      if (c.td < last.td) { last.td = c.td; last.tdKnown = c.tdKnown; last.s = c.s; }
      if (c.to > last.to) { last.to = c.to; last.toKnown = c.toKnown; last.e = c.e; }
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
 * @param opts    { H: homographie image->piste (m) ou null, athleteHeight: m, zone: [xMin, xMax] }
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
        "L'athlète n'a presque pas été détecté. Vérifie qu'il est bien visible, net et assez grand à l'image (au moins un quart de la hauteur), puis désigne-le avec « C'est moi, ici ».",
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
  if (!calibrated) {
    const camMoves = frames.filter((f) => f.cam).map((f) => Math.hypot(f.cam.Ux, f.cam.Uy));
    const legPx = median(frames.filter((f) => f.pts).map((f) => Math.abs(f.pts[LM.L_HIP * 3 + 1] - f.pts[LM.L_ANKLE * 3 + 1])));
    const panning = camMoves.length > 0 && Math.max(...camMoves) > 3 * legPx;
    body = bodyFrame(frames, t, fps, hipL, hipR, opts.athleteHeight || 1.75, panning);
    if (!body) {
      return { ok: false, error: "Impossible d'estimer l'échelle : jambes de l'athlète mal détectées." };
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
      finite(r) ? (calibrated ? Math.min(4, Math.max(0.8, 0.2 * r)) : Math.max(0.05, 0.2 * r)) : NaN
    );
    for (const side of ['G', 'D']) feet[side].segs = slowSegments(feet[side].v, thr, fps);
    const tol = noiseTolerance([feet.G, feet.D].map((f) => ({ segs: f.segs, X: f.Xs, V: f.Vs })));
    const raw = [];
    for (const side of ['G', 'D']) {
      const f = feet[side];
      raw.push(...refineContacts(side, f.segs, f.Xs, f.Y, f.Vs, toe[side].x, toe[side].y, t, fps, tol, f.jump));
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
      warnings.push("L'athlète ne semble pas courir dans le couloir calibré : calibre de préférence son propre couloir.");
    }
    // Passe 2 : on ramène chaque point sur la ligne de course. Avec une caméra basse, la profondeur
    // est très sensible au bruit vertical du squelette ; seule la position horizontale à l'image est fiable.
    project = (x, y) => {
      const g = groundBelow(H, x, laneY);
      return g ? [g[0], laneY, y / pxPerMeter(x, laneY)] : null;
    };
  } else {
    project = body.project;
  }

  const contacts = detect(project).map((c, i) => ({
    ...c,
    index: i + 1,
    immobile: c.to - c.td > 0.6,
    contactTime: c.tdKnown && c.toKnown ? c.to - c.td : NaN,
    step: null,
  }));

  const moving = contacts.filter((c) => !c.immobile);
  if (moving.length < 2) {
    return {
      ok: false,
      error: "Moins de deux appuis détectés. Vérifie que l'athlète court bien dans la zone filmée et que ses pieds sont visibles.",
    };
  }
  moving.forEach((c, i) => (c.index = i + 1));

  // Les appuis alternent gauche / droite : on les numérote (un appui manqué compte double).
  const gaps = [];
  for (let i = 1; i < moving.length; i++) gaps.push(moving[i].td - moving[i - 1].td);
  const mg = median(gaps);
  let p = 0;
  moving.forEach((c, i) => {
    if (i > 0) p += finite(mg) && finite(gaps[i - 1]) ? Math.max(1, Math.round(gaps[i - 1] / mg)) : 1;
    c.parity = p % 2;
  });
  // Pied gauche / droit : vote majoritaire du squelette sur toute la course
  // (MediaPipe inverse parfois les jambes vues de profil).
  const score = moving.reduce((s, c) => s + (c.foot === 'G' ? 1 : c.foot === 'D' ? -1 : 0) * (c.parity ? -1 : 1), 0);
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
      flightTime: a.toKnown && b.tdKnown ? b.td - a.to : NaN, // phase de vol avant cet appui
      t: ((a.td + a.to) / 2 + (b.td + b.to) / 2) / 2, // instant milieu du pas (pour les graphiques)
      foot: b.foot,
      flags: [],
    };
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
  } else {
    hipX.set(body.HX);
  }

  // Vue de face ou très en biais : la profondeur ne se mesure pas avec la taille de l'athlète.
  // Indice : course verticale à l'image, ou pas mesurés invraisemblablement courts (< 0,45 × la taille).
  const rawMedianStep = median(steps.map((st) => st.length));
  const frontal =
    !calibrated && (body.frontal || (finite(rawMedianStep) && rawMedianStep < 0.45 * (opts.athleteHeight || 1.75)));
  let distancesKnown = !frontal;

  // Temps de passage à des repères connus : fonctionne sous n'importe quel angle, caméra mobile comprise.
  let splits = null;
  let scaleCorrection = NaN;
  const passages = (opts.passages || []).filter((q) => finite(q.t) && finite(q.d)).sort((a, b) => a.t - b.t);
  if (!calibrated && passages.length >= 2) {
    splits = [];
    for (let i = 0; i < passages.length - 1; i++) {
      const a = passages[i];
      const b = passages[i + 1];
      const dist = Math.abs(b.d - a.d);
      splits.push({ from: a.d, to: b.d, t0: a.t, t1: b.t, time: b.t - a.t, speed: dist / (b.t - a.t) });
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
      // Durée typique d'un pas dans le tronçon, par comptage : temps entre le premier et le dernier appui
      // divisé par le nombre de pas, les pas manqués étant déduits de la durée des trous. Insensible à
      // l'alternance gauche / droite des erreurs de mesure comme aux appuis perdus pendant le suivi.
      const mid = (c) => (c.tdKnown && c.toKnown ? (c.td + c.to) / 2 : c.td);
      for (const sp of splits) {
        const cs = moving.filter((c) => mid(c) >= sp.t0 && mid(c) <= sp.t1);
        const gaps = [];
        for (let i = 1; i < cs.length; i++) gaps.push(mid(cs[i]) - mid(cs[i - 1]));
        const g0 = median(gaps);
        const pairs = [];
        for (let i = 0; i + 1 < gaps.length; i++) {
          if (gaps[i] < 1.6 * g0 && gaps[i + 1] < 1.6 * g0) pairs.push((gaps[i] + gaps[i + 1]) / 2);
        }
        const unit = pairs.length >= 3 ? median(pairs) : g0;
        // Numéro de pas de chaque appui (un trou de 2 pas compte 2), puis pente de la droite
        // instant = f(numéro) : tous les appuis comptent, les erreurs aux extrémités se lissent.
        const idx = [0];
        // (Un appui détecté beaucoup trop tôt après le précédent est un doublon : il ne compte pas.)
        for (const g of gaps) idx.push(idx[idx.length - 1] + Math.round(g / unit));
        const ts = cs.map(mid);
        const nI = idx.length;
        if (nI >= 3) {
          const mi = idx.reduce((a, b) => a + b, 0) / nI;
          const mt = ts.reduce((a, b) => a + b, 0) / nI;
          let num = 0;
          let den = 0;
          for (let i = 0; i < nI; i++) {
            num += (idx[i] - mi) * (ts[i] - mt);
            den += (idx[i] - mi) ** 2;
          }
          sp.stepTime = den > 0 ? num / den : NaN;
        } else {
          sp.stepTime = NaN;
        }
      }
      for (const st of steps) {
        const sp = segOf(st);
        st.length = sp.speed * (finite(sp.stepTime) ? sp.stepTime : st.time);
        st.segSpeed = sp.speed;
        st.estimated = true;
      }
      hipX.fill(NaN);
    }
    distancesKnown = true;
  }
  if (!distancesKnown) {
    for (const st of steps) st.length = NaN;
    hipX.fill(NaN);
  }
  for (const st of steps) st.speed = st.estimated ? st.segSpeed : st.length / st.time;

  const medTime = median(steps.map((s) => s.time));
  for (const s of steps) {
    if (finite(medTime) && s.time > 1.6 * medTime) s.flags.push('appui manqué ?');
    if (finite(medTime) && s.time < 0.6 * medTime) s.flags.push('appui en trop ?');
    if (finite(s.length) && (s.length < 0.5 || s.length > 3.3)) s.flags.push('distance douteuse');
    if (finite(s.time) && (s.time < 0.12 || s.time > 0.6)) s.flags.push('durée douteuse');
    s.valid = finite(s.time) && s.flags.length === 0;
  }
  const valid = steps.filter((s) => s.valid);
  const measuredSteps = valid.filter((s) => finite(s.length));

  // Vitesse « instantanée » des hanches. Pente sur ~0,2 s (environ un pas) : on garde la tendance,
  // pas l'oscillation à chaque appui.
  const hipV = localSlope(hipX, t, Math.max(2, Math.round(0.1 * fps))).map((v) => dir * v);
  const speedCurve = Array.from(t, (ti, i) => ({ t: ti, v: hipV[i] })).filter((p) => finite(p.v) && p.v > 0);

  // Vitesse max sur une foulée (2 pas consécutifs : gomme l'asymétrie gauche/droite).
  let vmax = NaN;
  for (let i = 0; i < steps.length - 1; i++) {
    const a = steps[i];
    const b = steps[i + 1];
    if (!a.valid || !b.valid || !finite(a.length) || !finite(b.length)) continue;
    const v = (a.length + b.length) / (a.time + b.time);
    if (!finite(vmax) || v > vmax) vmax = v;
  }

  // Longueurs estimées d'après les passages : vitesses = celles des tronçons (moyenne pondérée par le temps,
  // max = tronçon le plus rapide, seulement s'il y a plusieurs tronçons).
  const estimated = !!splits && steps.some((st) => st.estimated);
  // Durée typique d'un pas sur l'ensemble des tronçons (moyenne pondérée par le temps de chaque tronçon).
  const timed = estimated ? splits.filter((sp) => finite(sp.stepTime)) : [];
  const splitStepTime = timed.length
    ? timed.reduce((a, sp) => a + sp.time, 0) / timed.reduce((a, sp) => a + sp.time / sp.stepTime, 0)
    : NaN;
  if (estimated) vmax = splits.length > 1 ? Math.max(...splits.map((sp) => sp.speed)) : NaN;

  const sumLen = measuredSteps.reduce((s, x) => s + x.length, 0);
  const sumLenTime = measuredSteps.reduce((s, x) => s + x.time, 0);
  const sumTime = valid.reduce((s, x) => s + x.time, 0);
  const summary = {
    calibrated,
    mode: calibrated ? 'repères' : splits ? 'passages' : 'taille',
    frontal,
    fps,
    frames: n,
    detectedRatio,
    contacts: moving.length,
    validSteps: valid.length,
    stepLength: measuredSteps.length ? sumLen / measuredSteps.length : NaN,
    // (Avec les temps de passage : durée typique des tronçons, la même que pour la longueur des pas.)
    stepTime: estimated ? splitStepTime : valid.length ? sumTime / valid.length : NaN,
    frequency: estimated ? 1 / splitStepTime : valid.length ? valid.length / sumTime : NaN,
    speed: estimated
      ? splits.reduce((a, sp) => a + Math.abs(sp.to - sp.from), 0) / splits.reduce((a, sp) => a + sp.time, 0)
      : sumLenTime
        ? sumLen / sumLenTime
        : NaN,
    estimated,
    vmax,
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

  // Avertissements de qualité.
  if (fps < 100) {
    warnings.push(
      `Vidéo à ${Math.round(fps)} i/s : une image dure ${Math.round(1000 / fps)} ms, les temps de contact et de vol sont peu précis. Filme au ralenti (120 ou 240 i/s).`
    );
  }
  if (detectedRatio < 0.8) {
    warnings.push(`L'athlète n'a pas été détecté sur ${Math.round((1 - detectedRatio) * 100)} % des images.`);
  }
  if (calibrated && Array.isArray(opts.zone)) {
    const [z0, z1] = opts.zone;
    const out = moving.filter((c) => c.X < Math.min(z0, z1) - 1 || c.X > Math.max(z0, z1) + 1).length;
    if (out) {
      warnings.push(
        out === 1
          ? '1 appui est hors de la zone calibrée : sa distance est moins fiable.'
          : `${out} appuis sont hors de la zone calibrée : leurs distances sont moins fiables.`
      );
    }
  }
  if (!calibrated) {
    if (frontal && !splits) {
      warnings.push(
        "Vue de face ou en biais : la longueur des pas et la vitesse ne se mesurent pas d'après la taille de l'athlète. Ajoute au moins deux temps de passage à des repères connus (étape 3) pour les obtenir."
      );
    } else if (frontal) {
      warnings.push("Vue de face : longueur de chaque pas estimée = vitesse moyenne du tronçon × durée du pas.");
    } else if (!splits) {
      warnings.push(
        "Distances estimées d'après la taille de l'athlète (±5 à 10 %). Ajoute deux temps de passage à des repères connus pour les rendre plus justes."
      );
    } else if (finite(scaleCorrection) && Math.abs(scaleCorrection - 1) > 0.1) {
      warnings.push(
        `Les temps de passage ont corrigé l'échelle de ${Math.round((scaleCorrection - 1) * 100)} % par rapport à la taille de l'athlète : vérifie la taille saisie et les distances des repères.`
      );
    }
  }
  const flagged = steps.filter((s) => s.flags.length).length;
  if (flagged) {
    warnings.push(
      flagged === 1
        ? '1 pas douteux est écarté des moyennes (signalé dans le tableau).'
        : `${flagged} pas douteux sont écartés des moyennes (signalés dans le tableau).`
    );
  }

  // Technique à la pose du pied (vue de côté). Échelle : calibration, ou longueur des jambes corrigée
  // par les temps de passage ; phase de course d'après la vitesse des hanches ou celle des tronçons.
  const kScale = finite(scaleCorrection) ? scaleCorrection : 1;
  const pxPerM = calibrated ? (i, x) => pxPerMeter(x, laneY) : (i) => body.scale[i] / kScale;
  const speedAt = speedCurve.length
    ? (tt) => interpAt(hipV, t, tt)
    : splits && splits.length >= 2
      ? (tt) => (splits.find((sp) => tt >= sp.t0 && tt <= sp.t1) || {}).speed ?? NaN
      : () => NaN;
  const camShift = frames.filter((f) => f.cam).map((f) => Math.hypot(f.cam.Ux, f.cam.Uy));
  const legRef = median(frames.filter((f) => f.pts).map((f) => Math.abs(f.pts[LM.L_HIP * 3 + 1] - f.pts[LM.L_ANKLE * 3 + 1])));
  const panning = camShift.length > 0 && Math.max(...camShift) > 3 * legRef;
  const technique = measureTechnique(frames, moving, { fps, pxPerMeter: pxPerM, speedAt, frontal, panning });

  return { ok: true, contacts: moving, allContacts: contacts, steps, speedCurve, summary, warnings, technique };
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

/** Export CSV (séparateur « ; » et virgule décimale pour Excel en français). */
export function toCSV(result) {
  const f = (v, d) => (finite(v) ? v.toFixed(d).replace('.', ',') : '');
  // Chaque ligne = un appui ; les colonnes « pas » décrivent le pas qui arrive sur cet appui.
  const rows = [
    [
      'appui', 'pied', 'pose_s', 'decollage_s', 'contact_ms', 'position_m', 'vol_avant_ms', 'longueur_pas_m', 'duree_pas_s',
      'frequence_hz', 'vitesse_ms', 'phase', 'pied_devant_cm', 'part_appui_devant_pct', 'tibia_deg', 'tronc_deg', 'cuisse_libre_deg', 'remarques',
    ],
  ];
  for (const c of result.contacts) {
    const s = c.step;
    rows.push([
      c.index, c.foot, f(c.td, 3), f(c.to, 3), f(c.contactTime * 1000, 0), f(c.X, 2),
      s ? f(s.flightTime * 1000, 0) : '', s ? f(s.length, 2) : '', s ? f(s.time, 3) : '',
      s ? f(s.freq, 2) : '', s ? f(s.speed, 2) : '',
      c.tech ? c.tech.phase : '', c.tech ? f(c.tech.footAhead * 100, 0) : '', c.tech ? f(c.tech.footShare * 100, 0) : '',
      c.tech ? f(c.tech.shin, 1) : '', c.tech ? f(c.tech.trunk, 1) : '', c.tech ? f(c.tech.thigh, 1) : '',
      s ? s.flags.join(' / ') : '',
    ]);
  }
  return rows.map((r) => r.join(';')).join('\n');
}

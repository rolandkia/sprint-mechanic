// Technique de course mesurée à la pose du pied, sur le squelette vu de côté.
// Module pur (pas de DOM) : il est testé dans tests/technique.test.js.
//
// Quatre mesures, prises à l'instant où le pied se pose :
//  - pied devant le bassin : distance horizontale entre le milieu du pied d'appui et les hanches
//    (un pied posé loin devant freine la course) ;
//  - tibia : inclinaison de la jambe d'appui (genou devant la cheville = penché vers l'avant) ;
//  - tronc : inclinaison des épaules par rapport aux hanches ;
//  - cuisse libre : position du genou de l'autre jambe (devant ou derrière les hanches).
// Angles en degrés par rapport à la verticale, positifs vers l'avant (sens de course).

// Indices des points MediaPipe utilisés (définis ici pour éviter une dépendance circulaire avec analysis.js).
const SHOULDERS = [11, 12];
const HIPS = [23, 24];
const LEGS = {
  L: { hip: 23, knee: 25, ankle: 27, toe: 31 },
  R: { hip: 24, knee: 26, ankle: 28, toe: 32 },
};
const VIS_MIN = 0.2;
// Largeur apparente épaules/hanches ÷ tronc au-delà de laquelle l'athlète est vu trop en biais
// (environ 30° : les angles y sont grossis de plus de 10 %). De face, elle vaut environ 0,6.
const SIDE_MAX = 0.35;
const finite = Number.isFinite;

const pt = (pts, k) => [pts[k * 3], pts[k * 3 + 1]];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (r) => (r * 180) / Math.PI;

function median(values) {
  const a = values.filter(finite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Inclinaison (°) du segment a → b par rapport à la verticale montante ; positive si b est devant a. */
function fromUp(a, b, dir) {
  return deg(Math.atan2(dir * (b[0] - a[0]), a[1] - b[1]));
}

/** Inclinaison (°) du segment a → b par rapport à la verticale descendante ; positive si b est devant a. */
function fromDown(a, b, dir) {
  return deg(Math.atan2(dir * (b[0] - a[0]), b[1] - a[1]));
}

/**
 * Vue de côté ? Largeur apparente des épaules et des hanches rapportée à la longueur du tronc :
 * presque nulle de profil (les deux épaules se superposent), environ 0,7 de face.
 */
export function sideViewRatio(pts) {
  const sh = dist(pt(pts, SHOULDERS[0]), pt(pts, SHOULDERS[1]));
  const hp = dist(pt(pts, HIPS[0]), pt(pts, HIPS[1]));
  const trunk = dist(mid(pt(pts, SHOULDERS[0]), pt(pts, SHOULDERS[1])), mid(pt(pts, HIPS[0]), pt(pts, HIPS[1])));
  return trunk > 0 ? (sh + hp) / 2 / trunk : NaN;
}

/** Jambe d'appui sur une image : celle dont la pointe du pied est la plus proche du point d'appui. */
export function stanceLeg(pts, contactPoint) {
  const dL = dist(pt(pts, LEGS.L.toe), contactPoint);
  const dR = dist(pt(pts, LEGS.R.toe), contactPoint);
  return dL <= dR ? 'L' : 'R';
}

/**
 * Posture sur une image, la jambe d'appui (stance) et le sens de course à l'image (dir = ±1) connus.
 * Distances en pixels de l'image.
 */
export function postureAt(pts, stance, dir) {
  const st = LEGS[stance];
  const sw = LEGS[stance === 'L' ? 'R' : 'L'];
  const hip = mid(pt(pts, HIPS[0]), pt(pts, HIPS[1]));
  const shoulders = mid(pt(pts, SHOULDERS[0]), pt(pts, SHOULDERS[1]));
  const foot = mid(pt(pts, st.ankle), pt(pts, st.toe));
  const seen = (...ks) => ks.every((k) => pts[k * 3 + 2] >= VIS_MIN);
  return {
    trunk: seen(...SHOULDERS, ...HIPS) ? fromUp(hip, shoulders, dir) : NaN,
    shin: seen(st.knee, st.ankle) ? fromUp(pt(pts, st.ankle), pt(pts, st.knee), dir) : NaN,
    thigh: seen(sw.hip, sw.knee) ? fromDown(pt(pts, sw.hip), pt(pts, sw.knee), dir) : NaN,
    footAhead: seen(st.ankle, st.toe, ...HIPS) ? dir * (foot[0] - hip[0]) : NaN,
    hipX: hip[0],
    leg: dist(pt(pts, st.hip), pt(pts, st.knee)) + dist(pt(pts, st.knee), pt(pts, st.ankle)),
    side: sideViewRatio(pts),
  };
}

/**
 * Instant précis de la pose du pied. La détection des appuis le situe à une image près (et souvent un peu
 * tard : le pied « se fige » dans la tolérance au bruit) ; or, autour de la pose, le tibia tourne d'environ
 * 1° par milliseconde. On prolonge donc l'approche du pied (sa distance au point d'appui, qui diminue
 * à vitesse à peu près constante juste avant la pose) jusqu'à ce qu'elle s'annule.
 */
export function touchdownTime(frames, c, fps) {
  const P = [c.px, c.py];
  const toe = (i) => {
    const p = frames[i]?.pts;
    if (!p) return null;
    const L = pt(p, LEGS.L.toe);
    const R = pt(p, LEGS.R.toe);
    return dist(L, P) <= dist(R, P) ? L : R;
  };
  const fallback = c.td;
  // Bruit : distance typique de la pointe du pied immobile à son point d'appui.
  const still = [];
  for (let i = c.s; i <= c.e; i++) {
    const q = toe(i);
    if (q) still.push(dist(q, P));
  }
  if (!still.length) return fallback;
  const thr = Math.max(2, 2.5 * median(still));
  // Dernières images avant la pose où le pied est franchement en approche (hors du bruit).
  const want = Math.max(2, Math.round(0.025 * fps));
  const pts = [];
  for (let i = c.s; i >= Math.max(0, c.s - Math.round(0.08 * fps)) && pts.length < want; i--) {
    const q = toe(i);
    if (!q) continue;
    const d = dist(q, P);
    if (d > thr) pts.push([frames[i].t, d]);
    else if (pts.length) break; // repassé dans le bruit : ce n'est plus l'approche
  }
  if (pts.length < 2) return fallback;
  const mt = pts.reduce((a, q) => a + q[0], 0) / pts.length;
  const md = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  let num = 0;
  let den = 0;
  for (const [ti, di] of pts) {
    num += (ti - mt) * (di - md);
    den += (ti - mt) ** 2;
  }
  const slope = den > 0 ? num / den : NaN;
  if (!(slope < 0)) return fallback;
  const t0 = mt - md / slope;
  // Bornes : entre la dernière image en approche et la première image au sol, et pas plus de
  // 1,5 image avant la pose détectée (au-delà, l'approche n'était pas rectiligne : on garde la détection).
  const lo = Math.max(...pts.map((q) => q[0]));
  const hi = frames[c.s]?.t ?? c.td + 0.5 / fps;
  if (t0 < c.td - 1.5 / fps - 0.004) return fallback;
  return Math.min(hi, Math.max(lo, t0));
}

// Repères indicatifs en vitesse maximale, d'après des mesures publiées (à prendre comme ordres de grandeur) :
//  - finale du 100 m des Mondiaux 2017 (Bissas et al., 2018) : tronc 8 à 20° vers l'avant, tibia avec la cheville
//    2 à 16° devant le genou, cuisse libre +2 à +27° devant la verticale, pied 0,28 à 0,48 m devant le centre de masse ;
//  - 79 sprinteurs de 10,30 à 12,14 s (Miyashiro, Nagahara et al., 2019) : tibia ≈ 5 ± 3° (cheville devant),
//    cuisse libre 4 ± 9°, plus en avant chez les plus rapides ; pied ≈ 50 % de la longueur de jambe devant la hanche.
// Pour la part de l'appui faite devant le bassin, pas de valeur publiée : ≈ 0,35-0,40 m sur ≈ 0,9-1 m parcouru.
// ok : dans la norme ; limite : à la marge ; sinon : à travailler.
export const REPERES = {
  footShare: { ok: [0, 0.45], limite: [0, 0.55] },
  shin: { ok: [-14, 2], limite: [-18, 8] },
  trunk: { ok: [5, 20], limite: [0, 25] },
  thigh: { ok: [-5, 40], limite: [-15, 45] },
};

function status(key, v) {
  const r = REPERES[key];
  if (!r || !finite(v)) return null;
  if (v >= r.ok[0] && v <= r.ok[1]) return 'ok';
  if (v >= r.limite[0] && v <= r.limite[1]) return 'limite';
  return 'surveiller';
}

export const PHASES = {
  accel: 'Accélération',
  vmax: 'Vitesse maximale',
  fin: 'Fin de course',
  all: 'Toute la course',
};

/**
 * Mesures à la pose du pied de chaque appui, puis résumé par phase et par jambe.
 * @param frames   images stabilisées ({ t, pts })
 * @param contacts appuis ({ s, e, td, to, tdKnown, toKnown, px, py, foot })
 * @param opts.fps cadence
 * @param opts.pxPerMeter (i, x) → pixels par mètre à l'image i (NaN si inconnu)
 * @param opts.speedAt (t) → vitesse (m/s) ou NaN, pour situer chaque appui dans la course
 * @param opts.frontal vue de face sur toute la course : rien n'est mesuré
 * @param opts.panning caméra qui pivote pour suivre l'athlète : on écarte les appuis vus trop en biais.
 *   (Caméra fixe de côté : un athlète au bord de l'image paraît « de biais » par la perspective, mais
 *   son plan de course reste parallèle à l'image et les angles restent justes.)
 */
export function measureTechnique(
  frames,
  contacts,
  { fps, pxPerMeter = () => NaN, speedAt = () => NaN, frontal = false, panning = false } = {}
) {
  const n = frames.length;
  const hipAt = (i) => (i >= 0 && i < n && frames[i].pts ? mid(pt(frames[i].pts, HIPS[0]), pt(frames[i].pts, HIPS[1])) : null);
  // Sens de course à l'image autour de l'image i (hanches 80 ms avant / après) ; null s'il est surtout vertical.
  const k = Math.max(1, Math.round(0.08 * fps));
  const runDir = (i) => {
    let a = null;
    let b = null;
    for (let d = k; d <= 3 * k && !(a && b); d++) {
      a ||= hipAt(i - d);
      b ||= hipAt(i + d);
    }
    if (!a || !b) return null;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    if (Math.abs(dx) < 1e-6 || Math.abs(dy) > 0.6 * Math.hypot(dx, dy)) return null;
    return Math.sign(dx);
  };

  const per = [];
  for (const c of contacts) {
    c.tech = null;
    if (frontal || !c.tdKnown) continue;
    const dir = runDir(c.s);
    if (!dir) continue;
    // Posture interpolée entre les deux images qui encadrent l'instant précis de la pose.
    const tTd = touchdownTime(frames, c, fps);
    let ib = c.s;
    while (ib > 0 && frames[ib - 1].t >= tTd) ib--;
    const reads = [ib - 1, ib]
      .filter((i) => i >= 0 && i < n && frames[i].pts)
      .map((i) => ({ i, t: frames[i].t, p: postureAt(frames[i].pts, stanceLeg(frames[i].pts, [c.px, c.py]), dir) }));
    if (!reads.length) continue;
    const side = median(reads.map((r) => r.p.side));
    if (panning && !(side <= SIDE_MAX)) continue; // vu trop en biais : angles faussés
    const avg = (key) => {
      if (reads.length < 2) return reads[0].p[key];
      const [a, b] = reads;
      const w = b.t > a.t ? Math.min(1, Math.max(0, (tTd - a.t) / (b.t - a.t))) : 0.5;
      const va = a.p[key];
      const vb = b.p[key];
      return finite(va) && finite(vb) ? va + w * (vb - va) : finite(va) ? va : vb;
    };
    const i0 = reads[reads.length - 1].i;
    const footPx = avg('footAhead');
    const scale = pxPerMeter(i0, c.px);
    // Part de l'appui faite devant : distance pied - hanches à la pose / déplacement des hanches pendant l'appui.
    let footShare = NaN;
    if (c.toKnown) {
      const end = [c.e, c.e + 1].map(hipAt).filter(Boolean);
      const hipTd = avg('hipX');
      if (end.length && finite(hipTd)) {
        const travel = dir * (median(end.map((h) => h[0])) - hipTd);
        if (travel > 0.2 * median(reads.map((r) => r.p.leg))) footShare = footPx / travel;
      }
    }
    c.tech = {
      dir,
      side,
      t: tTd, // instant de la pose retenu pour ces mesures
      trunk: avg('trunk'),
      shin: avg('shin'),
      thigh: avg('thigh'),
      footAhead: finite(scale) && scale > 0 ? footPx / scale : NaN, // m
      footShare,
      pxPerMeter: scale,
      phase: 'all',
    };
    per.push(c);
  }

  // Phase de course de chaque appui, d'après la vitesse : vitesse max = à 5 % du maximum.
  const speeds = per.map((c) => speedAt(c.td));
  const known = speeds.filter((v) => finite(v) && v > 0);
  let phased = false;
  if (known.length >= 4) {
    const sorted = [...known].sort((a, b) => a - b);
    const vtop = sorted[Math.floor(0.9 * (sorted.length - 1))];
    const firstTop = per.findIndex((c, i) => speeds[i] >= 0.95 * vtop);
    const lastTop = per.length - 1 - [...per].reverse().findIndex((c, i) => speeds[per.length - 1 - i] >= 0.95 * vtop);
    per.forEach((c, i) => {
      const v = speeds[i];
      if (finite(v) && v >= 0.95 * vtop) c.tech.phase = 'vmax';
      else if (i < firstTop) c.tech.phase = 'accel';
      else if (i > lastTop) c.tech.phase = 'fin';
      else c.tech.phase = 'vmax'; // trou de mesure en pleine vitesse max
    });
    phased = true;
  }

  // Précision (courses simulées, médiane d'une course) : tronc ±2°, part de l'appui devant ±4 points à toute
  // cadence ; tibia ±5° et cuisse libre ±6° à 100 i/s et plus, mais cuisse ±12° à 50 i/s (ces angles changent
  // d'environ 1° par milliseconde autour de la pose). En dessous de 100 i/s, pas de verdict sur ces deux-là.
  const anglesPrecise = fps >= 100;
  const judged = { footShare: true, trunk: true, shin: anglesPrecise, thigh: anglesPrecise, footAhead: false };
  const KEYS = ['footAhead', 'footShare', 'shin', 'trunk', 'thigh'];
  const phases = (phased ? ['accel', 'vmax', 'fin'] : ['all'])
    .map((key) => {
      const group = per.filter((c) => c.tech.phase === key);
      const values = {};
      for (const m of KEYS) {
        const of = (foot) => median(group.filter((c) => !foot || c.foot === foot).map((c) => c.tech[m]));
        const all = of(null);
        const count = group.filter((c) => finite(c.tech[m])).length;
        values[m] = {
          G: of('G'),
          D: of('D'),
          all,
          // Repères donnés seulement en vitesse maximale (en accélération, la bonne posture change à chaque appui).
          n: count,
          // (Verdict seulement sur au moins 3 appuis : un appui isolé peut être mal mesuré.)
          status: key === 'vmax' && judged[m] && count >= 3 ? status(m, all) : null,
        };
      }
      return { key, label: PHASES[key], n: group.length, values };
    })
    .filter((p) => p.n > 0);

  let reason = '';
  if (frontal) reason = 'Vue de face : les angles ne se mesurent que sur une vidéo filmée de côté.';
  else if (!per.length) reason = "Aucun appui vu de côté avec la pose du pied visible : filme de profil pour obtenir ces mesures.";
  return { available: per.length > 0, measured: per.length, phased, phases, reason, anglesPrecise };
}

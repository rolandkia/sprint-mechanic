// Relecture du suivi après coup, dans les deux sens.
//
// Pendant l'analyse, l'athlète perdu n'est repris qu'avec prudence (maillot bien lisible, période d'essai) :
// il reste des trous où il était pourtant visible. Une fois toute la vidéo lue, on connaît la suite : en
// remontant le temps depuis l'image où il a été retrouvé, de proche en proche parmi les personnes vues à chaque
// image, on comble ces trous sans rien relire. Si la remontée rejoint l'endroit où l'athlète a été perdu,
// c'est bien lui d'un bout à l'autre.
//
// La même remontée sert de contrôle : si la personne reprise après un trou se trouvait ailleurs que l'athlète
// quand celui-ci était encore suivi, ce sont deux personnes différentes (« on ne peut pas être à deux endroits
// à la fois ») : le passage qui suit la reprise est signalé comme douteux.
//
// Module pur : frames = [{ pts | null, cam: { S, Ux, Uy }, dets: [{ pts, ref: [x, y], size, color }], fixed }].

// Maillot sans couleur franche (blanc, gris, noir) : écart à la teinte neutre en dessous duquel seule sa clarté
// le distingue d'un autre (mesuré de nuit : haut blanc et joggeurs en noir lus à moins de 0,08).
const NEUTRAL = 0.1;
// Clarté : ombre, posture et bras devant le buste font varier un même maillot jusqu'à ×2,5 d'une image à l'autre
// (haut blanc au départ de blocs, buste penché : 83 à 213) ; un t-shirt noir est 3 à 10 fois plus sombre qu'un
// blanc. Au-delà de ×2,2 l'écart grandit vite : ×2,8 donne 0,2 (écarté quand l'athlète est perdu ou qu'un autre
// lui ressemble mieux), ×3,2 et plus dépasse 0,25 (toujours écarté).
const SAME_LIGHT = 0.8; // écart de clarté toléré sans pénalité (log du rapport, soit ×2,2)
const LIGHT_WEIGHT = 0.8;
// Entre deux maillots sombres (crépuscule, t-shirts noirs : 13 à 46), la lecture est trop bruitée pour que le
// rapport de clarté veuille dire quelque chose (le même t-shirt noir lu de 13 à 115) : la clarté ne départage
// que si l'un des deux est franchement clair.
const LIGHT_MIN = 120;

/**
 * Écart entre deux maillots : teinte (couleur normalisée, insensible à l'ombre et au soleil), plus la clarté quand
 * les deux sont blancs, gris ou noirs (même teinte neutre : sans elle, un haut blanc ressemble à un t-shirt noir).
 */
export function hueGap(a, b) {
  if (!a || !b) return 0;
  const hue = Math.hypot(a.r - b.r, a.g - b.g);
  const neutral = (c) => Math.hypot(c.r - 1 / 3, c.g - 1 / 3) < NEUTRAL;
  if (!(a.v > 0 && b.v > 0) || !neutral(a) || !neutral(b) || Math.max(a.v, b.v) < LIGHT_MIN) return hue;
  return hue + LIGHT_WEIGHT * Math.max(0, Math.abs(Math.log(a.v / b.v)) - SAME_LIGHT);
}

/** Milieu des hanches de l'athlète dans le repère stabilisé. */
function refHip(frame) {
  const p = frame.pts;
  const { S, Ux, Uy } = frame.cam;
  return [S * (p[69] + p[72]) / 2 + Ux, S * (p[70] + p[73]) / 2 + Uy];
}

/** La détection qui correspond au squelette retenu sur cette image (même tableau de points). */
const ownDet = (frame) => (frame.dets || []).find((d) => d.pts === frame.pts) || null;

function refSize(frame) {
  const own = ownDet(frame);
  if (own) return own.size;
  const p = frame.pts;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 33; i++) {
    y0 = Math.min(y0, p[i * 3 + 1]);
    y1 = Math.max(y1, p[i * 3 + 1]);
  }
  return (y1 - y0) * frame.cam.S;
}

const median = (a) => {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : NaN;
};

/**
 * État de l'athlète à l'image k (suivie), vu depuis le côté connu : position, taille, maillot, et vitesse
 * (px du repère stabilisé par image, dans le sens `dir` de la marche à faire) d'après les images voisines.
 */
function stateAt(frames, k, dir) {
  const pos = refHip(frames[k]);
  const steps = [];
  let prev = pos;
  let gap = 1;
  // Le côté connu est celui d'où l'on vient : k - dir, k - 2·dir…
  for (let j = k - dir, n = 0; j >= 0 && j < frames.length && n < 12; j -= dir, n++) {
    if (!frames[j].pts) {
      if (++gap > 3) break;
      continue;
    }
    const q = refHip(frames[j]);
    steps.push([(prev[0] - q[0]) / gap, (prev[1] - q[1]) / gap]);
    prev = q;
    gap = 1;
  }
  const vel = steps.length ? [median(steps.map((s) => s[0])), median(steps.map((s) => s[1]))] : [0, 0];
  return { pos, vel, size: refSize(frames[k]), color: ownDet(frames[k])?.color || null, speed: Math.hypot(vel[0], vel[1]) };
}

/**
 * Chaîne de proche en proche à partir de l'image suivie k0, dans le sens dir (+1 ou −1), jusqu'à kEnd inclus.
 * Chaque maillon doit prolonger le mouvement (position prévue, taille, maillot) et aller à une allure
 * comparable à celle de l'athlète : on ne s'accroche pas à quelqu'un qui marche ou qui reste sur place.
 */
function follow(frames, k0, dir, kEnd, { maxMiss, colors = [] }) {
  const st = stateAt(frames, k0, dir);
  let { pos, vel, size } = st;
  // Maillots de référence : ceux de l'athlète aux deux bords du trou (lus sur des images sûres).
  const shirts = [st.color, ...colors].filter(Boolean);
  let pace = st.speed / st.size;
  const links = [];
  let missed = 0;
  let k = k0 + dir;
  for (; dir > 0 ? k <= kEnd : k >= kEnd; k += dir) {
    const pred = [pos[0] + vel[0] * (missed + 1), pos[1] + vel[1] * (missed + 1)];
    let best = null;
    let bestCost = Infinity;
    for (const d of frames[k].dets || []) {
      const dist = Math.hypot(d.ref[0] - pred[0], d.ref[1] - pred[1]) / size;
      const ds = Math.abs(Math.log(d.size / size));
      // Maillot : toujours comparé à celui de l'athlète, jamais à celui de la chaîne. Sinon, quand un coureur
      // d'une autre couleur passe devant lui, la lecture glisse peu à peu d'un maillot à l'autre et la chaîne
      // suit celui qui le cache (constaté sur une vraie course).
      const dc = shirts.length && d.color ? Math.min(...shirts.map((c) => hueGap(d.color, c))) : 0;
      if (dist > Math.min(1.5, 0.4 + 0.1 * missed) || ds > 0.5 + 0.03 * missed || dc > 0.15) continue;
      // Allure (en tailles de l'athlète par image) : entre 0,35 et 2,5 fois celle de la chaîne. Elle part de
      // celle de l'athlète au bord du trou et s'adapte lentement (il paraît plus lent quand il s'éloigne).
      const sp = Math.hypot(d.ref[0] - pos[0], d.ref[1] - pos[1]) / (missed + 1) / size;
      if (pace > 0.01 && (sp < 0.35 * pace || sp > 2.5 * pace)) continue;
      const cost = dist + ds + 4 * dc;
      if (cost < bestCost) {
        bestCost = cost;
        best = d;
      }
    }
    if (best) {
      const v = [(best.ref[0] - pos[0]) / (missed + 1), (best.ref[1] - pos[1]) / (missed + 1)];
      pace = 0.8 * pace + 0.2 * (Math.hypot(v[0], v[1]) / size);
      vel = [0.6 * vel[0] + 0.4 * v[0], 0.6 * vel[1] + 0.4 * v[1]];
      pos = best.ref;
      size = 0.7 * size + 0.3 * best.size;
      links.push({ k, det: best });
      missed = 0;
    } else if (++missed > maxMiss) {
      break;
    }
  }
  // complete : la chaîne a traversé tout l'intervalle ; next : position prévue à l'image suivante.
  const complete = dir > 0 ? k > kEnd : k < kEnd;
  return { links, complete, next: [pos[0] + vel[0] * (missed + 1), pos[1] + vel[1] * (missed + 1)], size };
}

/** Droite ajustée (moindres carrés) sur des positions [{ k, p: [x, y] }] : renvoie k -> [x, y]. */
function fitLine(samples) {
  const n = samples.length;
  const mk = samples.reduce((a, s) => a + s.k, 0) / n;
  const mean = [0, 1].map((c) => samples.reduce((a, s) => a + s.p[c], 0) / n);
  const den = samples.reduce((a, s) => a + (s.k - mk) ** 2, 0);
  const slope = [0, 1].map((c) => (den > 0 ? samples.reduce((a, s) => a + (s.k - mk) * (s.p[c] - mean[c]), 0) / den : 0));
  return (k) => [mean[0] + slope[0] * (k - mk), mean[1] + slope[1] * (k - mk)];
}

/**
 * Croisement avec un sosie (même maillot) : quand les deux coureurs se superposent à l'image, le détecteur
 * n'en voit plus qu'un, tantôt l'un, tantôt l'autre. Après coup, on connaît la trajectoire de chacun avant et
 * après le croisement : entre les deux, chaque détection est rendue à celui dont elle est la plus proche.
 * Les images tombées sur le sosie sont écartées (l'athlète y est compté comme non vu) ; si, à la sortie, le
 * suivi d'origine est reparti sur le sosie, la suite est signalée comme douteuse.
 */
function resolveCrossings(frames, fps, doubts) {
  const n = frames.length;
  let removed = 0;
  const NEAR = 0.15; // écart de teinte (médian) en dessous duquel deux maillots se confondent
  // Images où l'athlète et un voisin sont vus séparément : positions des deux, et écart de teinte de leurs
  // maillots (lu image par image, il varie beaucoup : on en jugera sur la médiane du passage).
  const pair = frames.map((f) => {
    if (!f.pts) return null;
    const own = ownDet(f);
    if (!own) return null;
    let twin = null;
    let best = 1.6;
    for (const d of f.dets) {
      if (d === own) continue;
      const dist = Math.hypot(d.ref[0] - own.ref[0], d.ref[1] - own.ref[1]) / own.size;
      if (dist > 0.35 && dist < best) {
        best = dist;
        twin = d;
      }
    }
    return twin ? { a: own.ref, t: twin.ref, size: own.size, dist: best, hue: own.color && twin.color ? hueGap(own.color, twin.color) : NaN } : null;
  });
  // Une image isolée où « deux » coureurs sont vus au milieu d'un croisement ne prouve rien (membres mélangés) :
  // seules comptent les suites d'au moins 3 images.
  for (let k = 0; k < n; k++) {
    if (!pair[k]) continue;
    let e = k;
    while (e + 1 < n && pair[e + 1]) e++;
    if (e - k + 1 < 3) for (let j = k; j <= e; j++) pair[j] = null;
    k = e;
  }
  const span = Math.round(0.4 * fps);
  for (let m0 = 1; m0 < n; m0++) {
    if (pair[m0] || !pair[m0 - 1]) continue;
    // Passage où l'on ne voit plus les deux : jusqu'à la prochaine image où ils sont de nouveau séparés.
    let m1 = m0;
    while (m1 + 1 < n && !pair[m1 + 1]) m1++;
    const len = m1 - m0 + 1;
    if (m1 + 1 >= n || len < 3 || len > 2 * fps || pair[m0 - 1].dist > 1.0) {
      m0 = m1;
      continue;
    }
    const pre = [];
    for (let k = m0 - 1; k >= 0 && k >= m0 - span && pre.length < span; k--) if (pair[k]) pre.push({ k, ...pair[k] });
    const post = [];
    for (let k = m1 + 1; k < n && k <= m1 + span && post.length < span; k++) if (pair[k]) post.push({ k, ...pair[k] });
    // (Un voisin au maillot bien différent n'est pas un sosie : le suivi l'écarte déjà par sa couleur.)
    const shirtGap = median([...pre, ...post].map((s) => s.hue));
    if (pre.length < 4 || post.length < 3 || !(shirtGap <= NEAR)) {
      m0 = m1;
      continue;
    }
    const size = pair[m0 - 1].size;
    const preA = fitLine(pre.map((s) => ({ k: s.k, p: s.a })));
    const preT = fitLine(pre.map((s) => ({ k: s.k, p: s.t })));
    const postA = fitLine(post.map((s) => ({ k: s.k, p: s.a })));
    const postT = fitLine(post.map((s) => ({ k: s.k, p: s.t })));
    // Qui est qui à la sortie ? L'écart entre les deux coureurs (sosie − athlète) se prolonge d'avant à après :
    // le zoom et le panoramique déplacent les deux ensemble, pas l'un par rapport à l'autre.
    const kq = m1 + 1;
    const want = [preT(kq)[0] - preA(kq)[0], preT(kq)[1] - preA(kq)[1]];
    const got = [postT(kq)[0] - postA(kq)[0], postT(kq)[1] - postA(kq)[1]];
    const eKeep = Math.hypot(want[0] - got[0], want[1] - got[1]);
    const eSwap = Math.hypot(want[0] + got[0], want[1] + got[1]);
    if (Math.min(eKeep, eSwap) > 0.6 * Math.max(eKeep, eSwap)) {
      m0 = m1; // pas assez net pour trancher
      continue;
    }
    const swapped = eSwap < eKeep;
    // Trajectoires des deux pendant le croisement : de leur position d'avant à leur position d'après.
    const a0 = preA(m0 - 1);
    const t0 = preT(m0 - 1);
    const a1 = swapped ? postT(kq) : postA(kq);
    const t1 = swapped ? postA(kq) : postT(kq);
    const lerp = (p, q, w) => [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w];
    for (let k = m0; k <= m1; k++) {
      const f = frames[k];
      if (!f.pts) continue;
      const own = ownDet(f);
      const p = own ? own.ref : refHip(f);
      const w = (k - (m0 - 1)) / (kq - (m0 - 1));
      const dA = Math.hypot(...lerp(a0, a1, w).map((v, c) => p[c] - v));
      const dT = Math.hypot(...lerp(t0, t1, w).map((v, c) => p[c] - v));
      if (dA > 0.6 * size || dA > 0.8 * dT) {
        frames[k] = { ...f, pts: null, world: null, crossing: true };
        removed++;
      }
    }
    if (swapped) {
      // À la sortie, le suivi est reparti sur le sosie : la suite est à vérifier, jusqu'à la prochaine perte.
      let to = kq;
      let lost = 0;
      while (to + 1 < n && lost < Math.round(0.3 * fps) && !frames[to + 1].fixed) {
        to++;
        lost = frames[to].pts ? 0 : lost + 1;
      }
      for (let k = kq; k <= to; k++) if (frames[k].pts) frames[k] = { ...frames[k], doubt: true };
      doubts.push({ from: kq, to });
    }
    m0 = m1;
  }
  return removed;
}

/**
 * @returns { frames, filled, joined, removed, doubts }
 *   frames : copie où les trous comblés ont retrouvé leur squelette (frame.relinked = true),
 *            et où les reprises contredites par la remontée portent frame.doubt = true ;
 *   filled : nombre d'images retrouvées ; joined : nombre de trous comblés d'un bout à l'autre ;
 *   removed : nombre d'images écartées parce qu'elles suivaient un sosie pendant un croisement ;
 *   doubts : [{ from, to }] indices des passages signalés.
 */
export function relinkTrack(input, { fps = 50 } = {}) {
  const frames = input.slice();
  const n = frames.length;
  // (Entre deux images où quelqu'un est vu, jusqu'à 0,3 s sans rien : le détecteur a ses propres absences.)
  const maxMiss = Math.max(3, Math.round(0.3 * fps));
  const minLen = Math.max(4, Math.round(0.25 * fps));
  let filled = 0;
  let joined = 0;
  const doubts = [];
  const fill = (links) => {
    for (const { k, det } of links) {
      if (frames[k].pts) continue;
      frames[k] = { ...frames[k], pts: det.pts, world: det.world || null, relinked: true };
      filled++;
    }
  };

  // Trous : passages sans athlète, entre deux images où il est suivi.
  const gaps = [];
  for (let k = 0; k < n; k++) {
    if (frames[k].pts) continue;
    let b = k;
    while (b + 1 < n && !frames[b + 1].pts) b++;
    if (k > 0 && b < n - 1 && b - k + 1 >= 2) gaps.push([k, b]);
    k = b;
  }

  for (const [a, b] of gaps) {
    if (!input[a - 1].pts || !input[b + 1].pts) continue;
    const before = refHip(input[a - 1]);
    const after = refHip(input[b + 1]);
    // (Les chaînes lisent `input`, le suivi d'origine : un trou comblé n'influence pas les suivants.)
    const colors = [ownDet(input[a - 1])?.color, ownDet(input[b + 1])?.color];
    const back = follow(input, b + 1, -1, a, { maxMiss, colors });
    const near = (p, q, size) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.6 * size;
    if (back.complete && near(back.next, before, back.size)) {
      fill(back.links);
      joined++;
      continue;
    }
    const fwd = follow(input, a - 1, 1, b, { maxMiss, colors });
    if (fwd.complete && near(fwd.next, after, fwd.size)) {
      fill(fwd.links);
      joined++;
      continue;
    }
    // Pas de jonction (athlète vraiment caché une partie du trou) : on garde ce qui prolonge sans rupture
    // l'image où il a été retrouvé, si le passage est assez long pour ne pas être un hasard.
    if (back.links.length >= minLen) fill(back.links);

    // Contrôle : en continuant de remonter avant le trou, la personne reprise était-elle ailleurs que l'athlète ?
    if (back.complete && !input.slice(b + 1, Math.min(n, b + 1 + Math.round(2 * fps))).some((f) => f.fixed)) {
      const k0 = Math.max(0, a - Math.round(fps));
      const past = follow(input, b + 1, -1, k0, { maxMiss, colors: [colors[1]] });
      let apart = 0;
      for (const { k, det } of past.links) {
        if (k >= a || !input[k].pts || det.pts === input[k].pts) continue;
        const p = refHip(input[k]);
        if (Math.hypot(det.ref[0] - p[0], det.ref[1] - p[1]) > 1.0 * det.size) apart++;
      }
      if (apart >= Math.max(4, Math.round(0.1 * fps))) {
        // Douteux jusqu'à la prochaine perte franche.
        let to = b + 1;
        let lost = 0;
        while (to + 1 < n && lost < maxMiss) {
          to++;
          lost = input[to].pts ? 0 : lost + 1;
        }
        for (let k = b + 1; k <= to; k++) if (frames[k].pts) frames[k] = { ...frames[k], doubt: true };
        doubts.push({ from: b + 1, to });
      }
    }
  }
  // Croisements avec un sosie : les images tombées sur lui sont écartées.
  const removed = resolveCrossings(frames, fps, doubts);
  return { frames, filled, joined, removed, doubts };
}

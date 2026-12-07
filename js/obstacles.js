// Obstacles peints sur la vidéo : mur, tapis de saut, panneau, haie… derrière lesquels l'athlète passe.
//
// Effacer l'obstacle ne ferait pas apparaître l'athlète (la caméra n'a rien filmé derrière). Peint, il dit au
// suivi : « ici, il peut disparaître ». Quand l'athlète est perdu contre un obstacle, le suivi sait qu'il est
// derrière et n'accepte de le reprendre qu'en sortie d'obstacle, plutôt qu'un autre coureur ailleurs à l'image.
//
// Un obstacle est un trait de pinceau : des touches (cercles en pixels vidéo) peintes sur une image donnée. Un mur
// peint en plusieurs traits compte comme un seul : le suivi regarde toujours le plus proche.
// Module pur, testé dans tests/obstacles.test.js.

/** Touches du pinceau le long d'un tracé (points en pixels vidéo) : cercles de rayon r espacés d'un demi-rayon. */
export function strokeDabs(path, r) {
  const dabs = [];
  if (!path.length || !(r > 0)) return dabs;
  let [px, py] = path[0];
  dabs.push({ x: px, y: py, r });
  for (const [x, y] of path.slice(1)) {
    const d = Math.hypot(x - px, y - py);
    const n = Math.floor(d / (r / 2));
    for (let k = 1; k <= n; k++) {
      dabs.push({ x: px + ((x - px) * k * r) / 2 / d, y: py + ((y - py) * k * r) / 2 / d, r });
    }
    if (n) [px, py] = [dabs[dabs.length - 1].x, dabs[dabs.length - 1].y];
  }
  const last = path[path.length - 1];
  if (Math.hypot(last[0] - px, last[1] - py) > r / 4) dabs.push({ x: last[0], y: last[1], r });
  return dabs;
}

/** Distance d'un point au bord d'une zone faite de cercles, négative à l'intérieur (mêmes unités que la zone). */
export function zoneDist(dabs, p) {
  let d = Infinity;
  for (const c of dabs) d = Math.min(d, Math.hypot(p[0] - c.x, p[1] - c.y) - c.r);
  return d;
}

/** Distance d'un point au plus proche de plusieurs obstacles ({ dabs }), négative à l'intérieur de l'un d'eux. */
export function wallsDist(walls, p) {
  let d = Infinity;
  for (const w of walls) d = Math.min(d, zoneDist(w.dabs, p));
  return d;
}

/** Cadre d'une zone : [x0, y0, x1, y1]. */
export function zoneBox(dabs) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of dabs) {
    b[0] = Math.min(b[0], c.x - c.r);
    b[1] = Math.min(b[1], c.y - c.r);
    b[2] = Math.max(b[2], c.x + c.r);
    b[3] = Math.max(b[3], c.y + c.r);
  }
  return b;
}

// Un obstacle compte à partir de WALL_BEFORE s avant l'image où il a été peint : on le peint souvent quand
// l'athlète est déjà caché, un peu après sa disparition.
const WALL_BEFORE = 2;

/**
 * Obstacles pendant une analyse, dans le repère stabilisé (celui du suivi, qui suit le décor).
 * Peint sur l'image `mediaTime`, un obstacle est posé sur le décor quand l'analyse passe cette image (la position
 * de la caméra y est alors connue) et y reste. Avant, on le suppose immobile à l'écran : juste avant l'image où on
 * l'a peint, c'est presque vrai, et une caméra qui suit l'athlète le garde au même endroit de l'écran.
 * obstacles : [{ mediaTime, dabs: [{ x, y, r }] }] en pixels vidéo.
 * @returns at(mediaTime, toRef, S) → obstacles en jeu à cet instant : [{ dabs }] dans le repère stabilisé
 *          (les mêmes objets d'une image à l'autre)
 */
export function wallsForRun(obstacles = [], { tolerance = 0 } = {}) {
  const walls = obstacles
    .filter((o) => o.dabs?.length)
    .map((o) => ({ t: o.mediaTime, raw: o.dabs, dabs: null, fixed: false }));
  return (mediaTime, toRef, S) => {
    const live = [];
    for (const w of walls) {
      if (mediaTime < w.t - WALL_BEFORE) continue;
      if (!w.fixed) {
        w.dabs = w.raw.map((c) => {
          const [x, y] = toRef([c.x, c.y]);
          return { x, y, r: c.r * S };
        });
        w.fixed = mediaTime >= w.t - tolerance;
      }
      live.push(w);
    }
    return live;
  };
}

// Vidéo ralentie ? On le voit à la cadence des pas.
//
// Un coureur pose le pied toutes les 0,17 à 0,40 s (2,5 à 6 pas par seconde). Si la vidéo se lit au ralenti,
// les pas y durent 2, 4 ou 8 fois plus longtemps. On refait donc le calcul des appuis en supposant chaque
// facteur de ralenti, et on regarde lequel donne des pas de coureur :
//  - un seul facteur convient, et ce n'est pas celui indiqué : on le propose ;
//  - deux facteurs conviennent sur des passages différents de la vidéo : la vitesse change en cours de route
//    (ralenti d'iPhone incrusté à l'export : normal, lent, puis normal), aucun facteur unique n'est juste.
//
// Module pur : il reçoit les résultats d'analyse déjà calculés pour chaque facteur.

const STEP_MIN = 0.17; // s : durée d'un pas de coureur, du sprint lancé…
const STEP_MAX = 0.4; // … au footing
const ENOUGH = 4; // nombre de pas pour qu'un passage compte

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};

const SPRINT = 0.225; // s : durée typique d'un pas de sprint, pour départager deux facteurs possibles

/**
 * Pas de coureur dans une analyse faite au facteur k : seulement ceux qui s'enchaînent (au moins 4 de suite, de
 * durées voisines). À un mauvais facteur, le calcul ne trouve que du bruit : quelques « pas » de bonne durée par
 * hasard, mais jamais une suite régulière.
 * Chaque pas : intervalle de la vidéo qu'il occupe (s), durée réelle (s).
 */
function runningSteps(result, k) {
  if (!result?.ok) return [];
  const out = [];
  let run = [];
  const close = () => {
    const med = median(run.map((s) => s.time));
    const regular = run.filter((s) => Math.abs(s.time - med) <= 0.35 * med);
    if (regular.length >= ENOUGH) out.push(...regular);
    run = [];
  };
  for (const c of result.contacts) {
    const st = c.step;
    if (st && !st.hidden && st.time >= STEP_MIN && st.time <= STEP_MAX) {
      // (Les temps de l'analyse sont réels : temps de la vidéo ÷ k.)
      run.push({ factor: k, to: c.td * k, from: (c.td - st.time) * k, time: st.time });
    } else if (run.length) {
      close();
    }
  }
  close();
  return out;
}

/**
 * @param byFactor { 1: résultat, 2: résultat, 4: …, 8: … } : analyses de la même vidéo à chaque facteur de ralenti
 * @param current  facteur actuellement indiqué
 * @returns { kind: 'ok' }
 *        | { kind: 'factor', factor, cadence, steps }      facteur conseillé, cadence obtenue (pas/s), pas trouvés
 *        | { kind: 'variable', parts: [{ factor, from, to }] }  passages de la vidéo (s) à des vitesses différentes
 */
export function diagnoseSlow(byFactor, current = 1) {
  const factors = Object.keys(byFactor).map(Number).sort((a, b) => a - b);
  const found = Object.fromEntries(factors.map((k) => [k, runningSteps(byFactor[k], k)]));
  // Un pas qui convient à deux facteurs revient au facteur indiqué, puis à celui qui donne l'allure la plus
  // proche d'un sprint (un sprint ralenti ×4 ressemble à un footing ralenti ×2).
  const likeness = (k) => (found[k].length ? Math.abs(Math.log(median(found[k].map((s) => s.time)) / SPRINT)) : Infinity);
  const order = [current, ...factors.filter((k) => k !== current).sort((a, b) => likeness(a) - likeness(b))].filter((k) => k in found);
  const claimed = [];
  for (const k of order) {
    for (const s of found[k]) {
      const mid = (s.from + s.to) / 2;
      if (!claimed.some((q) => mid > q.from && mid < q.to)) claimed.push(s);
    }
  }
  claimed.sort((a, b) => a.to - b.to);

  // Passages : suites de pas au même facteur (un pas isolé à un autre facteur ne coupe pas un passage).
  const runs = [];
  for (const s of claimed) {
    const last = runs[runs.length - 1];
    if (last && last.factor === s.factor) last.steps.push(s);
    else runs.push({ factor: s.factor, steps: [s] });
  }
  const solid = runs.filter((r) => r.steps.length >= ENOUGH);
  const merged = [];
  for (const r of solid) {
    const last = merged[merged.length - 1];
    if (last && last.factor === r.factor) last.steps.push(...r.steps);
    else merged.push({ factor: r.factor, steps: [...r.steps] });
  }
  if (new Set(merged.map((r) => r.factor)).size >= 2) {
    return {
      kind: 'variable',
      parts: merged.map((r) => ({ factor: r.factor, from: r.steps[0].from, to: r.steps[r.steps.length - 1].to })),
    };
  }

  const count = (k) => claimed.filter((s) => s.factor === k).length;
  const best = factors.reduce((a, b) => (count(b) > count(a) ? b : a), current);
  if (best !== current && count(best) >= ENOUGH + 2 && count(current) < 0.3 * count(best)) {
    const times = claimed.filter((s) => s.factor === best).map((s) => s.time);
    return { kind: 'factor', factor: best, cadence: 1 / median(times), steps: times.length };
  }
  return { kind: 'ok' };
}

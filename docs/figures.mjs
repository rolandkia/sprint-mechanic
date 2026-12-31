// Refait les figures du dossier technique, à partir du simulateur (jamais d'une vraie vidéo).
// Usage : node docs/figures.mjs   (Google Chrome est nécessaire pour l'image des couloirs)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync, crc32 } from 'node:zlib';
import { analyzeRun, LM } from '../js/analysis.js';
import { computeHomography, groundBelow } from '../js/geometry.js';
import { onGround, project } from '../js/camera.js';
import { LaneWatch, laneCameras, solveLanes } from '../js/lanes.js';
import { calibrationPoints, simulateRun } from '../js/simulate.js';
import { filmRun } from '../tests/scene.js';

const OUT = new URL('./images/', import.meta.url).pathname;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const C = { ink: '#0b0c0e', soft: '#474c54', grid: '#e4e6ea', axis: '#a5abb3', left: '#1f66d1', right: '#d45b00', lit: '#e3ff2b' };
const fr = (v, d) => v.toFixed(d).replace('.', ',');
const text = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" font-size="${o.size || 14}" fill="${o.fill || C.ink}" text-anchor="${o.at || 'start'}" font-weight="${o.bold ? 600 : 400}">${s}</text>`;
const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Helvetica, Arial, sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>\n${body.join('\n')}\n</svg>\n`;

/** L'escalier des appuis : la place de chaque pied sur la piste, au fil du temps. */
function appuis() {
  const sim = simulateRun({ fps: 240, camera: { C: [40, -12, 1.5] }, noisePx: 3 }); // la course de l'exemple du site
  const { world, image } = calibrationPoints(sim.cam, 34, 46);
  const H = computeHomography(image, world);
  const run = analyzeRun(sim.frames, { H, laneY: 0.61, zone: [34, 46] });
  const [W, h, L, R, T, B] = [900, 470, 62, 20, 74, 54];
  const seen = run.contacts.slice(1, 6);
  const [t0, t1] = [seen[0].td - 0.06, seen[4].to + 0.06];
  const [x0, x1] = [seen[0].X - 0.9, seen[4].X + 0.9];
  const px = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const py = (x) => h - B - ((x - x0) / (x1 - x0)) * (h - T - B);
  const out = [text(L, 26, 'Où est la pointe de chaque pied sur la piste, au fil du temps', { size: 17, bold: true })];
  out.push(`<circle cx="${L + 6}" cy="47" r="5" fill="${C.left}"/>`, text(L + 17, 52, 'pied gauche'), `<circle cx="${L + 116}" cy="47" r="5" fill="${C.right}"/>`, text(L + 127, 52, 'pied droit'));
  out.push(`<rect x="${L + 216}" y="40" width="14" height="14" fill="${C.grid}"/>`, text(L + 237, 52, 'appui trouvé : le pied ne bouge plus'));
  for (const c of seen) out.push(`<rect x="${px(c.td).toFixed(1)}" y="${T}" width="${(px(c.to) - px(c.td)).toFixed(1)}" height="${h - T - B}" fill="${C.grid}"/>`);
  for (let x = Math.ceil(x0 / 2) * 2; x < x1; x += 2) {
    out.push(`<line x1="${L}" x2="${W - R}" y1="${py(x)}" y2="${py(x)}" stroke="${C.axis}" stroke-width="0.5"/>`, text(L - 8, py(x) + 5, `${x} m`, { at: 'end', fill: C.soft }));
  }
  for (let t = Math.ceil(t0 * 5) / 5; t < t1; t += 0.2) out.push(text(px(t), h - B + 20, `${fr(t, 1)} s`, { at: 'middle', fill: C.soft }));
  out.push(`<line x1="${L}" x2="${W - R}" y1="${h - B}" y2="${h - B}" stroke="${C.axis}"/>`);
  for (const [k, colour] of [[LM.L_TOE, C.left], [LM.R_TOE, C.right]]) {
    const pts = [];
    for (const f of sim.frames) {
      if (!f.pts || f.t < t0 || f.t > t1) continue;
      const g = groundBelow(H, f.pts[k * 3], 0.61);
      if (g && g[0] > x0 && g[0] < x1) pts.push(`${px(f.t).toFixed(1)},${py(g[0]).toFixed(1)}`);
    }
    out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${colour}" stroke-width="2" stroke-linejoin="round"/>`);
  }
  // Un pas mesuré : sa longueur (verticale) et sa durée (horizontale), d'un milieu d'appui au suivant.
  const [a, b] = [seen[2], seen[3]];
  const [xa, xb] = [px((a.td + a.to) / 2), px((b.td + b.to) / 2)];
  const [ya, yb] = [py(a.X), py(b.X)];
  const line = `stroke="${C.ink}" stroke-width="1.5" stroke-dasharray="4 3"`;
  out.push(`<line x1="${xa}" x2="${xb}" y1="${ya}" y2="${ya}" ${line}/>`, `<line x1="${xb}" x2="${xb}" y1="${ya}" y2="${yb}" ${line}/>`);
  const box = (x, y, w, s) => out.push(`<rect x="${x}" y="${y - 16}" width="${w}" height="23" fill="#fff" stroke="${C.ink}" rx="4"/>`, text(x + w / 2, y, s, { at: 'middle', bold: true }));
  box((xa + xb) / 2 - 72, ya + 26, 144, `durée : ${fr(b.step.time, 3)} s`);
  box(xb + 10, (ya + yb) / 2 + 5, 140, `longueur : ${fr(b.step.length, 2)} m`);
  out.push(text(L, h - 8, `Vitesse du pas = ${fr(b.step.length, 2)} m ÷ ${fr(b.step.time, 3)} s = ${fr(b.step.speed, 1)} m/s. Course simulée à 240 images par seconde.`, { fill: C.soft }));
  writeFileSync(`${OUT}appuis.svg`, svg(W, h, out));
}

/** Les progrès du suivi, instants annotés justes (chiffres de docs/suivi-et-precision.md). */
function banc() {
  const rows = [
    ['300 m de nuit, 53 instants annotés'],
    ['Premier essai', 0, 53], ['Départ accroupi, haut blanc', 15, 53], ['Reprise en mosaïque', 48, 53], ['Prévision pendant les pertes', 50, 53],
    ['Six vidéos, 12 passages, 373 instants'],
    ['Suivi simple', 279, 373], ['Suivi « Peloton »', 345, 373],
  ];
  const [W, L, bar] = [900, 250, 560];
  let y = 60;
  const out = [text(20, 28, "Instants où l'app suit la bonne personne", { size: 17, bold: true })];
  for (const [name, ok, all] of rows) {
    if (all === undefined) {
      out.push(text(20, y + 12, name, { bold: true }));
      y += 28;
      continue;
    }
    const w = (bar * ok) / all;
    out.push(text(L - 12, y + 15, name, { at: 'end', fill: C.soft }));
    if (w) out.push(`<path d="M${L} ${y}h${w - 4}q4 0 4 4v12q0 4 -4 4h${4 - w}z" fill="${C.left}"/>`);
    out.push(text(L + w + 8, y + 15, `${ok} sur ${all}`, { bold: true }));
    y += 30;
    if (name.startsWith('Prévision')) y += 14;
  }
  writeFileSync(`${OUT}banc-suivi.svg`, svg(W, y + 8, out));
}

/** PNG en niveaux de gris. */
function png(gray, w, h) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [n, c] = [Buffer.alloc(4), Buffer.alloc(4)];
    n.writeUInt32BE(data.length);
    c.writeUInt32BE(crc32(body));
    return Buffer.concat([n, body, c]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = gray[y * w + x];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Une image de synthèse, et la grille en mètres que l'app retrouve d'après les seules lignes blanches. */
async function couloirs() {
  const run = filmRun({ LaneWatch, simulateRun, f: 3000, k1: 0.1, C: [40, -14, 5.5], steps: 8, startX: 33 });
  const sol = await solveLanes(run.watch, { poses: run.poses, height: 1.75 });
  if (!sol.ok) throw new Error(`calage refusé : ${sol.reason}`);
  const cams = laneCameras(run.watch, sol.keys, sol.best);
  // Une image où un pied est posé (sa place sur la piste ne change pas d'une image à l'autre), vers le milieu de la course.
  const lowest = (p) => (p[LM.L_TOE * 3 + 1] > p[LM.R_TOE * 3 + 1] ? LM.L_TOE : LM.R_TOE);
  const ground = (k, toe) => onGround(cams.get(k), run.poses[k].pts[toe * 3], run.poses[k].pts[toe * 3 + 1]);
  const ready = (k) => run.poses[k]?.pts && cams.has(k);
  const still = run.poses.map((p) => p.i).filter((k) => ready(k - 1) && ready(k) && ready(k + 1)).map((k) => {
    const toe = lowest(run.poses[k].pts);
    return { k, move: Math.abs(ground(k + 1, toe)[0] - ground(k - 1, toe)[0]) };
  });
  const third = still.length / 3;
  const { k: i } = still.slice(third, 2 * third).sort((p, q) => p.move - q.move)[0];
  const { pts } = run.poses[i];
  const [W, H] = [1920, 1080];
  const cam = cams.get(i);
  const at = (X, Y, Z) => project(cam, X, Y, Z);
  const out = [`<image href="data:image/png;base64,${png(run.render(i, W, H), W, H).toString('base64')}" width="${W}" height="${H}" style="filter:contrast(.6) brightness(1.15)"/>`, `<clipPath id="c"><rect x="600" width="${W}" height="${H}"/></clipPath><g clip-path="url(#c)">`];
  const seg = (a, b, w) => a && b && out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${C.lit}" stroke-width="${w}"/>`);
  // Abscisse vue au milieu de l'image, à l'endroit de la course.
  let mid = 0;
  for (let X = -60, best = Infinity; X < 60; X += 0.1) {
    const p = at(X, 0.61, 0);
    if (p && Math.abs(p[0] - W / 2) < best) [best, mid] = [Math.abs(p[0] - W / 2), X];
  }
  for (let j = -1; j <= 6; j++) for (let k = -12; k < 12; k++) seg(at(mid + k, j * 1.22, 0), at(mid + k + 1, j * 1.22, 0), 4);
  const lane = Math.floor(ground(i, lowest(pts))[1] / 1.22) * 1.22;
  for (let k = -12; k <= 12; k++) seg(at(Math.round(mid) + k, lane, 0), at(Math.round(mid) + k, lane + 1.22, 0), 3);
  out.push('</g>');
  const P = (k) => [pts[k * 3], pts[k * 3 + 1]];
  const bone = (a, b, colour) => out.push(`<line x1="${P(a)[0]}" y1="${P(a)[1]}" x2="${P(b)[0]}" y2="${P(b)[1]}" stroke="${colour}" stroke-width="9" stroke-linecap="round"/>`);
  for (const [a, b] of [[11, 12], [11, 23], [12, 24], [23, 24]]) bone(a, b, '#fff');
  for (const [a, b] of [[11, 13], [13, 15], [23, 25], [25, 27], [27, 31]]) bone(a, b, '#6aa6ff');
  for (const [a, b] of [[12, 14], [14, 16], [24, 26], [26, 28], [28, 32]]) bone(a, b, '#ff9240');
  const dir = mkdtempSync(`${tmpdir()}/figures-`);
  writeFileSync(`${dir}/f.html`, `<body style="margin:0">${svg(W, H, out)}`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${dir}/p`, `--window-size=${W},${H}`, `--screenshot=${dir}/f.png`, `file://${dir}/f.html`], { stdio: 'ignore', timeout: 40000 });
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '--resampleWidth', '1200', `${dir}/f.png`, '--out', `${OUT}couloirs.jpg`], { stdio: 'ignore' });
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

appuis();
banc();
await couloirs();

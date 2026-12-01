// Interface : chargement de la vidéo, calibration, analyse, résultats.

import { computeHomography, invertH, isConvexQuad, mul3 } from './geometry.js';
import { analyzeRun, stabilizeFrames, toCSV } from './analysis.js';
import { loadPose, extractPoses, detectFps, detectPeople } from './pose.js';
import { mp4Fps } from './mp4.js';
import { drawCalibration, drawSkeleton, drawContacts, drawTarget, drawBox, drawPeople, drawTechnique } from './overlay.js';
import { renderCharts } from './charts.js';
import { REPERES, postureAt, stanceLeg } from './technique.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');
const videoWrap = $('videoWrap');

const state = {
  url: null,
  fileName: '',
  start: 0,
  end: null,
  target: null, // athlète désigné : { x, y, size?, color?, box? } en pixels vidéo
  pickBox: null, // cadre en cours de tracé autour de l'athlète
  people: null, // coureurs trouvés sur l'image affichée, à désigner d'un toucher (null : recherche en cours)
  fixing: false, // désignation pour corriger le suivi (et non pour choisir le départ)
  anchors: [], // corrections du suivi « c'est moi, là » : { mediaTime, x, y, size?, color? }
  passages: [], // temps de passage : { mediaTime, d }
  calib: { points: [], H: null, Hinv: null, time: 0 },
  mode: null, // 'calib' | 'pick' | null
  drag: -1,
  frames: null,
  result: null,
  running: false,
  livePts: null,
  abort: null,
};

// Zoom sur la vidéo : grossissement, centre affiché (pixels vidéo) et mode « Suivre l'athlète ».
const ZMAX = 6;
const view = { z: 1, cx: 0, cy: 0, follow: false };

const nf = (d) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmt = (v, d) => (Number.isFinite(v) ? nf(d).format(v) : '—');
const num = (id) => parseFloat(String($(id).value).replace(',', '.'));
const fps = () => num('fps');
const slow = () => Number($('slow').value) || 1;
const calMode = () => document.querySelector('input[name="calmode"]:checked').value;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- Vues : Vidéo · Résultats · Conseils ----------

const VIEWS = { video: 'viewVideo', results: 'viewResults', tips: 'viewTips' };
let currentView = 'video';

function showView(name, { scroll = true } = {}) {
  if (!VIEWS[name]) return;
  currentView = name;
  for (const [key, id] of Object.entries(VIEWS)) $(id).hidden = key !== name;
  document.querySelectorAll('[data-view-target]').forEach((b) => {
    if (b.classList.contains('brand')) return;
    if (b.dataset.viewTarget === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (name === 'video') resizeCanvas();
  if (scroll) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

document.querySelectorAll('[data-view-target]').forEach((b) =>
  b.addEventListener('click', (e) => {
    e.preventDefault();
    showView(b.dataset.viewTarget);
  })
);

// ---------- Préférences (confort uniquement, facultatif) ----------

const PREFS = ['d1', 'd2', 'laneW', 'height', 'model'];
try {
  const saved = JSON.parse(localStorage.getItem('sprint-video-prefs') || '{}');
  for (const k of PREFS) if (saved[k] != null) $(k).value = saved[k];
} catch {
  /* stockage indisponible : on garde les valeurs par défaut */
}
function savePrefs() {
  try {
    localStorage.setItem('sprint-video-prefs', JSON.stringify(Object.fromEntries(PREFS.map((k) => [k, $(k).value]))));
  } catch {
    /* ignoré */
  }
}

// ---------- Chargement de la vidéo ----------

function loadFile(file) {
  if (!file) return;
  if (!file.type.startsWith('video/') && !/\.(mov|mp4|m4v|webm|mkv)$/i.test(file.name)) {
    showError("Ce fichier n'est pas une vidéo.");
    return;
  }
  if (state.url) URL.revokeObjectURL(state.url);
  Object.assign(state, {
    url: URL.createObjectURL(file),
    file,
    fileName: file.name,
    start: 0,
    end: null,
    target: null,
    frames: null,
    result: null,
    mode: null,
    passages: [],
    liveBox: null,
    people: null,
    fixing: false,
    anchors: [],
  });
  resetView();
  state.calib = { points: [], H: null, Hinv: null, time: 0 };
  state.stale = false;
  renderPassages();
  $('resultsEmpty').hidden = false;
  $('results').hidden = true;
  hideError();
  $('fps').value = '';
  video.src = state.url;
}

video.addEventListener('loadedmetadata', async () => {
  // Certaines vidéos (WebM enregistrées dans un navigateur) n'annoncent pas leur durée :
  // on la force en demandant d'aller très loin, puis on revient au début.
  if (!Number.isFinite(video.duration)) {
    await new Promise((resolve) => {
      video.addEventListener('durationchange', resolve, { once: true });
      video.currentTime = 1e101;
    });
    video.currentTime = 0;
  }
  $('dropzone').hidden = true;
  $('player').hidden = false;
  document.body.classList.add('has-video');
  videoWrap.style.setProperty('--ar', String(video.videoWidth / video.videoHeight));
  $('scrub').max = String(video.duration);
  state.end = video.duration;
  resetView();
  resizeCanvas();
  updateCalibration();
  updateZone();
  updateSteps();
  $('fpsHint').textContent = 'Détection de la cadence…';
  // Cadence exacte lue dans le fichier (MP4/MOV) ; à défaut, estimée en lisant quelques images.
  const fromFile = await mp4Fps(state.file).catch(() => null);
  const detected = fromFile || (await detectFps(video).catch(() => null));
  if (detected && !$('fps').value) $('fps').value = detected;
  const f = fps();
  if (detected) {
    $('fpsHint').textContent =
      (fromFile ? `Cadence lue dans le fichier : ${fmt(detected, 0)} i/s.` : `Cadence estimée : ${fmt(detected, 0)} i/s (vérifie-la).`) +
      (f >= 100
        ? ' Parfait pour les temps de contact.'
        : ' Les temps de contact seront approximatifs : filme au ralenti (120-240 i/s) pour les mesurer.');
  } else {
    $('fpsHint').textContent = 'Cadence non détectée : indique-la (souvent 30, 60, 120 ou 240 i/s).';
  }
  updateSteps();
  updateTime();
});

video.addEventListener('error', () => {
  if (!state.url) return;
  $('dropzone').hidden = false;
  $('player').hidden = true;
  showError(
    "Ton navigateur ne sait pas lire ce format de vidéo. Sur iPhone : Réglages › Appareil photo › Formats › « Le plus compatible », ou essaie avec Safari ou Chrome."
  );
});

$('file').addEventListener('change', (e) => loadFile(e.target.files[0]));
$('btnChangeVideo').addEventListener('click', () => $('file').click());

for (const zone of [$('dropzone'), document.querySelector('.stage')]) {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    $('dropzone').classList.add('dragover');
  });
  zone.addEventListener('dragleave', () => $('dropzone').classList.remove('dragover'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    $('dropzone').classList.remove('dragover');
    if (!state.running) loadFile(e.dataTransfer.files[0]);
  });
}

// ---------- Lecture ----------

function updateTime() {
  const t = video.currentTime || 0;
  let txt = `${fmt(t, 3)} s`;
  if (slow() > 1) txt += ` · réel ${fmt(t / slow(), 3)} s`;
  $('timeLabel').textContent = txt;
  $('scrub').value = String(t);
  $('playIcon').setAttribute('d', video.paused ? 'M8 5v14l11-7z' : 'M7 5h4v14H7zM13 5h4v14h-4z');
  $('btnPlay').setAttribute('aria-label', video.paused ? 'Lecture' : 'Pause');
}

function playLoop() {
  render();
  updateTime();
  if (!video.paused && 'requestVideoFrameCallback' in video) video.requestVideoFrameCallback(playLoop);
}

video.addEventListener('play', () => {
  if (state.mode === 'pick') setMode(null); // les cadres ne valent que pour l'image où on les a cherchés
  video.playbackRate = Number($('rate').value);
  if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(playLoop);
  updateTime();
});
video.addEventListener('pause', updateTime);
video.addEventListener('seeked', () => {
  if (!state.running) render();
  if (state.mode === 'pick') redetectSoon();
  updateTime();
});
video.addEventListener('timeupdate', () => {
  if (!state.running) {
    render();
    updateTime();
  }
});

function togglePlay() {
  if (state.running) return;
  if (video.paused) video.play();
  else video.pause();
}

function stepFrame(dir) {
  if (state.running) return;
  video.pause();
  const f = fps() || 30;
  // On vise le milieu de l'image voisine pour tomber exactement dessus.
  const i = Math.floor(video.currentTime * f + 1e-6) + dir;
  video.currentTime = Math.max(0, Math.min(video.duration - 1e-3, (i + 0.5) / f));
}

$('btnPlay').addEventListener('click', togglePlay);
$('btnPrev').addEventListener('click', () => stepFrame(-1));
$('btnNext').addEventListener('click', () => stepFrame(1));
$('scrub').addEventListener('input', (e) => {
  if (!state.running) video.currentTime = Number(e.target.value);
});
$('rate').addEventListener('change', () => (video.playbackRate = Number($('rate').value)));

document.addEventListener('keydown', (e) => {
  if (!video.videoWidth || e.target.closest('input, select, textarea, button')) return;
  if (e.key === 'ArrowLeft') stepFrame(-1);
  else if (e.key === 'ArrowRight') stepFrame(1);
  else if (e.key === ' ') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'Escape') setMode(null);
  else if (e.key === '+' || e.key === '=') zoomBy(1.6);
  else if (e.key === '-') zoomBy(1 / 1.6);
  else return;
  e.preventDefault();
});

// ---------- Dessin par-dessus la vidéo ----------

function resizeCanvas() {
  const r = videoWrap.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  overlay.width = Math.round(r.width * dpr);
  overlay.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  applyView();
  render();
}
new ResizeObserver(resizeCanvas).observe(videoWrap);

function frameAt(mediaTime) {
  const frames = state.frames;
  if (!frames?.length) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].mediaTime < mediaTime) lo = mid + 1;
    else hi = mid;
  }
  const cands = [frames[lo], frames[lo - 1]].filter(Boolean);
  const best = cands.reduce((a, b) => (Math.abs(b.mediaTime - mediaTime) < Math.abs(a.mediaTime - mediaTime) ? b : a));
  return Math.abs(best.mediaTime - mediaTime) <= 0.6 / (fps() || 30) ? best : null;
}

function render() {
  const w = overlay.clientWidth;
  const h = overlay.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!video.videoWidth) return;
  if (view.follow) followAthlete();
  // Zoom : on dessine décalé de la partie masquée, à l'échelle de la vidéo agrandie.
  const { kz: k, ox, oy } = viewMetrics();
  ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr);
  if (calMode() === 'plots' && ($('showCalib').checked || state.mode === 'calib')) {
    drawCalibration(ctx, k, {
      points: state.calib.points,
      Hinv: state.calib.Hinv,
      d1: num('d1'),
      d2: num('d2'),
      width: num('laneW'),
    });
  }
  if (state.running) {
    if (state.liveBox) {
      const { sx, sy, side } = state.liveBox;
      drawBox(ctx, k, sx, sy, sx + side, sy + side, { label: 'recherche' });
    }
    drawSkeleton(ctx, k, state.livePts);
    return;
  }
  const frame = state.frames ? frameAt(video.currentTime) : null;
  if (frame && $('showSkeleton').checked) drawSkeleton(ctx, k, frame.pts);
  if (frame?.cam && state.result?.ok && $('showContacts').checked) {
    const { S, Ux, Uy } = frame.cam;
    // Appuis proches de l'instant affiché : avec une caméra qui bouge, les plus anciens sortent de l'image.
    const now = video.currentTime / slow();
    const near = state.result.contacts.filter((c) => Math.abs(c.td - now) < 1.5);
    drawContacts(ctx, k, near, now, (x, y) => [(x - Ux) / S, (y - Uy) / S]);
    // Pendant un appui vu de côté : angles de la technique sur le squelette de l'image affichée.
    const c = $('showAngles').checked && frame.pts ? state.result.contacts.find((q) => q.tech && now >= q.tech.t - 0.5 / (fps() || 30) && now <= q.to) : null;
    if (c) {
      const P = [(c.px - Ux) / S, (c.py - Uy) / S];
      const stance = stanceLeg(frame.pts, P);
      const p = postureAt(frame.pts, stance, c.tech.dir);
      const cm = Number.isFinite(c.tech.pxPerMeter) ? ((p.footAhead * S) / c.tech.pxPerMeter) * 100 : NaN;
      const foot = { G: 'pied gauche', D: 'pied droit' }[c.foot] || '';
      drawTechnique(ctx, k, frame.pts, { stance, values: { trunk: p.trunk, shin: p.shin, thigh: p.thigh, cm }, title: `Appui ${c.index}${foot ? ` · ${foot}` : ''}` });
    }
  }
  if (state.mode === 'pick' && state.people && !state.pickBox) drawPeople(ctx, k, state.people);
  if (state.pickBox) {
    const b = state.pickBox;
    drawBox(ctx, k, Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3]), { dashed: false });
  } else if (state.target && state.mode !== 'pick' && !state.frames && atStart()) {
    const t = state.target;
    if (t.box) drawBox(ctx, k, t.box[0], t.box[1], t.box[2], t.box[3], { dashed: false, label: 'toi' });
    else drawTarget(ctx, k, [t.x, t.y]);
  }
}

/** La vidéo est-elle sur l'image où l'athlète a été désigné ? */
const atStart = () => Math.abs(video.currentTime - state.start) < 0.6 / (fps() || 30);

for (const id of ['showSkeleton', 'showContacts', 'showCalib', 'showAngles']) $(id).addEventListener('change', render);

// ---------- Clics sur la vidéo : calibration et choix de l'athlète ----------

const CALIB_STEPS = [
  'ligne proche de la caméra, repère A',
  'ligne proche de la caméra, repère B',
  'ligne du fond, repère B',
  'ligne du fond, repère A',
];

function setMode(mode) {
  state.mode = mode;
  if (mode) video.pause();
  $('btnCalib').setAttribute('aria-pressed', String(mode === 'calib'));
  $('btnPick').setAttribute('aria-pressed', String(mode === 'pick' && !state.fixing));
  $('btnFix').setAttribute('aria-pressed', String(mode === 'pick' && state.fixing));
  videoWrap.classList.toggle('clickable', !!mode);
  state.pickBox = null;
  if (mode === 'pick') findPeople();
  else {
    detectToken++; // une recherche encore en cours ne s'affichera pas
    clearTimeout(redetectTimer);
    state.people = null;
    state.fixing = false;
  }
  updateClickHint();
  render();
}

function updateClickHint() {
  const hint = $('clickHint');
  if (state.mode === 'calib') {
    const n = state.calib.points.length;
    hint.textContent = `Point ${n + 1}/4 : clique sur le plot « ${CALIB_STEPS[n]} »`;
  } else if (state.mode === 'pick') {
    const n = state.people?.length;
    if (state.people === null) hint.textContent = peopleReady ? 'Recherche des coureurs…' : 'Préparation de la détection…';
    else if (n) hint.textContent = `${n === 1 ? '1 coureur trouvé' : `${n} coureurs trouvés`} : touche ${state.fixing ? 'le bon coureur' : 'ton cadre'}`;
    else hint.textContent = 'Aucun coureur trouvé : touche-toi, ou trace un cadre autour de toi';
  }
  hint.hidden = !state.mode;
}

// ---------- Coureurs trouvés sur l'image : on touche le sien ----------

let detectToken = 0;
let peopleReady = false;
let redetectTimer = 0;

/** Cherche tous les coureurs sur l'image affichée (seulement la partie visible si on a zoomé). */
async function findPeople({ keep = false } = {}) {
  const token = ++detectToken;
  if (!keep) state.people = null;
  updateClickHint();
  let people = [];
  try {
    people = await detectPeople(video, { model: $('model').value, region: visibleRegion() });
    peopleReady = true;
  } catch (err) {
    console.error(err); // modèle indisponible (hors ligne) : on désigne l'athlète à la main
  }
  if (token !== detectToken || state.mode !== 'pick') return;
  state.people = people;
  updateClickHint();
  render();
}

/** Nouvelle recherche après un changement d'image ou de zoom (en attendant la fin du geste). */
function redetectSoon({ keep = false } = {}) {
  if (state.mode !== 'pick') return;
  clearTimeout(redetectTimer);
  if (!keep) {
    detectToken++;
    state.people = null;
    updateClickHint();
  }
  redetectTimer = setTimeout(() => findPeople({ keep }), 250);
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const fromPerson = (q) => ({ x: q.center[0], y: q.center[1], size: q.size, color: q.color, box: q.box });
/** Les autres coureurs repérés sur la même image : le suivi garde aussi leur trace. */
const othersThan = (q) =>
  (state.people || []).filter((p) => p !== q).map((p) => ({ x: p.center[0], y: p.center[1], size: p.size, color: p.color }));

/** Le coureur trouvé sous le doigt (cadres qui se chevauchent : celui dont le centre est le plus proche). */
function personAt(p) {
  const { kz } = viewMetrics();
  const hits = (state.people || []).filter((q) => {
    const m = Math.max(10 / kz, 0.06 * q.size); // marge : 10 px d'écran ou le bord du cadre dessiné
    return p[0] >= q.box[0] - m && p[0] <= q.box[2] + m && p[1] >= q.box[1] - m && p[1] <= q.box[3] + m;
  });
  return hits.sort((a, b) => dist(a.center, p) / a.size - dist(b.center, p) / b.size)[0] || null;
}

function pickAthlete() {
  const [x0, y0, x1, y1] = state.pickBox;
  state.pickBox = null;
  const { kz } = viewMetrics();
  const big = Math.abs(x1 - x0) * kz > 12 && Math.abs(y1 - y0) * kz > 12;
  let target;
  if (big) {
    // Cadre tracé : le coureur trouvé dont le centre y tombe (taille et maillot connus), sinon le cadre lui-même.
    const b = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    const c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const inside = (state.people || []).filter(
      (q) => q.center[0] >= b[0] && q.center[0] <= b[2] && q.center[1] >= b[1] && q.center[1] <= b[3]
    );
    const q = inside.sort((m, n) => dist(m.center, c) - dist(n.center, c))[0];
    target = q ? { ...fromPerson(q), others: othersThan(q) } : { x: c[0], y: c[1], size: b[3] - b[1], box: b, others: othersThan(null) };
  } else {
    // Simple toucher : le cadre touché, sinon la position seulement (la taille sera trouvée par la détection).
    const q = personAt([x0, y0]);
    target = q ? { ...fromPerson(q), others: othersThan(q) } : { x: x0, y: y0, size: null };
  }
  if (state.fixing) {
    // Correction : le suivi repart de cette image, sur la personne touchée.
    const anchor = { mediaTime: video.currentTime, ...target };
    state.anchors = [...state.anchors.filter((a) => Math.abs(a.mediaTime - anchor.mediaTime) > 0.5 / (fps() || 30)), anchor];
    setMode(null);
    run({ from: anchor });
    return;
  }
  state.target = target;
  markStale();
  state.start = video.currentTime;
  // Nouveau départ : seules les corrections qui suivent restent valables.
  state.anchors = state.anchors.filter((a) => a.mediaTime > state.start);
  if (state.end != null && state.end <= state.start + 0.2) state.end = video.duration;
  setMode(null);
  updateZone();
  updateFollowButton();
}

// ---------- Gestes sur la vidéo : toucher, tracer, glisser, pincer ----------

function localPoint(clientX, clientY) {
  const r = overlay.getBoundingClientRect();
  return [clientX - r.left, clientY - r.top];
}

function videoPoint(e) {
  const [sx, sy] = localPoint(e.clientX, e.clientY);
  const { kz, ox, oy } = viewMetrics();
  return [(sx + ox) / kz, (sy + oy) / kz];
}

function hitPoint(p) {
  const { kz } = viewMetrics();
  return state.calib.points.findIndex((q) => Math.hypot((q[0] - p[0]) * kz, (q[1] - p[1]) * kz) < 14);
}

const pointers = new Map(); // doigts (ou souris) posés sur la vidéo : id → [clientX, clientY]
let gesture = null; // 'tap' | 'pan' | 'pinch' | 'pick' | 'drag'

function startPinch() {
  const [a, b] = [...pointers.values()];
  const [mx, my] = localPoint((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  const { kz, ox, oy } = viewMetrics();
  return { kind: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: view.z, px: (mx + ox) / kz, py: (my + oy) / kz };
}

function movePinch() {
  const [a, b] = [...pointers.values()];
  const g = gesture;
  const z = clamp((g.z0 * Math.hypot(a[0] - b[0], a[1] - b[1])) / g.d0, 1, ZMAX);
  const [mx, my] = localPoint((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  const { w, h, k } = viewMetrics();
  // Le point de la vidéo pris entre les doigts reste entre les doigts (sauf en mode « Suivre »).
  if (view.follow) setView(z, view.cx, view.cy);
  else setView(z, g.px + (w / 2 - mx) / (k * z), g.py + (h / 2 - my) / (k * z));
}

overlay.addEventListener('pointerdown', (e) => {
  if (!video.videoWidth || (e.pointerType === 'mouse' && e.button !== 0)) return;
  try {
    overlay.setPointerCapture(e.pointerId);
  } catch {
    // pointeur déjà relâché : le geste continue sans capture
  }
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    // Deux doigts : on pince pour zoomer ; le geste à un doigt commencé est abandonné.
    state.pickBox = null;
    state.drag = -1;
    gesture = startPinch();
    render();
    return;
  }
  if (pointers.size > 2) return;
  const p = videoPoint(e);
  const start = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, p };
  if (state.running) {
    gesture = { kind: 'tap', ...start };
    return;
  }
  const hit = calMode() === 'plots' && state.mode !== 'pick' ? hitPoint(p) : -1;
  if (hit >= 0) {
    state.drag = hit;
    gesture = { kind: 'drag' };
  } else if (state.mode === 'pick') {
    state.pickBox = [p[0], p[1], p[0], p[1]];
    gesture = { kind: 'pick' };
  } else {
    // Toucher (plot de calibration) ou, s'il glisse, déplacement de l'image zoomée.
    gesture = { kind: 'tap', ...start };
  }
});

overlay.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (!gesture) return;
  if (gesture.kind === 'pinch') {
    if (pointers.size >= 2) movePinch();
    return;
  }
  if (gesture.kind === 'drag') {
    state.calib.points[state.drag] = videoPoint(e);
    updateCalibration();
    return;
  }
  if (gesture.kind === 'pick') {
    const p = videoPoint(e);
    state.pickBox[2] = p[0];
    state.pickBox[3] = p[1];
    render();
    return;
  }
  const dx = e.clientX - gesture.x;
  const dy = e.clientY - gesture.y;
  if (gesture.kind === 'tap' && Math.hypot(dx, dy) > 8) {
    gesture = view.z > 1 ? { ...gesture, kind: 'pan' } : null;
    if (gesture) setFollow(false);
  }
  if (gesture?.kind === 'pan') {
    const { kz } = viewMetrics();
    setView(view.z, gesture.cx - dx / kz, gesture.cy - dy / kz);
  }
});

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  const g = gesture;
  if (g?.kind === 'pinch') {
    if (pointers.size < 2) gesture = null; // le doigt restant ne fait plus rien jusqu'à ce qu'il se lève
    if (pointers.size === 0) afterZoom();
    return;
  }
  if (pointers.size > 0) return;
  gesture = null;
  if (e.type === 'pointercancel' || !g) {
    // Défilement de la page pris en charge par le navigateur : rien n'est désigné.
    state.pickBox = null;
    state.drag = -1;
    render();
    return;
  }
  if (g.kind === 'drag') state.drag = -1;
  else if (g.kind === 'tap' && state.running) {
    // Pendant l'analyse : toucher un coureur corrige le suivi à partir de cette image.
    state.anchors.push({ mediaTime: video.currentTime, x: g.p[0], y: g.p[1] });
    flash('Suivi corrigé : il repart du coureur touché');
  } else if (g.kind === 'pan') afterZoom();
  else if (g.kind === 'pick') pickAthlete();
  else if (g.kind === 'tap' && !state.running && state.mode === 'calib' && state.calib.points.length < 4) {
    state.calib.points.push(g.p);
    if (state.calib.points.length === 4) {
      state.calib.time = video.currentTime;
      setMode(null);
    }
    updateCalibration();
    updateClickHint();
  }
}
overlay.addEventListener('pointerup', endPointer);
overlay.addEventListener('pointercancel', endPointer);

// ---------- Zoom sur la vidéo ----------

/** Échelles et décalage de l'image zoomée, en pixels de l'écran. */
function viewMetrics() {
  const w = overlay.clientWidth;
  const h = overlay.clientHeight;
  const vw = video.videoWidth || 1;
  const vh = video.videoHeight || 1;
  const k = w / vw;
  const kz = k * view.z;
  if (view.z <= 1) return { w, h, k, kz, ox: 0, oy: 0 };
  return { w, h, k, kz, ox: (view.cx - vw / (2 * view.z)) * kz, oy: (view.cy - vh / (2 * view.z)) * kz };
}

/** Partie de la vidéo visible à l'écran, en pixels vidéo. */
function visibleRegion() {
  const hw = video.videoWidth / (2 * view.z);
  const hh = video.videoHeight / (2 * view.z);
  return view.z <= 1
    ? [0, 0, video.videoWidth, video.videoHeight]
    : [view.cx - hw, view.cy - hh, view.cx + hw, view.cy + hh];
}

function clampView() {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  view.z = clamp(view.z, 1, ZMAX);
  const hw = vw / (2 * view.z);
  const hh = vh / (2 * view.z);
  view.cx = clamp(view.cx, hw, vw - hw);
  view.cy = clamp(view.cy, hh, vh - hh);
}

function applyView() {
  const { ox, oy } = viewMetrics();
  video.style.transform = view.z > 1 ? `translate(${-ox}px, ${-oy}px) scale(${view.z})` : '';
  videoWrap.classList.toggle('zoomed', view.z > 1);
  const label = `×${nf(1).format(Math.round(view.z * 10) / 10).replace(/,0$/, '')}`;
  if ($('zoomLevel').textContent !== label) $('zoomLevel').textContent = label;
  $('btnZoomOut').disabled = view.z <= 1;
  $('btnZoomIn').disabled = view.z >= ZMAX - 1e-6;
}

function setView(z, cx, cy) {
  if (!video.videoWidth) return;
  Object.assign(view, { z, cx, cy });
  clampView();
  applyView();
  render();
}

function resetView() {
  Object.assign(view, { z: 1, cx: (video.videoWidth || 0) / 2, cy: (video.videoHeight || 0) / 2, follow: false });
  $('btnFollow').setAttribute('aria-pressed', 'false');
  applyView();
  updateFollowButton();
}

/** Zoome en gardant fixe le point (sx, sy) de l'écran. */
function zoomAt(z, sx, sy) {
  const { w, h, k, kz, ox, oy } = viewMetrics();
  const nz = clamp(z, 1, ZMAX);
  const px = (sx + ox) / kz;
  const py = (sy + oy) / kz;
  setView(nz, px + (w / 2 - sx) / (k * nz), py + (h / 2 - sy) / (k * nz));
}

/** Boutons + et − : on zoome sur l'athlète quand on sait où il est, sinon sur le centre de l'image. */
function zoomBy(f) {
  const a = f > 1 && !view.follow ? athleteNow() : null;
  const r = visibleRegion();
  const seen = a && a.x >= r[0] && a.x <= r[2] && a.y >= r[1] && a.y <= r[3];
  if (seen) setView(view.z * f, a.x, a.y);
  else setView(view.z * f, view.cx, view.cy);
  afterZoom();
}

/** Après un zoom ou un déplacement : en train de se désigner, on cherche les coureurs dans la nouvelle vue. */
function afterZoom() {
  redetectSoon({ keep: true });
}

$('btnZoomIn').addEventListener('click', () => zoomBy(1.6));
$('btnZoomOut').addEventListener('click', () => zoomBy(1 / 1.6));

overlay.addEventListener(
  'wheel',
  (e) => {
    if (!video.videoWidth) return;
    const unit = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) {
      // Pincer sur un pavé tactile, ou Ctrl + molette.
      e.preventDefault();
      const [sx, sy] = localPoint(e.clientX, e.clientY);
      zoomAt(view.z * Math.exp(-clamp(e.deltaY * unit, -50, 50) * 0.01), sx, sy);
      afterZoom();
    } else if (view.z > 1) {
      // Zoomé : la molette (ou deux doigts sur le pavé) déplace l'image au lieu de la page.
      e.preventDefault();
      const { kz } = viewMetrics();
      setFollow(false);
      setView(view.z, view.cx + (e.deltaX * unit) / kz, view.cy + (e.deltaY * unit) / kz);
      afterZoom();
    }
  },
  { passive: false }
);

// ---------- Mode « Suivre » : l'athlète reste au centre ----------

/** Hanches et taille d'une pose (pixels vidéo). */
function poseInfo(pts) {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 33; i++) {
    const y = pts[i * 3 + 1];
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x: (pts[69] + pts[72]) / 2, y: (pts[70] + pts[73]) / 2, size: y1 - y0 };
}

/** Où est l'athlète sur l'image affichée : pendant l'analyse, après, ou au moment où il a été désigné. */
function athleteNow() {
  if (state.running) {
    if (state.livePts) return poseInfo(state.livePts);
    if (state.liveBox) {
      const { sx, sy, side } = state.liveBox;
      return { x: sx + side / 2, y: sy + side / 2, size: side / 2.4 };
    }
    return null;
  }
  const f = state.frames ? frameAt(video.currentTime) : null;
  if (f?.pts) return poseInfo(f.pts);
  if (state.target && !state.frames && atStart()) return { x: state.target.x, y: state.target.y, size: state.target.size };
  return null;
}

/** Recentre la vue sur l'athlète (appelé à chaque image dessinée). */
function followAthlete() {
  const a = athleteNow();
  if (!a) return;
  const s = video.paused && !state.running ? 1 : 0.35; // lissé pendant la lecture, net image par image
  view.cx += (a.x - view.cx) * s;
  view.cy += (a.y - view.cy) * s;
  clampView();
  applyView();
}

function setFollow(on) {
  if (view.follow === on) return;
  view.follow = on;
  $('btnFollow').setAttribute('aria-pressed', String(on));
  if (!on) return;
  const a = athleteNow();
  // Sans zoom, on grossit pour que l'athlète occupe 40 % de la hauteur de l'image (de la place pour se redresser).
  const z = view.z < 1.5 ? (a?.size ? clamp((0.4 * video.videoHeight) / a.size, 1.6, 3.5) : 2.5) : view.z;
  setView(z, a ? a.x : view.cx, a ? a.y : view.cy);
}

function updateFollowButton() {
  const can = !!(state.target || state.frames || state.running);
  $('btnFollow').disabled = !can;
  if (!can) setFollow(false);
  // Corriger le suivi : une fois l'analyse faite.
  $('btnFix').hidden = !state.frames || state.running;
}

$('btnFix').addEventListener('click', () => {
  if (state.mode === 'pick' && state.fixing) return setMode(null);
  const end = state.end ?? video.duration;
  if (video.currentTime < state.start || video.currentTime > end) {
    flash('Mets la vidéo dans la zone analysée, à un moment où tu es visible');
    return;
  }
  state.fixing = true;
  setMode('pick');
});

$('btnFollow').addEventListener('click', () => setFollow(!view.follow));

$('btnCalib').addEventListener('click', () => {
  if (state.mode === 'calib') return setMode(null);
  if (state.calib.points.length >= 4) state.calib.points = [];
  updateCalibration();
  setMode('calib');
});

$('btnCalibClear').addEventListener('click', () => {
  state.calib.points = [];
  updateCalibration();
  if (state.mode === 'calib') updateClickHint();
});

$('btnPick').addEventListener('click', () => setMode(state.mode === 'pick' ? null : 'pick'));

$('btnEnd').addEventListener('click', () => {
  if (!video.videoWidth) return;
  if (video.currentTime <= state.start + 0.2) {
    showError("La fin doit être après le début de la zone (le moment où tu as choisi l'athlète).");
    return;
  }
  hideError();
  state.end = video.currentTime;
  updateZone();
  markStale();
});

for (const id of ['d1', 'd2', 'laneW']) {
  $(id).addEventListener('input', () => {
    updateCalibration();
    savePrefs();
    markStale();
  });
}
for (const id of ['height', 'model']) $(id).addEventListener('change', () => (savePrefs(), markStale()));
for (const id of ['fps', 'slow']) {
  $(id).addEventListener('input', () => (updateZone(), updateTime(), renderPassages(), markStale()));
}

document.querySelectorAll('input[name="calmode"]').forEach((r) =>
  r.addEventListener('change', () => {
    const plots = calMode() === 'plots';
    $('calPlots').hidden = !plots;
    $('calTaille').hidden = plots;
    if (!plots && state.mode === 'calib') setMode(null);
    markStale();
    render();
  })
);

// ---------- Temps de passage ----------

function renderPassages() {
  const list = $('passages');
  list.replaceChildren(
    ...state.passages.map((p, i) => {
      const li = document.createElement('li');
      const txt = document.createElement('span');
      txt.textContent = `${fmt(p.mediaTime / slow(), 2)} s → ${fmt(p.d, p.d % 1 ? 1 : 0)} m`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'remove';
      del.textContent = 'Retirer';
      del.setAttribute('aria-label', `Retirer le passage à ${p.d} m`);
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        state.passages.splice(i, 1);
        renderPassages();
        markStale();
      });
      li.title = 'Aller à cet instant';
      li.addEventListener('click', () => {
        if (!state.running) video.currentTime = p.mediaTime;
      });
      li.append(txt, del);
      return li;
    })
  );
}

$('btnPassage').addEventListener('click', () => {
  if (!video.videoWidth || state.running) return;
  const d = num('passDist');
  if (!Number.isFinite(d)) return showError('Indique la distance du repère (en mètres).');
  hideError();
  state.passages = state.passages.filter((p) => Math.abs(p.mediaTime - video.currentTime) > 1e-3 && p.d !== d);
  state.passages.push({ mediaTime: video.currentTime, d });
  state.passages.sort((a, b) => a.mediaTime - b.mediaTime);
  renderPassages();
  markStale();
});

function updateCalibration() {
  const pts = state.calib.points;
  const d1 = num('d1');
  const d2 = num('d2');
  const w = num('laneW');
  const label = $('calibLabel');
  state.calib.H = null;
  state.calib.Hinv = null;
  label.classList.remove('ok');
  if (pts.length < 4) {
    label.textContent = pts.length
      ? `${pts.length}/4 points placés.`
      : "Touche les 4 plots sur la vidéo, dans l'ordre du schéma.";
  } else if (!(d1 !== d2 && w > 0)) {
    label.textContent = 'Les repères A et B doivent être différents, et la largeur du couloir positive.';
  } else if (!isConvexQuad(pts)) {
    label.textContent = "Les 4 points se croisent : respecte l'ordre 1-2-3-4 du schéma (Effacer pour recommencer).";
  } else {
    const H = computeHomography(pts, [[d1, 0], [d2, 0], [d2, w], [d1, w]]);
    const Hinv = H && invertH(H);
    if (H && Hinv) {
      state.calib.H = H;
      state.calib.Hinv = Hinv;
      label.textContent = 'Calibration prête. Vérifie que la grille jaune suit les lignes de la piste (1 trait = 1 m). Tu peux déplacer les points.';
      label.classList.add('ok');
    } else {
      label.textContent = 'Calibration impossible avec ces points : recommence.';
    }
  }
  updateSteps();
  render();
}

function updateZone() {
  if (!video.videoWidth) return;
  const end = state.end ?? video.duration;
  const n = Math.max(0, Math.round((end - state.start) * (fps() || 0)));
  const who = state.target ? 'athlète choisi' : "athlète : le plus grand à l'image";
  $('zoneLabel').textContent =
    `Zone : ${fmt(state.start, 2)} s → ${fmt(end, 2)} s` + (n ? ` (${n} images)` : '') + ` · ${who}.`;
  $('zoneLabel').classList.toggle('ok', !!state.target);
  // Contexte de la course dans la barre d'app : vidéo, cadence, durée analysée.
  // (Contexte d'abord, nom du fichier en dernier : sur téléphone, c'est lui qui est tronqué.)
  const shortName = (state.fileName || '').replace(/\.[^.]+$/, '');
  $('appbarSub').textContent = [fps() > 0 ? `${fmt(fps(), 0)} i/s` : '', `${fmt(end - state.start, 1)} s analysées`, shortName]
    .filter(Boolean)
    .join(' · ');
  updateSteps();
}

function updateSteps() {
  const loaded = !!video.videoWidth;
  $('stepVideo').classList.toggle('done', loaded && fps() > 0);
  $('stepZone').classList.toggle('done', !!state.target);
  $('stepCalib').classList.toggle(
    'done',
    calMode() === 'taille' ? state.passages.length >= 2 : !!state.calib.H
  );
  $('stepRun').classList.toggle('done', !!state.result?.ok && !state.stale);
  updateRunButton();
}

/**
 * Le bouton au pouce change de rôle : lancer l'analyse, puis voir les résultats,
 * puis relancer dès qu'un réglage a changé.
 */
function updateRunButton() {
  const btn = $('btnRun');
  const loaded = !!video.videoWidth;
  const fresh = !!state.result?.ok && !state.stale;
  btn.disabled = !loaded || state.running;
  btn.textContent = fresh ? 'Voir mes résultats' : state.result ? "Relancer l'analyse" : "Lancer l'analyse";
}

function markStale() {
  if (state.result) state.stale = true;
  updateSteps();
}

// ---------- Analyse ----------

function showError(msg) {
  $('runError').textContent = msg;
  $('runError').hidden = false;
}

function hideError() {
  $('runError').hidden = true;
}

/** Image analysée la plus proche d'un instant de la vidéo. */
function nearestFrame(frames, mediaTime) {
  let best = 0;
  frames.forEach((fr, k) => {
    if (Math.abs(fr.mediaTime - mediaTime) < Math.abs(frames[best].mediaTime - mediaTime)) best = k;
  });
  return best;
}

const hip = (pts) => [(pts[69] + pts[72]) / 2, (pts[70] + pts[73]) / 2];
const poseHeight = (pts) => {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 33; i++) {
    y0 = Math.min(y0, pts[i * 3 + 1]);
    y1 = Math.max(y1, pts[i * 3 + 1]);
  }
  return y1 - y0;
};

/**
 * Juste avant une correction, le suivi était souvent sur un autre coureur depuis sa dernière perte
 * (c'est là que les confusions arrivent) : ce passage est écarté, l'athlète y est compté comme non vu.
 */
function dropWrongPerson(frames) {
  const out = frames.slice();
  let floor = -1;
  out.forEach((fr, k) => {
    if (!fr.fixed) return;
    const prev = floor;
    floor = k;
    const before = out[k - 1];
    if (!before?.pts || !fr.pts) return;
    const [x0, y0] = hip(before.pts);
    const [x1, y1] = hip(fr.pts);
    if (Math.hypot(x1 - x0, y1 - y0) < 0.5 * poseHeight(fr.pts)) return; // c'était déjà la bonne personne
    for (let j = k - 1; j > prev && out[j].pts; j--) out[j] = { ...out[j], pts: null };
  });
  return out;
}

/** Message bref par-dessus la vidéo. */
let flashTimer = 0;
function flash(text) {
  const hint = $('clickHint');
  clearTimeout(flashTimer);
  if (state.mode) return;
  hint.textContent = text;
  hint.hidden = false;
  flashTimer = setTimeout(() => {
    if (!state.mode) hint.hidden = true;
  }, 3500);
}

function setRunning(on) {
  state.running = on;
  $('progress').hidden = !on;
  $('btnRun').hidden = on;
  for (const id of ['btnRun', 'btnPick', 'btnEnd', 'btnCalib', 'btnCalibClear', 'btnChangeVideo', 'fps', 'slow', 'model']) {
    $(id).disabled = on;
  }
  updateSteps();
  updateFollowButton();
}

/**
 * Analyse de la zone choisie. Avec `from` (une correction faite après une analyse), les images d'avant
 * sont gardées et seule la suite est relue, en repartant de la personne touchée.
 */
async function run({ from = null } = {}) {
  hideError();
  if (state.mode) setMode(null);
  const f = fps();
  if (!(f > 0)) return showError("Indique le nombre d'images par seconde de la vidéo (étape 1).");
  const plots = calMode() === 'plots';
  if (plots && !state.calib.H) {
    return showError('Place les 4 plots sur la vidéo, ou choisis « Caméra libre ».');
  }
  const t0 = state.start;
  const t1 = state.end ?? video.duration;
  const n = Math.round((t1 - t0) * f);
  if (n < 10) return showError('La zone à analyser est trop courte.');
  if (n > 3000) {
    return showError(
      `La zone contient ${n} images, c'est trop long à analyser. Réduis-la avec « C'est moi, ici » et « Fin ici » (3 000 images au maximum, soit 12 s à 240 i/s).`
    );
  }

  // Reprise : on repart de l'image corrigée, avec la position de la caméra à cet instant.
  const old = { frames: state.frames, result: state.result, stale: state.stale };
  const k0 = from && old.frames?.length ? nearestFrame(old.frames, from.mediaTime) : -1;
  const startFrame = k0 >= 0 ? old.frames[k0] : null;

  video.pause();
  setRunning(true);
  state.abort = new AbortController();
  state.frames = null;
  state.result = null;
  const bar = $('progressBar');
  const label = $('progressLabel');
  bar.style.width = '0%';
  label.textContent = 'Chargement du modèle de squelette (la première fois : 10 à 30 s)…';
  try {
    const landmarker = await loadPose($('model').value);
    const started = performance.now();
    const fresh = await extractPoses(video, {
      landmarker,
      fps: f,
      slow: slow(),
      t0: startFrame ? startFrame.i / f : t0,
      t1,
      target: startFrame ? from : state.target,
      anchors: state.anchors,
      startCam: startFrame?.cam,
      signal: state.abort.signal,
      onFrame: (frame, done, total, box) => {
        state.livePts = frame.pts;
        state.liveBox = box;
        render();
        bar.style.width = `${((100 * done) / total).toFixed(1)}%`;
        const remaining = ((performance.now() - started) / done) * (total - done) / 1000;
        label.textContent =
          `Image ${done} / ${total}` +
          (done > 5 ? ` · environ ${Math.ceil(remaining)} s restantes` : '') +
          ' · pas toi ? Touche-toi sur la vidéo';
      },
    });
    const frames = dropWrongPerson(startFrame ? old.frames.slice(0, k0).concat(fresh) : fresh);
    state.frames = frames;
    state.livePts = null;
    state.liveBox = null;
    label.textContent = 'Calcul des appuis…';
    // Les squelettes sont ramenés dans le repère de la première image (caméra mobile compensée).
    let H = null;
    if (plots) {
      // Calibration cliquée sur une image donnée : on la ramène elle aussi dans ce repère.
      const ref = frames.reduce((a, b) => (Math.abs(b.mediaTime - state.calib.time) < Math.abs(a.mediaTime - state.calib.time) ? b : a));
      const { S, Ux, Uy } = ref.cam;
      H = mul3(state.calib.H, [1 / S, 0, -Ux / S, 0, 1 / S, -Uy / S, 0, 0, 1]);
    }
    const result = analyzeRun(stabilizeFrames(frames), {
      H,
      athleteHeight: num('height'),
      laneY: num('laneW') / 2,
      zone: plots ? [num('d1'), num('d2')] : null,
      passages: plots ? [] : state.passages.map((p) => ({ t: p.mediaTime / slow(), d: p.d })),
    });
    state.result = result;
    state.stale = false;
    if (result.ok) showResults(result, { open: !from });
    else showError(result.error);
    if (from) flash('Suivi corrigé : résultats mis à jour');
    video.currentTime = Math.min(video.duration - 1e-3, from ? from.mediaTime : t0 + 0.5 / f);
  } catch (err) {
    if (err.name === 'AbortError') {
      label.textContent = 'Analyse annulée.';
    } else {
      console.error(err);
      showError(`Problème pendant l'analyse : ${err.message || err}. Vérifie ta connexion (le modèle se télécharge au premier lancement).`);
    }
    // Correction abandonnée : l'analyse précédente reste valable.
    if (from) Object.assign(state, old);
    else state.frames = null;
  } finally {
    state.livePts = null;
    state.liveBox = null;
    setRunning(false);
    render();
  }
}

$('btnRun').addEventListener('click', () => {
  if (state.result?.ok && !state.stale) showView('results');
  else run();
});
$('btnCancel').addEventListener('click', () => state.abort?.abort());

// ---------- Résultats ----------

function measure(label, value, unit, sub, headline = false) {
  const el = document.createElement('div');
  el.className = headline ? 'measure headline' : 'measure';
  const left = document.createElement('div');
  const l = document.createElement('span');
  l.className = 'measure-label';
  l.textContent = label;
  left.append(l);
  if (sub) {
    const s = document.createElement('span');
    s.className = 'measure-sub';
    s.textContent = sub;
    left.append(s);
  }
  const v = document.createElement('span');
  v.className = 'measure-value';
  v.textContent = value;
  if (unit && value !== '—') {
    const u = document.createElement('span');
    u.className = 'measure-unit';
    u.textContent = unit;
    v.append(u);
  }
  el.append(left, v);
  return el;
}

const svgIcon = (id) => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
};

function showResults(r, { open = true } = {}) {
  const s = r.summary;
  const approx = s.mode === 'taille' ? '≈ ' : '';
  $('resultsEmpty').hidden = true;
  $('results').hidden = false;
  const source =
    s.mode === 'repères' ? 'calibration au sol' : s.mode === 'passages' ? 'calé sur tes temps de passage' : "échelle d'après ta taille";
  $('resultsMeta').textContent = `${state.fileName} · ${s.contacts} appuis, ${s.validSteps} pas mesurés · ${fmt(s.fps, 0)} images/s · ${source}`;

  // En tête : le temps de course quand les passages le donnent, sinon la vitesse moyenne.
  const splits = s.splits;
  const total = splits ? splits.reduce((a, sp) => a + sp.time, 0) : NaN;
  const rows = [];
  if (splits) {
    rows.push(measure('Temps', fmt(total, 2), 's', `sur ${fmt(s.distance, 0)} m`, true));
    rows.push(measure('Vitesse moyenne', fmt(s.speed, 2), 'm/s', 'entre les temps de passage'));
  } else {
    rows.push(measure('Vitesse moyenne', approx + fmt(s.speed, 2), 'm/s', `sur ${fmt(s.distance, 1)} m mesurés`, true));
  }
  if (Number.isFinite(s.vmax)) {
    rows.push(measure('Vitesse max', approx + fmt(s.vmax, 2), 'm/s', s.estimated ? 'tronçon le plus rapide' : 'sur 2 pas consécutifs'));
  }
  rows.push(
    measure('Longueur de pas', approx + fmt(s.stepLength, 2), 'm', s.estimated ? 'vitesse × durée d’un pas' : 'moyenne'),
    measure('Fréquence', fmt(s.frequency, 2), 'Hz', Number.isFinite(s.stepTime) ? `${fmt(s.stepTime * 1000, 0)} ms par pas` : ''),
    measure('Temps de contact', fmt(s.contactTime * 1000, 0), 'ms', 'moyenne au sol'),
    measure('Temps de vol', fmt(s.flightTime * 1000, 0), 'ms', 'moyenne en l’air')
  );
  $('kpis').replaceChildren(...rows);

  $('warnings').replaceChildren(
    ...r.warnings.map((w) => {
      const li = document.createElement('li');
      const text = document.createElement('span');
      text.textContent = w;
      const tile = document.createElement('span');
      tile.className = 'note-tile';
      tile.append(svgIcon('i-alert'));
      li.append(tile, text);
      return li;
    })
  );

  // Revoir les appuis sur la vidéo (seulement quand une vraie vidéo est chargée).
  $('btnReplay').hidden = !video.videoWidth || !r.contacts.length;

  renderSplits(r);
  // Graphiques : en mode « temps de passage », la longueur de chaque pas n'est pas mesurée une à une.
  const speedCard = $('chartSpeed').closest('.chart-card');
  speedCard.querySelector('h2').textContent = s.estimated ? 'Fréquence des pas' : 'Vitesse';
  speedCard.querySelector('figcaption p').textContent = s.estimated
    ? "Nombre de pas par seconde, mesuré pas à pas. La vitesse, elle, est connue par tronçon (tableau des temps de passage) : ajoute des passages intermédiaires pour suivre son évolution."
    : 'Points : vitesse mesurée sur chaque pas (longueur ÷ durée), la plus fiable. Courbe : position des hanches, plus détaillée mais plus bruitée.';
  $('chartLength').closest('.chart-card').hidden = !!s.estimated || !Number.isFinite(s.stepLength);
  renderCharts(r, { speed: $('chartSpeed'), length: $('chartLength'), contact: $('chartContact') });
  renderTable(r);
  renderTechnique(r);
  updateSteps();
  if (open) showView('results');
}

// ---------- Technique à la pose du pied ----------

const pct = (v) => `${fmt(v * 100, 0)} %`;
const signed = (v, plus, minus) => (Number.isFinite(v) ? `${fmt(Math.abs(v), 0)}° ${v >= 0 ? plus : minus}` : '—');
const sdeg = (v) => (Number.isFinite(v) ? `${v < -0.5 ? '−' : v > 0.5 ? '+' : ''}${fmt(Math.abs(v), 0)}°` : '—');

/** Les quatre mesures : valeur affichée, explication, repère en vitesse max et en accélération. */
const TECH = [
  {
    key: 'footShare',
    name: 'Pied devant le bassin',
    value: (v) => (Number.isFinite(v.footShare.all) ? pct(v.footShare.all) : '—'),
    side: (v, f) => (Number.isFinite(v.footShare[f]) ? pct(v.footShare[f]) : '—'),
    help: (v) =>
      "de l'appui se fait avant que le bassin passe au-dessus du pied" +
      (Number.isFinite(v.footAhead.all) ? ` (pied posé ≈ ${fmt(v.footAhead.all * 100, 0)} cm devant)` : '') +
      '. Posé loin devant, le pied freine.',
    ref: () => `Repère en vitesse max : ${fmt(REPERES.footShare.ok[1] * 100, 0)} % au plus.`,
    accel: "En accélération, le pied se pose d'abord derrière le bassin (les 4 premiers appuis environ), puis de plus en plus devant.",
  },
  {
    key: 'shin',
    name: 'Tibia à la pose',
    value: (v) => signed(v.shin.all, "vers l'avant", "vers l'arrière"),
    side: (v, f) => sdeg(v.shin[f]),
    help: () => "Vers l'avant : genou devant la cheville, le pied pousse. Vers l'arrière : cheville devant le genou, l'appui freine.",
    ref: () =>
      `Repère en vitesse max : cheville légèrement devant le genou (${sdeg(REPERES.shin.ok[0])} à ${sdeg(REPERES.shin.ok[1])}) ; même les finalistes mondiaux posent ainsi.`,
    accel: "En accélération, le tibia est très penché vers l'avant (environ 55° au premier appui), puis se redresse pas après pas.",
  },
  {
    key: 'trunk',
    name: 'Tronc',
    value: (v) => signed(v.trunk.all, "vers l'avant", 'en arrière'),
    side: (v, f) => sdeg(v.trunk[f]),
    help: () => 'Inclinaison des épaules par rapport aux hanches. En arrière, on court « assis ».',
    ref: () => `Repère en vitesse max : ${fmt(REPERES.trunk.ok[0], 0)} à ${fmt(REPERES.trunk.ok[1], 0)}° vers l'avant.`,
    accel: "En accélération, le tronc est penché d'environ 45 à 50° au premier appui, puis se redresse jusqu'au 15e appui environ.",
  },
  {
    key: 'thigh',
    name: 'Cuisse libre à la pose',
    value: (v) => signed(v.thigh.all, 'devant la hanche', 'derrière la hanche'),
    side: (v, f) => sdeg(v.thigh[f]),
    help: () => "Genou de l'autre jambe quand le pied se pose. Resté derrière, la jambe revient trop tard vers l'avant.",
    ref: () =>
      `Repère en vitesse max : genou au moins sous la hanche (${sdeg(REPERES.thigh.ok[0])} ou plus) ; plus il est devant, plus la course est rapide en général.`,
    accel: "Genou libre qui revient vite vers l'avant : c'est ce qui permet d'enchaîner les appuis.",
  },
];

const STATUS = {
  ok: ['Dans la norme', 'i-check'],
  limite: ['À la limite', 'i-alert'],
  surveiller: ['À travailler', 'i-alert'],
};

let techPhase = null;

function renderTechnique(r) {
  const tq = r.technique;
  $('techCard').hidden = !tq;
  if (!tq) return;
  const phases = tq.available ? tq.phases : [];
  if (!phases.some((p) => p.key === techPhase)) techPhase = (phases.find((p) => p.key === 'vmax') || phases[0])?.key ?? null;
  $('techMeta').textContent = tq.available
    ? `Mesurée sur ${tq.measured} appui${tq.measured > 1 ? 's' : ''} vu${tq.measured > 1 ? 's' : ''} de côté · valeurs médianes, pied gauche et pied droit.`
    : tq.reason;
  // Choix de la phase (seulement si la course a pu être découpée).
  const seg = $('techPhases');
  seg.hidden = phases.length < 2;
  seg.replaceChildren(
    ...phases.map((p) => {
      const label = document.createElement('label');
      label.innerHTML = `<input type="radio" name="techPhase" value="${p.key}"><span></span>`;
      label.querySelector('span').textContent = p.key === 'vmax' ? 'Vitesse max' : p.label;
      const input = label.querySelector('input');
      input.checked = p.key === techPhase;
      input.addEventListener('change', () => {
        techPhase = p.key;
        renderTechList(tq);
      });
      return label;
    })
  );
  renderTechList(tq);
}

function renderTechList(tq) {
  const phase = tq.available ? tq.phases.find((p) => p.key === techPhase) : null;
  $('techList').replaceChildren(
    ...(phase
      ? TECH.map((m) => {
          const v = phase.values;
          const li = document.createElement('li');
          li.className = 'tech-item';
          const h3 = document.createElement('h3');
          h3.textContent = m.name;
          li.append(h3);
          const st = v[m.key].status;
          if (st) {
            const chip = document.createElement('span');
            chip.className = `verdict ${st}`;
            chip.append(svgIcon(STATUS[st][1]), STATUS[st][0]);
            li.append(chip);
          } else {
            li.append(document.createElement('span'));
          }
          const val = document.createElement('div');
          val.className = 'tech-value';
          const strong = document.createElement('strong');
          strong.textContent = m.value(v);
          const sides = document.createElement('span');
          sides.className = 'sides';
          for (const [f, name] of [['G', 'Gauche'], ['D', 'Droit']]) {
            const s = document.createElement('span');
            s.className = `foot ${f}`;
            s.textContent = `${name} ${m.side(v, f)}`;
            sides.append(s);
          }
          val.append(strong, sides);
          const help = document.createElement('p');
          help.textContent = m.help(v);
          const ref = document.createElement('p');
          ref.className = 'tech-ref';
          ref.textContent = phase.key === 'vmax' ? m.ref() : phase.key === 'accel' ? m.accel : phase.key === 'fin' ? 'À comparer avec la vitesse max : la fatigue fait souvent poser le pied plus loin devant.' : m.ref();
          li.append(val, help, ref);
          return li;
        })
      : [])
  );
  const notes = [];
  if (phase && !tq.phased) notes.push("La vitesse n'est pas connue appui par appui : les mesures portent sur toute la course (ajoute des temps de passage ou une calibration pour les séparer par phase).");
  if (phase && !tq.anglesPrecise) {
    notes.push(
      "Sous 100 images par seconde, l'instant de la pose n'est connu qu'à quelques millisecondes près : tibia et cuisse libre sont donnés à ±10°, sans verdict. Filme au ralenti (120 ou 240 i/s) pour les juger."
    );
  }
  $('techNote').textContent = notes.join(' ');
  $('techNote').hidden = !notes.length;
  $('btnTechRefs').hidden = !phase;
  $('btnTechRefs').textContent = 'Repères et vidéos de référence';
}

$('btnTechRefs').addEventListener('click', () => {
  showView('tips');
  requestAnimationFrame(() => $('references')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
});

function renderSplits(r) {
  const splits = r.summary.splits;
  $('splitsCard').hidden = !splits;
  if (!splits) return;
  const steps = r.contacts.filter((c) => c.step?.valid).map((c) => c.step);
  const rows = splits.map((sp) => {
    // Durée moyenne d'un pas dans le tronçon -> nombre de pas, longueur moyenne, fréquence.
    const inSeg = steps.filter((st) => st.t >= sp.t0 && st.t <= sp.t1).map((st) => st.time);
    // Même durée de pas que le moteur (médiane du tronçon), pour des chiffres cohérents partout.
    const stepTime = Number.isFinite(sp.stepTime) ? sp.stepTime : inSeg.length ? inSeg.reduce((a, b) => a + b, 0) / inSeg.length : NaN;
    const dist = Math.abs(sp.to - sp.from);
    const cells = [
      `${fmt(sp.from, 0)} → ${fmt(sp.to, 0)} m`,
      fmt(sp.time, 2),
      fmt(sp.speed, 2),
      Number.isFinite(stepTime) ? `≈ ${Math.round(sp.time / stepTime)}` : '—',
      Number.isFinite(stepTime) ? fmt((dist * stepTime) / sp.time, 2) : '—',
      Number.isFinite(stepTime) ? fmt(1 / stepTime, 2) : '—',
    ];
    const tr = document.createElement('tr');
    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c;
      tr.append(td);
    }
    return tr;
  });
  $('splits').querySelector('tbody').replaceChildren(...rows);
}

function renderTable(r) {
  const tbody = $('table').querySelector('tbody');
  const FOOT = { G: 'Gauche', D: 'Droit', '?': '?' };
  tbody.replaceChildren(
    ...r.contacts.map((c) => {
      const st = c.step;
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      if (st && !st.valid) tr.classList.add('flagged');
      const cells = [
        String(c.index),
        null,
        fmt(c.td, 3),
        fmt(c.contactTime * 1000, 0),
        st ? fmt(st.flightTime * 1000, 0) : '—',
        st ? fmt(st.length, 2) : '—',
        st ? fmt(st.time, 3) : '—',
        st ? fmt(st.freq, 2) : '—',
        st ? fmt(st.speed, 2) : '—',
        c.tech ? fmt(c.tech.footAhead * 100, 0) : '—',
        c.tech ? fmt(c.tech.shin, 0) : '—',
        c.tech ? fmt(c.tech.trunk, 0) : '—',
        c.tech ? fmt(c.tech.thigh, 0) : '—',
        null,
      ];
      cells.forEach((txt, i) => {
        const td = document.createElement('td');
        if (i === 1) {
          const span = document.createElement('span');
          span.className = `foot ${c.foot === '?' ? 'U' : c.foot}`;
          span.textContent = FOOT[c.foot] || '?';
          td.append(span);
        } else if (i === cells.length - 1) {
          const notes = [...(st?.flags || [])];
          if (!c.tdKnown) notes.push('début hors vidéo');
          else if (!c.toKnown) notes.push('fin hors vidéo');
          if (notes.length) {
            const span = document.createElement('span');
            span.className = 'flag';
            span.textContent = notes.join(', ');
            td.append(span);
          }
        } else {
          td.textContent = txt;
        }
        tr.append(td);
      });
      const go = () => {
        if (!video.videoWidth) return;
        video.pause();
        // Appui mesuré : image de la pose du pied (les angles affichés y correspondent au tableau).
        const t = c.tech ? c.tech.t * slow() + 0.4 / (fps() || 30) : ((c.td + c.to) / 2) * slow();
        video.currentTime = Math.min(video.duration - 1e-3, t);
        showView('video', { scroll: false });
        document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
      });
      return tr;
    })
  );
}

$('btnReplay').addEventListener('click', () => {
  const c = state.result?.contacts?.[0];
  if (!c || !video.videoWidth) return;
  video.pause();
  video.currentTime = Math.min(video.duration - 1e-3, ((c.td + c.to) / 2) * slow());
  showView('video');
});

$('btnCsv').addEventListener('click', () => {
  if (!state.result?.ok) return;
  const blob = new Blob(['﻿' + toCSV(state.result)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.fileName.replace(/\.[^.]+$/, '') || 'sprint'}-analyse.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// Exemple : résultats d'une course simulée (240 i/s, caméra fixe au bord de la piste, 30-40 m),
// pour voir le rendu sans vidéo.
async function showDemo() {
  const { simulateRun, calibrationPoints } = await import('./simulate.js');
  const sim = simulateRun({ fps: 240, camera: { C: [40, -12, 1.5] }, noisePx: 3 });
  const { world, image } = calibrationPoints(sim.cam, 34, 46);
  const result = analyzeRun(sim.frames, { H: computeHomography(image, world), laneY: 0.61, zone: [34, 46] });
  state.fileName = 'Exemple : course simulée';
  state.result = result;
  state.stale = false;
  if (result.ok) showResults(result);
}
$('btnDemo').addEventListener('click', showDemo);
document.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', showDemo));

updateSteps();

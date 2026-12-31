// Interface : chargement de la vidéo, calibration, analyse, résultats.

import { computeHomography, invertH, isConvexQuad, mul3 } from './geometry.js';
import { analyzeRun, stabilizeFrames, toCSV } from './analysis.js';
import { loadPose, extractPoses, detectFps, detectPeople } from './pose.js';
import { mp4Fps } from './mp4.js';
import { COLORS, drawCalibration, drawLanes, drawPicks, drawSkeleton, drawContacts, drawTarget, drawBox, drawPeople, drawTechnique, drawObstacles } from './overlay.js';
import { strokeDabs } from './obstacles.js';
import { renderCharts } from './charts.js';
import { REPERES, REPERES_INDICATIFS, MESURES, postureAt, stanceLeg, keyFrames } from './technique.js';
import { listSessions, saveSession, deleteSession, summarize } from './history.js';
import { relinkTrack } from './relink.js';
import { racePath } from './track.js';
import { project } from './camera.js';
import { LaneFeed } from './lanefeed.js';
import { LANE_WIDTH, checkPicks, laneCameras, solveLanes } from './lanes.js';
import { diagnoseSlow } from './slowmo.js';
import { createWheel } from './wheel.js';
import { canEncode, speedChoices, planFrames, holdFrames, followCrop, layout, composeFrame, encoderConfig, encodeVideo } from './export.js';
import { inLang, LANG, NUMBERS, DATES, setLang } from './i18n.js';

import('./startup.js').catch(() => {}); // surveille le démarrage (l'app ne l'attend pas : il peut manquer ou tarder)

const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');
const videoWrap = $('videoWrap');

/** Calage sur les couloirs : images lues, lignes touchées à la main (et en train de l'être), calcul, caméra de chaque image. */
const noLanes = () => ({ feed: null, picks: [], draft: [], sol: null, cams: null });

const state = {
  url: null,
  fileName: '',
  start: 0,
  end: null,
  target: null, // athlète désigné : { x, y, size?, color?, box? } en pixels vidéo
  pickBox: null, // cadre en cours de tracé autour de l'athlète
  people: null, // coureurs trouvés sur l'image affichée, à désigner d'un toucher (null : recherche en cours)
  fixing: false, // désignation pour corriger le suivi (et non pour choisir le départ)
  session: null, // séance en cours dans l'historique : { id, date }
  rawFrames: null, // suivi tel qu'analysé ; state.frames = le même sans les passages refusés sur les vignettes
  thumbs: [], // vignettes de l'athlète suivi : { mediaTime, canvas, off }
  anchors: [], // corrections du suivi « c'est moi, là » : { mediaTime, x, y, size?, color? }
  obstacles: [], // obstacles peints (mur, tapis…), un par trait de pinceau : { mediaTime, dabs: [{ x, y, r }] }
  paint: null, // trait de pinceau en cours : { mediaTime, path, r, dabs }
  brushAt: null, // pinceau sous la souris (pixels vidéo)
  passages: [], // temps de passage : { mediaTime, d }
  calib: { points: [], H: null, Hinv: null, time: 0 },
  lanes: noLanes(),
  lanesOnly: false, // résultats à refaire, mais seulement parce que la caméra n'est pas encore calée sur les couloirs
  mode: null, // 'calib' | 'pick' | 'wall' | 'lanes' | null
  drag: -1,
  frames: null,
  result: null,
  running: false,
  tracking: false, // le squelette est en cours de recherche : toucher la vidéo corrige le suivi
  exporting: false, // export de la vidéo annotée en cours
  readingFps: false, // cadence en cours de lecture dans le fichier
  livePts: null,
  abort: null,
};

// Zoom sur la vidéo : grossissement, centre affiché (pixels vidéo) et mode « Suivre l'athlète ».
const ZMAX = 6;
const view = { z: 1, cx: 0, cy: 0, follow: false };

// Téléphone : la vidéo s'ouvre en grand pour repérer départ, fin et passages (voir « Vidéo en grand »).
const phone = matchMedia('(max-width: 959px)');
const fs = { open: false, portals: [], back: null, direct: false };

const nf = (d) => new Intl.NumberFormat(NUMBERS, { minimumFractionDigits: d, maximumFractionDigits: d });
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
  if (name !== 'video') closeFs();
  currentView = name;
  document.body.dataset.view = name;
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

const PREFS = ['d1', 'd2', 'laneW', 'laneGap', 'height', 'model'];
try {
  const saved = JSON.parse(localStorage.getItem('sprint-video-prefs') || '{}');
  for (const k of PREFS) if (saved[k] != null) $(k).value = saved[k];
  if (saved.couloirs) document.querySelector('input[name="calmode"][value="couloirs"]').checked = true;
} catch {
  /* stockage indisponible : on garde les valeurs par défaut */
}
function savePrefs() {
  try {
    const values = Object.fromEntries(PREFS.map((k) => [k, $(k).value]));
    localStorage.setItem('sprint-video-prefs', JSON.stringify({ ...values, couloirs: calMode() === 'couloirs' }));
  } catch {
    /* ignoré */
  }
}

// ---------- Chargement de la vidéo ----------

let openingTimer = 0;
const tagline = $('appbarSub').textContent; // sous le nom de l'app, tant qu'aucune vidéo n'est ouverte

function loadFile(file) {
  if (!file) return;
  if (!file.type.startsWith('video/') && !/\.(mov|mp4|m4v|webm|mkv)$/i.test(file.name)) {
    showError(inLang("Ce fichier n'est pas une vidéo.", "This file isn't a video."));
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
    rawFrames: null,
    thumbs: [],
    result: null,
    mode: null,
    passages: [],
    liveBox: null,
    people: null,
    fixing: false,
    anchors: [],
    obstacles: [],
    paint: null,
  });
  renderObstacleStatus();
  resetView();
  renderSlowHint({ kind: 'ok' });
  state.calib = { points: [], H: null, Hinv: null, time: 0 };
  state.lanes = noLanes();
  state.lanesOnly = false;
  renderLanes();
  state.stale = false;
  renderPassages();
  $('resultsEmpty').hidden = false;
  $('results').hidden = true;
  hideError();
  $('fps').value = '';
  pendingSeek = null;
  video.src = state.url;
  clearTimeout(openingTimer);
  openingTimer = setTimeout(cannotOpen, 10000); // (Safari attend parfois sans fin, sans signaler d'erreur)
}

video.addEventListener('loadedmetadata', async () => {
  clearTimeout(openingTimer);
  hideError();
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
  $('stage').classList.add('has-video');
  $('stageOptions').hidden = false;
  document.body.classList.add('has-video');
  const ar = video.videoWidth / video.videoHeight;
  $('stage').style.setProperty('--ar', String(ar));
  $('stage').classList.toggle('tall', ar < 0.9); // vidéo en hauteur : les commandes se rangent à côté
  $('scrub').max = String(video.duration);
  state.end = video.duration;
  state.readingFps = true;
  resetView();
  resizeCanvas();
  updateCalibration();
  updateZone();
  updateSteps();
  $('fpsHint').textContent = inLang('Détection de la cadence…', 'Detecting the frame rate…');
  // Cadence exacte lue dans le fichier (MP4/MOV) ; à défaut, estimée en lisant quelques images.
  const fromFile = await mp4Fps(state.file).catch(() => null);
  const detected = fromFile || (await detectFps(video).catch(() => null));
  if (detected && !$('fps').value) $('fps').value = detected;
  state.readingFps = false;
  const f = fps();
  if (detected) {
    $('fpsHint').textContent =
      (fromFile ? inLang(`Cadence lue dans le fichier : ${fmt(detected, 0)} i/s.`, `Frame rate read from the file: ${fmt(detected, 0)} fps.`) : inLang(`Cadence estimée : ${fmt(detected, 0)} i/s (vérifie-la).`, `Estimated frame rate: ${fmt(detected, 0)} fps (please check it).`)) +
      (f >= 100
        ? inLang(' Parfait pour les temps de contact.', ' Perfect for contact times.')
        : inLang(' Les temps de contact seront approximatifs : filme au ralenti (120-240 i/s) pour les mesurer.', ' Contact times will be approximate: film in slow motion (120-240 fps) to measure them.'));
  } else {
    $('fpsHint').textContent = inLang('Cadence non détectée : indique-la (souvent 30, 60, 120 ou 240 i/s).', 'Frame rate not detected: enter it (usually 30, 60, 120 or 240 fps).');
  }
  updateSteps();
  updateTime();
  await showFirstImage();
  prepareDetector();
});

/**
 * Safari ne montre rien (du noir, donc aucun coureur à toucher) tant que l'instant demandé précède la première image,
 * et certains fichiers commencent à 0,02 s : on avance alors jusqu'à elle. Sans effet si l'image est déjà là.
 */
async function showFirstImage() {
  const { url } = state;
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const seen = () => {
    ctx.drawImage(video, 0, 0, 1, 1); // (sans image à montrer, Safari ne dessine rien : le pixel reste transparent)
    return ctx.getImageData(0, 0, 1, 1).data[3] > 0;
  };
  // (L'image met un instant à arriver, bien moins une fois la vidéo prête ; un iPhone peut aussi attendre le premier
  // déplacement pour la charger.)
  const arrives = async () => {
    for (let wait = 0, blank = 0; wait < 16 && blank < 5; wait++) {
      if (video.readyState >= 2 && !video.seeking) {
        if (seen()) return true;
        blank++;
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    return false;
  };
  // Deux essais par image, à un millième de seconde d'écart : Safari ne montre parfois rien au premier.
  for (let i = 0; i < 12; i++) {
    if ((await arrives()) || state.url !== url || !video.paused || state.running) return;
    video.currentTime = (Math.floor(i / 2) + 0.5) / (fps() || 30) + (i % 2) / 1000;
  }
}

video.addEventListener('error', () => state.url && cannotOpen());
function cannotOpen() {
  clearTimeout(openingTimer);
  closeFs();
  $('dropzone').hidden = false;
  $('player').hidden = true;
  $('stage').classList.remove('has-video');
  document.body.classList.remove('has-video');
  $('stageOptions').hidden = true;
  $('appbarSub').textContent = tagline;
  showError(
    inLang("Ton navigateur ne sait pas lire ce format de vidéo. Sur iPhone : Réglages › Appareil photo › Formats › « Le plus compatible », ou essaie avec Safari ou Chrome.", "Your browser can't play this video format. On iPhone: Settings › Camera › Formats › “Most Compatible”, or try Safari or Chrome.")
  );
  updateSteps();
}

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
  const more = slow() > 1 ? [inLang(`réel ${fmt(t / slow(), 3)} s`, `real ${fmt(t / slow(), 3)} s`)] : [];
  // Repère : où l'on est dans la course (numéro de l'appui en cours).
  const now = t / slow();
  const cur = state.result?.ok ? currentStep(state.result, now) : null; // le même que la fiche sous la vidéo
  if (cur) more.push(inLang(`appui ${cur.index}`, `contact ${cur.index}`));
  $('timeNow').textContent = `${fmt(t, 3)} s`;
  $('timeMore').textContent = more.join(' · ');
  // Pendant un glissé, le curseur suit le doigt (l'image qui arrive est encore un peu en retard sur lui).
  if (!scrubbing) $('scrub').value = String(seekTarget());
  $('playIcon').setAttribute('d', video.paused ? 'M8 5v14l11-7z' : 'M7 5h4v14H7zM13 5h4v14h-4z');
  $('btnPlay').setAttribute('aria-label', video.paused ? inLang('Lecture', 'Play') : 'Pause');
  wheel.draw();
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
  if (state.exporting) return; // export en cours : il mène la vidéo lui-même
  if (!state.running) render();
  if (state.mode === 'pick') redetectSoon();
  updateTime();
  // L'image demandée est arrivée (et dessinée ci-dessus) : on passe à la dernière position demandée entre-temps.
  if (pendingSeek != null && !state.running) {
    const t = pendingSeek;
    pendingSeek = null;
    video.currentTime = t;
  }
});
video.addEventListener('timeupdate', () => {
  // Pendant une recherche, l'image affichée est encore l'ancienne : le dessin attend `seeked`.
  if (!state.running && !state.exporting && !video.seeking) {
    render();
    updateTime();
  }
});

/**
 * Aller à l'instant t pour le curseur et l'image par image. Chaque nouvelle demande annule la recherche en cours :
 * en glissant le curseur (ou en maintenant une flèche) sur une vidéo lourde, aucune n'aboutissait avant qu'on
 * s'arrête, et l'image restait figée. On laisse donc finir la recherche en cours et on ne garde que la dernière
 * position demandée, lancée dès que l'image précédente est affichée.
 */
let pendingSeek = null;
function seek(t) {
  if (video.seeking) pendingSeek = t;
  else {
    pendingSeek = null;
    video.currentTime = t;
  }
}
/** Instant visé (la position en attente s'il y en a une). */
const seekTarget = () => pendingSeek ?? video.currentTime;

let scrubbing = false;

function togglePlay() {
  if (state.running) return;
  if (video.paused) video.play();
  else video.pause();
}

/** Numéro de l'image visée. */
const targetFrame = () => Math.floor(seekTarget() * (fps() || 30) + 1e-6);

/** Avancer de `n` images (reculer si n est négatif). */
function stepFrame(n) {
  if (state.running || !video.videoWidth) return;
  video.pause();
  const f = fps() || 30;
  // On vise le milieu de l'image voisine pour tomber exactement dessus.
  seek(Math.max(0, Math.min(video.duration - 1e-3, (targetFrame() + n + 0.5) / f)));
}

const wheel = createWheel($('wheel'), { frame: targetFrame, step: stepFrame });

/** ◀ ▶ : une image par appui ; maintenus, les images défilent. */
function holdToStep(btn, dir) {
  let timer = 0;
  let held = false;
  const again = () => {
    held = true;
    stepFrame(dir);
    timer = setTimeout(again, 80);
  };
  btn.addEventListener('pointerdown', (e) => {
    held = false;
    if (!e.button) timer = setTimeout(again, 350);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(type, () => clearTimeout(timer));
  btn.addEventListener('contextmenu', (e) => e.preventDefault()); // appui long : pas de menu
  btn.addEventListener('click', () => {
    if (!held) stepFrame(dir);
    held = false;
  });
}

$('btnPlay').addEventListener('click', togglePlay);
holdToStep($('btnPrev'), -1);
holdToStep($('btnNext'), 1);
$('scrub').addEventListener('pointerdown', () => (scrubbing = true));
const endScrub = () => {
  if (!scrubbing) return;
  scrubbing = false;
  updateTime();
};
window.addEventListener('pointerup', endScrub);
window.addEventListener('pointercancel', endScrub);
$('scrub').addEventListener('change', endScrub);
$('scrub').addEventListener('input', (e) => {
  if (!state.running) seek(Number(e.target.value));
});
$('rate').addEventListener('change', () => (video.playbackRate = Number($('rate').value)));

document.addEventListener('keydown', (e) => {
  if (!video.videoWidth || state.exporting || $('exportDialog').open) return;
  // Un champ garde ses touches (sauf le curseur de temps : les flèches y vont image par image), et Espace appuie
  // sur le bouton sélectionné. Le reste marche partout, même juste après un clic sur un bouton de la vidéo.
  if (e.target.closest('input:not(#scrub):not([type="checkbox"]), select, textarea')) return;
  if (e.key === ' ' && e.target.closest('button, a, summary, [type="checkbox"]')) return;
  if (e.key === 'ArrowLeft') stepFrame(-1);
  else if (e.key === 'ArrowRight') stepFrame(1);
  else if (e.key === ' ') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'Escape') {
    if (state.mode) setMode(null);
    else closeFs();
  } else if (e.key === '+' || e.key === '=') zoomBy(1.6);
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

/**
 * L'appui affiché à l'instant `now` (s, temps réel) : le dernier posé avant, tant qu'on est à moins d'une
 * demi-seconde de son décollage. Il reste donc le pas affiché jusqu'à l'appui suivant.
 */
function currentStep(r, now) {
  const half = 0.5 / (fps() || 30);
  let c = null;
  for (const q of r.contacts) {
    if ((q.tech?.t ?? q.td) - half <= now) c = q;
    else break;
  }
  return c && now - c.to <= 0.5 ? c : null;
}

/** Mesures de la fiche du pas, dans l'ordre : [clé, libellé] (ceux du tableau des appuis, au plus court). */
const STEP_FIELDS = [
  ['length', inLang('Longueur', 'Length')],
  ['time', inLang('Durée', 'Step time')],
  ['contact', 'Contact'],
  ['flight', inLang('Vol avant', 'Flight before')],
  ['speed', inLang('Vitesse', 'Speed')],
  ['trunk', inLang('Tronc', 'Trunk')],
  ['shin', inLang('Tibia', 'Shin')],
  ['thigh', inLang('Cuisse libre', 'Swing thigh')],
  ['knee', inLang('Genou', 'Knee')],
  ['foot', inLang('Pied', 'Foot')],
];

/**
 * Valeurs d'un appui, les mêmes que dans le tableau (angles lus à la pose du pied, dans le plan de la course) :
 * { clé: [valeur, unité] }, ou null quand la mesure manque.
 */
function stepValues(r, c) {
  const st = c.step;
  const tq = c.tech;
  const approx = r.summary.mode === 'taille' || st?.estimated ? '≈ ' : '';
  const ms = (v) => (Number.isFinite(v) ? [fmt(v * 1000, 0), 'ms'] : null);
  // (Le signe ° reste collé au chiffre : en petit, à part, il se lisait comme un point.)
  const deg = (v) => (Number.isFinite(v) ? [`${v < -0.5 ? '−' : v > 0.5 ? '+' : ''}${fmt(Math.abs(v), 0)}°`, ''] : null);
  const foot = tq?.footAhead;
  return {
    length: Number.isFinite(st?.length) ? [`${approx}${fmt(st.length, 2)}`, 'm'] : null,
    time: st && !st.hidden ? ms(st.time) : null,
    contact: ms(c.contactTime),
    flight: ms(st?.flightTime),
    speed: Number.isFinite(st?.speed) ? [`${approx}${fmt(st.speed, 1)}`, 'm/s'] : null,
    trunk: deg(tq?.trunk),
    shin: deg(tq?.shin),
    thigh: deg(tq?.thigh),
    knee: Number.isFinite(tq?.kneeTd) ? [`${fmt(tq.kneeTd, 0)}°`, ''] : null,
    foot: Number.isFinite(foot) ? [fmt(Math.abs(foot) * 100, 0), inLang(`cm ${foot < 0 ? 'derrière' : 'devant'}`, `cm ${foot < 0 ? 'behind' : 'ahead'}`)] : null,
  };
}

/** Mesures que la fiche montre pour cette analyse : celles qu'au moins un appui possède (toujours les mêmes cases). */
const stepFieldsCache = new WeakMap();
function stepFields(r) {
  let fields = stepFieldsCache.get(r);
  if (!fields) {
    const all = r.contacts.map((c) => stepValues(r, c));
    fields = STEP_FIELDS.filter(([key]) => all.some((v) => v[key]));
    stepFieldsCache.set(r, fields);
  }
  return fields;
}

/**
 * Fiche du pas affiché, sous la vidéo : longueur et durée du pas, contact, vol, vitesse, puis les angles de la
 * pose du pied, en gros chiffres (posée sur l'image, elle cachait l'athlète et se lisait mal). Elle garde sa
 * place dès qu'il y a des résultats, avec des tirets entre deux appuis, pour que le curseur de temps ne saute pas.
 */
const stepBoardShown = { show: null, r: null, c: null };
function renderStepBoard(c) {
  const r = state.result;
  const pointing = fs.open && state.mode; // vidéo en grand : l'image prend la place pendant qu'on y touche quelque chose
  const show = !!(r?.ok && state.frames && !state.running && video.videoWidth && $('showAngles').checked && !pointing);
  const last = stepBoardShown;
  if (show === last.show && r === last.r && c === last.c) return;
  Object.assign(last, { show, r, c });
  $('stepBoard').hidden = !show;
  $('stage').classList.toggle('has-step-board', show);
  if (!show) return;
  const foot = c && { G: inLang('gauche', 'left'), D: inLang('droit', 'right') }[c.foot];
  const title = $('stepBoardTitle');
  title.className = `step-board-title${foot ? ` foot ${c.foot}` : ''}`;
  title.textContent = c ? inLang(`Appui ${c.index}${foot ? ` · pied ${foot}` : ''}`, `Contact ${c.index}${foot ? ` · ${foot} foot` : ''}`) : inLang('Pas d’appui à cet instant', 'No contact at this moment');
  const values = c ? stepValues(r, c) : {};
  $('stepBoardGrid').replaceChildren(
    ...stepFields(r).map(([key, label]) => {
      const cell = document.createElement('div');
      cell.className = 'step-cell';
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      const [value, unit] = values[key] || ['—', ''];
      const v = document.createElement('span');
      v.className = 'step-value';
      v.textContent = value;
      dd.append(v);
      if (unit) {
        const u = document.createElement('span');
        u.className = 'step-unit';
        u.textContent = unit;
        dd.append(u);
      }
      cell.append(dt, dd);
      return cell;
    })
  );
}

/** Repères de distance à l'instant `mediaTime` : plots et grille au sol (caméra fixe), ou couloirs retrouvés. */
function drawCalib(c, k, mediaTime) {
  if (calMode() === 'couloirs') {
    const { cams, sol } = state.lanes;
    const frame = cams && state.frames ? frameAt(mediaTime) : null;
    const cam = frame && cams.get(frame.i);
    if (!cam) return;
    const s = state.result?.ok && state.result.summary.lanes ? state.result.summary : null;
    drawLanes(c, k, { cam, lane: sol.lane, first: sol.best.first, last: sol.best.last, run: s?.lanes ?? null, length: s?.distance ?? 0 });
    return;
  }
  drawCalibration(c, k, {
    points: state.calib.points,
    Hinv: state.calib.Hinv,
    d1: num('d1'),
    d2: num('d2'),
    width: num('laneW'),
  });
}

/**
 * Dessins de l'analyse à l'instant `mediaTime` (s, temps de la vidéo), à l'écran comme dans la vidéo exportée :
 * squelette, appuis proches et, pendant un appui, ses angles. Rend le pas affiché (celui de la fiche), ou null.
 */
function drawAnalysis(c, k, mediaTime, show) {
  const frame = state.frames ? frameAt(mediaTime) : null;
  if (frame && show.skeleton) drawSkeleton(c, k, frame.pts);
  const r = state.result?.ok ? state.result : null;
  const now = mediaTime / slow();
  const cam = r?.summary.lanes && frame ? state.lanes.cams?.get(frame.i) : null;
  if (cam && show.contacts) {
    // Couloirs : la place de chaque appui sur la piste est connue ; il y reste, quel que soit le cadrage.
    const { origin, sense } = r.summary.lanes;
    const placed = r.contacts.map((q) => [q, project(cam, origin + sense * q.X, q.Y)]).filter(([, p]) => p);
    drawContacts(c, k, placed.map(([q, p]) => ({ ...q, px: p[0], py: p[1] })), now);
  } else if (frame?.cam && r && show.contacts) {
    const { S, Ux, Uy } = frame.cam;
    // Appuis proches de l'instant affiché : avec une caméra qui bouge, les plus anciens sortent de l'image.
    const near = r.contacts.filter((q) => Math.abs(q.td - now) < 1.5);
    drawContacts(c, k, near, now, (x, y) => [(x - Ux) / S, (y - Uy) / S]);
  }
  // Pas affiché : ses mesures dans la fiche sous la vidéo et, pendant l'appui, ses angles sur le squelette.
  const step = frame?.cam && r && show.angles ? currentStep(r, now) : null;
  if (step?.tech && frame.pts && now <= step.to && !show.bare) {
    const { S, Ux, Uy } = frame.cam;
    drawTechnique(c, k, frame.pts, { stance: stanceLeg(frame.pts, [(step.px - Ux) / S, (step.py - Uy) / S]) });
  }
  return step;
}

function render() {
  if (state.exporting) return; // la vidéo défile image par image pour l'export : rien à redessiner à l'écran
  const w = overlay.clientWidth;
  const h = overlay.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!video.videoWidth || state.running) renderStepBoard(null); // fiche masquée (voir renderStepBoard)
  if (!video.videoWidth) return;
  if (view.follow) followAthlete();
  // Zoom : on dessine décalé de la partie masquée, à l'échelle de la vidéo agrandie.
  const { kz: k, ox, oy } = viewMetrics();
  ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr);
  if (calMode() === 'plots' && ($('showCalib').checked || state.mode === 'calib')) drawCalib(ctx, k);
  if (calMode() === 'couloirs' && $('showCalib').checked && state.mode !== 'lanes' && !state.running) drawCalib(ctx, k, video.currentTime);
  if (state.running) {
    if (state.liveBox) {
      const { sx, sy, side } = state.liveBox;
      drawBox(ctx, k, sx, sy, sx + side, sy + side, { label: state.livePts ? inLang('suivi', 'tracking') : inLang('recherche', 'searching') });
    }
    drawSkeleton(ctx, k, state.livePts);
    return;
  }
  const bare = state.mode === 'lanes'; // rien ne doit cacher les lignes qu'on touche
  const step = drawAnalysis(ctx, k, video.currentTime, {
    skeleton: !bare && $('showSkeleton').checked,
    contacts: !bare && $('showContacts').checked,
    angles: $('showAngles').checked,
    bare, // (la fiche du pas reste, mais pas ses traits sur l'image)
  });
  renderStepBoard(step);
  const zones = obstaclesNow();
  if (state.paint) zones.push(state.paint.dabs);
  if (zones.length || state.mode === 'wall') {
    const b = state.mode === 'wall' && !state.paint && state.brushAt;
    drawObstacles(ctx, k, zones, { brush: b ? { x: b[0], y: b[1], r: brushRadius() } : null });
  }
  if (calMode() === 'couloirs' && (bare || !state.lanes.cams)) {
    const { draft, picks } = state.lanes;
    drawPicks(ctx, k, (bare ? draft : picks).filter((q) => q.i === imageNow()));
  }
  if (state.mode === 'pick' && state.people && !state.pickBox) drawPeople(ctx, k, state.people);
  if (state.pickBox) {
    const b = state.pickBox;
    drawBox(ctx, k, Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3]), { dashed: false });
  } else if (state.target && state.mode !== 'pick' && !state.frames && atStart()) {
    const t = state.target;
    if (t.box) drawBox(ctx, k, t.box[0], t.box[1], t.box[2], t.box[3], { dashed: false, label: inLang('toi', 'you') });
    else drawTarget(ctx, k, [t.x, t.y]);
  }
}

/** Numéro de l'image affichée. */
const imageNow = () => Math.floor(video.currentTime * (fps() || 30) + 1e-6);

/** La vidéo est-elle sur l'image où l'athlète a été désigné ? */
const atStart = () => Math.abs(video.currentTime - state.start) < 0.6 / (fps() || 30);

for (const id of ['showSkeleton', 'showContacts', 'showCalib', 'showAngles']) $(id).addEventListener('change', render);

// ---------- Clics sur la vidéo : calibration et choix de l'athlète ----------

const CALIB_STEPS = [
  inLang('ligne proche de la caméra, repère A', 'line nearest the camera, mark A'),
  inLang('ligne proche de la caméra, repère B', 'line nearest the camera, mark B'),
  inLang('ligne du fond, repère B', 'far line, mark B'),
  inLang('ligne du fond, repère A', 'far line, mark A'),
];

function setMode(mode) {
  // Sur téléphone, on se désigne et on place les plots sur la vidéo en grand.
  if (mode && !fs.open && phone.matches) openFs(mode === 'calib' || mode === 'lanes' ? 'dist' : state.fixing ? 'show' : 'zone', { direct: true });
  if (!mode) fs.direct = false;
  state.mode = mode;
  if (mode) video.pause();
  $('btnCalib').setAttribute('aria-pressed', String(mode === 'calib'));
  $('btnPick').setAttribute('aria-pressed', String(mode === 'pick' && !state.fixing));
  $('btnFix').setAttribute('aria-pressed', String(mode === 'pick' && state.fixing));
  $('btnWall').setAttribute('aria-pressed', String(mode === 'wall'));
  $('btnLanes').setAttribute('aria-pressed', String(mode === 'lanes'));
  labelModeButtons();
  arrangeStage();
  videoWrap.classList.toggle('clickable', !!mode);
  videoWrap.classList.toggle('painting', mode === 'wall');
  state.pickBox = null;
  state.paint = null;
  state.brushAt = null;
  updateRunButton();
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
    hint.textContent = inLang(`Point ${n + 1}/4 : touche le plot « ${CALIB_STEPS[n]} »`, `Point ${n + 1}/4: tap the cone on the “${CALIB_STEPS[n]}”`);
  } else if (state.mode === 'pick') {
    if (state.people === null) hint.textContent = (inPack() ? packReady : peopleReady) ? inLang('Recherche des coureurs…', 'Looking for runners…') : inLang('Préparation de la détection, plus longue la première fois…', 'Setting up detection, slower the first time…');
    else if (detectFailed) hint.textContent = inLang('Détection impossible sans connexion. Tu peux tracer un cadre autour de toi', "Detection isn't possible offline. You can draw a box around yourself");
    else if (state.people.length) hint.textContent = state.fixing ? inLang('Touche le bon coureur', 'Tap the right runner') : inLang('Mets la vidéo au départ, puis touche-\u2060toi', 'Move the video to the start, then tap yourself');
    else hint.textContent = inLang('Personne de repéré ici : avance la vidéo, ou trace un cadre autour de toi', 'Nobody found here: move the video forward, or draw a box around yourself');
  } else if (state.mode === 'lanes') {
    const n = state.lanes.draft.length;
    hint.textContent = inLang(`Ligne ${n + 1}/${LANE_PICKS} : touche ${n ? 'la ligne blanche voisine' : 'une ligne blanche de couloir'}`, `Line ${n + 1}/${LANE_PICKS}: tap ${n ? 'the next white line' : 'a white lane line'}`);
  } else if (state.mode === 'wall') {
    hint.textContent = inLang('Peins ce qui te cache : mur, tapis, panneau', 'Paint whatever hides you: wall, mat, sign');
  }
  hint.hidden = !state.mode;
  renderPeopleStrip();
}

// ---------- Coureurs trouvés sur l'image : on touche le sien ----------

let detectToken = 0;
let peopleReady = false;
let detectFailed = false; // modèle impossible à charger (hors ligne, la première fois)
let redetectTimer = 0;
let detector = null; // { model, ready } : le détecteur demandé, prêt ou en route

/**
 * Le détecteur pèse une vingtaine de Mo la première fois : on le charge dès que la vidéo est ouverte, pour qu'il
 * soit prêt quand on se désigne. (Sans connexion, l'échec est dit au moment où on en a besoin.)
 */
function prepareDetector() {
  if (inPack()) loadPack().catch(() => {});
  const model = $('model').value;
  if (detector?.model !== model) {
    const next = { model, ready: null };
    next.ready = loadPose(model, 'IMAGE').then(
      () => (peopleReady = true),
      () => detector === next && (detector = null)
    );
    detector = next;
  }
  return detector.ready;
}

/** Cherche tous les coureurs sur l'image affichée (seulement la partie visible si on a zoomé). */
async function findPeople({ keep = false } = {}) {
  const token = ++detectToken;
  if (!keep) state.people = null;
  updateClickHint();
  let people = [];
  try {
    const region = visibleRegion();
    // En peloton, le même détecteur que l'analyse : il sépare des coureurs côte à côte. À défaut (hors ligne), l'autre.
    const pack = inPack();
    const inside = pack && (await loadPack().then((p) => p.detectRunners(video, p.models, region)).catch((err) => console.error(err)));
    if (pack && !inside && token === detectToken) showError(inLang("Le suivi « Peloton » n'a pas pu se charger : vérifie ta connexion, ou décoche « Peloton serré ».", '“Pack” tracking could not load: check your connection, or untick “Tight pack”.'));
    if (!inside) await prepareDetector();
    people = inside || (await detectPeople(video, { model: $('model').value, region }));
    peopleReady = true;
    detectFailed = false;
  } catch (err) {
    console.error(err); // modèle indisponible (hors ligne) : on désigne l'athlète à la main
    detectFailed = true;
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

/** Vignette d'un coureur trouvé, cadrée sur lui. */
function personCrop(q) {
  const TW = 102;
  const TH = 136;
  const c = document.createElement('canvas');
  c.width = TW;
  c.height = TH;
  const ctx = c.getContext('2d');
  const [x0, y0, x1, y1] = q.box;
  const h = Math.max(40, 1.3 * (y1 - y0), (1.15 * (x1 - x0) * TH) / TW);
  const w = (h * TW) / TH;
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(0, 0, TW, TH);
  try {
    ctx.drawImage(video, (x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h, 0, 0, TW, TH);
  } catch {
    /* image pas encore disponible */
  }
  return c;
}

/** Bande de vignettes des coureurs trouvés : se désigner d'un toucher, même petit à l'image. */
function renderPeopleStrip() {
  const strip = $('peopleStrip');
  const people = state.mode === 'pick' ? state.people : null;
  strip.style.setProperty('--n', String(people?.length || 1));
  strip.hidden = !people?.length;
  // Le suivi « Peloton » se choisit ici, toujours : dans un peloton, ce détecteur-ci ne voit parfois qu'un coureur.
  if ($('packChip')) $('packChip').hidden = state.mode !== 'pick' || !packOk;
  $('peopleHelp').hidden = strip.hidden;
  if (strip.hidden) {
    strip.replaceChildren();
    return;
  }
  strip.replaceChildren(
    ...people.map((q, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'thumb person';
      b.setAttribute('aria-label', inLang(`Coureur ${i + 1} : c'est moi`, `Runner ${i + 1}: that's me`));
      const num = document.createElement('span');
      num.className = 'thumb-num';
      num.textContent = String(i + 1);
      b.append(personCrop(q), num);
      b.addEventListener('click', () => applyTarget({ ...fromPerson(q), others: othersThan(q) }));
      return b;
    })
  );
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
    target = q ? { ...fromPerson(q), others: othersThan(q), tap: [x0, y0] } : { x: x0, y: y0, size: null };
  }
  applyTarget(target);
}

/** L'athlète est désigné (cadre touché, vignette touchée ou cadre tracé) : départ de l'analyse, ou correction. */
function applyTarget(target) {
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
  ignoreTaps();
  if (fs.open) {
    toast(inLang(`C'est toi : l'analyse part de ${fmt(state.start, 2)} s`, `That's you: the analysis starts at ${fmt(state.start, 2)} s`));
    selectMarkTab(defaultMarkTab()); // la suite s'ouvre d'elle-même
  }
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
    state.paint = null;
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
  } else if (state.mode === 'wall') {
    // Pinceau : le trait suit le doigt, peint sur l'image affichée.
    const r = brushRadius();
    state.paint = { mediaTime: video.currentTime, path: [p], r, dabs: strokeDabs([p], r) };
    gesture = { kind: 'paint' };
    render();
  } else {
    // Toucher (plot de calibration) ou, s'il glisse, déplacement de l'image zoomée.
    gesture = { kind: 'tap', ...start };
  }
});

overlay.addEventListener('pointermove', (e) => {
  if (state.mode === 'wall' && e.pointerType === 'mouse' && !pointers.size) {
    // Contour du pinceau sous la souris, avant de peindre.
    state.brushAt = videoPoint(e);
    render();
  }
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
  if (gesture.kind === 'paint') {
    if (!state.paint) return;
    state.paint.path.push(videoPoint(e));
    state.paint.dabs = strokeDabs(state.paint.path, state.paint.r);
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
    state.paint = null;
    state.drag = -1;
    render();
    return;
  }
  if (g.kind === 'drag') state.drag = -1;
  else if (g.kind === 'tap' && state.running) {
    if (tooSoon(e)) return;
    if (!state.tracking) return; // calcul sur un suivi déjà fait
    // Pendant l'analyse : toucher un coureur corrige le suivi à partir de cette image.
    state.anchors.push({ mediaTime: video.currentTime, x: g.p[0], y: g.p[1] });
    flash(inLang('Suivi corrigé : il repart du coureur touché', 'Tracking fixed: it restarts from the runner you tapped'));
  } else if (g.kind === 'pan') afterZoom();
  else if (g.kind === 'pick') pickAthlete();
  else if (g.kind === 'paint' && state.paint) {
    const { mediaTime, dabs } = state.paint;
    state.paint = null;
    state.obstacles = [...state.obstacles, { mediaTime, dabs }];
    renderObstacleStatus();
    markStale();
    render();
  }
  else if (g.kind === 'tap' && !state.running && state.mode === 'calib' && state.calib.points.length < 4) {
    state.calib.points.push(g.p);
    if (state.calib.points.length === 4) {
      state.calib.time = video.currentTime;
      setMode(null);
    }
    updateCalibration();
    updateClickHint();
  } else if (g.kind === 'tap' && !state.running && state.mode === 'lanes') {
    pickLane(g.p);
  } else if (g.kind === 'tap' && !state.running && !state.mode && !fs.open && phone.matches) {
    openFs(); // téléphone : un toucher sur la petite vidéo l'ouvre en grand
  }
}
overlay.addEventListener('pointerup', endPointer);
overlay.addEventListener('pointercancel', endPointer);
overlay.addEventListener('pointerleave', () => {
  if (!state.brushAt) return;
  state.brushAt = null;
  render();
});

// ---------- Obstacles peints : mur, tapis, panneau derrière lesquels l'athlète passe ----------

const BRUSH = 14; // rayon du pinceau, en pixels de l'écran (plus fin quand on zoome)

function brushRadius() {
  return BRUSH / viewMetrics().kz;
}

/**
 * Obstacles à l'image affichée, en pixels vidéo : tels que peints sur leur image ; ailleurs, déplacés avec le décor
 * d'après le mouvement de caméra mesuré par la dernière analyse ; sans analyse, montrés seulement près de leur image
 * (la caméra a pu bouger).
 */
function obstaclesNow() {
  const now = video.currentTime;
  const frame = 1 / (fps() || 30);
  const raw = state.rawFrames;
  const camAt = (t) => {
    if (!raw?.length) return null;
    const f = raw[nearestFrame(raw, t)];
    return Math.abs(f.mediaTime - t) <= frame ? f.cam : null;
  };
  const camNow = camAt(now);
  const zones = [];
  for (const o of state.obstacles) {
    if (Math.abs(now - o.mediaTime) <= 0.5 * frame) {
      zones.push(o.dabs);
      continue;
    }
    const a = camNow && camAt(o.mediaTime);
    if (a) {
      // Pixels de l'image peinte → repère stabilisé → pixels de l'image affichée.
      const k = a.S / camNow.S;
      zones.push(o.dabs.map((c) => ({ x: (a.S * c.x + a.Ux - camNow.Ux) / camNow.S, y: (a.S * c.y + a.Uy - camNow.Uy) / camNow.S, r: c.r * k })));
    } else if (Math.abs(now - o.mediaTime) < 1) zones.push(o.dabs);
  }
  return zones;
}

/** Le bouton du geste en cours sert à l'abandonner, ou à le finir. (En grand, le pinceau partage sa ligne : libellé court.) */
function labelModeButtons() {
  $('btnPick').textContent = state.mode === 'pick' && !state.fixing ? inLang('Annuler', 'Cancel') : inLang('Me désigner', 'Select me');
  $('btnCalib').textContent = state.mode === 'calib' ? inLang('Annuler', 'Cancel') : inLang('Placer les 4 plots', 'Place the 4 cones');
  $('btnLanes').textContent = state.mode === 'lanes' ? inLang('Annuler', 'Cancel') : inLang('Toucher 4 lignes', 'Tap 4 lines');
  $('btnWall').textContent = state.mode === 'wall' ? inLang('Terminé', 'Done') : fs.open ? inLang('Obstacle', 'Obstacle') : inLang('Peindre un obstacle', 'Paint an obstacle');
}

function renderObstacleStatus() {
  const n = state.obstacles.length;
  $('wallStatus').hidden = !n;
  $('wallCount').textContent = n === 1 ? inLang('1 trait de pinceau', '1 brush stroke') : inLang(`${n} traits de pinceau`, `${n} brush strokes`);
  if (state.mode === 'wall') updateClickHint();
}

$('btnWall').addEventListener('click', () => setMode(state.mode === 'wall' ? null : 'wall'));
$('btnWallUndo').addEventListener('click', () => {
  state.obstacles = state.obstacles.slice(0, -1);
  renderObstacleStatus();
  markStale();
  render();
});
$('btnWallClear').addEventListener('click', () => {
  state.obstacles = [];
  renderObstacleStatus();
  markStale();
  render();
});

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
  updateExportButtons();
}

$('btnFix').addEventListener('click', () => {
  if (state.mode === 'pick' && state.fixing) return setMode(null);
  const end = state.end ?? video.duration;
  if (video.currentTime < state.start || video.currentTime > end) {
    flash(inLang('Mets la vidéo dans la zone analysée, à un moment où tu es visible', 'Move the video inside the analysed section, to a moment when you are visible'));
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
    showError(inLang("La fin doit être après le début de la zone (le moment où tu as choisi l'athlète).", 'The end must come after the beginning of the section (the moment when you chose the athlete).'));
    return;
  }
  hideError();
  state.end = video.currentTime;
  updateZone();
  markStale();
  if (fs.open) toast(inLang(`Fin de l'analyse à ${fmt(state.end, 2)} s`, `Analysis ends at ${fmt(state.end, 2)} s`));
});

for (const id of ['d1', 'd2', 'laneW']) {
  $(id).addEventListener('input', () => {
    updateCalibration();
    savePrefs();
    remeasure();
  });
}
$('height').addEventListener('change', () => {
  savePrefs();
  // (Couloirs refusés : la taille aide à les reconnaître, on retente.)
  if (calMode() === 'couloirs' && !state.lanes.cams) relane();
  else remeasure();
});
$('laneGap').addEventListener('change', () => (savePrefs(), relane()));
$('model').addEventListener('change', () => (savePrefs(), markStale()));

// Suivi en peloton (js/peloton.js), au choix : il lui faut la puce graphique, que tous les navigateurs ne donnent pas, et
// 18 Mo de modèles. Son code n'est donc chargé que si on s'en sert. On le choisit en se désignant (« Peloton serré »)
// ou à l'étape 4. (Réseau lent juste après une mise à jour : la page gardée par le téléphone n'a pas encore ces
// réglages, le suivi reste alors le simple.)
const SUIVI_PREF = 'sprint-video-suivi';
let packOk = false; // ce navigateur en est capable
let packReady = false; // modèles déjà chargés une fois
const inPack = () => packOk && $('suivi')?.value === 'peloton';

/** Le code et les modèles du peloton. (Redemandés à chaque usage : la puce graphique a pu les perdre entre-temps.) */
async function loadPack() {
  const [{ detectRunners, extractPack, correctPack }, { loadPeople }] = await Promise.all([import('./peloton.js'), import('./people.js')]);
  const models = await loadPeople();
  packReady = true;
  return { detectRunners, extractPack, correctPack, models };
}

function chooseSuivi(value) {
  hideError();
  $('suivi').value = value;
  try {
    localStorage.setItem(SUIVI_PREF, value);
  } catch {
    /* ignoré */
  }
  renderSuivi();
  markStale();
  if (state.mode === 'pick') findPeople(); // les deux suivis n'ont pas le même détecteur
  else if (inPack()) loadPack().catch(() => {}); // téléchargé dès maintenant ; en cas d'échec, l'analyse le redemandera
}

function renderSuivi() {
  if (!$('suivi')) return;
  if ($('packPick')) $('packPick').checked = inPack();
  $('suivi').querySelector('[value="peloton"]').disabled = !packOk;
  $('suiviHint').textContent = !packOk
    ? inLang("Le suivi « Peloton », pour ne pas te confondre avec un coureur tout proche, ne marche pas ici : ", "“Pack” tracking, which keeps the app from mixing you up with a runner right beside you, doesn't work here: ") +
      (window.isSecureContext
        ? inLang('il lui faut un navigateur plus récent (Chrome, Edge ou Safari 26, avec WebGPU).', 'it needs a newer browser (Chrome, Edge or Safari 26, with WebGPU).')
        : inLang("il faut ouvrir l'app par son adresse en https.", 'the app has to be opened at its https address.'))
    : inPack()
      ? inLang("L'app suit aussi les coureurs autour de toi, pour ne pas te confondre avec eux. Jusqu'à deux fois plus lent, et 18 Mo à télécharger la première fois.", "The app also tracks the runners around you, so it doesn't mix you up with them. Up to twice as slow, and an 18 MB download the first time.")
      : inLang("Si d'autres coureurs passent tout près de toi, choisis « Peloton » : l'app les suit aussi, pour ne pas te confondre avec eux.", "If other runners come very close to you, choose “Pack”: the app tracks them too, so it doesn't mix you up with them.");
}

$('suivi')?.addEventListener('change', () => chooseSuivi($('suivi').value));
$('packPick')?.addEventListener('change', () => {
  chooseSuivi($('packPick').checked ? 'peloton' : 'simple');
  if (inPack() && fs.open) toast(inLang(`Suivi « Peloton » : plus lent${packReady ? '' : ', et 18 Mo la première fois'}`, `“Pack” tracking: slower${packReady ? '' : ', and 18 MB the first time'}`));
});
import('./people.js')
  .then(({ canPack }) => canPack())
  .catch(() => false)
  .then((ok) => {
    packOk = ok;
    try {
      if (ok && $('suivi') && localStorage.getItem(SUIVI_PREF) === 'peloton') $('suivi').value = 'peloton';
    } catch {
      /* stockage indisponible */
    }
    renderSuivi();
    updateSteps();
  });
$('fps').addEventListener('input', () => (updateZone(), updateTime(), renderPassages(), markStale()));
// Le facteur de ralenti ne change que l'échelle du temps : pas besoin de relire la vidéo.
$('slow').addEventListener('input', () => (updateZone(), updateTime(), renderPassages(), remeasure()));

document.querySelectorAll('input[name="calmode"]').forEach((r) =>
  r.addEventListener('change', () => {
    savePrefs();
    showCalMode();
    if (state.mode === 'calib' || state.mode === 'lanes') setMode(null);
    if (fs.open) fillMarkBar();
    remeasure();
    render();
  })
);

/** Réglages du mode choisi à l'étape 3. */
function showCalMode() {
  const mode = calMode();
  $('calTaille').hidden = mode !== 'taille';
  $('calLanes').hidden = mode !== 'couloirs';
  $('calPlots').hidden = mode !== 'plots';
  // « Ta taille » sert aux deux modes sans plots : le même champ passe de l'un à l'autre.
  $(mode === 'couloirs' ? 'calLanes' : 'calTaille').querySelector('[data-slot="height"]').append($('heightField'));
  $('showCalibText').textContent = $('exportCalibText').textContent = mode === 'couloirs' ? inLang('Couloirs', 'Lanes') : inLang('Repères', 'Marks');
  renderLanes();
}

// ---------- Couloirs : caméra calée sur les lignes blanches (js/lanes.js) ----------

const LANE_PICKS = 4; // lignes à toucher pour le réglage à la main

const LANE_REFUSALS = {
  hors: inLang('les lignes ont été touchées sur une image hors de la zone analysée', 'the lines were tapped on a frame outside the analysed section'),
  panne: inLang('le calcul a échoué', 'the calculation failed'),
  fixe: inLang('la caméra ne pivote pas assez pour retrouver sa position. Téléphone posé ? Choisis « Caméra fixe »', "the camera doesn't turn enough to work out its position. Is the phone set down? Choose “Fixed camera”"),
  zoom: inLang('le zoom change{quand}. Choisis un départ et une fin entre lesquels il ne bouge pas', "the zoom changes{quand}. Choose a start and an end between which it doesn't move"),
  perdue: inLang('la caméra a bougé, ou l’image est trop floue{quand}. Choisis un départ et une fin qui évitent ce moment', 'the camera moved, or the picture is too blurry{quand}. Choose a start and an end that avoid that moment'),
  decor: inLang('le décor est trop flou ou trop uni pour suivre la caméra', 'the background is too blurry or too plain to follow the camera'),
  lignes: inLang('aucune ligne de couloir droite et parallèle à ta course', 'no straight lane line running parallel to your race'),
  doute: inLang('des lignes sont trouvées, mais pas assez pour être sûr du résultat', 'some lines were found, but not enough to be sure of the result'),
  touches: inLang('les lignes touchées ne vont pas avec le reste de la vidéo. Vérifie qu’elles se suivent, ou choisis une autre image', "the lines you tapped don't match the rest of the video. Check that they are next to each other, or choose another frame"),
};

/** Pourquoi la caméra n'a pas été calée (phrase sans majuscule ni point), ou null. */
function laneRefusal() {
  const { sol, picks } = state.lanes;
  if (!sol || sol.ok) return null;
  if (sol.reason === 'corps') {
    const size = inLang(`avec ${picks.length ? 'ces lignes' : 'des couloirs de ' + fmt(sol.lane, 2) + ' m'}, tu mesurerais ${fmt(sol.best.body, 1)} m`, `with ${picks.length ? 'these lines' : 'lanes ' + fmt(sol.lane, 2) + ' m wide'}, you would be ${fmt(sol.best.body, 1)} m tall`);
    return inLang(`${size}. ${picks.length ? 'Touche 4 lignes qui se suivent, sans en sauter, et vérifie' : 'Vérifie'} la largeur d’un couloir`, `${size}. ${picks.length ? 'Tap 4 lines next to each other, without skipping any, and check' : 'Check'} the lane width`);
  }
  const byHand = picks.length && ['lignes', 'doute'].includes(sol.reason);
  const text = LANE_REFUSALS[byHand ? 'touches' : sol.reason] || LANE_REFUSALS.lignes;
  const at = state.frames?.find((f) => f.i === sol.at)?.mediaTime;
  return text.replace('{quand}', Number.isFinite(at) ? inLang(` vers ${fmt(at, 1)} s`, ` around ${fmt(at, 1)} s`) : inLang(' pendant la course', ' during the race'));
}

/** État du calage, sous les réglages de l'étape 3. */
function renderLanes() {
  const { sol, cams, picks } = state.lanes;
  const label = $('lanesLabel');
  const run = state.result?.ok ? state.result.summary.lanes : null;
  let text;
  if (cams) {
    const { y, h, gap } = sol.best;
    text =
      inLang(`Caméra retrouvée${picks.length ? ' avec tes lignes' : ''}${run ? ` : à ${fmt(y - run.line, 1)} m de ta course, ${fmt(h, 1)} m au-dessus de la piste` : ''}. `, `Camera located${picks.length ? ' from your lines' : ''}${run ? `: ${fmt(y - run.line, 1)} m from your running line, ${fmt(h, 1)} m above the track` : ''}. `) +
      inLang(`Lignes à ${fmt(gap, 1)} pixel près. Vérifie sur la vidéo que les lignes jaunes suivent celles de la piste, du début à la fin.`, `Lines within ${fmt(gap, 1)} pixels. Check on the video that the yellow lines follow those on the track, from start to end.`);
  } else if (sol) {
    text = inLang(`Couloirs non retrouvés : ${laneRefusal()}. Les distances viennent de ta taille.`, `Lanes not found: ${laneRefusal()}. Distances are based on your height.`);
  } else if (state.lanesOnly) {
    text = inLang("Relance l'analyse : ton suivi est gardé, la vidéo est seulement relue pour trouver les couloirs.", 'Run the analysis again: your tracking is kept, the video is only re-read to find the lanes.');
  } else if (picks.length) {
    text = inLang("Tes lignes sont notées : elles serviront pendant l'analyse.", 'Your lines are saved: they will be used during the analysis.');
  } else {
    text = inLang("Les couloirs sont cherchés pendant l'analyse.", 'The lanes are located during the analysis.');
  }
  label.textContent = text;
  label.classList.toggle('ok', !!cams);
  $('btnLanesClear').hidden = !picks.length;
  // Le réglage à la main n'apparaît que s'il y a des lignes à vérifier, ou s'il peut aider (rien à faire contre un zoom).
  const byHand = !!sol && !cams && ['lignes', 'doute', 'corps', 'hors'].includes(sol.reason);
  for (const id of ['lanesHelp', 'lanesBtns', 'lanesFs']) $(id).hidden = !cams && !byHand && !picks.length;
  $('lanesHelp').open ||= byHand;
  $('lanesHelpTitle').textContent = cams ? inLang('Les lignes jaunes tombent à côté\u00a0?', 'Are the yellow lines off?') : inLang('Montrer les couloirs toi-même', 'Show the lanes yourself');
  $('lanesHelpDashes').hidden = !cams;
  $('lanesFsText').textContent = cams ? inLang('Voir les lignes sur la vidéo', 'See the lines on the video') : inLang('Ouvrir la vidéo en grand', 'Open the full-screen video');
  $('showCalibChip').hidden = !(calMode() === 'plots' || (calMode() === 'couloirs' && cams));
}

/** Cet instant de la vidéo est-il dans la zone analysée ? */
const inZone = (t) => t >= state.start - 1e-3 && t <= (state.end ?? video.duration) + 1e-3;

/** Une ligne de couloir touchée au point p : on garde la ligne blanche la plus proche. La toucher de nouveau l'enlève. */
function pickLane(p) {
  const lanes = state.lanes;
  const say = (text) => (fs.open ? toast(text, { error: true }) : ($('clickHint').textContent = text));
  if (!inZone(video.currentTime)) return say(inLang('Choisis une image de la zone analysée, entre ton départ et la fin', 'Choose a frame inside the analysed section, between your start and the end'));
  lanes.feed ??= new LaneFeed(video, fps() * slow());
  const line = lanes.feed.lineAt(p[0], p[1], 26 / viewMetrics().kz);
  if (!line) return say(inLang('Pas de ligne blanche ici : touche bien la ligne, zoome, ou choisis une autre image', 'No white line here: tap right on the line, zoom in, or choose another frame'));
  const i = imageNow();
  if (lanes.draft[0]?.i !== i) lanes.draft = []; // les lignes se touchent toutes sur la même image
  const twice = lanes.draft.findIndex((q) => sameLine(q, line));
  if (twice >= 0) lanes.draft.splice(twice, 1);
  else lanes.draft.push({ i, ...line });
  const done = lanes.draft.length === LANE_PICKS;
  const wrong = done ? checkPicks(lanes.draft) : null;
  if (done && !wrong) {
    lanes.picks = lanes.draft;
    setMode(null);
    relane();
    return;
  }
  // Une ligne transversale (départ, arrivée), une ligne du virage ou un couloir sauté fausseraient tout : on le dit ici.
  if (wrong) lanes.draft = wrong.odd == null ? [] : lanes.draft.filter((_, k) => k !== wrong.odd);
  updateClickHint();
  if (wrong?.gap) say(inLang('Une ligne a été sautée. On recommence : touche 4 lignes qui se suivent', "A line was skipped. Let's start again: tap 4 lines next to each other"));
  else if (wrong?.odd != null) say(inLang(`La ligne ${wrong.odd + 1} ne va pas avec les autres, elle est enlevée : touche-en une autre`, `Line ${wrong.odd + 1} doesn't fit with the others and has been removed: tap another one`));
  else if (wrong) say(inLang('Ces lignes ne sont pas parallèles sur la piste. On recommence : touche 4 lignes de couloir', "These lines aren't parallel on the track. Let's start again: tap 4 lane lines"));
  render();
}

/** Deux morceaux de la même ligne ? */
function sameLine(a, b) {
  const slope = (l) => Math.atan2(l.y1 - l.y0, l.x1 - l.x0);
  const [x, y] = [(b.x0 + b.x1) / 2 - a.x0, (b.y0 + b.y1) / 2 - a.y0];
  const off = Math.abs(x * Math.sin(slope(a)) - y * Math.cos(slope(a)));
  return Math.abs(Math.sin(slope(a) - slope(b))) < 0.06 && off < 0.006 * Math.max(video.videoWidth, video.videoHeight);
}

$('btnLanes').addEventListener('click', () => {
  if (state.mode === 'lanes') return setMode(null);
  if (!video.videoWidth || state.running) return;
  state.lanes.draft = [];
  setMode('lanes');
});

// Retour au calage automatique.
$('btnLanesClear').addEventListener('click', () => {
  if (state.mode === 'lanes') setMode(null);
  state.lanes.picks = [];
  relane();
  render();
});

/** Réglage du calage changé (lignes touchées, largeur d'un couloir) : la caméra est à recalculer. */
function relane() {
  const tracked = state.frames && !state.running && (!state.stale || state.lanesOnly);
  if (tracked && state.lanes.feed?.covers(state.frames)) return runLanes(); // images déjà lues : deux secondes de calcul
  Object.assign(state.lanes, { sol: null, cams: null });
  remeasure();
  renderLanes();
  render();
}

/**
 * Cherche la caméra d'après les couloirs, sur le suivi en cours. Les images sont relues si l'analyse ne les a pas
 * montrées (faite dans un autre mode). report(part faite, texte) : avancement.
 */
async function findLanes({ signal, report }) {
  const lanes = state.lanes;
  const frames = state.frames;
  if (!lanes.feed?.covers(frames)) {
    const feed = new LaneFeed(video, fps() * slow());
    await feed.scan(frames, { signal, onProgress: (done, total) => report((0.9 * done) / total, inLang(`Lecture des lignes : image ${done} / ${total}`, `Reading the lines: frame ${done} / ${total}`)) });
    lanes.feed = feed;
  }
  const lane = num('laneGap') || LANE_WIDTH;
  const picks = lanes.picks.length ? lanes.picks : null;
  let sol = { ok: false, reason: 'hors' }; // (départ ou fin déplacés depuis que les lignes ont été touchées)
  try {
    if (!picks || picks.every((q) => q.i >= frames[0].i && q.i <= frames[frames.length - 1].i)) {
      sol = await solveLanes(lanes.feed.watch, {
        poses: frames,
        height: num('height') || 1.75,
        lane,
        picks,
        pause: async (u) => {
          report(0.9 + 0.1 * u, inLang('Calage sur les couloirs…', 'Aligning with the lanes…'));
          await new Promise((resolve) => setTimeout(resolve)); // laisse la page s'afficher et répondre
          if (signal.aborted) throw new DOMException('Analyse annulée', 'AbortError');
        },
      });
    }
    lanes.cams = sol.ok ? laneCameras(lanes.feed.watch, sol.keys, sol.best) : null;
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    console.error(err); // le suivi, lui, est bon : les distances viendront de la taille
    sol = { ok: false, reason: 'panne' };
    lanes.cams = null;
  }
  lanes.sol = { ...sol, lane };
  if (new URLSearchParams(location.search).has('debug')) window.__svLanes = { ...lanes, frames };
}

/** Suivi déjà fait : seule la caméra est cherchée, sans refaire le squelette. */
async function runLanes() {
  hideError();
  if (state.mode) setMode(null);
  const at = video.currentTime;
  const quick = !!state.lanes.feed?.covers(state.frames); // images déjà lues : la vidéo en grand peut rester ouverte
  video.pause();
  setRunning(true, { keepFs: quick });
  if (fs.open) toast(inLang('Calage sur les couloirs…', 'Aligning with the lanes…'));
  keepAwake(true);
  state.abort = new AbortController();
  $('progressBar').style.width = '0%';
  let found = false;
  try {
    await findLanes({
      signal: state.abort.signal,
      report: (part, text) => {
        $('progressBar').style.width = `${(100 * part).toFixed(1)}%`;
        $('progressLabel').textContent = text;
      },
    });
    found = true;
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.error(err);
      showError(inLang(`Problème pendant le calage sur les couloirs : ${err.message || err}.`, `Problem while aligning with the lanes: ${err.message || err}.`));
    }
  } finally {
    keepAwake(false);
    if (!found) Object.assign(state.lanes, { sol: null, cams: null });
    setRunning(false);
    video.currentTime = at;
  }
  if (found) state.stale = state.lanesOnly = false;
  remeasure();
  renderLanes();
  if (fs.open) fillMarkBar();
  render();
  if (found) flash(state.lanes.cams ? inLang('Couloirs retrouvés : vérifie les lignes jaunes', 'Lanes found: check the yellow lines') : inLang('Couloirs non retrouvés', 'Lanes not found'));
}

// ---------- Temps de passage ----------

// Marquer ou retirer un repère, se désigner ou lancer l'analyse change ce qui est sous le doigt (« Lancer l'analyse »
// peut arriver à la place d'« Arrivée ») : le second toucher d'un double toucher est ignoré, sauf sur la lecture.
// Seul compte l'instant où le doigt s'est posé : quand l'analyse démarre, un téléphone lent traite le toucher bien
// plus tard, et Safari date alors le clic de ce moment-là. (Au clavier, pas de doigt : `detail` vaut 0.)
let quietUntil = -Infinity;
let touchedAt = -Infinity;
document.addEventListener('pointerdown', (e) => (touchedAt = e.timeStamp), true);
const ignoreTaps = (ms = 400) => (quietUntil = performance.now() + ms);
const tooSoon = (e) => (e.detail && e.timeStamp - touchedAt < 5000 ? touchedAt : e.timeStamp) < quietUntil;
document.addEventListener(
  'click',
  (e) => {
    if (!tooSoon(e) || e.target.closest('.transport')) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true
);
function markHere(d) {
  addPassage(d);
  ignoreTaps();
}
// Vidéo en grand : un repère garde sa place quand il est marqué (rangés par distance).
const markOrder = (d) => String(10 + [...trackMarks(), ...state.passages].filter((m) => m.d < d - 0.011).length);

function renderPassages() {
  const list = $('passages');
  const marks = trackMarks();
  const part = (className, text) => Object.assign(document.createElement('span'), { className, textContent: text });
  list.replaceChildren(
    ...state.passages.map((p, i) => {
      const li = document.createElement('li');
      li.style.order = markOrder(p.d);
      const where = `${fmt(p.d, p.d % 1 ? 1 : 0)} m`;
      const name = marks.find((m) => sameMark(m.d, p.d))?.name;
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'pass-go';
      go.title = inLang('Aller à cet instant', 'Go to this moment');
      go.append(part('pass-name', name || where), ...(name ? [part('pass-where', where)] : []), part('pass-time', `${fmt(p.mediaTime / slow(), 2)} s`));
      go.addEventListener('click', () => {
        if (!state.running) video.currentTime = p.mediaTime;
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'remove';
      del.append(part('', inLang('Retirer', 'Remove')), svgIcon('i-close'));
      del.setAttribute('aria-label', inLang(`Retirer le passage à ${p.d} m`, `Remove the split at ${p.d} m`));
      del.addEventListener('click', () => {
        state.passages.splice(i, 1);
        ignoreTaps();
        renderPassages();
        remeasure();
      });
      li.append(go, del);
      return li;
    })
  );
  renderPresets();
  labelPassage();
  renderScrubMarks();
}

function addPassage(d) {
  if (!video.videoWidth || state.running) return;
  if (!Number.isFinite(d)) return showError(inLang('Indique la distance du repère (en mètres).', 'Enter the distance of the mark (in metres).'));
  // Deux repères au même instant : la vidéo n'a pas avancé. Le premier ne s'efface pas sans rien dire.
  const here = state.passages.find((p) => p.d !== d && Math.abs(p.mediaTime - video.currentTime) < 0.5 / (fps() || 30));
  if (here) return flash(inLang(`Tu es encore sur «\u00a0${markName(here.d)}\u00a0» : avance d'abord la vidéo.`, `You are still on “${markName(here.d)}”: move the video forward first.`));
  hideError();
  state.passages = state.passages.filter((p) => p.d !== d);
  state.passages.push({ mediaTime: video.currentTime, d });
  state.passages.sort((a, b) => a.mediaTime - b.mediaTime);
  renderPassages();
  remeasure();
  if (fs.open) toast(inLang(`Passage à ${fmt(d, d % 1 ? 1 : 0)} m : ${fmt(video.currentTime / slow(), 2)} s`, `Split at ${fmt(d, d % 1 ? 1 : 0)} m: ${fmt(video.currentTime / slow(), 2)} s`));
}
$('btnPassage').addEventListener('click', () => markHere(num('passDist')));

/** Le bouton dit quelle distance il marque, et s'il en déplace une déjà marquée. En noir quand c'est la chose à faire. */
function labelPassage() {
  const d = num('passDist');
  const known = state.passages.some((p) => p.d === d);
  const free = !trackMarks().length; // sans course choisie, c'est lui qui marque les repères
  $('btnPassage').textContent = inLang(`${known ? 'Déplacer' : 'Marquer'} ${Number.isFinite(d) ? `${fmt(d, d % 1 ? 1 : 0)} m ` : ''}ici`, `${known ? 'Move' : 'Mark'} ${Number.isFinite(d) ? `${fmt(d, d % 1 ? 1 : 0)} m ` : ''}here`);
  $('btnPassage').classList.toggle('next', free && !known);
  $('passDist').classList.toggle('next', free && known); // d'abord une autre distance
  $('passHint').textContent = !free
    ? inLang("Va à l'instant où tu passes, puis touche le repère.", 'Go to the moment you pass, then tap the mark.')
    : state.passages.length
      ? inLang('Encore un repère : change la distance, puis marque-le.', 'One more mark: change the distance, then mark it.')
      : inLang("Va à l'instant d'un repère et marque sa distance.", 'Go to the moment you pass a mark and enter its distance.');
  watchMarks(free ? 'passageAdd' : 'passPresets');
}
$('passDist').addEventListener('input', labelPassage);

// Ordinateur : quand le repère à marquer, en noir, est à l'écran, le bouton du bas qui y menait s'efface.
let watchedMarks = '';
const marksWatcher = new IntersectionObserver((seen) => document.body.classList.toggle('marks-seen', seen.at(-1).isIntersecting), {
  rootMargin: '-70px 0px -120px 0px',
  threshold: 1,
});
function watchMarks(id) {
  if (id === watchedMarks) return;
  watchedMarks = id;
  marksWatcher.disconnect();
  marksWatcher.observe($(id));
}

// Course sur piste : repères connus (départ, sortie du dernier virage, arrivée) proposés d'un toucher.
function trackChoice() {
  const race = Number($('race').value);
  const lane = Math.min(9, Math.max(1, Math.round(num('lane')) || 1));
  return race ? { race, lane } : null;
}
/** Repères connus de la course choisie : [{ name, d }] (vide sans course). */
function trackMarks() {
  const choice = trackChoice();
  if (!choice) return [];
  const path = racePath(choice.race, choice.lane);
  const marks = [{ name: inLang('Départ', 'Start'), d: 0 }];
  if (path.bendExit > 0 && path.bendExit < path.D) marks.push({ name: inLang('Sortie du virage', 'End of bend'), d: path.bendExit });
  marks.push({ name: inLang('Arrivée', 'Finish'), d: path.D });
  return marks;
}
const sameMark = (a, b) => Math.abs(a - b) < 0.011; // (distances gardées au centimètre)
const markName = (d) => trackMarks().find((m) => sameMark(m.d, d))?.name || `${fmt(d, d % 1 ? 1 : 0)} m`;

/** Boutons des repères pas encore marqués ; ceux qui le sont passent dans la liste, d'où on les retire. */
function renderPresets() {
  const marks = trackMarks();
  const onTrack = marks.length > 0;
  $('raceHint').hidden = !onTrack;
  $('lane').hidden = !onTrack || trackChoice().race <= 110; // en ligne droite, le couloir ne change rien
  $('markDist').classList.toggle('on-track', onTrack);
  document.querySelector(`input[name="racePick"][value="${$('race').value}"]`).checked = true;
  const todo = marks.filter((m) => !state.passages.some((p) => sameMark(p.d, m.d)));
  // À marquer maintenant, en noir : les deux bouts de la course d'abord, la sortie du virage en plus.
  const next = [inLang('Départ', 'Start'), inLang('Arrivée', 'Finish'), inLang('Sortie du virage', 'End of bend')].map((name) => todo.find((m) => m.name === name)).find(Boolean);
  const box = $('passPresets');
  box.hidden = !onTrack;
  const other = document.createElement('button');
  other.type = 'button';
  other.className = 'pill-btn pass-other';
  other.textContent = inLang('Autre repère', 'Other mark');
  other.addEventListener('click', () => {
    $('markDist').classList.toggle('add-open');
    if ($('markDist').classList.contains('add-open')) $('passDist').focus();
  });
  box.replaceChildren(
    ...todo.map(({ name, d }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = name === next.name ? 'pill-btn next' : 'pill-btn';
      b.style.order = markOrder(d);
      b.innerHTML = '<span class="pass-name"></span><span class="pass-where"></span>';
      b.firstChild.textContent = name;
      b.lastChild.textContent = `${fmt(d, d % 1 ? 1 : 0)} m`;
      b.title = inLang(`Marquer le passage « ${name} » à l'instant affiché`, `Mark “${name}” at the moment shown`);
      b.addEventListener('click', () => markHere(+d.toFixed(2)));
      return b;
    }),
    other
  );
}
for (const id of ['race', 'lane']) $(id).addEventListener('change', () => (renderPassages(), remeasure()));
// La course se choisit d'un toucher ; le menu `#race`, masqué, garde la valeur que lit le reste de l'app.
document.querySelectorAll('input[name="racePick"]').forEach((r) =>
  r.addEventListener('change', () => {
    $('race').value = r.value;
    $('race').dispatchEvent(new Event('change'));
  })
);
renderPresets();

/** Zone analysée (teinte du rail) et temps de passage (traits) sur la barre de temps. */
function renderScrubMarks() {
  const d = video.duration;
  const ok = Number.isFinite(d) && d > 0;
  const zs = ok ? clamp(state.start / d, 0, 1) : 0;
  const ze = ok ? clamp((state.end ?? d) / d, 0, 1) : 1;
  const whole = zs <= 0 && ze >= 1 - 1e-3; // toute la vidéo : rien à distinguer, le rail reste clair
  const scrub = $('scrub');
  scrub.style.setProperty('--zs', String(whole ? 0 : zs));
  scrub.style.setProperty('--ze', String(whole ? 0 : ze));
  $('scrubMarks').replaceChildren(
    ...(ok ? state.passages : []).map((p) => {
      const tick = document.createElement('i');
      tick.style.left = `${clamp((100 * p.mediaTime) / d, 0, 100)}%`;
      return tick;
    })
  );
}

// ---------- Vidéo en grand (téléphone) ----------
// Sur un petit écran, la vidéo épinglée au-dessus des étapes ne laissait presque plus de place pour les régler,
// et une vidéo en portrait n'y faisait que quelques centimètres de large. La page garde donc les réglages, et la
// vidéo s'ouvre en grand pour tout ce qui se repère à un instant précis : départ et fin, temps de passage, plots,
// correction du suivi. Les commandes de ces étapes y sont déplacées le temps de l'ouverture (mêmes boutons,
// mêmes réglages), puis reprennent leur place dans la page.

/** Déplace un élément dans la barre de la vidéo en grand, en marquant sa place pour l'y remettre. */
function portal(node, target) {
  const mark = document.createComment(node.id);
  node.before(mark);
  target.append(node);
  fs.portals.push([node, mark]);
}

function unportal() {
  for (const [node, mark] of fs.portals.splice(0)) mark.replaceWith(node);
}

function fillMarkBar() {
  unportal();
  portal($('zoneBtns'), $('markZone'));
  portal($('wallBtns'), $('markZone'));
  portal($('wallStatus'), $('markZone'));
  if (calMode() === 'plots') {
    portal($('calibBtns'), $('markDist'));
    portal($('calibLabel'), $('markDist'));
  } else if (calMode() === 'couloirs') {
    if (!state.lanes.cams) portal($('lanesLabel'), $('markDist')); // (retrouvés : les lignes jaunes parlent d'elles-mêmes)
    portal($('lanesBtns'), $('markDist'));
  } else {
    portal($('raceRow'), $('markDist'));
    portal($('passages'), $('markDist'));
    portal($('passPresets'), $('markDist'));
    portal($('passageAdd'), $('markDist'));
  }
  portal($('playerOptions'), $('markShow'));
  portal($('btnFix'), $('markShow'));
  portal($('runBar'), $('playerTray'));
}

/** Pendant qu'on pointe (se désigner, peindre, placer les plots), le zoom quitte l'image pour la ligne de lecture. */
function arrangeStage() {
  $('stage').dataset.mode = state.mode || '';
  const home = fs.open && state.mode ? $('transport') : $('videoUi');
  if ($('zoomBar').parentElement !== home) home.append($('zoomBar'));
  $('btnFsClose').setAttribute('aria-label', state.mode && !fs.direct ? inLang('Annuler', 'Cancel') : inLang('Fermer la vidéo en grand', 'Close the full-screen video'));
}

/** Onglet ouvert d'office : ce qui reste à repérer, ou l'affichage une fois l'analyse faite. */
function defaultMarkTab() {
  if (state.result?.ok && !state.stale) return 'show';
  if (!state.target) return 'zone';
  if (!$('stepCalib').classList.contains('done')) return 'dist';
  return 'zone';
}

function selectMarkTab(tab) {
  $('stage').dataset.tab = tab;
  document.querySelector(`input[name="markTab"][value="${tab}"]`).checked = true;
  for (const panel of document.querySelectorAll('.mark-panel')) panel.hidden = panel.dataset.panel !== tab;
}

// Commandes plus longues que la place qui reste : leur bas s'estompe tant qu'il y a une suite à faire défiler.
const tray = $('playerTray');
const markMore = () =>
  // (Le bouton noir, collé en bas de la liste, porte son propre fondu.)
  $('player').classList.toggle('tray-more', tray.scrollHeight - tray.scrollTop - tray.clientHeight > 6 && !$('btnRun').offsetHeight);
tray.addEventListener('scroll', markMore, { passive: true });
new ResizeObserver(markMore).observe(tray);
new MutationObserver(markMore).observe(tray, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });

/** back : { view, y } où revenir en refermant ; direct : ouverte pour pointer (la croix referme alors tout). */
function openFs(tab, { back = null, direct = false } = {}) {
  if (!phone.matches || !video.videoWidth || state.exporting) return;
  if (!fs.open) {
    Object.assign(fs, { open: true, back, direct });
    fillMarkBar();
    labelModeButtons();
    arrangeStage();
    $('markBar').hidden = false;
    $('stage').classList.add('fs');
    document.documentElement.classList.add('fs-open');
    // Le geste « retour » referme la vidéo en grand au lieu de quitter l'app.
    history.scrollRestoration = 'manual';
    history.pushState({ fs: true }, '');
  }
  selectMarkTab(tab || defaultMarkTab());
}

function closeFs({ fromHistory = false } = {}) {
  if (!fs.open) return;
  fs.open = false;
  if (state.mode) setMode(null);
  hideToast();
  unportal();
  labelModeButtons();
  arrangeStage();
  $('markBar').hidden = true;
  $('stage').classList.remove('fs');
  document.documentElement.classList.remove('fs-open');
  if (!fromHistory && history.state?.fs) history.back();
  const { back } = fs;
  fs.back = null;
  if (back) {
    showView(back.view, { scroll: false });
    window.scrollTo(0, back.y);
  }
}

/**
 * Revoir un instant de la course sur la vidéo, depuis les résultats. Sur téléphone, elle s'ouvre en grand, et la
 * refermer ramène à l'endroit où on lisait.
 */
function reviewAt(mediaTime) {
  const back = { view: currentView, y: window.scrollY };
  video.pause();
  video.currentTime = Math.min(video.duration - 1e-3, mediaTime);
  showView('video');
  openFs('show', { back });
}

$('btnFull').addEventListener('click', () => openFs());
$('btnFsClose').addEventListener('click', () => {
  // Une consigne en cours : la croix l'abandonne, la vidéo reste en grand (sauf si elle s'est ouverte pour ça).
  if (state.mode && !fs.direct) setMode(null);
  else closeFs();
});
document.querySelectorAll('.fs-open').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.fsTab === 'zone' && !state.target) setMode('pick');
    else openFs(b.dataset.fsTab);
  })
);
document.querySelectorAll('input[name="markTab"]').forEach((r) =>
  r.addEventListener('change', () => {
    if (state.mode) setMode(null); // changer d'onglet abandonne la désignation ou les plots en cours
    selectMarkTab(r.value);
  })
);
window.addEventListener('popstate', () => closeFs({ fromHistory: true }));
phone.addEventListener('change', () => phone.matches || closeFs());

/** Confirmation brève posée sur la vidéo en grand (la page, où s'affichent les messages, est cachée dessous). */
let toastTimer = 0;
function toast(text, { error = false } = {}) {
  const el = $('fsToast');
  clearTimeout(toastTimer);
  el.textContent = text;
  el.classList.toggle('error', error);
  el.hidden = false;
  toastTimer = setTimeout(hideToast, error ? 4500 : Math.max(2500, text.length * 70)); // le temps de le lire
}

function hideToast() {
  clearTimeout(toastTimer);
  $('fsToast').hidden = true;
}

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
      ? inLang(`${pts.length}/4 plots placés.`, `${pts.length}/4 cones placed.`)
      : inLang("Touche les 4 plots sur la vidéo, dans l'ordre indiqué.", 'Tap the 4 cones on the video, in the order shown.');
  } else if (!(d1 !== d2 && w > 0)) {
    label.textContent = inLang('Les repères A et B doivent être différents, et la largeur du couloir positive.', 'Marks A and B must be different, and the lane width must be positive.');
  } else if (!isConvexQuad(pts)) {
    label.textContent = inLang("Les 4 points se croisent : efface-les, puis touche les plots dans l'ordre indiqué.", 'The 4 points cross over: clear them, then tap the cones in the order shown.');
  } else {
    const H = computeHomography(pts, [[d1, 0], [d2, 0], [d2, w], [d1, w]]);
    const Hinv = H && invertH(H);
    if (H && Hinv) {
      state.calib.H = H;
      state.calib.Hinv = Hinv;
      label.textContent = inLang('Calibration prête. Vérifie que la grille jaune suit les lignes de la piste (1 trait = 1 m). Tu peux déplacer les points.', 'Calibration ready. Check that the yellow grid follows the lines on the track (1 line = 1 m). You can drag the points.');
      label.classList.add('ok');
    } else {
      label.textContent = inLang('Calibration impossible avec ces points : recommence.', "Calibration isn't possible with these points: start again.");
    }
  }
  updateSteps();
  render();
}

function updateZone() {
  if (!video.videoWidth) return;
  const end = state.end ?? video.duration;
  const n = Math.max(0, Math.round((end - state.start) * (fps() || 0)));
  const who = state.target ? inLang('athlète choisi', 'athlete chosen') : inLang("athlète : le plus grand à l'image", 'athlete: the largest in the picture');
  $('zoneLabel').textContent =
    inLang(`Zone : ${fmt(state.start, 2)} s → ${fmt(end, 2)} s`, `Section: ${fmt(state.start, 2)} s → ${fmt(end, 2)} s`) + (n ? inLang(` (${n} images)`, ` (${n} frames)`) : '') + ` · ${who}.`;
  $('zoneLabel').classList.toggle('ok', !!state.target);
  renderScrubMarks();
  updateSteps();
}

/**
 * Contexte de la course dans la barre d'app : cadence, durée analysée (ou à analyser), puis le nom du fichier, en
 * dernier car c'est lui qui est tronqué sur téléphone.
 */
function renderContext() {
  if (!video.videoWidth) return;
  const shortName = (state.fileName || '').replace(/\.[^.]+$/, '');
  const file = document.createElement('span');
  file.className = 'brand-file'; // (masqué dans les résultats, où le nom est en tête du dossard)
  file.textContent = shortName && ` · ${shortName}`;
  const time = inLang(`${fmt((state.end ?? video.duration) - state.start, 1)} s ${state.result?.ok && !state.stale ? 'analysées' : 'à analyser'}`, `${fmt((state.end ?? video.duration) - state.start, 1)} s ${state.result?.ok && !state.stale ? 'analysed' : 'to analyse'}`);
  $('appbarSub').replaceChildren([fps() > 0 ? inLang(`${fmt(fps(), 0)} i/s`, `${fmt(fps(), 0)} fps`) : '', time].filter(Boolean).join(' · '), file);
}

function updateSteps() {
  const loaded = !!video.videoWidth;
  $('stepVideo').classList.toggle('done', loaded && fps() > 0);
  $('stepZone').classList.toggle('done', !!state.target);
  $('stepCalib').classList.toggle(
    'done',
    calMode() === 'taille' ? state.passages.length >= 2 : calMode() === 'couloirs' ? !!state.lanes.cams : !!state.calib.H
  );
  $('stepRun').classList.toggle('done', !!state.result?.ok && !state.stale);
  // Résumé de chaque étape, lisible sans la déplier.
  const race = trackChoice();
  const n = state.passages.length;
  $('stepVideoSum').textContent = loaded && fps() > 0 ? inLang(`${fmt(fps(), 0)} i/s${slow() > 1 ? `, ralenti ×${slow()}` : ''}`, `${fmt(fps(), 0)} fps${slow() > 1 ? `, slow motion ×${slow()}` : ''}`) : loaded ? inLang('cadence à indiquer', 'enter the frame rate') : '';
  $('stepZoneSum').textContent = !loaded ? '' : state.target ? inLang('athlète choisi', 'athlete chosen') : inLang('à désigner', 'to be selected');
  $('zoneFsText').textContent = state.target ? inLang('Changer le départ ou la fin', 'Change the start or the end') : inLang('Me désigner sur la vidéo', 'Select me on the video');
  $('stepCalibSum').textContent = !loaded
    ? ''
    : calMode() === 'taille'
      ? [n ? inLang(`${n} passage${n > 1 ? 's' : ''}`, `${n} split${n > 1 ? 's' : ''}`) : inLang('sans passage', 'no splits'), race ? `${race.race} m` : ''].filter(Boolean).join(' · ')
      : calMode() === 'couloirs'
        ? state.lanes.cams
          ? inLang('couloirs retrouvés', 'lanes found')
          : state.lanes.sol
            ? inLang('couloirs non retrouvés', 'lanes not found')
            : inLang('couloirs', 'lanes')
      : state.calib.H
        ? inLang('4 plots placés', '4 cones placed')
        : inLang('plots à placer', 'cones to place');
  $('stepRunSum').textContent = state.result?.ok && !state.stale ? inLang('terminée', 'done') : loaded && inPack() ? inLang('suivi « Peloton »', '“Pack” tracking') : '';
  // Onglets de la vidéo en grand : une coche quand c'est repéré.
  $('markTabZone').classList.toggle('done', !!state.target);
  $('markTabDist').classList.toggle('done', $('stepCalib').classList.contains('done'));
  $('markTabDistText').textContent = { plots: inLang('Plots', 'Cones'), couloirs: inLang('Couloirs', 'Lanes') }[calMode()] || inLang('Passages', 'Splits');
  const canShow = !!state.frames || calMode() === 'plots';
  $('markTabShow').hidden = !canShow;
  $('playerOptions').hidden = !canShow;
  // Résultats encore vides, vidéo déjà ouverte : on y revient au lieu d'en proposer une autre.
  $('emptyText').textContent = loaded
    ? inLang("Ta vidéo est prête : il reste à lancer l'analyse. Tu peux aussi regarder un exemple, calculé sur une course simulée.", 'Your video is ready: all that is left is to run the analysis. You can also look at a sample, computed from a simulated race.')
    : inLang("Ajoute la vidéo de ta course et lance l'analyse. Tu peux aussi regarder un exemple, calculé sur une course simulée.", 'Add the video of your race and run the analysis. You can also look at a sample, computed from a simulated race.');
  $('emptyGo').textContent = loaded ? inLang('Continuer ma vidéo', 'Continue with my video') : inLang('Ajouter une vidéo', 'Add a video');
  renderContext();
  focusStep();
  updateRunButton();
}

// L'étape à faire est dépliée ; une étape terminée se replie d'elle-même (on peut toujours la rouvrir).
const STEP_IDS = ['stepVideo', 'stepZone', 'stepCalib', 'stepRun'];
let autoStep = null;
function focusStep() {
  const next = (video.videoWidth && STEP_IDS.find((id) => !$(id).classList.contains('done'))) || null;
  if (next === autoStep) return;
  if (autoStep && $(autoStep).classList.contains('done')) $(autoStep).open = false;
  if (next) $(next).open = true;
  autoStep = next;
}

// ---------- La prochaine étape, sur un seul bouton ----------
// Le bouton toujours visible dit quoi faire maintenant, et y emmène : se désigner, marquer ses passages, lancer
// l'analyse, voir les résultats, puis relancer dès qu'un réglage a changé.

/** Ce qu'il reste à faire, ou '' sans vidéo. */
function nextStep() {
  if (!video.videoWidth) return '';
  if (state.result) return state.result.ok && !state.stale ? 'results' : 'again';
  if (!(fps() > 0) && !state.readingFps) return 'fps';
  if (!state.target) return 'pick';
  return distancesToGive() ? 'dist' : 'run';
}

/** Reste-t-il des distances à donner avant l'analyse ? Seulement dans les modes qui en demandent. */
function distancesToGive() {
  if (calMode() === 'taille') return state.passages.length < 2;
  return calMode() === 'plots' && !state.calib.H;
}

const NEXT_LABEL = {
  fps: inLang('Indiquer la cadence', 'Enter the frame rate'),
  pick: inLang('Me désigner', 'Select me'),
  dist: inLang('Marquer mes passages', 'Mark my splits'),
  run: inLang("Lancer l'analyse", 'Run the analysis'),
  results: inLang('Voir mes résultats', 'See my results'),
  again: inLang("Relancer l'analyse", 'Run the analysis again'),
};

function updateRunButton() {
  const next = nextStep();
  const btn = $('btnRun');
  const one = state.passages.length === 1; // il en faut deux pour caler les distances
  // Pendant qu'on pointe sur la vidéo, il rappelle le geste attendu, et « Annuler » prend place dessous.
  const pointing = { pick: state.fixing ? inLang('Touche le bon coureur', 'Tap the right runner') : inLang('Touche-toi sur la vidéo', 'Tap yourself on the video'), calib: inLang('Touche les 4 plots sur la vidéo', 'Tap the 4 cones on the video'), lanes: inLang('Touche 4 lignes sur la vidéo', 'Tap 4 lines on the video') }[state.mode];
  document.body.dataset.next = next;
  btn.disabled = !next || state.running || !!pointing;
  btn.classList.toggle('cue', !!pointing);
  $('btnUnpoint').hidden = !pointing;
  btn.textContent =
    pointing ||
    (next === 'dist' && calMode() === 'plots'
      ? inLang('Placer mes 4 plots', 'Place my 4 cones')
      : next === 'dist' && one
        ? inLang('Marquer mon 2e passage', 'Mark my 2nd split')
        : NEXT_LABEL[next] || NEXT_LABEL.run);
  // On peut se passer de ces deux étapes : l'analyse suit alors le plus grand coureur, à l'échelle de ta taille.
  const skip = $('btnRunNow');
  skip.hidden = state.running || !!pointing || !(next === 'pick' || (next === 'dist' && calMode() === 'taille'));
  $('passHint').hidden = !(next === 'dist' && calMode() === 'taille'); // (vidéo en grand)
  $('passHint').classList.toggle('seen', one && !!trackChoice()); // déjà fait une fois : il cède sa place si elle manque
  skip.textContent = next === 'pick' ? inLang('Analyser sans me désigner', 'Analyse without selecting me') : one ? inLang('Analyser sans 2e passage', 'Analyse without a 2nd split') : inLang('Analyser sans passages', 'Analyse without splits');
}

/** Ouvre une étape de la page, amène son réglage à l'écran et le signale. */
function goToStep(id, control) {
  $(id).open = true;
  control.scrollIntoView({ block: 'center', behavior: 'smooth' });
  control.focus({ preventScroll: true });
  $(id).classList.remove('pointed');
  void $(id).offsetWidth; // (relance le signal si on touche deux fois)
  $(id).classList.add('pointed');
}

function doNextStep() {
  const next = nextStep();
  if (next === 'results') return showView('results');
  if (next === 'fps') {
    closeFs();
    return goToStep('stepVideo', $('fps'));
  }
  if (next === 'pick') return setMode('pick');
  if (next === 'dist') {
    if (calMode() === 'plots') return $('btnCalib').click();
    if (phone.matches) return openFs('dist');
    closeFs();
    return goToStep('stepCalib', document.querySelector('#passPresets .next') || document.querySelector('input[name="racePick"]:checked'));
  }
  return run();
}

/** Résultats dépassés. lanes : seulement parce que la caméra n'est pas calée sur les couloirs (le suivi reste bon). */
function markStale({ lanes = false } = {}) {
  if (state.result) {
    state.stale = true;
    state.lanesOnly = lanes;
    renderLanes();
  }
  updateSteps();
}

/**
 * Réglage qui ne change que les mesures (distances, taille, passages) : le suivi déjà fait est gardé
 * et le calcul est refait tout de suite, sans relire la vidéo.
 */
function remeasure() {
  const lanes = calMode() === 'couloirs';
  // Il ne manquait que le calage sur les couloirs : un autre mode s'en passe.
  if (state.lanesOnly && !lanes) state.stale = state.lanesOnly = false;
  if (!state.frames || state.running || (state.stale && !state.lanesOnly) || (calMode() === 'plots' && !state.calib.H)) return markStale();
  if (lanes && !state.lanes.sol) return markStale({ lanes: true });
  const wasOk = !!state.result?.ok;
  const result = computeResult(state.frames);
  renderSlowHint(checkSlow(result));
  if (!result.ok) {
    showError(result.error);
    return markStale();
  }
  hideError();
  state.result = result;
  state.stale = state.lanesOnly = false;
  renderLanes();
  showResults(result, { open: !wasOk });
  flash(inLang('Résultats recalculés', 'Results recalculated'));
}

/**
 * La vidéo est-elle ralentie ? On refait le calcul des appuis à chaque facteur de ralenti et on regarde lequel
 * donne une cadence de course (js/slowmo.js). Rapide : la vidéo n'est pas relue.
 */
function checkSlow(result) {
  const current = slow();
  const byFactor = {};
  for (const k of [1, 2, 4, 8]) {
    try {
      byFactor[k] = k === current ? result : computeResult(state.frames, { slowFactor: k });
    } catch {
      byFactor[k] = null;
    }
  }
  return diagnoseSlow(byFactor, current);
}

/** Alerte « vidéo ralentie », sous le dossard des résultats et près du bouton d'analyse. */
function renderSlowHint(d) {
  for (const id of ['slowHint', 'slowHintVideo']) {
    const box = $(id);
    box.hidden = d.kind === 'ok';
    box.replaceChildren();
    if (d.kind === 'ok') continue;
    const text = document.createElement('p');
    if (d.kind === 'factor') {
      text.textContent =
        d.factor > 1
          ? inLang(`Ta vidéo semble ralentie ×${d.factor} : à cette vitesse, on retrouve ${fmt(d.cadence, 1)} pas par seconde, une cadence de course.`, `Your video seems to be slowed down ×${d.factor}: at that speed, we get ${fmt(d.cadence, 1)} steps per second, a sprinting frequency.`)
          : inLang(`Cette vidéo semble en temps réel : sans ralenti, on retrouve ${fmt(d.cadence, 1)} pas par seconde, une cadence de course.`, `This video seems to be in real time: without slow motion, we get ${fmt(d.cadence, 1)} steps per second, a sprinting frequency.`);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-secondary';
      b.textContent = d.factor > 1 ? inLang(`Appliquer le ralenti ×${d.factor}`, `Apply slow motion ×${d.factor}`) : inLang('Remettre « Aucun »', 'Set back to “None”');
      b.addEventListener('click', () => {
        $('slow').value = String(d.factor);
        $('slow').dispatchEvent(new Event('input', { bubbles: true }));
      });
      box.append(text, b);
    } else {
      const parts = d.parts.map((p) => inLang(`${p.factor > 1 ? `ralentie ×${p.factor}` : 'normale'} de ${fmt(p.from, 1)} à ${fmt(p.to, 1)} s`, `${p.factor > 1 ? `slowed down ×${p.factor}` : 'normal'} from ${fmt(p.from, 1)} to ${fmt(p.to, 1)} s`));
      text.textContent =
        inLang(`La vitesse de cette vidéo change en cours de route : ${parts.join(', ')}. C'est sans doute un ralenti `, `The speed of this video changes along the way: ${parts.join(', ')}. This is probably iPhone slow motion `) +
        inLang("d'iPhone incrusté à l'export : aucun facteur unique n'est juste, et les temps ne sont pas fiables. ", 'baked in when the video was exported: no single factor is right, and the times are not reliable. ') +
        inLang('Dans Photos, touche Modifier et rapproche les deux barres du ralenti, ou filme en mode Vidéo à 60 i/s.', 'In Photos, tap Edit and bring the two slow-motion bars together, or film in Video mode at 60 fps.');
      box.append(text);
    }
  }
}

// ---------- Analyse ----------

function showError(msg) {
  // (Sans vidéo ouverte, la barre du bas est cachée : le message va sous « Choisir une vidéo ».)
  const el = (!document.body.classList.contains('has-video') && $('fileError')) || $('runError');
  el.textContent = msg;
  el.hidden = false;
  if (el.id === 'fileError') el.scrollIntoView({ block: 'nearest' }); // (au-dessus des onglets, sur un petit écran)
  if (fs.open) toast(msg, { error: true });
}

function hideError() {
  $('runError').hidden = true;
  // (Réseau lent juste après une mise à jour : la page gardée par le téléphone n'a pas encore ce paragraphe.)
  if ($('fileError')) $('fileError').hidden = true;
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
    if (before.people && fr.people) return; // en peloton, ce passage vient d'être revu personne par personne
    const [x0, y0] = hip(before.pts);
    const [x1, y1] = hip(fr.pts);
    if (Math.hypot(x1 - x0, y1 - y0) < 0.5 * poseHeight(fr.pts)) return; // c'était déjà la bonne personne
    for (let j = k - 1; j > prev && out[j].pts; j--) out[j] = { ...out[j], pts: null, world: null };
  });
  return out;
}

function seekTo(t) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-6) return resolve();
    video.addEventListener('seeked', resolve, { once: true });
    video.currentTime = t;
  });
}

/** Vignettes des passages retrouvés à la relecture (ils n'en ont pas : l'athlète y était compté comme perdu). */
async function thumbsForRecovered(frames, thumbs, every) {
  let last = -Infinity;
  for (let k = 0; k < frames.length; k++) {
    const fr = frames[k];
    if (!fr.relinked || !fr.pts) continue;
    // Milieu d'un passage retrouvé, puis une vignette à intervalle régulier.
    let end = k;
    while (frames[end + 1]?.relinked) end++;
    const picks = [];
    for (let j = k + Math.min(end - k, Math.round((end - k) / 2)); j <= end; j++) {
      if (frames[j].mediaTime - last >= every || !picks.length) {
        picks.push(j);
        last = frames[j].mediaTime;
      }
    }
    for (const j of picks) {
      if (thumbs.some((th) => Math.abs(th.mediaTime - frames[j].mediaTime) < every / 2)) continue;
      await seekTo(frames[j].mediaTime);
      thumbs.push({ mediaTime: frames[j].mediaTime, canvas: thumbnail(frames[j].pts), off: false, recovered: true, pts: frames[j].pts });
    }
    k = end;
  }
  thumbs.sort((a, b) => a.mediaTime - b.mediaTime);
}

/** Vignette de la personne suivie sur l'image courante de la vidéo (cadrée sur elle, squelette en surimpression). */
function thumbnail(pts, { width = 132, height = 176, marker = true } = {}) {
  const TW = width;
  const TH = height;
  const c = document.createElement('canvas');
  c.width = TW;
  c.height = TH;
  const ctx = c.getContext('2d');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 33; i++) {
    x0 = Math.min(x0, pts[i * 3]); x1 = Math.max(x1, pts[i * 3]);
    y0 = Math.min(y0, pts[i * 3 + 1]); y1 = Math.max(y1, pts[i * 3 + 1]);
  }
  const h = Math.max(40, 1.35 * (y1 - y0));
  const w = (h * TW) / TH;
  const sx = (x0 + x1) / 2 - w / 2;
  const sy = (y0 + y1) / 2 - h / 2;
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(0, 0, TW, TH);
  try {
    ctx.drawImage(video, sx, sy, w, h, 0, 0, TW, TH);
  } catch {
    /* image pas encore disponible : vignette sombre */
  }
  if (!marker) return c;
  // Repère discret au-dessus de la tête : c'est cette personne qui est suivie.
  const k = TW / w;
  const hx = (pts[0] - sx) * k;
  const hy = Math.max(14, (y0 - sy) * k - 6);
  ctx.beginPath();
  ctx.moveTo(hx - 10, hy - 12);
  ctx.lineTo(hx + 10, hy - 12);
  ctx.lineTo(hx, hy);
  ctx.closePath();
  ctx.fillStyle = COLORS.calib;
  ctx.strokeStyle = COLORS.badgeInk;
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  return c;
}

/**
 * Passages refusés sur les vignettes (« ce n'est pas moi ») : l'athlète y est compté comme non vu.
 * Un passage refusé s'étend jusqu'à la perte de suivi la plus proche (c'est là que les confusions
 * commencent et finissent), sinon jusqu'à mi-chemin de la vignette validée voisine.
 */
function withoutRejected(frames, thumbs) {
  if (!frames || !thumbs.some((th) => th.off)) return frames;
  const out = frames.slice();
  const at = thumbs.map((th) => nearestFrame(frames, th.mediaTime));
  const lostAt = (k) => !frames[k]?.pts && !frames[k - 1]?.pts && !frames[k + 1]?.pts;
  for (let j = 0; j < thumbs.length; j++) {
    if (!thumbs[j].off) continue;
    let j1 = j;
    while (thumbs[j1 + 1]?.off) j1++;
    const prev = j > 0 ? at[j - 1] : -1;
    const next = j1 + 1 < thumbs.length ? at[j1 + 1] : frames.length;
    let a = at[j];
    while (a > prev + 1 && !lostAt(a)) a--;
    if (a === prev + 1 && prev >= 0) a = Math.round((prev + at[j]) / 2);
    let b = at[j1];
    while (b < next - 1 && !lostAt(b)) b++;
    if (b === next - 1 && next < frames.length) b = Math.round((next + at[j1]) / 2);
    for (let k = Math.max(0, a); k <= Math.min(frames.length - 1, b); k++) if (out[k].pts) out[k] = { ...out[k], pts: null, world: null };
    j = j1;
  }
  return out;
}

/** Calcul des appuis et des mesures sur les images suivies (caméra mobile compensée). */
function computeResult(frames, { slowFactor = slow() } = {}) {
  const plots = calMode() === 'plots';
  const lanes = calMode() === 'couloirs';
  // Temps réel de chaque image = temps de la vidéo ÷ facteur de ralenti (qui peut changer après l'analyse).
  frames = frames.map((f) => (f.t === f.mediaTime / slowFactor ? f : { ...f, t: f.mediaTime / slowFactor }));
  let H = null;
  if (plots) {
    // Calibration cliquée sur une image donnée : on la ramène dans le repère de la première image.
    const ref = frames.reduce((a, b) => (Math.abs(b.mediaTime - state.calib.time) < Math.abs(a.mediaTime - state.calib.time) ? b : a));
    const { S, Ux, Uy } = ref.cam;
    H = mul3(state.calib.H, [1 / S, 0, -Ux / S, 0, 1 / S, -Uy / S, 0, 0, 1]);
  }
  const result = analyzeRun(stabilizeFrames(frames), {
    H,
    lanes: lanes ? state.lanes.cams : null,
    toes: lanes ? state.lanes.feed?.toes : null,
    athleteHeight: num('height'),
    laneY: num('laneW') / 2,
    zone: plots ? [num('d1'), num('d2')] : null,
    passages: plots || lanes ? [] : state.passages.map((p) => ({ t: p.mediaTime / slowFactor, d: p.d })),
    // Course sur piste (caméra qui pivote d'un point fixe) : position suivie le long du couloir.
    track: plots || lanes ? null : trackChoice(),
    width: video.videoWidth,
  });
  if (lanes && result.ok && !state.lanes.cams) result.warnings.unshift(inLang(`Couloirs non retrouvés : ${laneRefusal()}. Les distances viennent de ta taille, elles sont moins justes.`, `Lanes not found: ${laneRefusal()}. Distances are based on your height and are less accurate.`));
  return result;
}

/** Message bref par-dessus la vidéo. */
let flashTimer = 0;
function flash(text) {
  if (fs.open) return toast(text);
  const hint = $('clickHint');
  clearTimeout(flashTimer);
  if (state.mode) return;
  hint.textContent = text;
  hint.hidden = false;
  flashTimer = setTimeout(() => {
    if (!state.mode) hint.hidden = true;
  }, 3500);
}

function setRunning(on, { keepFs = false } = {}) {
  if (on && !keepFs) {
    fs.back = null;
    closeFs(); // l'avancement et « Annuler » sont dans la page, sous la vidéo où le squelette se pose
    if (phone.matches) window.scrollTo(0, 0);
  }
  state.running = on;
  ignoreTaps(on ? 1000 : 400);
  document.body.classList.toggle('running', on);
  $('btnWall').disabled = on;
  $('progress').hidden = !on;
  $('btnRun').hidden = on;
  for (const id of ['btnRun', 'btnPick', 'btnEnd', 'btnCalib', 'btnCalibClear', 'btnLanes', 'btnLanesClear', 'btnChangeVideo', 'fps', 'slow', 'model']) {
    $(id).disabled = on;
  }
  if ($('suivi')) $('suivi').disabled = on;
  updateSteps();
  updateFollowButton();
}

// Écran maintenu allumé pendant l'analyse (sinon le téléphone se met en veille et l'analyse s'arrête).
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
    }
  } catch {
    /* refusé (batterie faible, onglet en arrière-plan) : l'analyse continue quand même */
  }
}
document.addEventListener('visibilitychange', () => {
  if ((state.running || state.exporting) && document.visibilityState === 'visible') keepAwake(true);
});

/**
 * Analyse de la zone choisie. Avec `from` (une correction faite après une analyse), les images d'avant
 * sont gardées et seule la suite est relue, en repartant de la personne touchée. En peloton, seules les images que la
 * correction change sont refaites, avant comme après (correctPack, js/peloton.js).
 */
async function run({ from = null } = {}) {
  hideError();
  if (state.mode) setMode(null);
  const f = fps();
  if (!(f > 0)) return showError(inLang("Indique le nombre d'images par seconde de la vidéo (étape 1).", 'Enter the number of frames per second of the video (step 1).'));
  const plots = calMode() === 'plots';
  if (plots && !state.calib.H) {
    return showError(inLang('Place les 4 plots sur la vidéo, ou choisis « Caméra libre ».', 'Place the 4 cones on the video, or choose “Moving camera”.'));
  }
  if (!from && state.lanesOnly && state.frames && calMode() === 'couloirs') return runLanes(); // suivi déjà fait
  const t0 = state.start;
  const t1 = state.end ?? video.duration;
  const n = Math.round((t1 - t0) * f);
  if (n < 10) return showError(inLang('La zone à analyser est trop courte.', 'The section to analyse is too short.'));
  if (n > 3000) {
    return showError(
      inLang(`La zone contient ${n} images, c'est trop long à analyser. Réduis-la avec « Me désigner » et « Fin ici » (3 000 images au maximum, soit 12 s à 240 i/s).`, `The section contains ${n} frames, which is too long to analyse. Shorten it with “Select me” and “End here” (3,000 frames at most, i.e. 12 s at 240 fps).`)
    );
  }

  // Reprise : on repart de l'image corrigée, avec la position de la caméra à cet instant.
  const old = { frames: state.frames, rawFrames: state.rawFrames, thumbs: state.thumbs, result: state.result, stale: state.stale, lanes: { ...state.lanes }, lanesOnly: state.lanesOnly };
  const k0 = from && old.rawFrames?.length ? nearestFrame(old.rawFrames, from.mediaTime) : -1;
  const startFrame = k0 >= 0 ? old.rawFrames[k0] : null;
  const pack = inPack();
  // (Un réglage changé depuis l'analyse, un obstacle peint par exemple : toute la suite est relue.)
  const fix = pack && !!startFrame?.people && !old.stale;
  // Vignettes de l'athlète suivi, prises au fil de l'analyse (environ 40 sur la course).
  const thumbs = fix ? old.thumbs : startFrame ? old.thumbs.filter((th) => th.mediaTime < startFrame.mediaTime) : [];
  const thumbEvery = Math.max(0.4 * slow(), (t1 - t0) / 40);

  video.pause();
  setRunning(true);
  keepAwake(true);
  // Pendant l'analyse, la vue suit l'athlète de près : on voit si le squelette est bien sur lui.
  const autoFollow = !view.follow && view.z < 1.5;
  if (autoFollow) setFollow(true);
  state.abort = new AbortController();
  state.frames = null;
  state.result = null;
  state.lanesOnly = false;
  // Couloirs : les images de l'analyse sont montrées au passage à la recherche des lignes blanches. (Reprise après une
  // correction : elles ont déjà été lues.)
  Object.assign(state.lanes, { sol: null, cams: null });
  const feed = calMode() === 'couloirs' && !startFrame ? new LaneFeed(video, f * slow()) : null;
  const read = feed || state.lanes.feed;
  const feet = new Map(); // pieds des images dont le squelette est refait après coup ; gardés si l'analyse va au bout
  const bar = $('progressBar');
  const label = $('progressLabel');
  bar.style.width = '0%';
  $('progress').querySelector('.progress-hint').hidden = fix; // (trop court pour qu'un toucher serve à quelque chose)
  label.textContent = inLang('Chargement du modèle de squelette (la première fois : 10 à 30 s)…', 'Loading the skeleton model (the first time: 10 to 30 s)…');
  try {
    const landmarker = await loadPose($('model').value);
    const finder = await loadPose($('model').value, 'IMAGE');
    if (pack) label.textContent = inLang('Chargement du suivi en peloton (18 Mo la première fois)…', 'Loading the pack tracking (18 MB the first time)…');
    const packing = pack ? await loadPack() : null;
    const started = performance.now();
    const past = startFrame ? old.rawFrames.slice(0, k0) : [];
    state.tracking = !fix;
    const track = fix ? packing.correctPack : pack ? packing.extractPack : extractPoses;
    const fresh = await track(video, {
      landmarker,
      finder,
      models: packing?.models,
      frames: old.rawFrames,
      past,
      fps: f,
      slow: slow(),
      t0: startFrame ? startFrame.i / f : t0,
      t1,
      target: startFrame ? from : state.target,
      anchors: state.anchors,
      obstacles: state.obstacles,
      startCam: startFrame?.cam,
      signal: state.abort.signal,
      debug: new URLSearchParams(location.search).has('debug') ? (window.__svDebug = []) : undefined,
      onFrame: (frame, done, total, box) => {
        const lastThumb = thumbs[thumbs.length - 1];
        if (frame.pts && (!lastThumb || frame.mediaTime - lastThumb.mediaTime >= thumbEvery)) {
          thumbs.push({ mediaTime: frame.mediaTime, canvas: thumbnail(frame.pts), off: false, pts: frame.pts });
        }
        feed?.add(frame.i, frame.pts);
        state.livePts = frame.pts;
        state.liveBox = box;
        render();
        bar.style.width = `${((100 * done) / total).toFixed(1)}%`;
        const remaining = ((performance.now() - started) / done) * (total - done) / 1000;
        label.textContent =
          inLang(`Image ${done} / ${total}`, `Frame ${done} / ${total}`) +
          (done > 5 ? inLang(` · encore ${Math.ceil(remaining)} s`, ` · ${Math.ceil(remaining)} s left`) : '');
      },
      onTrace: (done, total, box) => {
        state.liveBox = box;
        render();
        bar.style.width = `${((70 * done) / total).toFixed(1)}%`;
        label.textContent = inLang(`Nouveau suivi à partir de là : image ${done} / ${total}`, `New tracking from there: frame ${done} / ${total}`);
      },
      onReread: (done, total, frame) => {
        state.tracking = false; // le suivi est fini : toucher la vidéo ne corrige plus rien
        feet.set(frame.i, read?.again(frame.i, frame.pts));
        if (fix) bar.style.width = `${(70 + (30 * done) / total).toFixed(1)}%`;
        state.livePts = frame.pts;
        state.liveBox = null;
        render();
        label.textContent = inLang(`Relecture des passages corrigés : ${done} / ${total}`, `Re-reading the corrected sections: ${done} / ${total}`);
      },
    });
    state.tracking = false;
    // Relecture dans les deux sens : les trous où l'athlète était visible sont comblés de proche en proche
    // depuis l'image où il a été retrouvé, et les reprises contredites par cette remontée sont signalées.
    label.textContent = inLang('Relecture du suivi…', 'Reviewing the tracking…');
    // (En peloton, une correction peut aussi changer les images d'avant : elles sont rendues avec les autres.)
    const relinked = relinkTrack(dropWrongPerson(pack ? fresh : past.concat(fresh)), { fps: f });
    state.rawFrames = relinked.frames;
    // Une vignette dont le squelette a changé depuis montre peut-être quelqu'un d'autre : elle est refaite.
    const kept = thumbs.filter((th) => state.rawFrames[nearestFrame(state.rawFrames, th.mediaTime)]?.pts === th.pts);
    await thumbsForRecovered(state.rawFrames, kept, thumbEvery);
    state.thumbs = kept
      .map((th) => ({ ...th, doubt: !!state.rawFrames[nearestFrame(state.rawFrames, th.mediaTime)].doubt }));
    state.frames = withoutRejected(state.rawFrames, state.thumbs);
    state.livePts = null;
    state.liveBox = null;
    for (const [i, patches] of feet) if (patches) read.toes.set(i, patches);
    if (calMode() === 'couloirs') {
      if (feed) state.lanes.feed = feed;
      await findLanes({ signal: state.abort.signal, report: (_, text) => (label.textContent = text) });
    }
    label.textContent = inLang('Calcul des appuis…', 'Working out the contacts…');
    const result = computeResult(state.frames);
    renderSlowHint(checkSlow(result));
    state.result = result;
    state.stale = false;
    if (!from) state.session = { id: Date.now().toString(36), date: new Date().toISOString() };
    if (result.ok) showResults(result, { open: !from });
    else showError(result.error);
    if (from) flash(inLang('Suivi corrigé : résultats mis à jour', 'Tracking fixed: results updated'));
    video.currentTime = Math.min(video.duration - 1e-3, from ? from.mediaTime : t0 + 0.5 / f);
  } catch (err) {
    if (err.name === 'AbortError') {
      label.textContent = inLang('Analyse annulée.', 'Analysis cancelled.');
    } else {
      console.error(err);
      const advice = err.advice || inLang('Vérifie ta connexion (le modèle se télécharge au premier lancement)', 'Check your connection (the model is downloaded the first time)');
      showError(
        inLang(`Problème pendant l'analyse : ${err.message || err}. ${advice}`, `Problem during the analysis: ${err.message || err}. ${advice}`) +
          (pack ? inLang(", ou choisis le suivi « Simple » à l'étape 4.", ', or choose “Simple” tracking in step 4.') : '.')
      );
    }
    // Correction abandonnée : l'analyse précédente reste valable.
    if (from) Object.assign(state, old);
    else {
      state.frames = null;
      state.rawFrames = null;
      state.thumbs = [];
    }
  } finally {
    state.tracking = false;
    state.livePts = null;
    state.liveBox = null;
    keepAwake(false);
    if (autoFollow && view.follow) {
      setFollow(false);
      resetView();
    }
    setRunning(false);
    renderLanes();
    render();
  }
}

$('btnRun').addEventListener('click', doNextStep);
$('btnRunNow').addEventListener('click', () => run());
$('btnUnpoint').addEventListener('click', () => setMode(null));
$('btnCancel').addEventListener('click', () => state.abort?.abort());

// ---------- Résultats ----------

/** Note de confiance : 5 points, dont `score` pleins. */
function confDots(item) {
  const el = document.createElement('span');
  el.className = 'conf';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', inLang(`Confiance ${item.score} sur 5`, `Confidence ${item.score} out of 5`));
  el.title = inLang(`Confiance ${item.score}/5`, `Confidence ${item.score}/5`) + (item.why.length ? inLang(` : ${item.why.join(' ; ')}`, `: ${item.why.join('; ')}`) : '');
  for (let i = 1; i <= 5; i++) {
    const d = document.createElement('i');
    if (i <= item.score) d.className = 'on';
    el.append(d);
  }
  return el;
}

function measure(label, value, unit, sub, headline = false, conf = null) {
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
  if (conf?.score != null && value !== '—') left.append(confDots(conf));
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

let shownKpis = null; // valeurs affichées, pour repérer ce qu'une correction change

function showResults(r, { open = true } = {}) {
  const s = r.summary;
  const approx = s.mode === 'taille' ? '≈ ' : '';
  $('resultsEmpty').hidden = true;
  $('results').hidden = false;
  const source =
    s.mode === 'repères'
      ? inLang('calibration au sol', 'calibrated on the ground')
      : s.mode === 'couloirs'
        ? inLang('distances mesurées sur les couloirs', 'distances measured on the lanes')
      : s.mode === 'piste'
        ? inLang(`suivi le long de la piste (${s.track.race} m, couloir ${s.track.lane})`, `tracked along the track (${s.track.race} m, lane ${s.track.lane})`)
        : s.mode === 'passages'
          ? inLang('calé sur tes temps de passage', 'scaled from your split times')
          : inLang("échelle d'après ta taille", 'scaled from your height');
  // (Le nom de la course est déjà en tête du dossard.)
  $('resultsMeta').textContent = inLang(`${s.countedSteps} pas mesurés · ${source} · ${fmt(s.fps, 0)}\u00a0images/s`, `${s.countedSteps} steps measured · ${source} · ${fmt(s.fps, 0)}\u00a0frames/s`);

  // En tête : le temps de course quand les passages le donnent, sinon la vitesse moyenne.
  const splits = s.splits;
  const total = splits ? splits.reduce((a, sp) => a + sp.time, 0) : NaN;
  const rows = [];
  // Voyants par ligne : seulement pour une mesure moins sûre que l'ensemble (le détail est dans « Confiance des mesures »).
  const overall = r.confidence?.global ?? 5;
  const cf = Object.fromEntries(Object.entries(r.confidence?.items || {}).map(([k, v]) => [k, v.score != null && v.score < overall ? v : null]));
  // Distances non mesurables sur cette vidéo : on met en tête ce qui est solide (la cadence).
  const noDist = !splits && !Number.isFinite(s.speed);
  const freq = (headline) =>
    measure(inLang('Fréquence', 'Step frequency'), fmt(s.frequency, 2), 'Hz', Number.isFinite(s.stepTime) ? inLang(`${fmt(s.stepTime * 1000, 0)} ms par pas`, `${fmt(s.stepTime * 1000, 0)} ms per step`) : '', headline, cf.cadence);
  if (splits) {
    rows.push(measure(inLang('Temps', 'Time'), fmt(total, 2), 's', inLang(`sur ${fmt(s.distance, 0)} m`, `over ${fmt(s.distance, 0)} m`), true));
    rows.push(measure(inLang('Vitesse moyenne', 'Average speed'), fmt(s.speed, 2), 'm/s', inLang('entre les temps de passage', 'between the split marks'), false, cf.distance));
  } else if (noDist) {
    rows.push(freq(true));
  } else {
    rows.push(measure(inLang('Vitesse moyenne', 'Average speed'), approx + fmt(s.speed, 2), 'm/s', inLang(`sur ${fmt(s.lanes ? s.measuredDistance : s.distance, 1)} m mesurés`, `over ${fmt(s.lanes ? s.measuredDistance : s.distance, 1)} m measured`), true, cf.distance));
  }
  if (Number.isFinite(s.vmax)) {
    rows.push(
      measure(
        inLang('Vitesse max', 'Top speed'),
        approx + fmt(s.vmax, 2),
        'm/s',
        s.vmaxAt ? inLang(`tenue sur 1 s, vers ${fmt(s.vmaxAt.d, 0)} m`, `held for 1 s, around ${fmt(s.vmaxAt.d, 0)} m`) : splits ? inLang('tronçon le plus rapide', 'fastest section') : '',
        false,
        cf.vmax
      )
    );
  }
  if (!noDist) {
    rows.push(
      measure(inLang('Longueur de pas', 'Step length'), approx + fmt(s.stepLength, 2), 'm', s.estimated ? inLang('vitesse × durée d’un pas', 'speed × step time') : '', false, cf.distance),
      freq(false)
    );
  }
  rows.push(
    measure(inLang('Temps de contact', 'Contact time'), fmt(s.contactTime * 1000, 0), 'ms', '', false, cf.timing),
    measure(inLang('Temps de vol', 'Flight time'), fmt(s.flightTime * 1000, 0), 'ms', '', false, cf.timing)
  );
  if (s.hiddenSteps > 0 || noDist) {
    rows.push(
      measure(
        inLang('Nombre de pas', 'Number of steps'),
        `≈ ${s.totalSteps}`,
        '',
        s.hiddenSteps > 0 ? inLang(`dont ${s.hiddenSteps} estimés sur ${fmt(s.hiddenTime, 1)} s où tu n'es pas visible`, `${s.hiddenSteps} of them estimated over ${fmt(s.hiddenTime, 1)} s when you are not visible`) : inLang('sur la zone analysée', 'over the analysed section')
      )
    );
  }
  if (noDist) rows.push(measure(inLang('Vitesse et longueur de pas', 'Speed and step length'), '—', '', inLang('ajoute des temps de passage à l’étape 3', 'add split times in step 3')));
  // Le dossard porte le chiffre principal et trois lignes ; le reste passe dessous, sur fond clair.
  const board = rows.slice(0, 4);
  const more = rows.slice(4);
  // Après une correction (vignette retirée, passage ajouté) : les chiffres qui ont changé restent allumés.
  const seen = {};
  for (const el of rows) {
    const key = el.querySelector('.measure-label').textContent;
    const val = el.querySelector('.measure-value').textContent;
    if (!open && shownKpis && key in shownKpis && shownKpis[key] !== val) el.classList.add('changed');
    seen[key] = val;
  }
  shownKpis = seen;
  $('kpis').replaceChildren(...board);
  $('kpisMore').replaceChildren(...more);
  $('kpisMore').hidden = !more.length;
  $('resultsTitle').textContent = (state.fileName || '').replace(/\.[^.]+$/, '') || inLang('Ta course', 'Your race');
  $('boardLamps').replaceChildren(...(r.confidence?.global ? [inLang('Confiance', 'Confidence'), confDots({ score: r.confidence.global, why: [inLang('moyenne des mesures', 'average of the measurements')] })] : []));
  renderRail(r);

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
  updateExportButtons();

  renderSplits(r);
  // Graphiques : en mode « temps de passage », la longueur de chaque pas n'est pas mesurée une à une.
  const speedCard = $('chartSpeed').closest('.chart-card');
  speedCard.querySelector('h3').textContent = (s.estimated && !s.track) || noDist ? inLang('Fréquence des pas', 'Step frequency') : inLang('Vitesse', 'Speed');
  speedCard.querySelector('figcaption p').textContent = noDist
    ? inLang('Nombre de pas par seconde, mesuré pas à pas. Pour la vitesse, ajoute des temps de passage à l’étape 3.', 'Steps per second, measured step by step. For speed, add split times in step 3.')
    : s.track
    ? inLang('Courbe\u00a0: ta vitesse le long de la piste, d’après sa géométrie et tes temps de passage. Points\u00a0: la même vitesse à chaque pas.', 'Curve: your speed along the track, based on its geometry and your split times. Dots: the same speed at each step.')
    : s.estimated
    ? inLang("Nombre de pas par seconde, mesuré pas à pas. La vitesse, elle, est connue par tronçon (tableau des temps de passage) : ajoute des passages intermédiaires pour suivre son évolution.", 'Steps per second, measured step by step. Speed itself is known per section (see the split times table): add intermediate splits to see how it changes.')
    : s.lanes || splits
    ? inLang('Points\u00a0: vitesse du bassin pendant chaque pas, la plus fiable. Courbe\u00a0: la même image par image, qui ondule à chaque appui.', 'Dots: pelvis speed during each step, the most reliable. Curve: the same frame by frame, rising and falling with each contact.')
    : inLang('Points\u00a0: vitesse mesurée sur chaque pas (longueur ÷ durée), la plus fiable. Courbe\u00a0: position des hanches, plus détaillée mais plus bruitée.', 'Dots: speed measured on each step (length ÷ time), the most reliable. Curve: hip position, more detailed but noisier.');
  const lengthCard = $('chartLength').closest('.chart-card');
  lengthCard.hidden = !!s.estimated || !Number.isFinite(s.stepLength);
  lengthCard.querySelector('figcaption p').textContent = splits
    ? inLang("Distance entre deux appuis, lissée avec les pas voisins. Ne compare pas gauche et droite ici\u00a0: filmé de biais, un pied paraît plus loin que l'autre.", "Distance between two contacts, smoothed with the neighbouring steps. Don't compare left and right here: filmed at an angle, one foot looks further away than the other.")
    : inLang('Distance entre deux appuis. Compare gauche et droite pour repérer une asymétrie.', 'Distance between two contacts. Compare left and right to spot an asymmetry.');
  renderCharts(r, { speed: $('chartSpeed'), length: $('chartLength'), contact: $('chartContact') });
  if (!$('chartsFold').dataset.init) {
    $('chartsFold').dataset.init = '1';
    $('chartsFold').open = matchMedia('(min-width: 960px)').matches; // sur ordinateur, la place ne manque pas
  }
  $('chartsSum').textContent = [(s.estimated && !s.track) || noDist ? inLang('fréquence', 'step frequency') : inLang('vitesse', 'speed'), lengthCard.hidden ? '' : inLang('longueur de pas', 'step length'), inLang('temps de contact', 'contact time')].filter(Boolean).join(', ');
  renderTable(r);
  renderTechnique(r);
  renderConfidence(r);
  renderReview();
  remember(r);
  updateSteps();
  if (open) showView('results');
}

// ---------- Frise des appuis ----------

/** La course sur une règle de temps : un trait par appui (bleu à gauche, orange à droite), trous hachurés. */
function renderRail(r) {
  const cs = r.contacts;
  const rail = $('rail');
  rail.hidden = cs.length < 2;
  if (rail.hidden) return;
  const t0 = cs[0].td;
  const t1 = cs[cs.length - 1].to;
  const pos = (t) => `${(100 * (t - t0)) / (t1 - t0)}%`;
  const track = $('railTrack');
  const marks = [];
  for (const h of r.hidden || []) {
    if (h.n < 3) continue;
    const gap = document.createElement('span');
    gap.className = 'rail-gap';
    gap.style.left = pos(h.t0);
    gap.style.width = `${(100 * (h.t1 - h.t0)) / (t1 - t0)}%`;
    marks.push(gap);
  }
  for (const c of cs) {
    const tick = document.createElement('i');
    tick.className = c.foot === 'G' ? 'G' : c.foot === 'D' ? 'D' : '';
    tick.style.left = pos((c.td + c.to) / 2);
    marks.push(tick);
  }
  // Traits aussi larges que possible sans se toucher (8 px au plus, 2 px au moins).
  track.style.setProperty('--tick', `${Math.max(2, Math.min(8, Math.floor((track.clientWidth || 340) / (cs.length * 1.7))))}px`);
  track.replaceChildren(...marks);
  const hiddenSteps = r.summary.hiddenSteps || 0;
  track.setAttribute('aria-label', inLang(`Frise de la course : ${cs.length} appuis en ${fmt(t1 - t0, 1)} secondes`, `Race timeline: ${cs.length} contacts in ${fmt(t1 - t0, 1)} seconds`) + (hiddenSteps ? inLang(`, avec des moments où tu n'es pas visible`, ', with moments when you are not visible') : ''));
  $('railInfo').textContent = inLang(`${cs.length} appuis vus`, `${cs.length} contacts seen`);
  $('railEnd').textContent = `${fmt(t1 - t0, 1)} s`;
  track.classList.toggle('clickable', !!video.videoWidth);
}

// Toucher la frise : revoir l'appui le plus proche sur la vidéo.
$('railTrack').addEventListener('click', (e) => {
  const cs = state.result?.contacts;
  if (!cs?.length || !video.videoWidth) return;
  const box = e.currentTarget.getBoundingClientRect();
  const t = cs[0].td + ((e.clientX - box.left) / box.width) * (cs[cs.length - 1].to - cs[0].td);
  const c = cs.reduce((a, b) => (Math.abs((b.td + b.to) / 2 - t) < Math.abs((a.td + a.to) / 2 - t) ? b : a));
  reviewAt((c.tech ? c.tech.t : (c.td + c.to) / 2) * slow());
});

// ---------- Historique des séances (sur l'appareil) ----------

/** Enregistre l'analyse affichée (pas l'exemple simulé) et rafraîchit la liste. */
function remember(r) {
  if (state.session && r?.ok) saveSession(summarize(r, { ...state.session, name: state.fileName }));
  renderHistory();
}

const HISTORY_VALUES = [
  ['time', 's', 2, inLang('Temps', 'Time')],
  ['speed', 'm/s', 2, inLang('Vitesse', 'Speed')],
  ['stepLength', 'm', 2, inLang('Pas', 'Step')],
  ['frequency', 'Hz', 2, inLang('Fréquence', 'Frequency')],
  ['contactTime', 'ms', 0, 'Contact', 1000],
  ['steps', inLang('pas', 'steps'), 0, inLang('Nombre de pas', 'Number of steps')],
];

function renderHistory() {
  const list = listSessions();
  $('historyCard').hidden = !list.length;
  const current = list.find((e) => e.id === state.session?.id && state.result?.ok);
  $('historySum').textContent = inLang(`${list.length} séance${list.length > 1 ? 's' : ''}`, `${list.length} session${list.length > 1 ? 's' : ''}`);
  $('historyList').replaceChildren(
    ...list.map((e) => {
      const li = document.createElement('li');
      if (e === current) li.className = 'current';
      const head = document.createElement('div');
      head.className = 'history-head';
      const name = document.createElement('span');
      name.className = 'history-name';
      name.textContent = e.name || inLang('Course', 'Race');
      const date = document.createElement('span');
      date.className = 'history-date';
      const d = new Date(e.date);
      date.textContent =
        (e === current ? inLang('Analyse affichée · ', 'Analysis on screen · ') : '') +
        d.toLocaleDateString(DATES, { day: 'numeric', month: 'short' }) +
        inLang(' à ', ' at ') +
        d.toLocaleTimeString(DATES, { hour: '2-digit', minute: '2-digit' });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'link-btn';
      del.textContent = inLang('Supprimer', 'Delete');
      del.setAttribute('aria-label', inLang(`Supprimer la séance ${e.name || ''} du ${date.textContent}`, `Delete the session ${e.name || ''} from ${date.textContent}`));
      del.addEventListener('click', () => {
        deleteSession(e.id);
        if (state.session?.id === e.id) state.session = null;
        renderHistory();
      });
      const title = document.createElement('div');
      title.append(name, date);
      head.append(title, del);
      const vals = document.createElement('dl');
      vals.className = 'history-values';
      for (const [key, unit, digits, label, mult = 1] of HISTORY_VALUES) {
        if (e[key] == null) continue;
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = `${fmt(e[key] * mult, digits)} ${unit}`;
        // Écart par rapport à l'analyse affichée.
        if (current && e !== current && current[key] != null) {
          const gap = (e[key] - current[key]) * mult;
          if (Math.abs(gap) >= 0.5 * 10 ** -digits) {
            const diff = document.createElement('span');
            diff.className = 'history-diff';
            diff.textContent = `${gap > 0 ? '+' : '−'}${fmt(Math.abs(gap), digits)}`;
            dd.append(' ', diff);
          }
        }
        const pair = document.createElement('div');
        pair.append(dt, dd);
        vals.append(pair);
      }
      if (e.confidence) {
        const pair = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = inLang('Confiance', 'Confidence');
        const dd = document.createElement('dd');
        dd.append(confDots({ score: e.confidence, why: [] }));
        pair.append(dt, dd);
        vals.append(pair);
      }
      li.append(head, vals);
      return li;
    })
  );
}

// ---------- Confiance des mesures ----------

function renderConfidence(r) {
  const c = r.confidence;
  const items = c ? Object.values(c.items).filter((x) => x.score != null) : [];
  const unmeasured = () => {
    const el = document.createElement('span');
    el.className = 'conf-none';
    el.textContent = inLang('Non mesuré', 'Not measured');
    return el;
  };
  $('confCard').hidden = !items.length;
  if (!items.length) return;
  $('confSum').textContent = inLang(`${c.global} sur 5 en moyenne`, `${c.global} out of 5 on average`);
  const head = $('confGlobal');
  head.replaceChildren(confDots({ score: c.global, why: [] }), document.createTextNode(inLang(` ${c.global} sur 5 en moyenne`, ` ${c.global} out of 5 on average`)));
  $('confList').replaceChildren(
    ...items.map((x) => {
      const li = document.createElement('li');
      const top = document.createElement('div');
      top.className = 'conf-row';
      const name = document.createElement('span');
      name.className = 'conf-name';
      name.textContent = x.label;
      top.append(name, x.score ? confDots(x) : unmeasured());
      li.append(top);
      if (x.why.length) {
        const why = document.createElement('p');
        why.className = 'conf-why';
        const t = x.why.join(inLang(' ; ', '; '));
        why.textContent = t[0].toUpperCase() + t.slice(1) + '.';
        li.append(why);
      }
      return li;
    })
  );
}

// ---------- Vérification du suivi par vignettes ----------

function renderReview() {
  const thumbs = state.thumbs;
  const card = $('reviewCard');
  card.hidden = !thumbs.length || !video.videoWidth;
  if (card.hidden) return;
  const off = thumbs.filter((th) => th.off).length;
  const doubt = thumbs.filter((th) => th.doubt && !th.off).length;
  $('reviewSum').textContent = [inLang(`${thumbs.length} vignettes`, `${thumbs.length} thumbnails`), doubt ? inLang(`${doubt} à vérifier`, `${doubt} to check`) : '', off ? inLang(`${off} retirée${off > 1 ? 's' : ''}`, `${off} removed`) : ''].filter(Boolean).join(' · ');
  if (doubt) card.open = true;
  $('reviewNote').hidden = !off && !doubt;
  $('reviewNote').textContent = [
    doubt
      ? inLang(`${doubt === 1 ? '1 vignette marquée' : `${doubt} vignettes marquées`} « à vérifier » : d'après la relecture du suivi, ce coureur était ailleurs que toi juste avant. Regarde-${doubt === 1 ? 'la' : 'les'} en premier.`, `${doubt === 1 ? '1 thumbnail is' : `${doubt} thumbnails are`} marked “to check”: a second look at the tracking suggests this runner was somewhere other than you just before. Look at ${doubt === 1 ? 'it' : 'them'} first.`)
      : '',
    off === 1
      ? inLang("1 vignette retirée : tu y es compté comme non visible, les pas sont estimés d'après ceux d'avant et d'après.", '1 thumbnail removed: you count as not visible there, and the steps are estimated from those before and after.')
      : off
        ? inLang(`${off} vignettes retirées : tu y es compté comme non visible, les pas sont estimés d'après ceux d'avant et d'après.`, `${off} thumbnails removed: you count as not visible there, and the steps are estimated from those before and after.`)
        : '',
  ]
    .filter(Boolean)
    .join(' ');
  // Quelqu'un d'autre a été suivi : c'est le moment de proposer l'autre suivi.
  if ($('btnPackAgain')) $('btnPackAgain').hidden = !(off || doubt) || !packOk || !!state.frames?.some((f) => f.people);
  $('thumbStrip').replaceChildren(
    ...thumbs.map((th) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = th.doubt ? 'thumb doubt' : 'thumb';
      b.setAttribute('aria-pressed', String(th.off));
      const time = fmt((th.mediaTime - state.start) / slow(), 1);
      b.setAttribute('aria-label', th.off ? inLang(`À ${time} s : pas moi (retiré). Toucher pour rétablir`, `At ${time} s: not me (removed). Tap to restore`) : inLang(`À ${time} s : toucher si ce n'est pas toi`, `At ${time} s: tap if this isn't you`));
      const cap = document.createElement('span');
      cap.className = 'thumb-time';
      cap.textContent = th.off ? inLang('Pas moi', 'Not me') : th.doubt ? inLang(`${time} s · à vérifier`, `${time} s · to check`) : `${time} s`;
      b.append(th.canvas, cap);
      b.addEventListener('click', () => toggleThumb(th));
      return b;
    })
  );
}

// On se désigne à nouveau : le premier détecteur réunit parfois deux coureurs côte à côte dans un seul cadre.
$('btnPackAgain')?.addEventListener('click', () => {
  chooseSuivi('peloton');
  showView('video');
  video.currentTime = Math.min(video.duration - 1e-3, state.start);
  setMode('pick');
});

function toggleThumb(th) {
  if (state.running || !state.rawFrames) return;
  th.off = !th.off;
  const frames = withoutRejected(state.rawFrames, state.thumbs);
  const result = computeResult(frames);
  if (!result.ok) {
    th.off = !th.off;
    $('reviewNote').hidden = false;
    $('reviewNote').textContent = inLang("Impossible de retirer cette vignette : il ne resterait pas assez d'images pour mesurer la course.", "This thumbnail can't be removed: there wouldn't be enough frames left to measure the race.");
    return;
  }
  state.frames = frames;
  state.result = result;
  state.stale = false;
  showResults(result, { open: false });
  render();
}

// ---------- Technique à la pose du pied ----------

const pct = (v) => inLang(`${fmt(v * 100, 0)} %`, `${fmt(v * 100, 0)}%`);
const signed = (v, plus, minus) => (Number.isFinite(v) ? `${fmt(Math.abs(v), 0)}° ${v >= 0 ? plus : minus}` : '—');
const sdeg = (v) => (Number.isFinite(v) ? `${v < -0.5 ? '−' : v > 0.5 ? '+' : ''}${fmt(Math.abs(v), 0)}°` : '—');

/** Les quatre mesures : valeur affichée, explication, repère en vitesse max et en accélération. */
const TECH = [
  {
    key: 'footShare',
    name: inLang('Pied devant le bassin', 'Foot ahead of the pelvis'),
    value: (v) => (Number.isFinite(v.footShare.all) ? pct(v.footShare.all) : '—'),
    side: (v, f) => (Number.isFinite(v.footShare[f]) ? pct(v.footShare[f]) : '—'),
    help: (v) =>
      inLang("de l'appui se fait avant que le bassin passe au-dessus du pied", 'of the contact happens before the pelvis passes over the foot') +
      (Number.isFinite(v.footAhead.all) ? inLang(` (pied posé ≈ ${fmt(v.footAhead.all * 100, 0)} cm devant)`, ` (foot lands ≈ ${fmt(v.footAhead.all * 100, 0)} cm ahead)`) : '') +
      inLang('. Posé loin devant, le pied freine.', '. Landing far in front, the foot brakes you.'),
    ref: () => inLang(`Repère en vitesse max : ${fmt(REPERES.footShare.ok[1] * 100, 0)} % au plus.`, `Reference at top speed: ${fmt(REPERES.footShare.ok[1] * 100, 0)}% at most.`),
    accel: inLang("En accélération, le pied se pose d'abord derrière le bassin (les 4 premiers appuis environ), puis de plus en plus devant.", 'When accelerating, the foot first lands behind the pelvis (roughly the first 4 contacts), then further and further ahead.'),
  },
  {
    key: 'shin',
    name: inLang('Tibia à la pose', 'Shin at touchdown'),
    value: (v) => signed(v.shin.all, inLang("vers l'avant", 'forward'), inLang("vers l'arrière", 'backward')),
    side: (v, f) => sdeg(v.shin[f]),
    help: () => inLang("Vers l'avant : genou devant la cheville, le pied pousse. Vers l'arrière : cheville devant le genou, l'appui freine.", 'Forward: knee ahead of the ankle, the foot pushes. Backward: ankle ahead of the knee, the contact brakes.'),
    ref: () =>
      inLang(`Repère en vitesse max : cheville légèrement devant le genou (${sdeg(REPERES.shin.ok[0])} à ${sdeg(REPERES.shin.ok[1])}) ; même les finalistes mondiaux posent ainsi.`, `Reference at top speed: ankle slightly ahead of the knee (${sdeg(REPERES.shin.ok[0])} to ${sdeg(REPERES.shin.ok[1])}); even world finalists land this way.`),
    accel: inLang("En accélération, le tibia est très penché vers l'avant (environ 55° au premier appui), puis se redresse pas après pas.", 'When accelerating, the shin leans strongly forward (about 55° at the first contact), then becomes more upright step by step.'),
  },
  {
    key: 'trunk',
    name: inLang('Tronc', 'Trunk'),
    value: (v) => signed(v.trunk.all, inLang("vers l'avant", 'forward'), inLang('en arrière', 'backward')),
    side: (v, f) => sdeg(v.trunk[f]),
    help: () => inLang('Inclinaison des épaules par rapport aux hanches. En arrière, on court « assis ».', 'Lean of the shoulders relative to the hips. Leaning back means running “sitting down”.'),
    ref: () => inLang(`Repère en vitesse max : ${fmt(REPERES.trunk.ok[0], 0)} à ${fmt(REPERES.trunk.ok[1], 0)}° vers l'avant.`, `Reference at top speed: ${fmt(REPERES.trunk.ok[0], 0)} to ${fmt(REPERES.trunk.ok[1], 0)}° forward.`),
    accel: inLang("En accélération, le tronc est penché d'environ 45 à 50° au premier appui, puis se redresse jusqu'au 15e appui environ.", 'When accelerating, the trunk leans about 45 to 50° at the first contact, then rises until around the 15th contact.'),
  },
  {
    key: 'thigh',
    name: inLang('Cuisse libre à la pose', 'Swing thigh at touchdown'),
    value: (v) => signed(v.thigh.all, inLang('devant la hanche', 'ahead of the hip'), inLang('derrière la hanche', 'behind the hip')),
    side: (v, f) => sdeg(v.thigh[f]),
    help: () => inLang("Genou de l'autre jambe quand le pied se pose. Resté derrière, la jambe revient trop tard vers l'avant.", 'Knee of the other leg when the foot lands. If it is still behind, the leg is coming forward too late.'),
    ref: () =>
      inLang(`Repère en vitesse max : genou au moins sous la hanche (${sdeg(REPERES.thigh.ok[0])} ou plus) ; plus il est devant, plus la course est rapide en général.`, `Reference at top speed: knee at least under the hip (${sdeg(REPERES.thigh.ok[0])} or more); the further ahead it is, the faster the run in general.`),
    accel: inLang("Genou libre qui revient vite vers l'avant : c'est ce qui permet d'enchaîner les appuis.", 'A swing knee that comes forward quickly is what lets you link one contact to the next.'),
  },
];

const STATUS = {
  ok: [inLang('Dans la norme', 'Within range'), 'i-check'],
  limite: [inLang('À la limite', 'Borderline'), 'i-alert'],
  surveiller: [inLang('À travailler', 'Needs work'), 'i-alert'],
};

let techPhase = null;

function renderTechnique(r) {
  const tq = r.technique;
  $('techCard').hidden = !tq;
  if (!tq) return;
  const phases = tq.available ? tq.phases : [];
  if (!phases.some((p) => p.key === techPhase)) techPhase = (phases.find((p) => p.key === 'vmax') || phases[0])?.key ?? null;
  $('techMeta').textContent = tq.available
    ? inLang(`Mesurée sur ${tq.measured} appui${tq.measured > 1 ? 's' : ''}${tq.threeD ? ', angles lus dans le plan de ta course (squelette 3D)' : ' vus de côté'} · valeurs médianes, pied gauche et pied droit.`, `Measured on ${tq.measured} contact${tq.measured > 1 ? 's' : ''}${tq.threeD ? ', angles read in the plane of your run (3D skeleton)' : ' seen from the side'} · median values, left foot and right foot.`)
    : tq.reason;
  // Choix de la phase (seulement si la course a pu être découpée).
  const seg = $('techPhases');
  seg.hidden = phases.length < 2;
  seg.replaceChildren(
    ...phases.map((p) => {
      const label = document.createElement('label');
      label.innerHTML = `<input type="radio" name="techPhase" value="${p.key}"><span></span>`;
      label.querySelector('span').textContent = p.key === 'vmax' ? inLang('Vitesse max', 'Top speed') : p.label;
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
  const lead = phase?.values.footShare;
  $('techSum').textContent = phase
    ? inLang(`Pied devant le bassin ${TECH[0].value(phase.values)}${lead?.status ? ` · ${STATUS[lead.status][0].toLowerCase()}` : ''}`, `Foot ahead of the pelvis ${TECH[0].value(phase.values)}${lead?.status ? ` · ${STATUS[lead.status][0].toLowerCase()}` : ''}`)
    : inLang('non mesurée sur cette vidéo', 'not measured on this video');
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
          for (const [f, name] of [['G', inLang('Gauche', 'Left')], ['D', inLang('Droit', 'Right')]]) {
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
          ref.textContent = phase.key === 'vmax' ? m.ref() : phase.key === 'accel' ? m.accel : phase.key === 'fin' ? inLang('À comparer avec la vitesse max : la fatigue fait souvent poser le pied plus loin devant.', 'Compare with top speed: fatigue often makes the foot land further ahead.') : m.ref();
          li.append(val, help, ref);
          return li;
        })
      : [])
  );
  const notes = [];
  if (phase && !tq.phased) notes.push(inLang("La vitesse n'est pas connue appui par appui : les mesures portent sur toute la course (ajoute des temps de passage ou une calibration pour les séparer par phase).", "Speed isn't known contact by contact: the measurements cover the whole race (add split times or a calibration to separate them by phase)."));
  if (phase && !tq.anglesPrecise) {
    notes.push(
      inLang("Sous 100 images par seconde, l'instant de la pose n'est connu qu'à quelques millisecondes près : tibia et cuisse libre sont donnés à ±10°, sans verdict. Filme au ralenti (120 ou 240 i/s) pour les juger.", 'Below 100 frames per second, the moment of touchdown is only known to within a few milliseconds: shin and swing thigh are given within ±10°, without a verdict. Film in slow motion (120 or 240 fps) to judge them.')
    );
  }
  $('techNote').textContent = notes.join(' ');
  $('techNote').hidden = !notes.length;
  $('btnTechRefs').hidden = !phase;
  $('btnTechRefs').textContent = inLang('Repères et vidéos de référence', 'Reference values and videos');
  renderTechExtras(tq, phase);
  // Planche d'images : seulement avec une vraie vidéo.
  $('kinoBlock').hidden = !phase || !video.videoWidth || !state.frames;
  $('kino').hidden = true;
  $('btnKinoSave').hidden = true;
  $('btnKino').hidden = false;
}

/** Mesures complémentaires (genou, talon, bassin, bras) : valeurs et écart gauche / droite, sans verdict. */
const EXTRA_INFO = {
  kneeTd: ['°', 1, inLang("180° = jambe tendue. Posé genou fléchi, le pied amortit ; presque tendu, il freine.", '180° = straight leg. Landing on a bent knee, the foot absorbs; almost straight, it brakes.')],
  kneeGive: ['°', 1, inLang("De combien le genou plie sous la charge pendant l'appui. Moins il plie, plus l'appui est raide et bref.", 'How much the knee bends under load during the contact. The less it bends, the stiffer and shorter the contact.')],
  heelRecovery: ['%', 100, inLang("Hauteur maximale du talon de la jambe libre, en part de la hauteur de hanche. Un talon qui remonte haut ramène la jambe plus vite.", 'Highest point of the swing-leg heel, as a share of hip height. A heel that comes up high brings the leg through faster.')],
  pelvisDrop: ['cm', 100, inLang("Montée et descente du bassin sur un pas : ce qui part vers le haut ne te fait pas avancer.", "Rise and fall of the pelvis over one step: what goes up doesn't move you forward.")],
  elbow: ['°', 1, inLang('Angle moyen du coude sur la foulée.', 'Average elbow angle over the stride.')],
  armSwing: ['%', 100, inLang("Amplitude de la main d'avant en arrière, en part de la longueur du bras.", 'Front-to-back range of the hand, as a share of arm length.')],
};
function renderTechExtras(tq, phase) {
  const keys = phase ? Object.keys(EXTRA_INFO).filter((m) => (tq.extras || []).includes(m) && Number.isFinite(phase.values[m]?.all)) : [];
  $('techExtras').hidden = !keys.length;
  if (!keys.length) return;
  $('techExtrasHint').textContent =
    inLang("Sans verdict : il n'existe pas de norme sûre pour chacune. Suis-les d'une séance à l'autre et regarde l'écart entre tes deux jambes.", 'No verdict: there is no reliable standard for each of these. Follow them from one session to the next and look at the difference between your two legs.') +
    (tq.threeD ? '' : inLang(' (Mesurées dans le plan de l’image : fiables de profil seulement.)', ' (Measured in the plane of the picture: only reliable side-on.)'));
  $('techExtraList').replaceChildren(
    ...keys.map((m) => {
      const [unit, mult, help] = EXTRA_INFO[m];
      const v = phase.values[m];
      const show = (x) => (Number.isFinite(x) ? `${fmt(x * mult, unit === 'cm' ? 1 : 0)} ${unit}`.replace(LANG === 'fr' ? ' °' : / (?=[°%])/, LANG === 'fr' ? '°' : '') : '—');
      const li = document.createElement('li');
      const top = document.createElement('div');
      top.className = 'conf-row';
      const name = document.createElement('span');
      name.className = 'conf-name';
      name.textContent = MESURES[m].label + (tq.precise?.[m] === false ? inLang(' (indicatif)', ' (indicative)') : '');
      const val = document.createElement('strong');
      val.className = 'extra-value';
      val.textContent = show(v.all);
      top.append(name, val);
      const sides = document.createElement('p');
      sides.className = 'sides';
      const legWord = MESURES[m].leg === 'libre' ? inLang('jambe libre ', 'swing leg, ') : '';
      for (const [f, label] of [['G', inLang('Gauche', 'Left')], ['D', inLang('Droit', 'Right')]]) {
        if (!Number.isFinite(v[f])) continue;
        const sp = document.createElement('span');
        sp.className = `foot ${f}`;
        sp.textContent = `${legWord}${label.toLowerCase()} ${show(v[f])}`;
        sides.append(sp);
      }
      if (Number.isFinite(v.asym)) {
        const a = document.createElement('span');
        a.textContent = MESURES[m].asym === 'deg' ? inLang(`écart ${fmt(v.asym, 0)}°`, `difference ${fmt(v.asym, 0)}°`) : inLang(`écart ${fmt(v.asym * 100, 0)} %`, `difference ${fmt(v.asym * 100, 0)}%`);
        sides.append(a);
      }
      const p = document.createElement('p');
      p.className = 'conf-why';
      // (Seul repère assez sûr pour être affiché : l'oscillation du bassin.)
      const ref = m === 'pelvisDrop' ? REPERES_INDICATIFS[m] : null;
      p.textContent = help + (ref ? inLang(` Ordre de grandeur : ${fmt(ref[0] * mult, 0)} à ${fmt(ref[1] * mult, 0)} ${unit}.`, ` Typical range: ${fmt(ref[0] * mult, 0)} to ${fmt(ref[1] * mult, 0)} ${unit}.`).replace(' °', '°') : '');
      li.append(top, sides, p);
      return li;
    })
  );
}

/** Planche d'images clés d'une foulée (pose, milieu d'appui, décollage, vol, pose suivante). */
$('btnKino').addEventListener('click', async () => {
  const r = state.result;
  if (!r?.ok || !state.frames || state.running) return;
  const stab = stabilizeFrames(state.frames);
  const keys = keyFrames(stab, r.contacts, { fps: r.summary.fps });
  const box = $('kino');
  if (!keys.length) {
    box.hidden = false;
    box.textContent = inLang("Pas d'appui assez net pour composer la planche (il faut un pas entier bien vu).", 'No contact is clear enough to build the picture strip (it needs one whole step in clear view).');
    return;
  }
  video.pause();
  const back = video.currentTime;
  const figs = [];
  for (const q of keys) {
    const fr = state.frames[q.i];
    await seekTo(fr.mediaTime);
    const fig = document.createElement('figure');
    const cap = document.createElement('figcaption');
    cap.textContent = q.label;
    fig.append(thumbnail(fr.pts, { width: 240, height: 320, marker: false }), cap);
    figs.push(fig);
  }
  await seekTo(back);
  box.replaceChildren(...figs);
  box.hidden = false;
  $('btnKino').hidden = true;
  $('btnKinoSave').hidden = false;
});

$('btnKinoSave').addEventListener('click', () => {
  const figs = [...$('kino').querySelectorAll('figure')];
  if (!figs.length) return;
  const W = 240;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W * figs.length;
  c.height = H + 44;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  figs.forEach((fig, i) => {
    ctx.drawImage(fig.querySelector('canvas'), i * W, 0);
    ctx.fillStyle = '#0b0c0e';
    ctx.font = '700 18px Barlow, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(fig.querySelector('figcaption').textContent, i * W + W / 2, H + 28);
  });
  c.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.fileName.replace(/\.[^.]+$/, '') || 'sprint'}-${inLang('foulee', 'stride')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
});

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
  const first = splits[0];
  const last = splits[splits.length - 1];
  $('splitsSum').textContent =
    inLang(`${fmt(first.from, 0)} → ${fmt(last.to, 0)} m en ${fmt(splits.reduce((a, sp) => a + sp.time, 0), 2)} s`, `${fmt(first.from, 0)} → ${fmt(last.to, 0)} m in ${fmt(splits.reduce((a, sp) => a + sp.time, 0), 2)} s`) +
    (splits.length > 1 ? inLang(` · ${splits.length} tronçons`, ` · ${splits.length} sections`) : '');
}

function renderTable(r) {
  $('tableSummary').textContent = inLang(`${r.contacts.length} appuis, à revoir un par un sur la vidéo`, `${r.contacts.length} contacts, to review one by one on the video`);
  const tbody = $('table').querySelector('tbody');
  const FOOT = { G: inLang('Gauche', 'Left'), D: inLang('Droit', 'Right'), '?': '?' };
  const CHECK = { confirmé: inLang("nombre vérifié par l'alternance des pieds", 'count confirmed by the alternating feet'), corrigé: inLang("nombre ajusté d'après le pied vu à la reprise", 'count adjusted from the foot seen on return') };
  /** Ligne « passage caché » : les pas faits sans être vus, estimés. */
  const hiddenRow = (h) => {
    const tr = document.createElement('tr');
    tr.className = 'hidden-row';
    const td = document.createElement('td');
    td.colSpan = 14;
    const parts = [
      inLang(`Non visible ${fmt(h.t1 - h.t0, 2)} s`, `Not visible ${fmt(h.t1 - h.t0, 2)} s`),
      inLang(`≈ ${h.n} pas estimés`, `≈ ${h.n} steps estimated`),
      `${fmt(h.time * 1000, 0)} ms` + (Number.isFinite(h.length) ? inLang(` et ≈ ${fmt(h.length, 2)} m par pas`, ` and ≈ ${fmt(h.length, 2)} m per step`) : inLang(' par pas', ' per step')),
    ];
    if (CHECK[h.check]) parts.push(CHECK[h.check]);
    td.textContent = parts.join(' · ');
    tr.append(td);
    return tr;
  };
  tbody.replaceChildren(
    ...r.contacts.flatMap((c) => {
      const st = c.step;
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      if (st && !st.valid && !st.lengthOk) tr.classList.add('flagged');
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
          if (!c.tdKnown) notes.push(c === r.contacts[0] ? inLang('début hors vidéo', 'starts before the video') : inLang('pose mal vue', 'touchdown unclear'));
          else if (!c.toKnown) notes.push(c === r.contacts[r.contacts.length - 1] ? inLang('fin hors vidéo', 'ends after the video') : inLang('décollage mal vu', 'toe-off unclear'));
          if (notes.length) {
            const span = document.createElement('span');
            span.className = 'flag';
            span.textContent = notes.join(', ');
            td.append(span);
          }
        } else {
          td.textContent = txt;
        }
        if ([7, 9, 10, 11, 12].includes(i)) td.className = 'col-extra';
        tr.append(td);
      });
      const go = () => {
        if (!video.videoWidth) return;
        // Appui mesuré : image de la pose du pied (les angles affichés y correspondent au tableau).
        reviewAt(c.tech ? c.tech.t * slow() + 0.4 / (fps() || 30) : ((c.td + c.to) / 2) * slow());
      };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
      });
      return st?.hidden && st.hidden.n >= 3 ? [hiddenRow(st.hidden), tr] : [tr];
    })
  );
}

$('btnReplay').addEventListener('click', () => {
  const cs = state.result?.contacts || [];
  const c = cs.find((k) => k.tech) || cs[0]; // le premier appui mesuré : sa fiche a des chiffres à montrer
  if (!c || !video.videoWidth) return;
  reviewAt((c.tech ? c.tech.t : (c.td + c.to) / 2) * slow());
});

$('btnCsv').addEventListener('click', () => {
  if (!state.result?.ok) return;
  const blob = new Blob(['﻿' + toCSV(state.result)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.fileName.replace(/\.[^.]+$/, '') || 'sprint'}-${inLang('analyse', 'analysis')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---------- Vidéo annotée ----------
// La zone analysée, redessinée image par image avec le squelette, les appuis, les angles et la fiche du pas,
// enregistrée en MP4 (rien n'est envoyé). Sur téléphone, « Enregistrer » ouvre le partage : Photos, Messages…

const exporter = { setup: null, extracts: null, blob: null, url: null, abort: null, back: 0 };
const PAUSE = 0.6; // durée d'un arrêt sur image à la pose du pied (s, dans la vidéo exportée)
const exportReady = () => !!(state.result?.ok && state.frames?.length && video.videoWidth);
const exportChoice = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const isTouch = () => matchMedia('(pointer: coarse)').matches;

function updateExportButtons() {
  const show = exportReady() && !state.running;
  $('btnExport').hidden = !show;
  $('btnExportResults').hidden = !show;
}

/** Centre du corps (hanches en x, milieu de la tête aux pieds en y) et taille d'une pose. */
function bodyBox(pts) {
  const p = poseInfo(pts);
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 33; i++) {
    y0 = Math.min(y0, pts[i * 3 + 1]);
    y1 = Math.max(y1, pts[i * 3 + 1]);
  }
  return { x: p.x, y: (y0 + y1) / 2, size: p.size };
}

/** Ce qui est dessiné dans la vidéo exportée. */
const exportShow = () => ({
  skeleton: $('exportSkeleton').checked,
  contacts: $('exportContacts').checked,
  angles: $('exportAngles').checked,
  calib: (calMode() === 'plots' || (calMode() === 'couloirs' && !!state.lanes.cams)) && $('exportCalib').checked,
});

/**
 * Extraits proposés (numéros d'images de la vidéo source) : toute la zone analysée, la phase de vitesse maximale
 * (quand les phases sont connues) et deux appuis de part et d'autre de l'appui affiché.
 */
function exportExtracts() {
  const f = fps();
  const s = slow();
  const r = state.result;
  const frames = state.frames;
  const zone = [frames[0].i, frames[frames.length - 1].i];
  const at = (t) => clamp(Math.round(t * s * f - 0.5), zone[0], zone[1]); // temps réel → image
  const cs = r.contacts;
  // Appuis a à b (rangs dans r.contacts), avec un peu de course avant et après ; les pauses ne portent que sur eux.
  const span = (a, b, label) => ({ label, first: at(cs[a].td - 0.2), last: at(cs[b].to + 0.2), contacts: cs.slice(a, b + 1) });
  const out = { all: { label: inLang('Tout', 'All'), first: zone[0], last: zone[1], contacts: cs } };
  const top = cs.flatMap((c, k) => (c.tech?.phase === 'vmax' ? [k] : []));
  if (top.length >= 2) out.vmax = span(top[0], top[top.length - 1], inLang('Vitesse max', 'Top speed'));
  if (cs.length >= 6) {
    const now = video.currentTime / s;
    const cur = currentStep(r, now) ?? cs.reduce((a, b) => (Math.abs(b.td - now) < Math.abs(a.td - now) ? b : a));
    const a = clamp(cs.indexOf(cur) - 2, 0, cs.length - 5);
    out.here = span(a, a + 4, inLang(`Appuis ${cs[a].index} à ${cs[a + 4].index}`, `Contacts ${cs[a].index} to ${cs[a + 4].index}`));
  }
  for (const k of ['vmax', 'here']) if (out[k] && out[k].last - out[k].first < 2) delete out[k];
  return out;
}

/** Images, cadrage et dimensions du fichier pour les réglages choisis. */
function exportSetup() {
  const f = fps();
  const realFps = f * slow();
  const ex = exporter.extracts[exportChoice('exportExtract')] || exporter.extracts.all;
  const plan = planFrames({ first: ex.first, last: ex.last, realFps, slowdown: Number(exportChoice('exportSpeed')) || 1 });
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  let crops = null;
  if (exportChoice('exportFrame') === 'follow') {
    const poses = plan.indices.map((i) => {
      const fr = frameAt((i + 0.5) / f);
      return fr?.pts ? bodyBox(fr.pts) : null;
    });
    // Centre lissé sur un quart de seconde de course de part et d'autre : la foulée ne secoue pas l'image.
    crops = followCrop(poses, { vw, vh, r: Math.max(1, Math.round((0.25 * realFps) / plan.step)) });
  }
  crops ??= plan.indices.map(() => ({ x: 0, y: 0, w: vw, h: vh }));
  const widths = crops.map((c) => c.w).sort((a, b) => a - b);
  const show = exportShow();
  const lay = layout({ vw, vh, cropW: widths[widths.length >> 1], fields: stepFields(state.result).length, band: show.angles });
  // Poses du pied vues à l'image (pas celles estimées pendant un passage caché), en images de la vidéo source.
  const poses = ex.contacts.filter((c) => Number.isFinite(c.px)).map((c) => (c.tech?.t ?? c.td) * slow() * f - 0.5);
  const holds = holdFrames(plan.indices, poses, $('exportFreeze').checked ? Math.round(PAUSE * plan.fps) : 0);
  const extra = holds.reduce((a, b) => a + b, 0);
  return {
    plan,
    crops,
    lay,
    show,
    holds,
    pauses: holds.filter(Boolean).length,
    firstPose: holdFrames(plan.indices, poses, 1).indexOf(1),
    duration: (plan.indices.length + extra) / plan.fps,
  };
}

/** Fiche du pas pour l'image à `mediaTime` : comme sous la vidéo, avec le temps écoulé depuis le départ. */
function bandInfo(mediaTime) {
  const r = state.result;
  const now = mediaTime / slow();
  const c = currentStep(r, now);
  const foot = c && { G: inLang('gauche', 'left'), D: inLang('droit', 'right') }[c.foot];
  const values = c ? stepValues(r, c) : {};
  // Chrono : depuis le passage au départ (0 m) s'il est donné, sinon depuis le début de la zone analysée.
  const start = state.passages.find((p) => p.d === 0)?.mediaTime ?? state.frames[0].mediaTime;
  return {
    step: c ? inLang(`Appui ${c.index}`, `Contact ${c.index}`) : null,
    sub: foot ? inLang(`pied ${foot}`, `${foot} foot`) : '',
    foot: c?.foot ?? null,
    cells: stepFields(r).map(([key, label]) => [label, ...(values[key] || ['—', ''])]),
    clock: [fmt((mediaTime - start) / slow(), 2), 's'],
  };
}

function drawExportFrame(c, setup, j, mediaTime, frozen = false) {
  const { show, lay } = setup;
  composeFrame(c, {
    video,
    frozen,
    crop: setup.crops[j],
    lay,
    overlays: (cc, k) => {
      if (show.calib) drawCalib(cc, k, mediaTime);
      drawAnalysis(cc, k, mediaTime, show);
    },
    info: lay.band ? bandInfo(mediaTime) : null,
  });
}

/** Aperçu : l'image affichée (ou, hors de l'extrait, sa première pose du pied), telle qu'elle sera dans le fichier. */
async function exportPreview() {
  const setup = (exporter.setup = exportSetup());
  const { plan, lay } = setup;
  const canvas = $('exportCanvas');
  canvas.width = lay.width;
  canvas.height = lay.height;
  const f = fps();
  const at = Math.floor(video.currentTime * f + 1e-6);
  let j = plan.indices.findIndex((i) => i >= at);
  if (at < plan.indices[0] || j < 0) j = Math.max(0, setup.firstPose);
  const mediaTime = (plan.indices[j] + 0.5) / f;
  if (Math.abs(video.currentTime - mediaTime) > 0.5 / f) {
    await new Promise((resolve) => {
      video.addEventListener('seeked', resolve, { once: true });
      video.currentTime = mediaTime;
    });
  }
  if (exporter.setup !== setup) return; // réglage changé entre-temps : l'aperçu suivant est déjà en route
  drawExportFrame(canvas.getContext('2d'), setup, j, mediaTime, setup.holds[j] > 0);
  const secs = setup.duration;
  const speed = Number(exportChoice('exportSpeed'));
  const how = [speed > 1 ? inLang(`ralenti ×${speed}`, `slow motion ×${speed}`) : '', setup.pauses ? `${setup.pauses} pause${setup.pauses > 1 ? 's' : ''}` : ''].filter(Boolean);
  $('exportInfo').textContent =
    inLang(`${fmt(secs, secs < 10 ? 1 : 0)} s de vidéo${how.length ? ` (${how.join(', ')})` : ''} · ${fmt(plan.fps, plan.fps % 1 ? 1 : 0)} images/s · ${lay.width} × ${lay.height}`, `${fmt(secs, secs < 10 ? 1 : 0)} s of video${how.length ? ` (${how.join(', ')})` : ''} · ${fmt(plan.fps, plan.fps % 1 ? 1 : 0)} frames/s · ${lay.width} × ${lay.height}`);
}

function exportStage(name) {
  $('exportSetup').hidden = name !== 'setup';
  $('exportProgress').hidden = name !== 'progress';
  $('exportDone').hidden = name !== 'done';
  $('exportCanvas').hidden = name === 'done';
  $('exportResult').hidden = name !== 'done';
  $('btnExportClose').setAttribute('aria-label', name === 'progress' ? inLang("Annuler et fermer", 'Cancel and close') : inLang('Fermer', 'Close'));
}

function dropExportResult() {
  if (exporter.url) URL.revokeObjectURL(exporter.url);
  Object.assign(exporter, { blob: null, url: null });
  $('exportResult').removeAttribute('src');
  $('exportResult').load();
}

async function openExport() {
  if (!exportReady() || state.running) return;
  video.pause();
  exporter.back = video.currentTime;
  dropExportResult();
  // Réglages de départ : ceux de l'écran (options d'affichage, mode « Suivre ») et le ralenti le plus fort qui
  // reste fluide. L'athlète petit à l'image (filmé de loin) : on le suit.
  const realFps = fps() * slow();
  const { choices, preferred } = speedChoices(realFps);
  $('exportSpeed').replaceChildren(
    ...choices.map((r) => {
      const label = document.createElement('label');
      label.innerHTML = `<input type="radio" name="exportSpeed" value="${r}"${r === preferred ? ' checked' : ''}><span>${r === 1 ? inLang('Aucun', 'None') : `×${r}`}</span>`;
      return label;
    })
  );
  // Extraits : calculés une fois, autour de l'appui affiché à l'ouverture.
  exporter.extracts = exportExtracts();
  const extracts = Object.entries(exporter.extracts);
  $('exportExtract').replaceChildren(
    ...extracts.map(([key, ex]) => {
      const label = document.createElement('label');
      label.innerHTML = `<input type="radio" name="exportExtract" value="${key}"${key === 'all' ? ' checked' : ''}><span></span>`;
      label.querySelector('span').textContent = ex.label;
      return label;
    })
  );
  $('exportExtractField').hidden = extracts.length < 2;
  $('exportFreeze').checked = loadExportPrefs().freeze === true;
  const sizes = state.frames.filter((f) => f.pts).map((f) => poseInfo(f.pts).size).sort((a, b) => a - b);
  const small = sizes.length && sizes[sizes.length >> 1] < 0.3 * video.videoHeight;
  document.querySelector(`input[name="exportFrame"][value="${view.follow || small ? 'follow' : 'full'}"]`).checked = true;
  $('exportSkeleton').checked = $('showSkeleton').checked;
  $('exportContacts').checked = $('showContacts').checked;
  $('exportAngles').checked = $('showAngles').checked;
  $('exportCalib').checked = $('showCalib').checked;
  $('exportCalibChip').hidden = $('showCalibChip').hidden;
  $('exportError').hidden = true;
  $('btnExportSave').querySelector('use').setAttribute('href', isTouch() ? '#i-upload' : '#i-download');
  $('btnExportSave').lastChild.textContent = isTouch() ? inLang('Enregistrer ou partager', 'Save or share') : inLang('Télécharger la vidéo', 'Download the video');
  exportStage('setup');
  $('exportDialog').showModal();
  // Les chiffres de la fiche sont dans la police du dossard : elle doit être chargée avant de dessiner.
  await Promise.all(['800 20px "Big Shoulders Display"', '700 20px "Big Shoulders Display"'].map((f) => document.fonts.load(f).catch(() => {})));
  await exportPreview();
}

async function startExport() {
  const setup = exporter.setup || exportSetup();
  const { plan, lay, holds } = setup;
  const error = $('exportError');
  error.hidden = true;
  const config = canEncode() ? await encoderConfig(lay.width, lay.height, plan.fps) : null;
  if (!config) {
    error.textContent = inLang('Ton navigateur ne sait pas créer de vidéo MP4 : essaie avec Safari ou Chrome, à jour.', "Your browser can't create MP4 videos: try an up-to-date Safari or Chrome.");
    error.hidden = false;
    return;
  }
  const canvas = $('exportCanvas');
  canvas.width = lay.width;
  canvas.height = lay.height;
  exportStage('progress');
  $('exportProgressBar').style.width = '0%';
  $('exportProgressLabel').textContent = inLang('Préparation…', 'Getting ready…');
  state.exporting = true;
  keepAwake(true);
  exporter.abort = new AbortController();
  const started = performance.now();
  try {
    const blob = await encodeVideo({
      video,
      canvas,
      config,
      plan,
      holds,
      fps: fps(),
      signal: exporter.abort.signal,
      draw: (c, j, mediaTime, frozen) => drawExportFrame(c, setup, j, mediaTime, frozen),
      onProgress: (done, total) => {
        $('exportProgressBar').style.width = `${((100 * done) / total).toFixed(1)}%`;
        const left = (((performance.now() - started) / done) * (total - done)) / 1000;
        $('exportProgressLabel').textContent = inLang(`Image ${done} / ${total}`, `Frame ${done} / ${total}`) + (done > 10 && left >= 1 ? inLang(` · environ ${Math.ceil(left)} s restantes`, ` · about ${Math.ceil(left)} s left`) : '');
      },
    });
    exporter.blob = blob;
    exporter.url = URL.createObjectURL(blob);
    const result = $('exportResult');
    result.src = exporter.url;
    exportStage('done');
    result.play().catch(() => {});
    const mo = blob.size / 1e6;
    $('exportDoneInfo').textContent = inLang(`Ta vidéo est prête : ${fmt(setup.duration, setup.duration < 10 ? 1 : 0)} s, ${fmt(mo, mo < 10 ? 1 : 0)} Mo.`, `Your video is ready: ${fmt(setup.duration, setup.duration < 10 ? 1 : 0)} s, ${fmt(mo, mo < 10 ? 1 : 0)} MB.`);
  } catch (err) {
    exportStage('setup');
    if (err.name !== 'AbortError') {
      console.error(err);
      error.textContent = inLang(`La vidéo n'a pas pu être créée (${err.message || err}).`, `The video couldn't be created (${err.message || err}).`);
      error.hidden = false;
    }
  } finally {
    exporter.abort = null;
    state.exporting = false;
    keepAwake(false);
    // Fenêtre fermée pendant la création : l'image à l'écran n'a pas été redessinée en revenant en arrière.
    if (!$('exportDialog').open) {
      render();
      updateTime();
    }
  }
}

function exportFileName() {
  return `${state.fileName.replace(/\.[^.]+$/, '') || 'sprint'}-${inLang('annotee', 'annotated')}.mp4`;
}

async function saveExport() {
  if (!exporter.blob) return;
  const file = new File([exporter.blob], exportFileName(), { type: 'video/mp4' });
  // Téléphone : la feuille de partage propose « Enregistrer la vidéo » (Photos), Messages, WhatsApp…
  if (isTouch() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // partage refermé sans choisir
    }
  }
  const a = document.createElement('a');
  a.href = exporter.url;
  a.download = file.name;
  a.click();
}

function closeExport() {
  exporter.abort?.abort();
  if ($('exportDialog').open) $('exportDialog').close();
}

$('exportDialog').addEventListener('close', () => {
  exporter.abort?.abort();
  exporter.setup = null;
  dropExportResult();
  // La vidéo revient là où elle était.
  if (video.videoWidth) {
    video.currentTime = exporter.back;
    render();
    updateTime();
  }
});
// Touche Échap : ferme (et annule un export en cours).
$('exportDialog').addEventListener('cancel', () => exporter.abort?.abort());
// Toucher le fond grisé ferme aussi, sauf pendant la création.
$('exportDialog').addEventListener('click', (e) => {
  const r = $('exportDialog').getBoundingClientRect();
  const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  if (e.target === $('exportDialog') && outside && !state.exporting) closeExport();
});
$('btnExport').addEventListener('click', openExport);
$('btnExportResults').addEventListener('click', openExport);
$('btnExportClose').addEventListener('click', closeExport);
$('btnExportStart').addEventListener('click', startExport);
$('btnExportCancel').addEventListener('click', () => exporter.abort?.abort());
$('btnExportSave').addEventListener('click', saveExport);
$('btnExportAgain').addEventListener('click', () => {
  dropExportResult();
  exportStage('setup');
  exportPreview();
});
$('exportSetup').addEventListener('change', (e) => {
  if (e.target.id === 'exportFreeze') saveExportPrefs({ freeze: e.target.checked });
  exportPreview();
});

/** Réglage d'export gardé d'une fois sur l'autre : l'arrêt sur image à la pose du pied. */
function loadExportPrefs() {
  try {
    return JSON.parse(localStorage.getItem('sprint-video-export') || '{}');
  } catch {
    return {};
  }
}
function saveExportPrefs(prefs) {
  try {
    localStorage.setItem('sprint-video-export', JSON.stringify({ ...loadExportPrefs(), ...prefs }));
  } catch {
    /* ignoré */
  }
}

// Exemple : résultats d'une course simulée (240 i/s, caméra fixe au bord de la piste, 30-40 m),
// pour voir le rendu sans vidéo.
async function showDemo() {
  const { simulateRun, calibrationPoints } = await import('./simulate.js');
  const sim = simulateRun({ fps: 240, camera: { C: [40, -12, 1.5] }, noisePx: 3 });
  const { world, image } = calibrationPoints(sim.cam, 34, 46);
  const result = analyzeRun(sim.frames, { H: computeHomography(image, world), laneY: 0.61, zone: [34, 46] });
  state.fileName = inLang('Exemple : course simulée', 'Sample: simulated race');
  state.session = null;
  state.result = result;
  state.stale = false;
  if (result.ok) showResults(result);
}
$('btnDemo').addEventListener('click', showDemo);
document.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', showDemo));
// Lien direct vers l'exemple : …/?demo (sert aussi aux captures d'écran du README).
if (new URLSearchParams(location.search).has('demo')) showDemo();

showCalMode();
updateSteps();
renderHistory();

// ---------- Langue ----------

// Changer de langue rouvre la page : on prévient quand une vidéo ouverte serait à rechoisir.
$('btnLang')?.addEventListener('click', () => {
  const question = inLang('Passer en anglais rouvre la page : il faudra rechoisir ta vidéo. Continuer ?', 'Switching to French reopens the page: you will need to choose your video again. Continue?');
  if (state.url && !confirm(question)) return;
  setLang(inLang('en', 'fr'));
});

// ---------- Application installable, utilisable sans réseau ----------

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {
    /* contexte non sécurisé ou navigation privée : l'app marche en ligne, sans installation */
  });
}
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('btnInstall').hidden = false;
});
$('btnInstall').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  $('btnInstall').hidden = true;
});

document.body.dataset.started = ''; // tout est en place (lu par startup.js)

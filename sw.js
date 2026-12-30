// Service worker : l'app s'ouvre et analyse sans réseau, une fois chargée une première fois en ligne.
//  - Fichiers de l'app : réseau d'abord (toujours la dernière version), copie locale si le réseau manque.
//  - Bibliothèques, modèles et police (versionnés, pour la plupart sur des CDN) : copie locale d'abord.
const VERSION = 'sprint-video-v1';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/analysis.js',
  'js/camera.js',
  'js/charts.js',
  'js/export.js',
  'js/geometry.js',
  'js/history.js',
  'js/lanefeed.js',
  'js/lanes.js',
  'js/motion.js',
  'js/obstacles.js',
  'js/mp4.js',
  'js/mux.js',
  'js/overlay.js',
  'js/pack.js',
  'js/peloton.js',
  'js/people.js',
  'js/pose.js',
  'js/relink.js',
  'js/simulate.js',
  'js/slowmo.js',
  'js/technique.js',
  'js/track.js',
  'js/wheel.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
const CDN = ['cdn.jsdelivr.net', 'storage.googleapis.com', 'huggingface.co', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      // (Un fichier manquant ne doit pas empêcher l'installation.)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const keep = (request, response) => {
  if (response && (response.ok || response.type === 'opaque')) {
    const copy = response.clone();
    caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
};

/** Réseau d'abord, avec un délai : au bord de la piste, un réseau qui rame ne doit pas bloquer l'app. */
async function networkFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
  const fresh = fetch(request).then((r) => keep(request, r));
  if (!cached) return fresh;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
  return (await Promise.race([fresh.catch(() => null), timeout])) || cached;
}

async function cacheFirst(request) {
  return (await caches.match(request)) || fetch(request).then((r) => keep(request, r));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (/\.(mp4|mov|m4v|webm)$/i.test(url.pathname)) return; // vidéos : jamais gardées
    event.respondWith(url.pathname.endsWith('.onnx') ? cacheFirst(request) : networkFirst(request));
  } else if (CDN.includes(url.hostname)) {
    event.respondWith(cacheFirst(request));
  }
});

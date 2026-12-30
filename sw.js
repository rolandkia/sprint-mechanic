// Service worker : l'app s'ouvre et analyse sans réseau, une fois chargée une première fois en ligne.
//  - Fichiers de l'app : toujours une version entière, jamais un mélange de deux. À chaque ouverture, toute l'app est
//    redemandée au réseau. Arrivée en moins de 3 s, c'est elle qui s'ouvre ; sinon la dernière copie s'ouvre tout de
//    suite, et ce qui finit d'arriver sert à l'ouverture suivante.
//  - Bibliothèques, modèles et police (versionnés, pour la plupart sur des CDN) : copie locale d'abord.
const LIBS = 'sprint-video-v1'; // (nom gardé : une mise à jour n'a pas à retélécharger ces mégaoctets)
const APP = 'sprint-video-app-'; // suivi d'un numéro : une copie de l'app par version
const WHOLE = 'copie-entiere'; // entrée ajoutée à une copie une fois tous ses fichiers écrits : leur liste
const OPENED = 'copie-ouverte'; // entrée ajoutée à la copie dont la page prend ses fichiers
const PATIENCE = 3000; // ms : au bord de la piste, un réseau qui rame ne doit pas bloquer l'app
const CDN = ['cdn.jsdelivr.net', 'storage.googleapis.com', 'huggingface.co', 'fonts.googleapis.com', 'fonts.gstatic.com'];

// Comment un fichier de l'app en appelle d'autres : la page, le manifeste, les modules, le style. Les copies se font en
// suivant ces appels : pas de liste à tenir à jour, et une version qui a de nouveaux fichiers est gardée en entier.
const CALLS = [
  [/\/$/, /(?:src|href)="([^":#]+)"/g],
  [/\.webmanifest$/, /"src":\s*"([^":]+)"/g],
  [/\.js$/, /(?:from|import)[\s(]*['"](\.[^'"]+)['"]/g],
  [/\.css$/, /url\(['"]?([^'"):#]+)['"]?\)/g],
];

const HOME = new URL('./', self.location).href;
const isApp = (url) => [HOME, `${HOME}index.html`].includes(url.split(/[?#]/)[0]);
const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const keep = (cache, request, response) => {
  if (response.ok || response.type === 'opaque') cache?.put(request, response.clone()).catch(() => {});
  return response;
};

// ---------- Copies de l'app ----------

/** Noms des copies, la plus récente d'abord. */
const copies = async () => (await caches.keys()).filter((name) => name.startsWith(APP)).sort().reverse();

/** La copie la plus récente qui porte cette marque : { name, cache }, ou null. */
async function newest(mark) {
  for (const name of await copies()) {
    const cache = await caches.open(name);
    if (await cache.match(mark)) return { name, cache };
  }
  return null;
}

const MOVED = new Error('page déplacée');

/** Demande un fichier au réseau. Une erreur arrête tout ; un fichier absent du site, non. */
async function get(url) {
  const response = await fetch(url, { cache: 'no-cache', redirect: 'manual' });
  if (response.type === 'opaqueredirect') throw MOVED;
  if (!response.ok && (response.status !== 404 || url === HOME)) throw new Error(`${url} : ${response.status}`);
  return response;
}

/** Mêmes fichiers que dans cette copie ? (Un serveur sans « etag », comme serve.py, redonne toujours une copie.) */
async function unchanged(files, cache) {
  const same = await Promise.all(
    [...files].map(async ([url, response]) => {
      const kept = await cache.match(url);
      const tag = response.headers.get('etag');
      return response.ok ? tag && tag === kept?.headers.get('etag') : !kept;
    })
  );
  return same.every(Boolean);
}

/** Adresses des fichiers du site que celui-ci appelle. */
async function called(url, response) {
  const pattern = CALLS.find(([kind]) => kind.test(url))?.[1];
  if (!pattern || !response.ok) return [];
  const calls = (await response.clone().text()).matchAll(pattern);
  return [...calls].map(([, path]) => new URL(path, url).href).filter((href) => href.startsWith(HOME));
}

/** Redemande toute l'app au réseau et donne une copie entière : une nouvelle, ou la dernière si rien n'a changé. */
async function download() {
  // D'abord les fichiers de la dernière copie, tous à la fois : le plus souvent, rien n'a changé.
  const last = await newest(WHOLE);
  const known = last ? await (await last.cache.match(WHOLE)).json() : [HOME];
  const got = new Map(await Promise.all(known.map(async (url) => [url, await get(url)])));
  if (last && (await unchanged(got, last.cache))) return last;

  // Puis, à partir de la page, tous ceux que cette version appelle.
  const files = new Map();
  for (let next = [HOME]; next.length; ) {
    const calls = await Promise.all(
      next.map(async (url) => {
        const response = got.get(url) ?? (await get(url));
        files.set(url, response);
        return called(url, response);
      })
    );
    next = [...new Set(calls.flat())].filter((url) => !files.has(url));
  }

  // (Un compteur, pas l'heure : l'horloge d'un téléphone peut reculer. Et une fin de nom au hasard : un service worker
  // et son remplaçant peuvent télécharger en même temps.)
  const number = 1 + (parseInt((await copies())[0]?.slice(APP.length), 10) || 0);
  const name = `${APP}${String(number).padStart(6, '0')}-${Math.random().toString(36).slice(2, 8)}`;
  const cache = await caches.open(name);
  try {
    await Promise.all([...files].map(([url, response]) => response.ok && cache.put(url, response)));
    await cache.put(WHOLE, new Response(JSON.stringify([...files.keys()])));
  } catch (error) {
    await caches.delete(name); // réseau coupé en route, ou plus de place
    throw error;
  }
  return { name, cache };
}

let downloading = null; // (deux ouvertures rapprochées partagent le même téléchargement)
const refresh = () => (downloading ??= download().finally(() => (downloading = null)));

/** Ouvre l'app : la page, et avec elle la copie dont viendront tous ses autres fichiers. */
async function openApp(request, fresh) {
  let copy;
  try {
    copy = await Promise.race([fresh, after(PATIENCE)]);
  } catch (error) {
    if (error === MOVED) return fetch(request); // page de connexion (adresses de prévisualisation)
  }
  copy ??= await newest(WHOLE);
  if (!copy) return fetch(request);
  for (const name of await copies()) if (name < copy.name) await caches.delete(name);
  if (!(await copy.cache.match(OPENED))) await copy.cache.put(OPENED, new Response()).catch(() => {});
  return (await copy.cache.match(HOME)) || fetch(request);
}

/** Un fichier demandé par la page : pris dans la même copie qu'elle, même si une plus récente est arrivée depuis. */
async function fromCopy(request, clientId) {
  // (Les autres pages du site, comme le banc d'essai, ne s'ouvrent pas avec une copie.)
  const page = clientId && (await self.clients.get(clientId));
  if (page && !isApp(page.url)) return fetch(request);
  const copy = (await newest(OPENED)) || (await newest(WHOLE));
  const kept = await copy?.cache.match(request, { ignoreVary: true });
  return kept || fetch(request).then((response) => keep(copy?.cache, request, response));
}

async function cacheFirst(request) {
  const libs = await caches.open(LIBS);
  return (await libs.match(request)) || fetch(request).then((response) => keep(libs, request, response));
}

// ---------- Événements ----------

self.addEventListener('install', (event) => {
  // (Il ne prend la main qu'avec une copie entière ; sinon le navigateur réessaie à la prochaine ouverture.)
  event.waitUntil(refresh().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name !== LIBS && !name.startsWith(APP)) await caches.delete(name);
      }
      // Avant, l'app était gardée avec les bibliothèques, fichier par fichier.
      const libs = await caches.open(LIBS);
      for (const request of await libs.keys()) {
        const url = request.url.split('?')[0];
        if (url.startsWith(HOME) && /(\/|\.(html|js|css|png|webmanifest))$/.test(url)) await libs.delete(request);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  // (Si le stockage du téléphone a un raté, la réponse vient du réseau.)
  const answer = (response) => event.respondWith(response.catch(() => fetch(request)));
  if (url.origin !== self.location.origin) {
    if (CDN.includes(url.hostname)) answer(cacheFirst(request));
  } else if (request.mode === 'navigate') {
    if (!isApp(request.url)) return;
    const fresh = refresh();
    event.waitUntil(fresh.catch(() => {})); // la suite continue d'arriver après l'ouverture
    answer(openApp(request, fresh));
  } else if (url.pathname.endsWith('.onnx')) {
    answer(cacheFirst(request)); // modèle gardé avec les bibliothèques, pas recopié à chaque version
  } else if (!/\.(mp4|mov|m4v|webm)$/i.test(url.pathname)) { // vidéos : jamais gardées
    answer(fromCopy(request, event.clientId));
  }
});

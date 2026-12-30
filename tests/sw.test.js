// Mise à jour de l'app sur le téléphone (sw.js) : réseau lent ou coupé, version publiée entre deux ouvertures.
// Le téléphone, le site et l'horloge sont simulés : rien n'attend pour de vrai.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'latin1');
const code = readFileSync(new URL('sw.js', root), 'utf8');
const SITE = 'https://sprint.test/';
const LIB = 'https://cdn.jsdelivr.net/npm/modele.bin';

// Les vrais fichiers de l'app, servis par le faux site.
const ls = (dir) => readdirSync(new URL(dir, root)).map((name) => dir + name);
const FILES = ['./', 'manifest.webmanifest', ...ls('css/'), ...ls('js/'), ...ls('icons/')];
const text = Object.fromEntries(FILES.map((path) => [path, read(path === './' ? 'index.html' : path)]));

/** Réponse du réseau ou du stockage. `cut` : la connexion se coupe avant la fin du fichier. */
class Reply {
  constructor(body = '', { status = 200, headers = {}, type = 'basic', cut = false } = {}) {
    Object.assign(this, { body, status, type, cut, headers: new Headers(headers), ok: status >= 200 && status < 300 });
  }
  clone = () => new Reply(this.body, this);
  text = async () => this.body;
  json = async () => JSON.parse(this.body);
}

const version = (reply) => reply.body.split(' ').at(-1);
const address = (request) => new URL(typeof request === 'string' ? request : request.url, SITE).href;

class Store {
  entries = new Map();
  match = async (request) => this.entries.get(address(request))?.clone();
  delete = async (request) => this.entries.delete(address(request));
  keys = async () => [...this.entries.keys()].map((url) => ({ url }));
  put = async (request, reply) => {
    if (reply.cut) throw new TypeError('réseau coupé');
    this.entries.set(address(request), reply.clone());
  };
}

function phone() {
  // L'horloge : les délais s'écoulent quand le test le demande.
  let now = 0;
  const timers = [];
  const setTimeout = (f, ms) => timers.push({ at: now + ms, f });
  const settle = () => new Promise((resolve) => setImmediate(resolve)); // (toutes les promesses en attente ont avancé)
  async function pass(ms) {
    const end = now + ms;
    for (await settle(); ; await settle()) {
      timers.sort((a, b) => a.at - b.at);
      if (!timers.length || timers[0].at > end) break;
      now = timers[0].at;
      timers.shift().f();
    }
    now = end;
  }

  // Le site : `delay` donne les millisecondes d'attente d'un fichier, ou Infinity quand le réseau est coupé.
  // `add` : fichiers ajoutés à l'app, ou modifiés. Chaque fichier servi finit par le nom de sa version.
  const site = { version: 'A', delay: () => 20, reply: () => null, add: {}, asked: [] };
  const fetch = async (request) => {
    const url = address(request);
    const path = url.replace(SITE, './').replace(/^\.\/(?=.)/, '');
    const { version, delay, reply, add } = site;
    site.asked.push(path);
    if (delay(path) === Infinity) throw new TypeError('réseau coupé');
    await new Promise((resolve) => setTimeout(resolve, delay(path)));
    const body = add[path] ?? text[path];
    if (body === undefined) return new Reply('', { status: 404 });
    return reply(path) ?? new Reply(`${body} ${version}`, { headers: { etag: `"${path} ${version}"` } });
  };

  // Le téléphone : le stockage reste quand le système arrête le service worker, sa mémoire non.
  const stores = new Map();
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => stores.get(name) ?? stores.set(name, new Store()).get(name),
  };
  const pages = { app: { url: SITE }, bench: { url: `${SITE}tests/bench/` } };
  let on;
  const boot = () => {
    on = {};
    const self = {
      location: new URL('sw.js', SITE),
      addEventListener: (type, f) => (on[type] = f),
      skipWaiting: async () => {},
      clients: { claim: async () => {}, get: async (id) => pages[id] },
    };
    vm.runInNewContext(code, { self, caches, fetch, setTimeout, URL, Response: Reply });
  };

  /** Envoie un événement et donne, une fois la réponse arrivée, son contenu et l'attente. */
  async function send(type, event = {}, limit = 60000) {
    const start = now;
    let done;
    const settled = (p) => p.then((value) => (done = { value, ms: now - start }), (error) => (done = { error }));
    const late = [];
    on[type]({ ...event, waitUntil: (p) => late.push(p), respondWith: settled });
    if (type !== 'fetch') settled(Promise.all(late));
    for (let i = 0; i < limit / 10 && !done; i++) await pass(10);
    if (done?.error) throw done.error;
    return done;
  }
  const request = (path, mode, clientId) =>
    send('fetch', { clientId, request: { url: new URL(path, SITE).href, method: 'GET', mode, headers: new Headers() } });

  return {
    site,
    stores,
    pass,
    boot,
    page: (path = './') => request(path, 'navigate', ''),
    file: async (path, from = 'app') => version((await request(path, 'cors', from)).value),
    /** Ouvre l'app comme un navigateur : la page, puis ses fichiers. Donne les versions vues et l'attente de la page. */
    async open({ before = async () => {}, files = FILES } = {}) {
      const { value, ms } = await request('./', 'navigate', '');
      await before();
      const seen = new Set([version(value)]);
      for (const path of files.slice(1)) seen.add(await this.file(path));
      return { versions: [...seen].join(''), ms };
    },
    async install() {
      boot();
      await send('install');
      await send('activate');
    },
    copies: () => [...stores.keys()].filter((name) => name.startsWith('sprint-video-app-')),
  };
}

/** Téléphone qui a déjà l'app en version A, ouverte une fois. */
async function withA() {
  const p = phone();
  await p.install();
  assert.equal((await p.open()).versions, 'A');
  return p;
}

test('bon réseau : la version publiée s’ouvre tout de suite, en entier', async () => {
  const p = await withA();
  p.site.version = 'B';
  const { versions, ms } = await p.open();
  assert.equal(versions, 'B');
  assert.ok(ms < 100, `${ms} ms`);
  assert.equal(p.copies().length, 1);
});

const slow = {
  'la page': (path) => (path === './' ? 5000 : 20),
  'app.js': (path) => (path === 'js/app.js' ? 5000 : 20),
  'un seul module': (path) => (path === 'js/overlay.js' ? 5000 : 20),
  'le style': (path) => (path === 'css/style.css' ? 5000 : 20),
  'tout sauf la page': (path) => (path === './' ? 20 : 5000),
  'tout': () => 5000,
};
for (const [what, delay] of Object.entries(slow)) {
  test(`réseau lent, ${what} en retard : l’ancienne version en entier, puis la nouvelle`, async () => {
    const p = await withA();
    Object.assign(p.site, { version: 'B', delay });
    const first = await p.open();
    assert.equal(first.versions, 'A');
    assert.ok(first.ms >= 3000 && first.ms < 3100, `${first.ms} ms`);
    await p.pass(5000); // la suite arrive pendant que l'app est ouverte
    assert.equal((await p.open()).versions, 'B'); // (toujours aussi lent : la copie arrivée entre-temps suffit)
  });
}

test('la nouvelle version arrive pendant que la page se charge encore : rien ne se mélange', async () => {
  const p = await withA();
  Object.assign(p.site, { version: 'B', delay: () => 3500 });
  assert.equal((await p.open({ before: () => p.pass(4000) })).versions, 'A');
  assert.equal(await p.file('js/simulate.js'), 'A'); // module chargé plus tard, à la demande
});

test('service worker arrêté puis relancé par le téléphone : les fichiers viennent de la même copie', async () => {
  const p = await withA();
  Object.assign(p.site, { version: 'B', delay: () => 3500 });
  assert.equal((await p.open({ before: () => p.pass(4000) })).versions, 'A');
  p.boot();
  assert.equal(await p.file('js/simulate.js'), 'A');
  p.site.delay = () => 20;
  assert.equal((await p.open()).versions, 'B');
});

test('réseau coupé en plein téléchargement : pas de copie incomplète', async () => {
  const p = await withA();
  p.site.version = 'B';
  p.site.reply = (path) => (path === 'js/pose.js' ? new Reply('', { cut: true }) : null);
  assert.equal((await p.open()).versions, 'A');
  assert.equal(p.copies().length, 1);
  p.site.reply = () => null;
  assert.equal((await p.open()).versions, 'B');
});

test('téléchargement abandonné par le système : la copie commencée ne sert jamais', async () => {
  const p = await withA();
  p.stores.set('sprint-video-app-000900-zzz', new Store());
  p.stores.get('sprint-video-app-000900-zzz').put('./', new Reply('./ X'));
  p.site.delay = () => Infinity;
  p.boot();
  assert.equal((await p.open()).versions, 'A');
  Object.assign(p.site, { version: 'B', delay: () => 20 });
  assert.equal((await p.open()).versions, 'B');
  assert.equal(p.copies().length, 1); // (et elle est effacée à la mise à jour suivante)
});

test('sans réseau : l’app s’ouvre aussitôt, en entier', async () => {
  const p = await withA();
  p.site.delay = () => Infinity;
  const { versions, ms } = await p.open();
  assert.equal(versions, 'A');
  assert.ok(ms < 100, `${ms} ms`);
});

test('erreur du site : la dernière version s’ouvre quand même', async () => {
  const p = await withA();
  p.site.reply = () => new Reply('en panne', { status: 500 });
  assert.equal((await p.open()).versions, 'A');
});

test('rien de nouveau en ligne : la copie est gardée telle quelle', async () => {
  const p = await withA();
  const before = p.copies();
  assert.equal((await p.open()).versions, 'A');
  assert.deepEqual(p.copies(), before);
});

test('version avec un nouveau fichier et un de moins : la copie faite en route est entière elle aussi', async () => {
  const p = await withA();
  const app = `import './nouveau.js';\n${text['js/app.js'].replace("import { createWheel } from './wheel.js';", '')}`;
  const add = { 'js/app.js': app, 'js/nouveau.js': "import './suite.js';", 'js/suite.js': '' };
  Object.assign(p.site, { version: 'B', delay: () => 3500, add });
  p.site.reply = (path) => (path === 'js/wheel.js' ? new Reply('', { status: 404 }) : null);
  assert.equal((await p.open()).versions, 'A');
  await p.pass(20000);
  p.site.delay = () => Infinity;
  const files = [...FILES.filter((path) => path !== 'js/wheel.js'), 'js/nouveau.js', 'js/suite.js'];
  assert.equal((await p.open({ files })).versions, 'B');
  await assert.rejects(p.file('js/wheel.js'));
});

test('passage depuis l’ancien fonctionnement : les bibliothèques restent, les vieux fichiers de l’app partent', async () => {
  const p = phone();
  const old = new Store();
  p.stores.set('sprint-video-v1', old);
  for (const path of ['./', './?demo', 'index.html', 'js/app.js']) await old.put(path, new Reply(`${path} ancien`));
  await old.put(LIB, new Reply('le modèle'));
  p.site.version = 'B';
  await p.install();
  assert.deepEqual([...old.entries.keys()], [LIB]);
  p.site.delay = () => Infinity;
  assert.equal((await p.open()).versions, 'B');
  assert.equal(await p.file(LIB), 'modèle');
});

test('modèles du suivi en peloton : gardés une fois pour toutes, même après une mise à jour', async () => {
  const p = await withA();
  // Leurs vraies adresses : l'un vient du site, l'autre d'un hébergeur de modèles.
  const models = [...text['js/people.js'].matchAll(/'(?:\.\.\/)?([^']+\.onnx)'/g)].map(([, path]) => path);
  assert.equal(models.length, 2);
  for (const model of models) {
    p.site.add[model] = 'modèle';
    assert.equal(await p.file(model), 'A');
  }
  Object.assign(p.site, { version: 'B', asked: [] });
  assert.equal((await p.open()).versions, 'B');
  p.site.delay = () => Infinity;
  assert.equal((await p.open()).versions, 'B');
  for (const model of models) assert.equal(await p.file(model), 'A');
  assert.ok(!p.site.asked.some((path) => path.endsWith('.onnx')));
});

test('première installation coupée : le service worker ne prend pas la main', async () => {
  const p = phone();
  p.site.delay = (path) => (path === 'js/lanes.js' ? Infinity : 20);
  await assert.rejects(p.install());
  assert.equal(p.copies().length, 0);
});

test('stockage du téléphone en panne : l’app vient du réseau', async () => {
  const p = await withA();
  p.site.version = 'B';
  for (const store of p.stores.values()) {
    store.match = async () => {
      throw new Error('Internal error');
    };
  }
  assert.equal((await p.open()).versions, 'B');
});

test('le banc d’essai prend ses fichiers sur le réseau, pas dans la copie de l’app', async () => {
  const p = await withA();
  p.site.version = 'B';
  assert.equal(await p.file('js/pose.js', 'bench'), 'B');
  assert.equal(await p.file('js/pose.js', 'app'), 'A');
});

test('adresse de prévisualisation qui demande de se connecter : la page de connexion passe', async () => {
  const p = await withA();
  p.site.reply = () => new Reply('', { status: 0, type: 'opaqueredirect' });
  assert.equal((await p.page()).value.type, 'opaqueredirect');
});

test('exemple et mode détaillé (?demo, ?debug) : la même page, sans copie de plus', async () => {
  const p = await withA();
  p.site.delay = () => Infinity;
  assert.equal(version((await p.page('./?demo')).value), 'A');
  assert.equal(version((await p.page('index.html?debug')).value), 'A');
  assert.equal(p.copies().length, 1);
});

test('la copie contient tous les fichiers de l’app, et rien d’autre', async () => {
  const p = await withA();
  const kept = [...p.stores.get(p.copies()[0]).entries.keys()].map((url) => url.replace(SITE, '') || './');
  assert.deepEqual(kept.filter((path) => !path.startsWith('copie-')).sort(), [...FILES].sort());
});

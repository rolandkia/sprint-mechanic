// Filet au démarrage (js/startup.js) : une app qui n'a pas démarré se recharge d'elle-même, trois fois au plus.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const source = read('js/startup.js');

/**
 * Ouvre une page. `app` : app.js a démarré ('avant' : une version d'avant ce filet) ; `late` : ce fichier arrive après le
 * chargement de la page ; `store` : le sessionStorage de l'onglet.
 */
function open({ app = true, late = false, worker = true, store = new Map() } = {}) {
  const seen = { reloads: 0, notes: [], wait: null };
  const on = {};
  const listen = (type, f) => (on[type] = f);
  const dataset = {};
  const start = () => app && (dataset[app === 'avant' ? 'next' : 'started'] = '');
  if (late) start();
  vm.runInNewContext(source, {
    document: {
      documentElement: { lang: 'fr' },
      createElement: () => ({ style: {}, setAttribute: () => {} }),
      body: { append: (el) => seen.notes.push(el.textContent), dataset },
      addEventListener: listen,
    },
    performance: { getEntriesByType: () => [{ domContentLoadedEventStart: late ? 80 : 0 }] },
    navigator: { serviceWorker: { controller: worker ? {} : null, addEventListener: listen } },
    sessionStorage: store && {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
    location: { reload: () => (seen.reloads += 1) },
    setTimeout: (f, ms) => ((seen.wait = ms), (seen.timer = f)),
    clearTimeout: () => (seen.timer = null),
  });
  if (!late) {
    start();
    on.DOMContentLoaded();
  }
  return { ...seen, seen, on };
}

test('l’app a démarré, avec ce code ou celui d’avant : rien ne se passe', () => {
  for (const app of [true, 'avant']) {
    for (const late of [false, true]) {
      const { notes, wait } = open({ app, late });
      assert.deepEqual([notes.length, wait], [0, null]);
    }
  }
});

test('elle n’a pas démarré : un message, puis l’app se recharge', () => {
  for (const late of [false, true]) {
    const { notes, wait, seen } = open({ app: false, late });
    assert.deepEqual([notes.length, wait], [1, 300]);
    seen.timer();
    assert.equal(seen.reloads, 1);
  }
});

test('elle ne démarre jamais : trois rechargements, de plus en plus espacés, puis plus rien', () => {
  const store = new Map();
  const waits = Array.from({ length: 6 }, () => open({ app: false, store }).wait);
  assert.deepEqual(waits, [300, 3000, 6000, null, null, null]);
});

test('une fois l’app démarrée, le compte repart de zéro', () => {
  const store = new Map();
  open({ app: false, store });
  open({ store });
  assert.equal(open({ app: false, store }).wait, 300);
});

test('la nouvelle version est prête avant la fin du délai : un seul rechargement, tout de suite', () => {
  const { seen, on } = open({ app: false });
  on.controllerchange();
  assert.deepEqual([seen.reloads, seen.timer], [1, null]);
});

test('sans copie sur l’appareil, ou sans compteur : jamais de rechargement', () => {
  assert.equal(open({ app: false, worker: false }).wait, null);
  assert.equal(open({ app: false, store: null }).wait, null);
});

test('l’app n’attend jamais ce fichier, et dit elle-même qu’elle a démarré', () => {
  // (Réseau muet au stade, ou coupé en pleine mise à jour : ce fichier peut manquer, tout le reste être sur le téléphone.)
  assert.match(read('index.html'), /<script type="module" async src="js\/startup\.js"><\/script>/);
  const app = read('js/app.js');
  assert.doesNotMatch(app, /from '\.\/startup\.js'/);
  assert.match(app, /\nimport\('\.\/startup\.js'\)\.catch\(/);
  assert.match(app, /\ndocument\.body\.dataset\.started = '';[^\n]*\n$/);
});

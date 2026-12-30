// Deux langues : chaque texte de index.html a sa traduction dans js/en.js, et inversement ; la langue de départ suit
// le navigateur (français, sinon anglais) sauf choix gardé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { EN } from '../js/en.js';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const key = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Textes de la page, étiquettes et bulles comprises, comme js/i18n.js les lit. */
function texts() {
  const found = new Set();
  const add = (s) => /\p{L}|\d,\d/u.test(s) && found.add(key(s)); // (un nombre à virgule se traduit aussi)
  const html = page.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|symbol)[\s\S]*?<\/\1>/g, '');
  for (const [part] of html.matchAll(/<[^>]*>|[^<]+/g)) {
    if (part[0] !== '<') add(part);
    else {
      for (const m of part.matchAll(/ (?:aria-label|title|placeholder)="([^"]*)"/g)) add(m[1]);
      const meta = part.match(/^<meta name="(?:description|apple-mobile-web-app-title)" content="([^"]*)"/);
      if (meta) add(meta[1]);
    }
  }
  return found;
}

test('chaque texte de la page est traduit, sans traduction orpheline', () => {
  const found = texts();
  assert.ok(found.size > 250, `${found.size} textes trouvés`);
  assert.deepEqual([...found].filter((s) => !(s in EN)), [], 'à traduire dans js/en.js');
  assert.deepEqual(Object.keys(EN).filter((s) => !found.has(s)), [], 'plus dans index.html');
});

test("langue de départ : celle du navigateur si c'est le français, sinon l'anglais ; un choix gardé l'emporte", () => {
  const inHead = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const source = readFileSync(new URL('../js/i18n.js', import.meta.url), 'utf8');
  const pickLang = source.match(/function pickLang\(\) \{[\s\S]*?\n\}/)[0];
  for (const [language, saved, lang] of [
    ['fr-FR', null, 'fr'],
    ['fr', null, 'fr'],
    ['fr-CA', null, 'fr'],
    ['en-US', null, 'en'],
    ['de-DE', null, 'en'],
    ['fy-NL', null, 'en'],
    ['', null, 'en'],
    ['de-DE', 'fr', 'fr'],
    ['fr-FR', 'en', 'en'],
  ]) {
    const html = { lang: 'fr', classList: { add() {}, remove() {} } };
    const world = { document: { documentElement: html }, navigator: { language }, localStorage: { getItem: () => saved }, setTimeout() {} };
    vm.runInNewContext(inHead, world);
    const inApp = vm.runInNewContext(`const KEY = 'sprint-video-lang';${pickLang};pickLang()`, world);
    assert.deepEqual([html.lang, inApp], [lang, lang], `${language}, choix gardé : ${saved}`);
  }
});

// Langue de l'app : français ou anglais.
//  - Au premier passage : celle du navigateur si c'est le français, sinon l'anglais. Le bouton de la barre d'app en change.
//  - Textes du code : inLang('français', 'English'), les deux versions côte à côte.
//  - Textes de index.html (écrits en français) : traduits au chargement, d'après js/en.js.
import { EN } from './en.js';

const KEY = 'sprint-video-lang'; // (lue aussi au tout début de index.html)

function pickLang() {
  if (typeof document === 'undefined') return 'fr'; // tests et outils, hors navigateur
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {
    /* stockage indisponible : langue du navigateur */
  }
  return /^fr\b/i.test(navigator.language || '') ? 'fr' : 'en';
}

export const LANG = pickLang();
export const inLang = (fr, en) => (LANG === 'fr' ? fr : en);

/** Formats : virgule ou point décimal ; dates à la mode du pays quand le navigateur est en anglais. */
export const NUMBERS = inLang('fr-FR', 'en-US');
export const DATES = LANG === 'fr' ? 'fr-FR' : /^en\b/i.test(globalThis.navigator?.language || '') ? navigator.language : 'en-GB';

/** Garde ce choix pour les prochaines fois et rouvre la page dans cette langue. */
export function setLang(lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    return; // sans stockage, le choix serait perdu en rouvrant la page
  }
  location.reload();
}

/** Texte de index.html tel qu'il est écrit dans js/en.js : espaces simples, sans bords. */
const key = (text) => text.replace(/\s+/g, ' ').trim();

function translatePage() {
  document.documentElement.lang = 'en';
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const en = EN[key(node.data)];
    if (en == null) continue;
    // Les espaces autour du texte restent, sauf devant une ponctuation (« mot : » devient « word: »).
    const before = /^[:;,.?!]/.test(en) ? '' : node.data.match(/^\s*/)[0];
    node.data = before + en + node.data.match(/\s*$/)[0];
  }
  for (const attr of ['aria-label', 'title', 'placeholder', 'content']) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      const en = EN[key(el.getAttribute(attr))];
      if (en != null) el.setAttribute(attr, en);
    }
  }
  const manifest = document.querySelector('link[rel="manifest"]');
  if (manifest?.dataset.enHref) manifest.href = manifest.dataset.enHref;
}

if (typeof document !== 'undefined') {
  if (LANG === 'en') translatePage();
  document.documentElement.classList.remove('translating');
}

// Modèles du suivi en peloton, exécutés dans le navigateur (rien n'est envoyé sur un serveur) :
//  - détecteur de personnes RTMDet-nano (OpenMMLab, licence Apache 2.0, dans models/) : le cadre de chacun ;
//  - signature d'apparence OSNet-AIN (Torchreid, licence MIT, chez Hugging Face) : 512 nombres par personne, proches
//    quand c'est la même (silhouette, tenue), sans rien savoir de son identité.
// Ils tournent sur la puce graphique (WebGPU) avec ONNX Runtime Web : sans elle, il faudrait 0,2 à 0,6 s par image sur
// un ordinateur récent, bien plus sur un téléphone.

import { inLang } from './i18n.js';
import { unit } from './pack.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
// (Versions figées : un fichier remplacé chez l'hébergeur changerait le suivi, ou pire.)
const DETECTOR = {
  url: new URL('../models/rtmdet-nano-person-320.onnx', import.meta.url).href,
  sha256: '8297e829ccc5590c8e2d32d5a211f322a0585fb7467eec85eb12c9525b0b95d6',
};
const SIGNATURE = {
  url: 'https://huggingface.co/mprib/osnet-ain-x1-0-msmt17-onnx/resolve/306c3dca7875c91a7cbffe48dadc673de73fbb1b/osnet_ain_x1_0_msmt17.onnx',
  sha256: 'f11a8fa82c3980f13f563210ddf197346bbd8d1bd0dca364c4ad6c4e39794116',
};

/** Le navigateur donne-t-il accès à la puce graphique ? (Il faut aussi une page en https, ou localhost.) */
export async function canPack() {
  try {
    return !!(await navigator.gpu?.requestAdapter());
  } catch {
    return false;
  }
}

async function fetchModel({ url, sha256 }) {
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) throw new Error(inLang('modèle du peloton introuvable', 'pack model not found'));
  const data = await response.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== sha256) {
    // (Page de connexion d'un Wi-Fi public servie à sa place, par exemple : à ne pas garder dans la copie locale.)
    for (const key of (await globalThis.caches?.keys()) || []) await (await caches.open(key)).delete(url);
    throw new Error(inLang('modèle abîmé pendant le téléchargement', 'model damaged during the download'));
  }
  return data;
}

let loading = null;

/**
 * Charge les deux modèles, une seule fois (18 Mo la première fois, gardés ensuite par le service worker).
 * @returns { detect, embed, stats }
 */
export function loadPeople() {
  loading ??= load().catch((err) => {
    loading = null; // réseau absent : on pourra réessayer
    throw err;
  });
  return loading;
}

async function load() {
  const [ort, detector, signature] = await Promise.all([import(`${ORT}ort.webgpu.min.mjs`), fetchModel(DETECTOR), fetchModel(SIGNATURE)]);
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = 1; // (plusieurs fils demandent une page isolée ; ici le calcul est sur la puce graphique)
  ort.env.logLevel = 'error';
  const sessions = [];
  // Ouvre un modèle, et rend la fonction qui le calcule : nombres en entrée, forme, sortie voulue.
  const open = async (model) => {
    const session = await ort.InferenceSession.create(model, { executionProviders: ['webgpu'], logSeverityLevel: 3 });
    sessions.push(session);
    return async (x, dims, output = session.outputNames[0]) => {
      try {
        const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, dims) });
        return await out[output].getData();
      } catch (err) {
        // Puce graphique perdue (page mise en arrière-plan, mémoire pleine) : tout est refermé, pour qu'un nouvel essai
        // reparte de zéro. Sinon plus rien ne marcherait avant de recharger la page.
        console.error(err);
        loading = null;
        for (const s of sessions.splice(0)) await s.release().catch(() => {});
        throw Object.assign(new Error(inLang("la puce graphique s'est arrêtée", 'the graphics chip stopped')), { advice: inLang("Relance l'analyse", 'Run the analysis again') });
      }
    };
  };
  const stats = { detect: 0, embed: 0, people: 0 };
  // Un calcul à la fois : une recherche de coureurs peut encore tourner quand une autre est demandée.
  let last = Promise.resolve();
  const inTurn = (run) => (...args) => (last = last.then(() => run(...args), () => run(...args)));
  return {
    detect: inTurn(createDetector(await open(detector), stats)),
    embed: inTurn(createSigner(await open(signature), stats)),
    stats, // temps passé (ms) et nombre de signatures lues
  };
}

function board(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** Détecteur : personnes vues dans la fenêtre carrée (sx, sy, côté), [{ raw: [x0, y0, x1, y1], score }] en pixels de `src`. */
function createDetector(compute, stats) {
  const N = 320;
  const n = N * N;
  const ctx = board(N, N);
  const x = new Float32Array(3 * n);
  return async (src, sx, sy, side) => {
    const start = performance.now();
    ctx.drawImage(src, sx, sy, side, side, 0, 0, N, N);
    const { data } = ctx.getImageData(0, 0, N, N);
    for (let i = 0; i < n; i++) {
      // Bleu, vert, rouge, centrés et réduits comme à l'apprentissage du modèle.
      x[i] = (data[i * 4 + 2] - 103.53) / 57.375;
      x[n + i] = (data[i * 4 + 1] - 116.28) / 57.12;
      x[2 * n + i] = (data[i * 4] - 123.675) / 58.395;
    }
    const boxes = await compute(x, [1, 3, N, N], 'dets'); // x0, y0, x1, y1, score
    const k = side / N;
    const people = [];
    for (let i = 0; i < boxes.length; i += 5) {
      if (boxes[i + 4] <= 0.25) continue;
      people.push({ raw: [sx + boxes[i] * k, sy + boxes[i + 1] * k, sx + boxes[i + 2] * k, sy + boxes[i + 3] * k], score: boxes[i + 4] });
    }
    stats.detect += performance.now() - start;
    return people;
  };
}

/** Signatures des personnes de cadres `raws`, dans l'ordre : vecteurs de longueur 1. */
function createSigner(compute, stats) {
  const W = 128;
  const H = 256;
  const n = W * H;
  const MEAN = [0.485, 0.456, 0.406];
  const STD = [0.229, 0.224, 0.225];
  const ctx = board(W, H);
  return async (src, raws) => {
    if (!raws.length) return [];
    const start = performance.now();
    const x = new Float32Array(raws.length * 3 * n);
    raws.forEach(([x0, y0, x1, y1], j) => {
      // Colonne du corps, toujours de la même largeur pour une hauteur donnée : les bras écartés ne l'écrasent pas.
      const h = y1 - y0;
      ctx.fillStyle = '#7f7f7f';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(src, (x0 + x1) / 2 - 0.27 * h, y0 - 0.04 * h, 0.54 * h, 1.08 * h, 0, 0, W, H);
      const { data } = ctx.getImageData(0, 0, W, H);
      const o = j * 3 * n;
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[o + c * n + i] = (data[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    });
    const v = await compute(x, [raws.length, 3, H, W]);
    const size = v.length / raws.length;
    stats.embed += performance.now() - start;
    stats.people += raws.length;
    return raws.map((_, j) => unit(v.subarray(j * size, (j + 1) * size)));
  };
}

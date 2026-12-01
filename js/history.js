// Historique des séances, gardé sur l'appareil (rien n'est envoyé). Seuls les chiffres sont enregistrés,
// jamais la vidéo.

const KEY = 'sprint-video-sessions';
const MAX = 40;

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    return true;
  } catch {
    return false; // stockage plein ou indisponible (navigation privée)
  }
}

/** Séances enregistrées, de la plus récente à la plus ancienne. */
export function listSessions() {
  return read().sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Résumé d'une analyse, tel qu'il est enregistré. */
export function summarize(result, { id, name, date = new Date().toISOString() }) {
  const s = result.summary;
  const num = (v) => (Number.isFinite(v) ? +v.toFixed(4) : null);
  const vmaxPhase = result.technique?.phases?.find((p) => p.key === 'vmax') || result.technique?.phases?.[0];
  return {
    id,
    date,
    name,
    fps: num(s.fps),
    mode: s.mode,
    time: s.splits ? num(s.splits.reduce((a, sp) => a + sp.time, 0)) : null,
    distance: num(s.distance),
    speed: num(s.speed),
    vmax: num(s.vmax),
    stepLength: num(s.stepLength),
    frequency: num(s.frequency),
    contactTime: num(s.contactTime),
    flightTime: num(s.flightTime),
    steps: s.totalSteps ?? null,
    confidence: result.confidence?.global ?? null,
    footShare: num(vmaxPhase?.values?.footShare?.all),
    trunk: num(vmaxPhase?.values?.trunk?.all),
  };
}

/** Enregistre (ou met à jour, même id) une séance. */
export function saveSession(entry) {
  const list = read().filter((e) => e.id !== entry.id);
  list.unshift(entry);
  return write(list.sort((a, b) => (a.date < b.date ? 1 : -1)));
}

export function deleteSession(id) {
  return write(read().filter((e) => e.id !== id));
}

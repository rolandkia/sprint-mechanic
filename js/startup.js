// L'app a-t-elle démarré ? Juste après une mise en ligne, sur un réseau lent, un téléphone pouvait ouvrir l'ancienne page
// avec le nouveau code, ou des modules de deux versions : plus rien ne répondait. sw.js garde maintenant des versions
// entières ; ce filet couvre le passage à ce fonctionnement : une app qui n'a pas démarré se recharge d'elle-même.
// L'app n'attend jamais ce fichier : au stade, un réseau muet la bloquerait alors que tout le reste est sur le téléphone.

const TRIES = 'sprint-video-rechargements'; // dans sessionStorage : rechargements déjà faits
const WAITS = [300, 3000, 6000]; // ms avant chacun : le temps que le reste de la mise à jour arrive

/** Lit le nombre de rechargements déjà faits, puis garde celui-ci (0 : on repart de zéro). */
function count(next) {
  try {
    const tries = Number(sessionStorage.getItem(TRIES));
    if (next(tries)) sessionStorage.setItem(TRIES, next(tries));
    else sessionStorage.removeItem(TRIES);
    return tries;
  } catch {
    return WAITS.length; // (stockage refusé : sans compteur, on ne recharge pas)
  }
}

/** Recharge l'app dès que la nouvelle version est prête, ou après un court délai. Trois fois au plus. */
function reload() {
  // (Sans copie gardée sur l'appareil, pas de mélange possible : recharger n'y changerait rien.)
  if (!navigator.serviceWorker?.controller) return;
  const tries = count((n) => n + 1);
  if (tries >= WAITS.length) return;
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  // (Langue posée au début de index.html : ce fichier ne dépend d'aucun autre.)
  note.textContent = document.documentElement.lang === 'en' ? 'Updating the app…' : "Mise à jour de l'app…";
  // (Style écrit ici : la feuille de style peut être l'ancienne.)
  note.style.cssText =
    'position:fixed;inset:0;z-index:999;margin:0;display:grid;place-items:center;background:#fff;color:#0b0c0e;font:600 18px Barlow,system-ui,sans-serif';
  document.body.append(note);
  const go = () => {
    clearTimeout(timer);
    location.reload();
  };
  const timer = setTimeout(go, WAITS[tries]);
  navigator.serviceWorker.addEventListener('controllerchange', go, { once: true });
}

function check() {
  const { started, next } = document.body.dataset; // posés par app.js (« next » : par ses versions d'avant ce fichier)
  if (started !== undefined || next !== undefined) count(() => 0);
  else reload();
}

// Une fois la page chargée, app.js a été exécuté : s'il n'a pas démarré, il ne démarrera plus. (Ce fichier-ci peut
// arriver avant ou après.)
const loaded = performance.getEntriesByType('navigation')[0]?.domContentLoadedEventStart > 0;
if (loaded) check();
else document.addEventListener('DOMContentLoaded', check);

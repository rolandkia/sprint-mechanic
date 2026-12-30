// Molette « image par image » (écrans tactiles) : une règle graduée, un trait par image, qu'on fait glisser sous un
// repère fixe. Sur le curseur de temps, un millimètre de doigt saute dix images ; ici, il en avance une.

const GAP = 10; // pixels de doigt pour une image
const CATCH = 0.8; // part de cran à franchir pour changer d'image : le pouce qui tremble ou se lève n'en change pas

/**
 * @param {HTMLElement} el conteneur (il contient le canvas de la règle)
 * @param {{ frame: () => number, step: (n: number) => void }} actions
 *   frame : numéro de l'image visée ; step : avancer de n images (reculer si n est négatif)
 * @returns {{ draw: () => void }} à redessiner quand l'image affichée change
 */
export function createWheel(el, { frame, step }) {
  const canvas = el.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  let drag = null; // glissé en cours : { id, x0, x, done }, `done` images déjà avancées depuis x0

  function draw() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = getComputedStyle(el).color;
    const at = frame();
    // Le doigt entre deux crans : la règle résiste, puis saute au trait suivant en même temps que l'image.
    const between = drag ? (drag.x - drag.x0 + drag.done * GAP) * 0.6 : 0;
    const mid = w / 2 + between;
    for (let i = Math.max(0, at - Math.ceil(mid / GAP)); i <= at + Math.ceil((w - mid) / GAP); i++) {
      const x = mid + (i - at) * GAP;
      const tall = i % 10 === 0 ? 18 : i % 5 === 0 ? 13 : 8;
      ctx.globalAlpha = Math.max(0.12, 1 - Math.abs(x - w / 2) / (w / 2)); // s'efface vers les bords, comme une roue
      ctx.fillRect(x - 0.75, h - 5 - tall, 1.5, tall);
    }
    ctx.globalAlpha = 1;
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    el.setPointerCapture?.(e.pointerId);
    drag = { id: e.pointerId, x0: e.clientX, x: e.clientX, done: 0 };
    el.classList.add('held');
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    drag.x = e.clientX;
    const pull = (drag.x0 - drag.x) / GAP - drag.done; // vers la gauche : on avance
    const steps = Math.sign(pull) * Math.floor(Math.abs(pull) + 1 - CATCH);
    if (steps) {
      const before = frame();
      step(steps);
      drag.done += steps;
      // Début ou fin de la vidéo : la règle bute, et repart dès que le doigt change de sens.
      if (frame() === before) Object.assign(drag, { x0: drag.x, done: 0 });
    }
    draw();
  });
  const release = (e) => {
    if (e.pointerId !== drag?.id) return;
    drag = null;
    el.classList.remove('held');
    draw();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  new ResizeObserver(draw).observe(el);
  return { draw };
}

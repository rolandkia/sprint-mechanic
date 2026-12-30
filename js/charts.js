// Graphiques des résultats (Chart.js, chargé globalement dans index.html).
// Code couleur unique sur toute la page : bleu = pied gauche, orange = pied droit.

import { inLang, NUMBERS } from './i18n.js';

const nf = (d) => new Intl.NumberFormat(NUMBERS, { minimumFractionDigits: d, maximumFractionDigits: d });
const FOOT_NAME = { G: inLang('pied gauche', 'left foot'), D: inLang('pied droit', 'right foot'), '?': inLang('pied ?', 'foot ?') };

let charts = [];
if (globalThis.Chart) Chart.defaults.font.family = 'Barlow, system-ui, sans-serif';

function tokens() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  return {
    G: v('--series-1'),
    D: v('--series-2'),
    context: v('--viz-context'),
    surface: v('--surface-1'),
    text: v('--text-primary'),
    text2: v('--text-secondary'),
    muted: v('--text-muted'),
    grid: v('--viz-grid'),
    axis: v('--viz-axis'),
  };
}

/** Trait vertical qui suit la souris sur le graphique de vitesse. */
const crosshair = {
  id: 'crosshair',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements?.();
    if (!active?.length) return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.strokeStyle = chart.options.plugins.crosshair?.color || '#888';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.restore();
  },
};

function baseOptions(T, { yTitle, xTitle, beginAtZero = false }) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    layout: { padding: { top: 4, right: 8 } },
    plugins: {
      legend: {
        position: 'top',
        align: 'start',
        labels: { color: T.text2, usePointStyle: true, boxWidth: 10, boxHeight: 10, padding: 14, font: { size: 12 } },
      },
      tooltip: {
        backgroundColor: T.surface,
        titleColor: T.text2,
        bodyColor: T.text,
        borderColor: T.axis,
        borderWidth: 1,
        padding: 10,
        usePointStyle: true,
        bodyFont: { weight: '600' },
        titleFont: { weight: '400' },
      },
      crosshair: { color: T.axis },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { color: T.axis },
        ticks: { color: T.muted, font: { size: 11 } },
        title: xTitle ? { display: true, text: xTitle, color: T.muted, font: { size: 11 } } : undefined,
      },
      y: {
        beginAtZero,
        grid: { color: T.grid },
        border: { display: false },
        ticks: { color: T.muted, font: { size: 11 } },
        title: { display: true, text: yTitle, color: T.muted, font: { size: 11 } },
      },
    },
  };
}

/** Barres par appui, une série par pied (pas d'espace réservé pour l'autre pied). */
function footBars(canvas, T, contacts, value, { yTitle, digits, unit }) {
  const rows = contacts.filter((c) => Number.isFinite(value(c)));
  const labels = rows.map((c) => String(c.index));
  const ds = (foot) => ({
    label: FOOT_NAME[foot],
    data: rows.map((c) => (c.foot === foot ? value(c) : null)),
    backgroundColor: T[foot] || T.context,
    hoverBackgroundColor: T[foot] || T.context,
    borderRadius: 4,
    borderSkipped: 'start',
    maxBarThickness: 24,
    pointStyle: 'rect',
  });
  const feet = ['G', 'D', '?'].filter((f) => rows.some((c) => c.foot === f));
  const opts = baseOptions(T, { yTitle, xTitle: inLang('Appui n°', 'Contact no.'), beginAtZero: true });
  opts.skipNull = true;
  opts.plugins.tooltip.callbacks = {
    title: (items) => inLang(`Appui ${items[0].label} · ${items[0].dataset.label}`, `Contact ${items[0].label} · ${items[0].dataset.label}`),
    label: (item) => ` ${nf(digits).format(item.raw)} ${unit}`,
  };
  if (feet.length < 2) opts.plugins.legend.display = false;
  return new Chart(canvas, { type: 'bar', data: { labels, datasets: feet.map(ds) }, options: opts });
}

export function renderCharts(result, els) {
  destroyCharts();
  const T = tokens();
  const { contacts, speedCurve } = result;
  // Distances calées sur les temps de passage : la vitesse est connue par tronçon seulement,
  // le premier graphique montre alors la fréquence des pas (mesurée pas à pas).
  const freqMode = (!!result.summary.estimated && !result.summary.track) || !Number.isFinite(result.summary.speed);
  const unit = freqMode ? 'Hz' : 'm/s';

  // 1. Vitesse (ou fréquence) : valeur mesurée sur chaque pas + courbe continue des hanches.
  const steps = contacts.filter((c) => c.step && (freqMode ? c.step.valid : c.step.lengthOk) && Number.isFinite(freqMode ? c.step.freq : c.step.speed));
  const stepSeries = (foot) => ({
    type: 'line',
    label: inLang(`${freqMode ? 'Fréquence' : 'Vitesse'} du pas (${FOOT_NAME[foot]})`, `Step ${freqMode ? 'frequency' : 'speed'} (${FOOT_NAME[foot]})`),
    data: steps.filter((c) => c.foot === foot).map((c) => ({ x: c.step.t, y: freqMode ? c.step.freq : c.step.speed, index: c.index })),
    showLine: false,
    pointRadius: 5,
    pointHoverRadius: 7,
    pointBorderWidth: 2,
    pointBorderColor: T.surface,
    backgroundColor: T[foot] || T.context,
    borderColor: T[foot] || T.context,
    pointStyle: 'circle',
  });
  const feet = ['G', 'D', '?'].filter((f) => steps.some((c) => c.foot === f));
  const speedOpts = baseOptions(T, { yTitle: unit, xTitle: inLang('Temps (s)', 'Time (s)') });
  speedOpts.scales.x.type = 'linear';
  const ts = [...speedCurve.map((p) => p.t), ...steps.map((c) => c.step.t)];
  if (ts.length) {
    speedOpts.scales.x.min = Math.floor(Math.min(...ts) * 10) / 10;
    speedOpts.scales.x.max = Math.ceil(Math.max(...ts) * 10) / 10;
  }
  speedOpts.scales.x.ticks.callback = (v) => nf(1).format(v);
  speedOpts.interaction = { mode: 'nearest', axis: 'x', intersect: false };
  speedOpts.plugins.tooltip.callbacks = {
    title: (items) => `t = ${nf(2).format(items[0].parsed.x)} s`,
    label: (item) =>
      item.raw.index
        ? inLang(` ${nf(2).format(item.parsed.y)} ${unit}  — pas vers l'appui ${item.raw.index}`, ` ${nf(2).format(item.parsed.y)} ${unit}  — step into contact ${item.raw.index}`)
        : inLang(` ${nf(2).format(item.parsed.y)} ${unit}  — hanches`, ` ${nf(2).format(item.parsed.y)} ${unit}  — hips`),
  };
  charts.push(
    new Chart(els.speed, {
      type: 'line',
      data: {
        datasets: [
          ...(freqMode ? [] : [{
            label: inLang('Vitesse des hanches (lissée)', 'Hip speed (smoothed)'),
            data: speedCurve.map((p) => ({ x: p.t, y: p.v })),
            borderColor: T.context,
            backgroundColor: T.context,
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 0,
            tension: 0,
            pointStyle: 'line',
            order: 2,
          }]),
          ...feet.map((f) => ({ ...stepSeries(f), order: 1 })),
        ],
      },
      options: speedOpts,
      plugins: [crosshair],
    })
  );

  // 2. Longueur de chaque pas.
  charts.push(
    footBars(els.length, T, contacts, (c) => (c.step && c.step.lengthOk ? c.step.length : NaN), {
      yTitle: inLang('Longueur du pas (m)', 'Step length (m)'),
      digits: 2,
      unit: 'm',
    })
  );

  // 3. Temps de contact de chaque appui.
  charts.push(
    footBars(els.contact, T, contacts, (c) => c.contactTime * 1000, {
      yTitle: inLang('Temps de contact (ms)', 'Contact time (ms)'),
      digits: 0,
      unit: 'ms',
    })
  );
}

export function destroyCharts() {
  charts.forEach((c) => c.destroy());
  charts = [];
}

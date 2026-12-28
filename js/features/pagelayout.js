// A4 page guides, page setup and fit-to-screen-width.
import { app } from '../app.js';
import { $, el, modal } from '../ui.js';
import { paginate, contentSize } from '../core/pages.js';
import { grid, setZoom, redraw, HEAD_W } from '../grid/view.js';

let guides = null; // cached pagination for the visible sheet
let showGuides = true;

/** Zoom so one A4 page exactly spans the screen width. */
export function fitWidth() {
  if (!app.doc) return;
  const stage = $('#stage');
  if (!stage.clientWidth) return;
  const { w } = contentSize(app.sheet);
  // leave room for the vertical scrollbar and a sliver showing where the page ends
  setZoom((stage.clientWidth - 12) / (HEAD_W + w));
  app.doc.fit = true;
  stage.scrollLeft = 0;
}

function actualSize() {
  if (!app.doc) return;
  app.doc.fit = false;
  setZoom(1);
}

async function pageSetup() {
  const p = app.sheet.page;
  const orientation = el('select', {}, ['portrait', 'landscape'].map((v) => el('option', { value: v }, v[0].toUpperCase() + v.slice(1))));
  orientation.value = p.orientation;
  const margin = el('select', {}, [['0', 'None'], ['24', 'Narrow'], ['48', 'Normal'], ['96', 'Wide']].map(([v, t]) => el('option', { value: v }, t)));
  margin.value = String(p.margin);
  const fitCols = el('input', { type: 'checkbox', checked: p.fitCols });
  const printGrid = el('input', { type: 'checkbox', checked: !!p.printGrid });
  const ok = await modal({
    title: 'Page setup (A4)',
    body: [
      el('label', {}, 'Orientation', orientation),
      el('label', {}, 'Margins', margin),
      el('label', { class: 'row' }, fitCols, 'Fit all columns on one page'),
      el('label', { class: 'row' }, printGrid, 'Print gridlines'),
    ],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Apply', value: true, primary: true }],
  });
  if (!ok) return;
  app.change(() => (app.sheet.page = { orientation: orientation.value, margin: +margin.value, fitCols: fitCols.checked, printGrid: printGrid.checked }));
  fitWidth();
}

export default function pagelayout() {
  grid.painters.push((g, env) => {
    if (!showGuides) return;
    guides ||= paginate(env.sheet, env.geo);
    const { colPages, rowPages, pages } = guides;
    g.save();
    // page number watermarks
    g.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#ffffff14' : '#2f6b1f18';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    pages.forEach((p, i) => {
      if (p.r2 < env.r1 || p.r1 > env.r2 || p.c2 < env.c1 || p.c1 > env.c2) return;
      const x = env.geo.col.offset(p.c1), y = env.geo.row.offset(p.r1);
      const w = env.geo.col.offset(p.c2 + 1) - x, h = env.geo.row.offset(p.r2 + 1) - y;
      g.font = `700 ${Math.min(64, w / 6)}px system-ui`;
      g.fillText(`Page ${i + 1}`, x + w / 2, y + Math.min(h, 700) / 2);
    });
    g.strokeStyle = '#b38f00';
    g.setLineDash([8, 5]);
    g.lineWidth = 1.5;
    const right = env.geo.col.offset(colPages.at(-1)[1] + 1), bottom = env.geo.row.offset(rowPages.at(-1)[1] + 1);
    g.beginPath();
    for (const [, c2] of colPages) { const x = env.geo.col.offset(c2 + 1) - 1; g.moveTo(x, 0); g.lineTo(x, bottom); }
    for (const [, r2] of rowPages) { const y = env.geo.row.offset(r2 + 1) - 1; g.moveTo(0, y); g.lineTo(right, y); }
    g.stroke();
    g.restore();
  });
  const stale = () => { guides = null; };
  app.on('change', stale);
  app.on('sheet', () => { stale(); if (app.doc.fit) fitWidth(); });
  app.on('show', (doc) => {
    stale();
    // documents open at 100%; one that was switched to "fit width" stays fitted
    if (doc?.fit) requestAnimationFrame(fitWidth);
  });
  let timer;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (app.doc?.fit) fitWidth(); }, 100);
  }).observe($('#stage'));
  $('#zoomPct').onclick = fitWidth;
  $('#zoomActual').onclick = actualSize;
  $('#zoomIn').addEventListener('click', () => (app.doc.fit = false));
  $('#zoomOut').addEventListener('click', () => (app.doc.fit = false));
  $('#stage').addEventListener('wheel', (e) => { if (e.ctrlKey && app.doc) app.doc.fit = false; });

  app.ribbon(
    { tab: 'Page', group: 'setup', id: 'pageSetup', label: '📄 Page setup', title: 'A4 orientation and margins', run: pageSetup },
    { tab: 'Page', group: 'setup', id: 'landscape', label: '↔ Landscape', title: 'Switch between portrait and landscape', active: () => app.sheet.page.orientation === 'landscape', run: () => {
      app.change(() => (app.sheet.page = { ...app.sheet.page, orientation: app.sheet.page.orientation === 'landscape' ? 'portrait' : 'landscape' }));
      fitWidth();
    } },
    { tab: 'Page', group: 'view', id: 'guides', label: '┊ Page breaks', title: 'Show or hide A4 page breaks', active: () => showGuides, run: () => { showGuides = !showGuides; redraw(); app.updateRibbon(); } },
    { tab: 'View', group: 'zoom', id: 'fit', label: '⤢ Fit width', title: 'Fit the A4 page to the screen width', run: fitWidth },
    { tab: 'View', group: 'zoom', id: 'z100', label: '100%', title: 'Actual size', run: actualSize },
  );
}

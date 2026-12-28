// Left pane: the open files, and a thumbnail of every A4 page of the current one.
import { app } from '../app.js';
import { $, el } from '../ui.js';
import { paginate, renderPage, paperSize } from '../core/pages.js';
import { geometry } from '../grid/geometry.js';
import { grid, scrollIntoView, redraw } from '../grid/view.js';

const WIDTH = 140;
let side, observer, timer;
let open = window.matchMedia('(min-width: 761px)').matches && localStorage.getItem('kira.pane') !== 'closed';

function goToPage(sheetIndex, page) {
  if (sheetIndex !== app.wb.active) app.emit('gotoSheet', sheetIndex);
  const stage = $('#stage');
  app.select(page.r1, page.c1);
  stage.scrollLeft = (grid.geo.col.offset(page.c1) - grid.geo.col.offset(Math.min(page.c1, app.sheet.freeze.c))) * grid.zoom;
  stage.scrollTop = (grid.geo.row.offset(page.r1) - grid.geo.row.offset(Math.min(page.r1, app.sheet.freeze.r))) * grid.zoom;
  scrollIntoView(page.r1, page.c1);
  highlight();
  if (window.matchMedia('(max-width: 760px)').matches) toggle(false);
}

function highlight() {
  if (!open || !app.doc) return;
  const stage = $('#stage'), z = grid.zoom;
  const r = grid.geo.row.index(stage.scrollTop / z + stage.clientHeight / z / 3), c = grid.geo.col.index(stage.scrollLeft / z + 10);
  for (const b of side.querySelectorAll('.thumb')) {
    const p = b.page;
    const here = b.sheetIndex === app.wb.active && r >= p.r1 && r <= p.r2 && c >= p.c1 && c <= p.c2;
    if (here && !b.hasAttribute('aria-current')) b.scrollIntoView({ block: 'nearest' });
    b.toggleAttribute('aria-current', here);
  }
}

function build() {
  if (!open || !app.doc) return;
  const doc = app.doc;
  const list = side.querySelector('.pages');
  const top = list?.scrollTop || 0;
  observer?.disconnect();
  const pagesBox = el('div', { class: 'pages' });
  // canvases are drawn only when scrolled into view, so every page can be listed
  observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer.unobserve(e.target);
      const b = e.target;
      const sheet = doc.wb.sheets[b.sheetIndex];
      if (!sheet || app.doc !== doc) continue;
      renderPage(b.querySelector('canvas'), doc, sheet, b.page, (WIDTH * (devicePixelRatio || 1)) / paperSize(sheet).w, geometry(sheet));
    }
  }, { root: pagesBox, rootMargin: '400px' });
  doc.calc.warmUp();
  let total = 0;
  doc.wb.sheets.forEach((sheet, i) => {
    const { pages } = paginate(sheet);
    if (doc.wb.sheets.length > 1) pagesBox.append(el('div', { class: 'sheetname' }, sheet.name));
    const paper = paperSize(sheet);
    pages.forEach((page, n) => {
      total++;
      const canvas = el('canvas', { width: WIDTH, height: Math.round((WIDTH * paper.h) / paper.w) });
      canvas.style.width = '100%';
      canvas.style.aspectRatio = `${paper.w} / ${paper.h}`;
      const b = el('button', { class: 'thumb', type: 'button', title: `${sheet.name}, page ${n + 1}`, onclick: () => goToPage(i, page) }, canvas, el('span', {}, `Page ${n + 1}`));
      Object.assign(b, { page, sheetIndex: i });
      pagesBox.append(b);
      observer.observe(b);
    });
  });
  side.replaceChildren(
    el('div', { class: 'files', role: 'list' },
      el('h3', {}, `Files (${app.docs.length})`),
      app.docs.map((d, i) => el('button', {
        type: 'button', class: i === app.current ? 'active' : '', title: d.wb.name,
        onclick: () => i !== app.current && app.show(i),
      }, '▦ ', d.wb.name))),
    el('h3', {}, `Pages (${total})`),
    pagesBox,
  );
  pagesBox.scrollTop = top;
  highlight();
}
const schedule = (ms = 350) => { clearTimeout(timer); timer = setTimeout(build, ms); };

function toggle(value = !open) {
  open = value;
  side.hidden = !open;
  if (window.matchMedia('(min-width: 761px)').matches) localStorage.setItem('kira.pane', open ? 'open' : 'closed');
  build();
  app.updateRibbon();
  redraw();
}

export default function thumbnails() {
  side = $('#sidebar');
  side.hidden = !open;
  app.on('show', (doc) => { if (doc) { if (side.querySelector('.pages')) side.querySelector('.pages').scrollTop = 0; schedule(30); } });
  app.on('change', () => schedule());
  app.on('docs', () => schedule(30));
  app.on('theme', () => schedule(0));
  let frame;
  $('#stage').addEventListener('scroll', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(highlight); });
  app.on('select', () => highlight());
  app.ribbon({ tab: 'View', group: 'show', id: 'pane', label: '▤ Pages pane', title: 'Show or hide the page thumbnails', run: () => toggle(), active: () => open });
  const button = el('button', { id: 'paneToggle', type: 'button', title: 'Page thumbnails', ariaLabel: 'Page thumbnails', onclick: () => toggle() }, '▤');
  $('#topActions').prepend(button);
  app.on('show', (doc) => (button.hidden = !doc));
}

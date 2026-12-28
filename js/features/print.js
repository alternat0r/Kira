// Print or "Save as PDF", one A4 page per thumbnail.
import { app } from '../app.js';
import { $, el, modal, toast } from '../ui.js';
import { paginate, renderPage, paperSize } from '../core/pages.js';
import { geometry } from '../grid/geometry.js';
import { loadImage } from './images.js';

const MAX_PAGES = 200;

async function print() {
  app.emit('commit');
  const doc = app.doc;
  if (!doc) return;
  let choice = 'sheet';
  if (doc.wb.sheets.length > 1) {
    choice = await modal({
      title: 'Print', body: el('p', {}, 'What should be printed?'),
      buttons: [{ label: 'Cancel', value: null }, { label: 'Current sheet', value: 'sheet' }, { label: 'All sheets', value: 'all', primary: true }],
    });
    if (!choice) return;
  }
  const sheets = choice === 'all' ? doc.wb.sheets : [app.sheet];
  await Promise.all(sheets.flatMap((s) => s.images.map((i) => loadImage(i.src).ready.catch(() => {}))));
  doc.calc.warmUp();
  const jobs = sheets.flatMap((sheet) => paginate(sheet).pages.map((page) => ({ sheet, page })));
  if (jobs.length > MAX_PAGES) toast(`Only the first ${MAX_PAGES} of ${jobs.length} pages will be printed.`, 6000);
  const area = el('div', { id: 'printArea' });
  const canvas = document.createElement('canvas');
  for (const { sheet, page } of jobs.slice(0, MAX_PAGES)) {
    renderPage(canvas, doc, sheet, page, jobs.length > 40 ? 1.5 : 2.2, geometry(sheet));
    const paper = paperSize(sheet);
    const img = el('img', { src: canvas.toDataURL('image/png'), alt: '' });
    img.style.page = sheet.page.orientation === 'landscape' ? 'a4l' : 'a4p';
    img.style.width = `${paper.w / 96}in`;
    area.append(img);
  }
  document.body.append(area);
  await Promise.all([...area.children].map((i) => i.decode().catch(() => {})));
  const done = () => { area.remove(); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  window.print();
}

export default function printing() {
  app.ribbon(
    { tab: 'Page', group: 'print', id: 'print', label: '🖨 Print / PDF', title: 'Print or save as PDF (Ctrl+P)', run: print },
    { tab: 'File', group: 'io', id: 'pdf', label: '🖨 Print / PDF', run: print },
  );
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && app.doc) { e.preventDefault(); print(); }
  });
}

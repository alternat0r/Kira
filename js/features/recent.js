// The 20 most recent documents, saved automatically in this browser.
import { app } from '../app.js';
import { el, confirmBox, toast } from '../ui.js';
import { dbAll, dbGet, dbPut, dbDelete } from '../db.js';
import { renderPage, paginate, paperSize } from '../core/pages.js';
import { renderHome } from './home.js';
import { openWorkbook } from './files.js';

export const MAX_RECENT = 20;
const timers = new Map();

function thumbnail(doc) {
  try {
    const sheet = doc.wb.sheets[0];
    const canvas = document.createElement('canvas');
    doc.calc.warmUp();
    renderPage(canvas, doc, sheet, paginate(sheet).pages[0], 200 / paperSize(sheet).w);
    return canvas.toDataURL('image/png');
  } catch { return ''; }
}

export async function remember(doc) {
  clearTimeout(timers.get(doc));
  timers.delete(doc);
  if (doc.pristine && !doc.dirty) return; // never fill the list with untouched blank books
  try {
    await dbPut('recent', { id: doc.wb.id, name: doc.wb.name, updated: Date.now(), dirty: doc.dirty, thumb: thumbnail(doc), wb: doc.wb });
    const all = (await dbAll('recent')).sort((a, b) => b.updated - a.updated);
    for (const old of all.slice(MAX_RECENT)) {
      await dbDelete('recent', old.id);
      app.emit('forgotten', old.id);
    }
  } catch (e) {
    console.warn(e);
    toast('Kira could not keep a copy in this browser (storage may be full). Download your file to keep it.', 6000);
  }
}
const schedule = (doc) => {
  clearTimeout(timers.get(doc));
  timers.set(doc, setTimeout(() => remember(doc), 1200));
};

async function openRecent(id) {
  const i = app.docs.findIndex((d) => d.wb.id === id);
  if (i >= 0) return app.show(i);
  const item = await dbGet('recent', id);
  if (!item) return toast('That document is no longer stored.');
  openWorkbook(item.wb, { dirty: !!item.dirty });
}

async function section() {
  let items = [];
  try { items = (await dbAll('recent')).sort((a, b) => b.updated - a.updated); } catch { return null; }
  if (!items.length) return null;
  return el('section', { class: 'recent' },
    el('h2', {}, `Recent documents (${items.length}/${MAX_RECENT})`),
    el('div', { class: 'cards' }, items.map((item) => el('div', { class: 'card' },
      el('button', { class: 'open', title: `Open ${item.name}`, onclick: () => openRecent(item.id) },
        item.thumb ? el('img', { src: item.thumb, alt: '' }) : el('span', { class: 'noimg' }, '▦'),
        el('strong', {}, item.name),
        el('small', {}, new Date(item.updated).toLocaleString())),
      el('button', {
        class: 'forget', title: `Remove ${item.name} from recent`, ariaLabel: `Remove ${item.name}`,
        onclick: async () => {
          if (!(await confirmBox('Remove from recent', `Delete the copy of "${item.name}" kept in this browser, with its version history?`, 'Delete'))) return;
          await dbDelete('recent', item.id);
          app.emit('forgotten', item.id);
          renderHome();
        },
      }, '×')))));
}

export default function recent() {
  app.homeSections.push(section);
  app.on('change', (doc) => doc && schedule(doc));
  app.on('saved', (doc) => remember(doc));
  app.on('closing', (doc) => remember(doc));
  app.on('opened', (doc) => remember(doc));
  // reopening a file with the same name continues its entry (and history)
  app.openTransforms.push(async (wb) => {
    try {
      const same = (await dbAll('recent')).find((x) => x.name === wb.name && !app.docs.some((d) => d.wb.id === x.id));
      if (!same) return;
      wb.id = same.id;
      app.emit('replacing', same);
    } catch { /* storage unavailable */ }
  });
  addEventListener('pagehide', () => { for (const doc of timers.keys()) remember(doc); });
}

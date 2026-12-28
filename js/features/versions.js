// Versioning: named snapshots of each document, plus the app's own version number.
import { app } from '../app.js';
import { el, modal, promptBox, confirmBox, toast } from '../ui.js';
import { dbPut, dbDelete, dbByIndex } from '../db.js';
import { APP_VERSION } from '../version.js';
import { uid } from '../core/model.js';
import { openWorkbook } from './files.js';

const MAX_VERSIONS = 30;

export async function saveVersion(doc, label, wb = doc.wb) {
  await dbPut('versions', { docId: wb.id, ts: Date.now(), label, wb });
  const list = (await dbByIndex('versions', 'docId', wb.id)).sort((a, b) => b.ts - a.ts);
  for (const old of list.slice(MAX_VERSIONS)) await dbDelete('versions', old.id);
}

async function save() {
  app.emit('commit');
  const doc = app.doc;
  const label = await promptBox('Save a version', 'Name for this version', `Version of ${new Date().toLocaleString()}`);
  if (label === null) return;
  await saveVersion(doc, label.trim() || 'Untitled version');
  toast('Version saved.');
}

function restore(doc, version) {
  app.show(app.docs.indexOf(doc));
  const copy = structuredClone(version.wb);
  app.change(() => {
    // bring the stored sheets back as one undoable step
    app.wb.sheets = copy.sheets;
    app.wb.names = copy.names;
    app.wb.active = Math.min(copy.active, copy.sheets.length - 1);
  });
  doc.views = [];
  app.show(app.current);
}

async function history() {
  app.emit('commit');
  const doc = app.doc;
  const list = (await dbByIndex('versions', 'docId', doc.wb.id)).sort((a, b) => b.ts - a.ts);
  let close;
  const rows = list.map((v) => {
    const row = el('li', {},
      el('div', {}, el('strong', {}, v.label), el('small', {}, `${new Date(v.ts).toLocaleString()} · ${v.wb.sheets.length} sheet(s)`)),
      el('button', { type: 'button', onclick: async () => {
        if (!(await confirmBox('Restore version', `Replace the current content with "${v.label}"? You can undo this.`, 'Restore'))) return;
        close();
        restore(doc, v);
      } }, 'Restore'),
      el('button', { type: 'button', onclick: () => {
        close();
        const copy = structuredClone(v.wb);
        copy.id = uid();
        copy.name = `${copy.name} (${v.label})`.slice(0, 120);
        openWorkbook(copy, { dirty: true });
      } }, 'Open copy'),
      el('button', { type: 'button', ariaLabel: 'Delete version', onclick: async () => { await dbDelete('versions', v.id); row.remove(); } }, '🗑'));
    return row;
  });
  await modal({
    title: `Version history — ${doc.wb.name}`,
    body: rows.length ? el('ul', { class: 'versions' }, rows) : el('p', {}, 'No versions yet. Use "Save version" to keep a snapshot. Kira also saves one every time you download the file.'),
    onOpen: (_, c) => (close = c),
  });
}

export default function versions() {
  app.on('saved', (doc) => saveVersion(doc, 'Downloaded as .xlsx').catch(console.warn));
  app.on('replacing', (item) => saveVersion(null, 'Before reopening the file', item.wb).catch(console.warn));
  app.on('forgotten', async (docId) => {
    for (const v of await dbByIndex('versions', 'docId', docId)) await dbDelete('versions', v.id);
  });
  app.ribbon(
    { tab: 'File', group: 'versions', id: 'saveVersion', label: '🕘 Save version', title: 'Keep a snapshot of this document', run: save },
    { tab: 'File', group: 'versions', id: 'history', label: 'Version history', run: history },
    { tab: 'File', group: 'versions', node: el('span', { class: 'appversion', title: 'Kira version' }, `Kira v${APP_VERSION}`) },
  );
}

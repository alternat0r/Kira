// Multiple open documents: one tab each, every one can be closed.
import { app } from '../app.js';
import { $, el, confirmBox, promptBox } from '../ui.js';

export async function closeDoc(i) {
  app.emit('commit');
  const doc = app.docs[i];
  if (doc.dirty && !(await confirmBox('Close document', `"${doc.wb.name}" has changes you have not downloaded. Close it anyway?`, 'Close'))) return;
  app.emit('closing', doc);
  const current = app.doc;
  app.docs.splice(i, 1);
  app.current = -1;
  const next = current === doc ? Math.min(i, app.docs.length - 1) : app.docs.indexOf(current);
  app.show(next);
  app.emit('docs');
}

async function rename(doc) {
  const name = (await promptBox('Rename document', 'File name', doc.wb.name))?.trim();
  if (!name) return;
  doc.wb.name = name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  doc.pristine = false;
  doc.modified = Date.now();
  app.emit('change', doc);
  app.emit('docs');
}

function render() {
  const nav = $('#tabs');
  nav.replaceChildren(
    ...app.docs.map((doc, i) => el('div', { class: 'doctab' + (i === app.current ? ' active' : '') },
      el('button', {
        class: 'name', title: `${doc.wb.name} (double-click to rename)`,
        onclick: () => i !== app.current && app.show(i),
        ondblclick: () => rename(doc),
      }, (doc.dirty ? '• ' : '') + doc.wb.name),
      el('button', { class: 'close', title: `Close ${doc.wb.name}`, ariaLabel: `Close ${doc.wb.name}`, onclick: () => closeDoc(i) }, '×'))),
    el('button', { class: 'newtab', title: 'New spreadsheet', ariaLabel: 'New spreadsheet', onclick: () => app.newDoc() }, '＋'),
  );
  nav.querySelector('.doctab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.title = app.doc ? `${app.doc.wb.name} — Kira` : 'Kira — spreadsheets in your browser';
}

export default function documents() {
  app.on('docs', render);
  app.on('show', render);
  let dirty;
  app.on('change', (d) => { if (d && d.dirty !== dirty) { dirty = d.dirty; } render(); });
  app.on('goHome', () => app.show(-1));
  app.ribbon(
    { tab: 'File', group: 'doc', id: 'new', label: '＋ New', title: 'New spreadsheet (Alt+N)', run: () => app.newDoc() },
    { tab: 'File', group: 'doc', id: 'rename', label: 'Rename', run: () => rename(app.doc) },
    { tab: 'File', group: 'doc', id: 'close', label: '× Close', run: () => closeDoc(app.current) },
  );
  addEventListener('keydown', (e) => {
    if (e.altKey && e.code === 'KeyN') { e.preventDefault(); app.newDoc(); }
  });
  addEventListener('beforeunload', (e) => {
    if (app.docs.some((d) => d.dirty)) e.preventDefault();
  });
}

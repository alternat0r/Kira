// Cell comments and named ranges.
import { app } from '../app.js';
import { el, modal, promptBox, toast } from '../ui.js';
import { getCell, setCell, cellName, rangeName } from '../core/model.js';

async function comment() {
  const { r, c } = app.view, sh = app.sheet;
  const cell = getCell(sh, r, c);
  const text = el('textarea', { rows: 5, value: cell?.n || '' });
  const action = await modal({
    title: `Comment on ${cellName(r, c)}`,
    body: el('label', {}, 'Comment', text),
    buttons: [...(cell?.n ? [{ label: 'Delete', value: 'delete' }] : []), { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
  });
  if (!action) return;
  app.change(() => setCell(sh, r, c, { ...getCell(sh, r, c), n: action === 'delete' ? undefined : text.value.trim() || undefined }));
}

const absolute = () => {
  const s = app.sel;
  const sheet = /^\w+$/.test(app.sheet.name) ? app.sheet.name : `'${app.sheet.name.replace(/'/g, "''")}'`;
  return `${sheet}!` + rangeName(s).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');
};
const validName = (n) => /^[A-Za-z_][\w.]*$/.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) && !/^(true|false)$/i.test(n);

function define(name) {
  if (!validName(name)) return toast('Names start with a letter, have no spaces and cannot look like a cell address.');
  app.change(() => (app.wb.names = { ...app.wb.names, [name]: absolute() }));
  app.emit('select');
  toast(`Named ${rangeName(app.sel)} as "${name}".`);
}

async function manage() {
  const rows = Object.entries(app.wb.names).map(([name, ref]) => {
    const row = el('li', {}, el('div', {}, el('strong', {}, name), el('small', {}, ref)),
      el('button', { type: 'button', onclick: () => {
        app.change(() => { const next = { ...app.wb.names }; delete next[name]; app.wb.names = next; });
        row.remove();
      } }, 'Delete'));
    return row;
  });
  const action = await modal({
    title: 'Named ranges',
    body: rows.length ? el('ul', { class: 'versions' }, rows) : el('p', {}, 'No names yet. Select cells, then type a name in the name box (left of the formula bar).'),
    buttons: [{ label: 'Name the selection…', value: 'add' }, { label: 'Close', value: null }],
  });
  if (action !== 'add') return;
  const name = await promptBox('Name the selection', `Name for ${rangeName(app.sel)}`);
  if (name) define(name.trim());
}

export default function notes() {
  app.on('defineName', define);
  app.ribbon(
    { tab: 'Insert', group: 'note', id: 'comment', label: '💬 Comment', title: 'Add or edit a cell comment (Shift+F2)', run: comment },
    { tab: 'Formulas', group: 'names', id: 'names', label: '🏷 Named ranges', run: manage },
  );
  app.cellMenu.push((hit) => (hit.area === 'cell' ? [{ label: getCell(app.sheet, app.view.r, app.view.c)?.n ? 'Edit comment…' : 'Add comment…', hint: 'Shift+F2', run: comment }] : []));
  addEventListener('keydown', (e) => {
    if (e.shiftKey && e.key === 'F2' && app.doc && !document.querySelector('dialog[open]')) { e.preventDefault(); e.stopPropagation(); comment(); }
  }, true);
}

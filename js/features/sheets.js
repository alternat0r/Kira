// Worksheet tabs: add, rename, reorder, duplicate, delete.
import { app } from '../app.js';
import { $, el, popup, promptBox, confirmBox, toast } from '../ui.js';
import { newSheet, uniqueSheetName, setCell, unkey } from '../core/model.js';
import { tokenize } from '../core/formula.js';
import { layout, commitEdit, grid } from '../grid/view.js';

const stage = () => $('#stage');

export function gotoSheet(i) {
  if ($('#cellEditor').value[0] !== '=') commitEdit(); // keep a formula open to pick cells on other sheets
  const old = app.view;
  old.sx = stage().scrollLeft;
  old.sy = stage().scrollTop;
  app.wb.active = i;
  const v = app.view;
  layout();
  stage().scrollLeft = v.sx;
  stage().scrollTop = v.sy;
  app.emit('select');
  app.emit('sheet');
  render();
}

function add() {
  app.change(() => {
    app.wb.sheets = [...app.wb.sheets, newSheet(uniqueSheetName(app.wb))];
    app.wb.active = app.wb.sheets.length - 1;
  });
  gotoSheet(app.wb.active);
}

async function rename(i) {
  const sh = app.wb.sheets[i];
  const name = (await promptBox('Rename sheet', 'Name', sh.name))?.trim();
  if (!name || name === sh.name) return;
  if (name.length > 31 || /[\\/?*[\]:]/.test(name)) return toast('A sheet name is at most 31 characters without \\ / ? * [ ] :');
  if (app.wb.sheets.some((s) => s !== sh && s.name.toLowerCase() === name.toLowerCase())) return toast('That name is already used.');
  const old = sh.name;
  app.change(() => {
    // rewrite formulas that mention the old name
    const quoted = /^[A-Za-z_]\w*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
    const rewrite = (f) => {
      try {
        return tokenize(f).map((t) =>
          t.type === 'ref' && t.sheet?.replace(/^'|'$/g, '').toLowerCase() === old.toLowerCase() ? quoted + '!' + t.ref : t.text).join('');
      } catch { return f; }
    };
    for (const s of app.wb.sheets) {
      for (const [k, cell] of s.cells) {
        if (!cell.f) continue;
        const f = rewrite(cell.f);
        if (f !== cell.f) setCell(s, ...unkey(k), { ...cell, f });
      }
      s.charts = s.charts.map((c) => ({ ...c, range: rewrite(c.range) }));
    }
    for (const k in app.wb.names) app.wb.names[k] = rewrite(app.wb.names[k]);
    sh.name = name;
  });
  render();
}

async function remove(i) {
  if (app.wb.sheets.length === 1) return toast('A workbook needs at least one sheet.');
  const sh = app.wb.sheets[i];
  if (sh.cells.size && !(await confirmBox('Delete sheet', `Delete "${sh.name}" and everything on it?`, 'Delete'))) return;
  app.change(() => {
    app.wb.sheets = app.wb.sheets.filter((s) => s !== sh);
    app.wb.active = Math.min(i, app.wb.sheets.length - 1);
  });
  app.doc.views.splice(i, 1);
  gotoSheet(app.wb.active);
}

function duplicate(i) {
  const copy = structuredClone(app.wb.sheets[i]);
  copy.name = uniqueSheetName(app.wb, copy.name);
  app.change(() => {
    const list = [...app.wb.sheets];
    list.splice(i + 1, 0, copy);
    app.wb.sheets = list;
    app.wb.active = i + 1;
  });
  app.doc.views.splice(i + 1, 0, undefined);
  gotoSheet(i + 1);
}

function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= app.wb.sheets.length) return;
  app.change(() => {
    const list = [...app.wb.sheets];
    [list[i], list[j]] = [list[j], list[i]];
    app.wb.sheets = list;
    app.wb.active = j;
  });
  [app.doc.views[i], app.doc.views[j]] = [app.doc.views[j], app.doc.views[i]];
  render();
}

function render() {
  const box = $('#sheetTabs');
  if (!app.doc) return box.replaceChildren();
  box.replaceChildren(
    el('button', { title: 'Add sheet', ariaLabel: 'Add sheet', onclick: add }, '＋'),
    ...app.wb.sheets.map((sh, i) => el('button', {
      class: i === app.wb.active ? 'active' : '',
      title: 'Double-click to rename, right-click for more',
      onclick: () => i !== app.wb.active && gotoSheet(i),
      ondblclick: () => rename(i),
      oncontextmenu: (e) => {
        e.preventDefault();
        popup(e.clientX, e.clientY, [
          { label: 'Rename…', run: () => rename(i) },
          { label: 'Duplicate', run: () => duplicate(i) },
          { label: 'Move left', run: () => move(i, -1), disabled: i === 0 },
          { label: 'Move right', run: () => move(i, 1), disabled: i === app.wb.sheets.length - 1 },
          '-',
          { label: 'Delete', run: () => remove(i) },
        ]);
      },
    }, sh.name)),
  );
}

export default function sheets() {
  app.on('show', render);
  app.on('change', render);
  app.on('gotoSheet', gotoSheet);
  grid.keys.push((e) => {
    if (!(e.ctrlKey || e.altKey) || (e.key !== 'PageDown' && e.key !== 'PageUp')) return false;
    const i = app.wb.active + (e.key === 'PageDown' ? 1 : -1);
    if (i >= 0 && i < app.wb.sheets.length) gotoSheet(i);
    return true;
  });
}

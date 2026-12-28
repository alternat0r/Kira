// Insert / delete / hide / resize rows and columns, merge cells and freeze panes.
import { app } from '../app.js';
import { confirmBox, popup, promptBox } from '../ui.js';
import { getCell, setCell, overlaps, usedExtent, DEF_COL_W, DEF_ROW_H, MAX_ROWS, MAX_COLS } from '../core/model.js';
import { shiftLines } from '../core/structure.js';
import { autofit, moveTo, redraw } from '../grid/view.js';

const wholeRows = () => app.sel.c2 - app.sel.c1 >= MAX_COLS - 1;
const wholeCols = () => app.sel.r2 - app.sel.r1 >= MAX_ROWS - 1;

function insert(axis, after) {
  const s = app.sel;
  const [lo, hi] = axis === 'r' ? [s.r1, s.r2] : [s.c1, s.c2];
  const n = Math.min(hi - lo + 1, 1000);
  app.change(() => shiftLines(app.wb, app.sheet, axis, after ? hi + 1 : lo, n));
}
function remove(axis) {
  const s = app.sel;
  const [lo, hi] = axis === 'r' ? [s.r1, s.r2] : [s.c1, s.c2];
  app.change(() => shiftLines(app.wb, app.sheet, axis, lo, -(hi - lo + 1)));
  moveTo(app.view.r, app.view.c);
}
function hide(axis, value) {
  const s = app.sel, sh = app.sheet;
  const map = axis === 'r' ? sh.hiddenRows : sh.hiddenCols;
  let [lo, hi] = axis === 'r' ? [s.r1, s.r2] : [s.c1, s.c2];
  app.change(() => {
    if (value) {
      const u = usedExtent(sh);
      hi = Math.min(hi, Math.max(lo, (axis === 'r' ? u.r : u.c) + 200));
      for (let i = lo; i <= hi; i++) map[i] = true;
    } else for (const i in map) if (+i >= lo - 1 && +i <= hi + 1) delete map[i];
  });
}
async function setSize(axis) {
  const s = app.sel, sh = app.sheet;
  const map = () => (axis === 'r' ? sh.rowH : sh.colW);
  const [lo, hi] = axis === 'r' ? [s.r1, s.r2] : [s.c1, s.c2];
  const cur = map()[lo] ?? (axis === 'r' ? DEF_ROW_H : DEF_COL_W);
  const text = await promptBox(axis === 'r' ? 'Row height' : 'Column width', 'Pixels', String(cur));
  const n = Math.round(Number(text));
  if (!text || !(n >= 4 && n <= 2000)) return;
  app.change(() => { for (let i = lo; i <= Math.min(hi, lo + 5000); i++) map()[i] = n; });
}

export async function merge(center = true) {
  const s = app.sel, sh = app.sheet;
  if (sh.merges.some((m) => overlaps(m, s))) {
    app.change(() => (sh.merges = sh.merges.filter((m) => !overlaps(m, s))));
    return moveTo(app.view.r, app.view.c);
  }
  if (s.r1 === s.r2 && s.c1 === s.c2) return;
  if (wholeRows() || wholeCols()) return;
  const filled = [];
  for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) {
    const x = getCell(sh, r, c);
    if (x && (x.f || (x.v ?? '') !== '')) filled.push([r, c, x]);
  }
  if (filled.length > 1 && !(await confirmBox('Merge cells', 'Only the first value will be kept.', 'Merge'))) return;
  app.change(() => {
    const first = filled[0]?.[2];
    for (const [r, c, x] of filled) setCell(sh, r, c, { s: x.s });
    const top = getCell(sh, s.r1, s.c1);
    const style = { ...top?.s, ...(center ? { h: 'center', v: 'middle' } : {}) };
    setCell(sh, s.r1, s.c1, { v: first?.v, f: first?.f, n: first?.n, s: Object.keys(style).length ? style : undefined });
    sh.merges = [...sh.merges, { ...s }];
  });
  moveTo(s.r1, s.c1);
}

function freeze(r, c) {
  app.change(() => (app.sheet.freeze = { r, c }));
}

export default function structure() {
  const menuAt = (e, items) => {
    const b = e.currentTarget.getBoundingClientRect();
    popup(b.left, b.bottom, items);
  };
  const rowItems = () => [
    { label: 'Insert rows above', run: () => insert('r') },
    { label: 'Insert rows below', run: () => insert('r', true) },
    { label: 'Delete rows', run: () => remove('r') },
    { label: 'Hide rows', run: () => hide('r', true) },
    { label: 'Unhide rows', run: () => hide('r', false) },
    { label: 'Row height…', run: () => setSize('r') },
  ];
  const colItems = () => [
    { label: 'Insert columns left', run: () => insert('c') },
    { label: 'Insert columns right', run: () => insert('c', true) },
    { label: 'Delete columns', run: () => remove('c') },
    { label: 'Hide columns', run: () => hide('c', true) },
    { label: 'Unhide columns', run: () => hide('c', false) },
    { label: 'Column width…', run: () => setSize('c') },
    { label: 'Autofit column', run: () => autofit('col', app.sel.c1) },
  ];
  app.ribbon(
    { tab: 'Home', group: 'cells', id: 'merge', label: '⇔ Merge', title: 'Merge and centre (again to unmerge)', run: () => merge() },
    { tab: 'Home', group: 'cells', id: 'rows', label: 'Rows ▾', run: (e) => menuAt(e, rowItems()) },
    { tab: 'Home', group: 'cells', id: 'cols', label: 'Columns ▾', run: (e) => menuAt(e, colItems()) },
    { tab: 'View', group: 'freeze', id: 'freeze', label: 'Freeze panes', title: 'Keep rows above and columns left of the selected cell visible', run: () => freeze(app.view.r, app.view.c) },
    { tab: 'View', group: 'freeze', id: 'freezeRow', label: 'Freeze top row', run: () => freeze(1, 0) },
    { tab: 'View', group: 'freeze', id: 'freezeCol', label: 'Freeze first column', run: () => freeze(0, 1) },
    { tab: 'View', group: 'freeze', id: 'unfreeze', label: 'Unfreeze', run: () => freeze(0, 0) },
    { tab: 'View', group: 'show', id: 'gridlines', label: '# Gridlines', title: 'Show or hide gridlines', run: () => { app.change(() => (app.sheet.hideGrid = !app.sheet.hideGrid)); redraw(); }, active: () => !app.sheet.hideGrid },
  );
  app.cellMenu.push((hit) => {
    if (hit.area === 'row') return rowItems();
    if (hit.area === 'col') return colItems();
    return [
      { label: 'Insert row above', run: () => insert('r') },
      { label: 'Insert column left', run: () => insert('c') },
      { label: 'Delete row', run: () => remove('r') },
      { label: 'Delete column', run: () => remove('c') },
    ];
  });
}

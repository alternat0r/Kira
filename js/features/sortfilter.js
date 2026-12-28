// Sorting and AutoFilter.
import { app } from '../app.js';
import { el, modal, toast } from '../ui.js';
import { getCell, setCell, usedExtent, colName, inRange, overlaps, MAX_ROWS, MAX_COLS } from '../core/model.js';
import { compare, shiftFormula, FErr } from '../core/formula.js';
import { formatValue } from '../core/format.js';
import { grid, redraw } from '../grid/view.js';

/** The data block to sort/filter: the table under the cursor, the selection, or the used area. */
function dataRange() {
  const sh = app.sheet, sel = app.sel, u = usedExtent(sh);
  const table = sh.tables.find((t) => inRange(t, app.view.r, app.view.c));
  if (table) return { r1: table.r1, c1: table.c1, r2: table.r2 - (table.total ? 1 : 0), c2: table.c2, header: table.header };
  if (sel.r1 !== sel.r2) return { r1: sel.r1, c1: sel.c1, r2: Math.min(sel.r2, u.r), c2: sel.c2 - sel.c1 >= MAX_COLS - 1 ? u.c : sel.c2 };
  if (sh.filter) return { ...sh.filter, header: true };
  return u.r < 0 ? null : { r1: 0, c1: 0, r2: u.r, c2: u.c };
}
function looksLikeHeader(g) {
  if (g.header !== undefined) return g.header;
  if (g.r2 <= g.r1) return false;
  let text = 0, different = false;
  for (let c = g.c1; c <= g.c2; c++) {
    const a = app.calc.value(app.sheet, g.r1, c), b = app.calc.value(app.sheet, g.r1 + 1, c);
    if (typeof a === 'string') text++;
    if (typeof a !== typeof b) different = true;
  }
  return text === g.c2 - g.c1 + 1 && (different || !!getCell(app.sheet, g.r1, g.c1)?.s?.b);
}

export function sortRange(g, keys, header) {
  const sh = app.sheet;
  const first = g.r1 + (header ? 1 : 0);
  if (first >= g.r2) return;
  if (sh.merges.some((m) => overlaps(m, { ...g, r1: first }))) return toast('Unmerge cells before sorting.');
  const rows = [];
  for (let r = first; r <= g.r2; r++) {
    rows.push({
      r,
      values: keys.map((k) => app.calc.value(sh, r, k.col)),
      cells: Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => getCell(sh, r, g.c1 + i)),
    });
  }
  const blank = (v) => v === null || v === '';
  rows.sort((a, b) => {
    for (let i = 0; i < keys.length; i++) {
      const x = a.values[i], y = b.values[i];
      if (blank(x) || blank(y)) { if (blank(x) !== blank(y)) return blank(x) ? 1 : -1; continue; }
      const d = x instanceof FErr || y instanceof FErr ? (x instanceof FErr) - (y instanceof FErr) : compare(x, y);
      if (d) return keys[i].desc ? -d : d;
    }
    return a.r - b.r;
  });
  app.change(() => rows.forEach((row, i) => {
    const r = first + i;
    row.cells.forEach((cell, j) => setCell(sh, r, g.c1 + j, cell?.f && r !== row.r ? { ...cell, f: shiftFormula(cell.f, r - row.r, 0) } : cell));
  }));
}

function quickSort(desc) {
  const g = dataRange();
  if (!g) return;
  const col = Math.min(Math.max(app.view.c, g.c1), g.c2);
  sortRange(g, [{ col, desc }], looksLikeHeader(g));
}

async function customSort() {
  const g = dataRange();
  if (!g) return toast('There is nothing to sort.');
  const header = el('input', { type: 'checkbox', checked: looksLikeHeader(g) });
  const options = () => Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => {
    const c = g.c1 + i, v = app.calc.value(app.sheet, g.r1, c);
    return el('option', { value: c }, header.checked && v !== null ? String(v) : `Column ${colName(c)}`);
  });
  const levels = [0, 1, 2].map((i) => {
    const col = el('select', {}, i ? el('option', { value: '' }, '(none)') : '', options());
    const dir = el('select', {}, el('option', { value: 'asc' }, 'A → Z, smallest first'), el('option', { value: 'desc' }, 'Z → A, largest first'));
    return { col, dir, node: el('label', {}, i ? 'Then by' : 'Sort by', col, dir) };
  });
  const ok = await modal({
    title: 'Sort',
    body: [el('label', { class: 'row' }, header, 'My data has headers'), levels.map((l) => l.node)],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Sort', value: true, primary: true }],
  });
  if (ok) sortRange(g, levels.filter((l) => l.col.value !== '').map((l) => ({ col: +l.col.value, desc: l.dir.value === 'desc' })), header.checked);
}

// ---- filter ----
const textAt = (sh, r, c) => {
  const v = app.calc.value(sh, r, c);
  return v?.code ?? formatValue(v, getCell(sh, r, c)?.s?.nf).text;
};

function applyFilter(filter) {
  const sh = app.sheet;
  const hidden = {};
  const u = usedExtent(sh);
  const last = Math.max(filter.r2, Math.min(u.r, MAX_ROWS - 1));
  for (let r = filter.r1 + 1; r <= last; r++)
    if (Object.entries(filter.cols).some(([c, excluded]) => excluded.includes(textAt(sh, r, +c)))) hidden[r] = true;
  app.change(() => (sh.filter = { ...filter, r2: last, hidden }));
}

function toggleFilter() {
  const sh = app.sheet;
  if (sh.filter) return app.change(() => (sh.filter = null));
  const g = dataRange();
  if (!g) return toast('Add some data with a header row first.');
  app.change(() => (sh.filter = { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, cols: {}, hidden: {} }));
}

async function filterDialog(col) {
  const sh = app.sheet, f = sh.filter;
  const excluded = new Set(f.cols[col] || []);
  const values = new Map();
  const u = usedExtent(sh);
  for (let r = f.r1 + 1; r <= Math.max(f.r2, u.r); r++) {
    const t = textAt(sh, r, col);
    values.set(t, app.calc.value(sh, r, col));
  }
  const items = [...values].sort((a, b) => { try { return compare(a[1], b[1]); } catch { return 0; } }).slice(0, 2000).map(([t]) => {
    const box = el('input', { type: 'checkbox', checked: !excluded.has(t) });
    return { t, box, node: el('label', { class: 'row' }, box, t === '' ? '(Blanks)' : t) };
  });
  const search = el('input', { type: 'search', placeholder: 'Search values' });
  const all = el('input', { type: 'checkbox', checked: !excluded.size });
  search.oninput = () => items.forEach((i) => (i.node.hidden = !i.t.toLowerCase().includes(search.value.toLowerCase())));
  all.onchange = () => items.forEach((i) => { if (!i.node.hidden) i.box.checked = all.checked; });
  const action = await modal({
    title: `Filter: ${textAt(sh, f.r1, col) || 'Column ' + colName(col)}`,
    body: [
      search, el('label', { class: 'row' }, all, el('b', {}, 'Select all')),
      el('div', { class: 'filterlist' }, items.map((i) => i.node)),
    ],
    buttons: [{ label: 'Sort A→Z', value: 'asc' }, { label: 'Sort Z→A', value: 'desc' }, { label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', primary: true }],
  });
  if (action === 'asc' || action === 'desc') return sortRange({ r1: f.r1, c1: f.c1, r2: Math.max(f.r2, u.r), c2: f.c2 }, [{ col, desc: action === 'desc' }], true);
  if (action !== 'ok') return;
  const cols = { ...f.cols };
  const out = items.filter((i) => !i.box.checked).map((i) => i.t);
  if (out.length) cols[col] = out; else delete cols[col];
  applyFilter({ ...f, cols });
}

const BTN = 15;
export default function sortfilter() {
  grid.painters.push((g, env, { accent }) => {
    const f = env.sheet.filter;
    if (!f || f.r1 < env.r1 || f.r1 > env.r2) return;
    for (let c = Math.max(f.c1, env.c1); c <= Math.min(f.c2, env.c2); c++) {
      if (!env.geo.col.size(c)) continue;
      const x = env.geo.col.offset(c + 1) - BTN - 2, y = env.geo.row.offset(f.r1 + 1) - BTN - 3;
      const on = !!f.cols[c];
      g.fillStyle = on ? accent : '#f0f6e8';
      g.fillRect(x, y, BTN, BTN);
      g.strokeStyle = accent;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, BTN - 1, BTN - 1);
      g.fillStyle = on ? '#fff' : accent;
      g.beginPath();
      g.moveTo(x + 3.5, y + 5.5);
      g.lineTo(x + BTN - 3.5, y + 5.5);
      g.lineTo(x + BTN / 2, y + BTN - 4);
      g.fill();
    }
  });
  const buttonAt = (hit) => {
    const f = app.sheet.filter;
    if (!f || hit.area !== 'cell' || hit.r !== f.r1 || hit.c < f.c1 || hit.c > f.c2) return null;
    const right = grid.geo.col.offset(hit.c + 1), bottom = grid.geo.row.offset(f.r1 + 1);
    return hit.x >= right - BTN - 3 && hit.y >= bottom - BTN - 4 ? hit.c : null;
  };
  grid.cursors.push((hit) => buttonAt(hit) !== null && 'pointer');
  grid.dragLayers.push((hit) => {
    const col = buttonAt(hit);
    return col === null ? null : { up: () => filterDialog(col) };
  });
  app.ribbon(
    { tab: 'Data', group: 'sort', id: 'sortAsc', label: 'A→Z', title: 'Sort ascending by the current column', run: () => quickSort(false) },
    { tab: 'Data', group: 'sort', id: 'sortDesc', label: 'Z→A', title: 'Sort descending by the current column', run: () => quickSort(true) },
    { tab: 'Data', group: 'sort', id: 'sort', label: '⇅ Sort…', title: 'Sort by several columns', run: customSort },
    { tab: 'Data', group: 'filter', id: 'filter', label: '⏷ Filter', title: 'Turn filter buttons on or off', run: toggleFilter, active: () => !!app.sheet.filter },
    { tab: 'Data', group: 'filter', id: 'clearFilter', label: 'Clear filter', run: () => app.sheet.filter && applyFilter({ ...app.sheet.filter, cols: {} }) },
  );
  app.cellMenu.push((hit) => (hit.area === 'cell' ? [
    { label: 'Sort A → Z', run: () => quickSort(false) },
    { label: 'Sort Z → A', run: () => quickSort(true) },
  ] : []));
  app.on('sheet', redraw);
}

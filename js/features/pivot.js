// Pivot summary: group rows by one or two columns and total another, onto a new sheet.
import { app } from '../app.js';
import { el, modal, toast } from '../ui.js';
import { newSheet, uniqueSheetName, usedExtent, setCell, colName, inRange } from '../core/model.js';
import { compare } from '../core/formula.js';
import { gotoSheet } from './sheets.js';

export function summarise(rows, rowKey, colKey, valueCol, how) {
  const add = (bucket, v) => {
    if (v === null || v === '') return;
    bucket.count++;
    if (typeof v !== 'number') return;
    bucket.n++;
    bucket.sum += v;
    bucket.min = Math.min(bucket.min, v);
    bucket.max = Math.max(bucket.max, v);
  };
  const empty = () => ({ count: 0, n: 0, sum: 0, min: Infinity, max: -Infinity });
  const result = (b) => !b || !b.count ? null
    : how === 'count' ? b.count : how === 'sum' ? b.sum : !b.n ? null : how === 'average' ? b.sum / b.n : how === 'min' ? b.min : b.max;
  const cells = new Map(), rowKeys = new Map(), colKeys = new Map();
  const bucket = (k) => { let b = cells.get(k); if (!b) cells.set(k, (b = empty())); return b; };
  for (const row of rows) {
    const r = row[rowKey] ?? '(blank)', c = colKey === null ? '' : row[colKey] ?? '(blank)';
    rowKeys.set(String(r), r);
    colKeys.set(String(c), c);
    for (const k of [`${r}\u0000${c}`, `${r}\u0000\u0001`, `\u0001\u0000${c}`, '\u0001\u0000\u0001']) add(bucket(k), row[valueCol]);
  }
  const order = (m) => [...m.values()].sort((a, b) => { try { return compare(a, b); } catch { return 0; } });
  return { rows: order(rowKeys), cols: order(colKeys), get: (r, c) => result(cells.get(`${r ?? '\u0001'}\u0000${c ?? '\u0001'}`)) };
}

async function pivot() {
  const sh = app.sheet, u = usedExtent(sh);
  const table = sh.tables.find((t) => inRange(t, app.view.r, app.view.c));
  const sel = app.sel;
  const g = table ? { ...table, r2: table.r2 - (table.total ? 1 : 0) }
    : sel.r2 > sel.r1 ? { r1: sel.r1, c1: sel.c1, r2: Math.min(sel.r2, u.r), c2: Math.min(sel.c2, u.c) }
    : { r1: 0, c1: 0, r2: u.r, c2: u.c };
  if (g.r2 <= g.r1) return toast('A pivot summary needs a header row and some data.');
  const headers = [];
  for (let c = g.c1; c <= g.c2; c++) headers.push(String(app.calc.value(sh, g.r1, c) ?? `Column ${colName(c)}`));
  const select = (extra) => el('select', {}, extra ? el('option', { value: '' }, extra) : '', headers.map((h, i) => el('option', { value: i }, h)));
  const rowSel = select(), colSel = select('(none)'), valSel = select();
  valSel.value = String(headers.length - 1);
  const how = el('select', {}, ['sum', 'count', 'average', 'min', 'max'].map((v) => el('option', { value: v }, v[0].toUpperCase() + v.slice(1))));
  const ok = await modal({
    title: 'Pivot summary',
    body: [el('label', {}, 'Rows', rowSel), el('label', {}, 'Columns', colSel), el('label', {}, 'Values', valSel), el('label', {}, 'Summarise by', how)],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Create', value: true, primary: true }],
  });
  if (!ok) return;
  const rows = [];
  for (let r = g.r1 + 1; r <= g.r2; r++) rows.push(headers.map((_, i) => app.calc.value(sh, r, g.c1 + i)));
  const colKey = colSel.value === '' ? null : +colSel.value;
  const p = summarise(rows, +rowSel.value, colKey, +valSel.value, how.value);
  if (p.cols.length > 200) return toast('Too many distinct values for columns. Pick a different field.');

  const out = newSheet(uniqueSheetName(app.wb, 'Pivot'));
  app.change(() => {
    app.wb.sheets = [...app.wb.sheets, out];
    app.wb.active = app.wb.sheets.length - 1;
    const bold = { b: true };
    const num = how.value === 'count' ? undefined : { nf: '#,##0.00' };
    const title = `${how.value[0].toUpperCase() + how.value.slice(1)} of ${headers[+valSel.value]}`;
    const cols = colKey === null ? [] : p.cols;
    [headers[+rowSel.value], ...cols.map(String), colKey === null ? title : 'Total'].forEach((t, c) => setCell(out, 0, c, { v: t, s: bold }));
    [...p.rows, null].forEach((key, i) => {
      const total = key === null;
      setCell(out, i + 1, 0, { v: total ? 'Total' : key, s: total ? bold : undefined });
      [...cols, null].forEach((col, j) => {
        const v = p.get(key === null ? null : String(key), colKey === null || col === null ? null : String(col));
        if (v !== null) setCell(out, i + 1, j + 1, { v, s: total || col === null ? { ...num, ...bold } : num });
      });
    });
    const width = cols.length + 1;
    for (let c = 0; c <= width; c++) out.colW[c] = 130;
    out.tables = [{ id: 'pivot' + Date.now(), r1: 0, c1: 0, r2: p.rows.length + 1, c2: width, style: 'TableStyleMedium7', header: true, banded: true, total: false }];
  });
  gotoSheet(app.wb.active);
}

export default function pivotFeature() {
  app.ribbon({ tab: 'Data', group: 'tools', id: 'pivot', label: '∑ Pivot summary', title: 'Summarise data by category on a new sheet', run: pivot });
}

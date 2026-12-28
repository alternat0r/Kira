// Tables with preset styles (names match Excel's so they survive a round trip).
import { app } from '../app.js';
import { el, modal, toast } from '../ui.js';
import { uid, overlaps, usedExtent, getCell, inRange, rangeName, parseRange, setCell, MAX_ROWS, MAX_COLS, colName } from '../core/model.js';
import { styleHooks } from '../grid/render.js';

// [excel name, label, header fill, header text, band fill, line colour]
export const TABLE_STYLES = [
  ['TableStyleLight1', 'Plain', null, null, '#ececec', '#555555'],
  ['TableStyleLight2', 'Sky lines', null, '#1f4e79', '#ddebf7', '#5b9bd5'],
  ['TableStyleLight7', 'Sand lines', null, '#7f6000', '#fff2cc', '#d6a300'],
  ['TableStyleMedium2', 'Ocean', '#2f6db5', '#ffffff', '#dce8f7', '#9cbce4'],
  ['TableStyleMedium3', 'Terracotta', '#c55a2d', '#ffffff', '#fbe5da', '#f0b79b'],
  ['TableStyleMedium4', 'Slate', '#6b6f76', '#ffffff', '#ececee', '#c4c6ca'],
  ['TableStyleMedium5', 'Kunyit', '#d98a00', '#ffffff', '#fdf0d0', '#f2c766'],
  ['TableStyleMedium6', 'Nila', '#3d4db0', '#ffffff', '#e1e5f7', '#a9b2e3'],
  ['TableStyleMedium7', 'Pandan', '#3c8a4a', '#ffffff', '#e0f2e3', '#a5d3ad'],
  ['TableStyleMedium9', 'Plum', '#5b2a86', '#ffffff', '#efe4fb', '#c6a6e6'],
  ['TableStyleDark2', 'Night', '#262626', '#ffffff', '#d9d9d9', '#8c8c8c'],
  ['TableStyleDark9', 'Hibiscus', '#9e1f45', '#ffffff', '#f9dde5', '#e79ab1'],
];
const byName = (n) => TABLE_STYLES.find((s) => s[0] === n) || TABLE_STYLES[3];

styleHooks.push(({ sheet }) => (r, c) => {
  const t = sheet.tables.find((x) => inRange(x, r, c));
  if (!t) return null;
  const [, , head, headText, band, line] = byName(t.style);
  const s = { bb: `1 ${line}` };
  if (t.header && r === t.r1) {
    s.b = true;
    if (head) s.fill = head;
    if (headText) s.color = headText;
    if (!head) s.bb = `2 ${line}`;
    return s;
  }
  const first = t.r1 + (t.header ? 1 : 0);
  if (t.total && r === t.r2) { s.b = true; s.bt = `2 ${line}`; return s; }
  if (t.banded && (r - first) % 2 === 0) s.fill = band;
  if (t.firstCol && c === t.c1) s.b = true;
  return s;
});

const tableAt = (r, c) => app.sheet.tables.find((t) => inRange(t, r, c));

/** Grow the selection to the surrounding block of data. */
function currentRegion() {
  const sel = app.sel, sh = app.sheet;
  if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) {
    const u = usedExtent(sh);
    return { ...sel, r2: sel.r2 - sel.r1 >= MAX_ROWS - 1 ? Math.max(u.r, sel.r1) : sel.r2, c2: sel.c2 - sel.c1 >= MAX_COLS - 1 ? Math.max(u.c, sel.c1) : sel.c2 };
  }
  const filled = (r, c) => r >= 0 && c >= 0 && !!(getCell(sh, r, c)?.f || (getCell(sh, r, c)?.v ?? '') !== '');
  let g = { r1: sel.r1, r2: sel.r1, c1: sel.c1, c2: sel.c1 }, grew = true;
  while (grew) {
    grew = false;
    for (const [k, d] of [['r1', -1], ['r2', 1], ['c1', -1], ['c2', 1]]) {
      const rowSide = k[0] === 'r';
      const i = g[k] + d;
      const [a, b] = rowSide ? [g.c1 - 1, g.c2 + 1] : [g.r1 - 1, g.r2 + 1];
      for (let j = a; j <= b; j++) if (filled(rowSide ? i : j, rowSide ? j : i)) { g[k] = i; grew = true; break; }
    }
  }
  return g;
}

function swatch([name, label, head, headText, band, line]) {
  const rows = [0, 1, 2, 3].map((i) => {
    const bg = i === 0 ? head || '#ffffff' : i % 2 ? band : '#ffffff';
    const fg = i === 0 ? headText || '#222222' : '#444444';
    return `<div style="background:${bg};color:${fg};border-bottom:1px solid ${line};font-weight:${i ? 400 : 700}">${i ? '12&nbsp;&nbsp;34' : 'Aa&nbsp;&nbsp;Bb'}</div>`;
  }).join('');
  return { name, label, html: `<div class="swatch">${rows}</div><span>${label}</span>` };
}

/** Gallery dialog. Resolves with {style, header, banded, total, firstCol, range} or {remove: true}. */
function tableDialog(table, range) {
  let style = table?.style || 'TableStyleMedium9';
  const gallery = el('div', { class: 'gallery', role: 'listbox' });
  const paintGallery = () => gallery.replaceChildren(...TABLE_STYLES.map(swatch).map((s) => el('button', {
    type: 'button', role: 'option', class: s.name === style ? 'active' : '', ariaSelected: String(s.name === style),
    html: s.html, onclick: () => { style = s.name; paintGallery(); },
  })));
  paintGallery();
  const rangeInput = el('input', { value: rangeName(range) });
  const check = (label, value) => {
    const box = el('input', { type: 'checkbox', checked: value });
    return [el('label', { class: 'row' }, box, label), box];
  };
  const [headerL, header] = check('First row is a header', table ? table.header : true);
  const [bandedL, banded] = check('Banded rows', table ? table.banded : true);
  const [totalL, total] = check(table ? 'Last row is a totals row' : 'Add a totals row', table?.total || false);
  const [firstL, firstCol] = check('Bold first column', table?.firstCol || false);
  return modal({
    title: table ? 'Edit table' : 'Insert table',
    wide: true,
    body: [el('label', {}, 'Data range', rangeInput), gallery, el('div', { class: 'checks' }, headerL, bandedL, totalL, firstL)],
    buttons: [
      ...(table ? [{ label: 'Convert to normal cells', value: 'remove' }] : []),
      { label: 'Cancel', value: null },
      { label: table ? 'Apply' : 'Insert table', value: 'ok', primary: true },
    ],
  }).then((v) => {
    if (v === 'remove') return { remove: true };
    if (v !== 'ok') return null;
    const g = parseRange(rangeInput.value.replace(/\$/g, ''));
    if (!g) { toast('That range is not valid.'); return null; }
    return { range: g, style, header: header.checked, banded: banded.checked, total: total.checked, firstCol: firstCol.checked };
  });
}

function addTotals(sh, t) {
  // put a fresh row under the data with a sum for every numeric column
  const r = t.r2 + 1;
  for (let c = t.c1; c <= t.c2; c++) {
    if (getCell(sh, r, c)?.v !== undefined || getCell(sh, r, c)?.f) return false;
  }
  const first = t.r1 + (t.header ? 1 : 0);
  let labelled = false;
  for (let c = t.c1; c <= t.c2; c++) {
    let numeric = false;
    for (let y = first; y <= t.r2; y++) if (typeof app.calc.value(sh, y, c) === 'number') { numeric = true; break; }
    const s = getCell(sh, t.r2, c)?.s;
    if (numeric) setCell(sh, r, c, { f: `SUBTOTAL(109,${colName(c)}${first + 1}:${colName(c)}${t.r2 + 1})`, s });
    else if (!labelled) { setCell(sh, r, c, { v: 'Total' }); labelled = true; }
  }
  t.r2 = r;
  return true;
}

export async function insertOrEdit() {
  const existing = tableAt(app.view.r, app.view.c);
  const result = await tableDialog(existing, existing || currentRegion());
  if (!result) return;
  const sh = app.sheet;
  if (result.remove) return app.change(() => (sh.tables = sh.tables.filter((t) => t !== existing)));
  const { range, ...opts } = result;
  if (range.r2 === range.r1 && opts.header) range.r2++;
  if (sh.tables.some((t) => t !== existing && overlaps(t, range))) return toast('Tables cannot overlap each other.');
  if (sh.merges.some((m) => overlaps(m, range))) return toast('Unmerge the cells in this range before making a table.');
  app.change(() => {
    const t = { id: existing?.id || uid(), ...range, ...opts };
    if (opts.total && !existing?.total && !addTotals(sh, t)) { t.total = false; toast('The row below the table is not empty, so no totals row was added.'); }
    sh.tables = [...sh.tables.filter((x) => x !== existing), t];
  });
  app.select(range.r1, range.c1);
}

export default function tables() {
  app.ribbon(
    { tab: 'Insert', group: 'table', id: 'table', label: '▦ Table', title: 'Insert or restyle a table (Ctrl+T)', run: insertOrEdit },
    { tab: 'Home', group: 'styles', id: 'tableStyle', label: '🎨 Table styles', title: 'Format as table with a preset style', run: insertOrEdit },
  );
  app.cellMenu.push((hit) => (hit.area === 'cell' ? [{ label: tableAt(app.view.r, app.view.c) ? 'Edit table style…' : 'Insert table…', run: insertOrEdit }] : []));
  // typing directly under or beside a table extends it
  app.on('edited', (sh, r, c, v) => {
    if (v === undefined || v === '') return;
    sh.tables = sh.tables.map((t) => {
      if (!t.total && r === t.r2 + 1 && c >= t.c1 && c <= t.c2) return { ...t, r2: r };
      if (c === t.c2 + 1 && r === t.r1 && t.header) return { ...t, c2: c };
      return t;
    });
  });
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.altKey) && e.key.toLowerCase() === 't' && app.doc && !document.querySelector('dialog[open]')) { e.preventDefault(); insertOrEdit(); }
  });
}

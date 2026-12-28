// Find and replace across the sheet or the whole workbook.
import { app } from '../app.js';
import { el, $ } from '../ui.js';
import { getCell, setCell, unkey } from '../core/model.js';
import { parseInput, formatValue } from '../core/format.js';
import { scrollIntoView } from '../grid/view.js';

let panel;

function matches({ query, whole, matchCase, everywhere }) {
  if (!query) return [];
  const norm = (s) => (matchCase ? s : s.toLowerCase());
  const q = norm(query);
  const sheets = everywhere ? app.wb.sheets.map((_, i) => i) : [app.wb.active];
  const out = [];
  for (const i of sheets) {
    const sh = app.wb.sheets[i];
    for (const k of [...sh.cells.keys()].sort((a, b) => a - b)) {
      const cell = sh.cells.get(k), [r, c] = unkey(k);
      const v = app.calc.value(sh, r, c);
      const shown = v?.code ?? formatValue(v, cell.s?.nf).text;
      const texts = [shown, cell.f ? '=' + cell.f : String(cell.v ?? '')];
      if (texts.some((t) => (whole ? norm(t) === q : norm(t).includes(q)))) out.push({ i, r, c });
    }
  }
  return out;
}

function open() {
  if (panel) { panel.querySelector('input').select(); return; }
  const query = el('input', { placeholder: 'Find', ariaLabel: 'Find' });
  const replacement = el('input', { placeholder: 'Replace with', ariaLabel: 'Replace with' });
  const check = (label) => { const box = el('input', { type: 'checkbox' }); return [el('label', { class: 'row' }, box, label), box]; };
  const [caseL, matchCase] = check('Match case');
  const [wholeL, whole] = check('Entire cell');
  const [allL, everywhere] = check('All sheets');
  const status = el('small', { role: 'status' });
  const opts = () => ({ query: query.value, matchCase: matchCase.checked, whole: whole.checked, everywhere: everywhere.checked });

  function go(dir) {
    const found = matches(opts());
    if (!found.length) return (status.textContent = 'Nothing found');
    const pos = (m) => m.i * 1e12 + m.r * 1e5 + m.c;
    const cur = pos({ i: app.wb.active, r: app.view.r, c: app.view.c });
    let n = dir > 0 ? found.findIndex((m) => pos(m) > cur) : found.findLastIndex((m) => pos(m) < cur);
    if (n < 0) n = dir > 0 ? 0 : found.length - 1;
    const m = found[n];
    if (m.i !== app.wb.active) app.emit('gotoSheet', m.i);
    app.select(m.r, m.c);
    scrollIntoView(m.r, m.c);
    status.textContent = `${n + 1} of ${found.length}`;
  }
  function replaceIn(sh, r, c) {
    const cell = getCell(sh, r, c);
    const source = cell.f ? '=' + cell.f : String(cell.v ?? '');
    const re = new RegExp(query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase.checked ? 'g' : 'gi');
    const next = whole.checked ? replacement.value : source.replace(re, () => replacement.value);
    if (next === source || (!whole.checked && !new RegExp(re.source, re.flags.replace('g', '')).test(source))) return 0;
    const p = parseInput(next, cell.s?.nf);
    setCell(sh, r, c, { ...cell, v: p.f !== undefined ? undefined : p.v, f: p.f, s: p.nf ? { ...cell.s, nf: p.nf } : cell.s });
    return 1;
  }
  function replaceOne() {
    const here = matches(opts()).find((m) => m.i === app.wb.active && m.r === app.view.r && m.c === app.view.c);
    if (here) app.change(() => replaceIn(app.sheet, here.r, here.c));
    go(1);
  }
  function replaceAll() {
    const found = matches(opts());
    let n = 0;
    if (found.length) app.change(() => found.forEach((m) => (n += replaceIn(app.wb.sheets[m.i], m.r, m.c))));
    status.textContent = `Replaced in ${n} cell(s)`;
  }

  const close = () => { panel.remove(); panel = null; $('#stage').focus(); };
  panel = el('div', { id: 'findPanel', role: 'dialog', ariaLabel: 'Find and replace' },
    el('div', { class: 'line' }, query, el('button', { title: 'Previous', onclick: () => go(-1) }, '▲'), el('button', { title: 'Next', onclick: () => go(1) }, '▼'), el('button', { ariaLabel: 'Close find', onclick: close }, '×')),
    el('div', { class: 'line' }, replacement, el('button', { onclick: replaceOne }, 'Replace'), el('button', { onclick: replaceAll }, 'All')),
    el('div', { class: 'line opts' }, caseL, wholeL, allL, status));
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && e.target === query) go(e.shiftKey ? -1 : 1);
  });
  $('#workspace').append(panel);
  query.focus();
}

export default function find() {
  app.ribbon({ tab: 'Home', group: 'find', id: 'find', label: '🔍 Find', title: 'Find and replace (Ctrl+F)', run: open });
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h') && app.doc) { e.preventDefault(); open(); }
  });
  app.on('show', () => { panel?.remove(); panel = null; });
}

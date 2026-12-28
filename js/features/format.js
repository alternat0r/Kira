// Home tab: fonts, colours, alignment, borders and number formats.
import { app } from '../app.js';
import { el, popup, promptBox } from '../ui.js';
import { getCell, patchStyle, usedExtent, MAX_ROWS, MAX_COLS } from '../core/model.js';
import { FORMATS } from '../core/format.js';
import { grid, eachSelected, redraw } from '../grid/view.js';

const FONTS = ['Calibri', 'Arial', 'Cambria', 'Courier New', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana'];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];

const activeStyle = () => getCell(app.sheet, app.view.r, app.view.c)?.s || {};
export function applyStyle(style) {
  if (!app.doc) return;
  app.change(() => eachSelected((r, c, sh) => patchStyle(sh, r, c, style)));
}
const toggle = (k) => applyStyle({ [k]: !activeStyle()[k] });

function borders(kind) {
  const sel = app.sel;
  const line = '1 auto';
  app.change(() => eachSelected((r, c, sh) => {
    let s;
    if (kind === 'none') s = { bt: undefined, bb: undefined, bl: undefined, br: undefined };
    else if (kind === 'all') s = { bt: line, bb: line, bl: line, br: line };
    else {
      const w = kind === 'thick' ? '2 auto' : line;
      s = {};
      if ((kind === 'outer' || kind === 'thick') && r === sel.r1) s.bt = w;
      if ((kind === 'outer' || kind === 'thick' || kind === 'bottom') && r === sel.r2) s.bb = w;
      if ((kind === 'outer' || kind === 'thick') && c === sel.c1) s.bl = w;
      if ((kind === 'outer' || kind === 'thick') && c === sel.c2) s.br = w;
      if (!Object.keys(s).length) return;
    }
    patchStyle(sh, r, c, s);
  }));
}

function decimals(delta) {
  app.change(() => eachSelected((r, c, sh) => {
    const cell = getCell(sh, r, c);
    let nf = cell?.s?.nf;
    if (!nf || /general/i.test(nf)) {
      const v = app.calc.value(sh, r, c);
      if (typeof v !== 'number') return;
      const d = (String(v).split('.')[1] || '').length;
      nf = d ? '0.' + '0'.repeat(Math.min(d, 10)) : '0';
    }
    nf = nf.split(';').map((sec) => {
      const m = /[0#](\.0*)?(?![0#,.])/.exec(sec);
      if (!m) return sec;
      const cur = m[1] ? m[1].length - 1 : 0;
      const next = Math.min(15, Math.max(0, cur + delta));
      return sec.slice(0, m.index) + m[0][0] + (next ? '.' + '0'.repeat(next) : '') + sec.slice(m.index + m[0].length);
    }).join(';');
    patchStyle(sh, r, c, { nf });
  }));
}

let painter = null; // format painter source styles
function startPainter() {
  const sel = app.sel, u = usedExtent(app.sheet);
  const r2 = Math.min(sel.r2, Math.max(u.r, sel.r1)), c2 = Math.min(sel.c2, Math.max(u.c, sel.c1));
  painter = [];
  for (let r = sel.r1; r <= r2; r++) painter.push(Array.from({ length: c2 - sel.c1 + 1 }, (_, i) => getCell(app.sheet, r, sel.c1 + i)?.s));
  app.updateRibbon();
}
function finishPainter() {
  if (!painter) return;
  const src = painter;
  painter = null;
  const sel = app.sel;
  const h = Math.max(sel.r2 - sel.r1 + 1, src.length), w = Math.max(sel.c2 - sel.c1 + 1, src[0].length);
  app.change(() => {
    for (let i = 0; i < Math.min(h, MAX_ROWS); i++) for (let j = 0; j < Math.min(w, MAX_COLS); j++) {
      const s = src[i % src.length][j % src[0].length];
      const cell = getCell(app.sheet, sel.r1 + i, sel.c1 + j);
      patchStyle(app.sheet, sel.r1 + i, sel.c1 + j, Object.fromEntries(Object.keys(cell?.s || {}).map((k) => [k, undefined])));
      if (s) patchStyle(app.sheet, sel.r1 + i, sel.c1 + j, s);
    }
  });
}

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export default function format() {
  const select = (label, options, onPick, width) => {
    const s = el('select', { title: label, ariaLabel: label, onchange: () => { onPick(s.value); document.getElementById('stage').focus(); } },
      options.map(([v, t]) => el('option', { value: v }, t)));
    if (width) s.style.width = width;
    return s;
  };
  const font = select('Font', FONTS.map((f) => [f, f]), (v) => applyStyle({ font: v }), '120px');
  const size = select('Font size', SIZES.map((s) => [s, s]), (v) => applyStyle({ size: +v }), '62px');
  const nf = select('Number format', [...FORMATS.map(([n, f]) => [f, n]), ['__custom', 'Custom…']], async (v) => {
    if (v !== '__custom') return applyStyle({ nf: v === 'General' ? undefined : v });
    const code = await promptBox('Custom number format', 'Excel format code, for example #,##0.000 "kg"', activeStyle().nf || '#,##0.00');
    if (code !== null) applyStyle({ nf: code || undefined });
  }, '140px');

  const color = (label, key, initial) => {
    const input = el('input', { type: 'color', value: initial, title: label, ariaLabel: label, onchange: () => applyStyle({ [key]: input.value }) });
    return el('span', { class: 'color-ctl' }, input, label.split(' ')[0]);
  };

  const style = (id, label, title, k) => ({ tab: 'Home', group: 'font', id, label, title, run: () => toggle(k), active: () => activeStyle()[k] });
  const align = (id, title, d, key, val) => ({
    tab: 'Home', group: 'align', id, title, html: svg(d),
    run: () => applyStyle({ [key]: activeStyle()[key] === val ? undefined : val }), active: () => activeStyle()[key] === val,
  });

  app.ribbon(
    { tab: 'Home', group: 'undo', id: 'undo', title: 'Undo (Ctrl+Z)', html: svg('M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'), run: () => app.undo() },
    { tab: 'Home', group: 'undo', id: 'redo', title: 'Redo (Ctrl+Y)', html: svg('m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3'), run: () => app.redo() },
    { tab: 'Home', group: 'undo', id: 'painter', label: '🖌', title: 'Format painter: copy formatting to the next selection', run: startPainter, active: () => !!painter },
    { tab: 'Home', group: 'font', node: font, sync: () => (font.value = activeStyle().font || 'Calibri') },
    { tab: 'Home', group: 'font', node: size, sync: () => (size.value = activeStyle().size || 11) },
    style('bold', 'B', 'Bold (Ctrl+B)', 'b'),
    style('italic', 'I', 'Italic (Ctrl+I)', 'i'),
    style('underline', 'U̲', 'Underline (Ctrl+U)', 'u'),
    style('strike', 'S̶', 'Strikethrough', 'st'),
    { tab: 'Home', group: 'font', node: color('Text colour', 'color', '#b3261e') },
    { tab: 'Home', group: 'font', node: color('Fill colour', 'fill', '#ffe08a') },
    { tab: 'Home', group: 'font', id: 'nofill', label: '⌫ Fill', title: 'Remove fill and text colour', run: () => applyStyle({ fill: undefined, color: undefined }) },
    {
      tab: 'Home', group: 'font', id: 'borders', label: '▦ Borders ▾', title: 'Borders',
      run: (e) => {
        const b = e.currentTarget.getBoundingClientRect();
        popup(b.left, b.bottom, [['All borders', 'all'], ['Outside borders', 'outer'], ['Thick outside', 'thick'], ['Bottom border', 'bottom'], ['No border', 'none']]
          .map(([label, k]) => ({ label, run: () => borders(k) })));
      },
    },
    align('left', 'Align left', 'M3 6h18M3 12h12M3 18h16', 'h', 'left'),
    align('center', 'Centre', 'M3 6h18M6 12h12M4 18h16', 'h', 'center'),
    align('right', 'Align right', 'M3 6h18M9 12h12M5 18h16', 'h', 'right'),
    align('top', 'Align top', 'M4 4h16M12 8v12M8 12l4-4 4 4', 'v', 'top'),
    align('middle', 'Align middle', 'M4 12h16M12 3v5M12 16v5M9 6l3 3 3-3M9 18l3-3 3 3', 'v', 'middle'),
    { tab: 'Home', group: 'align', id: 'wrap', label: '↩ Wrap', title: 'Wrap text', run: () => toggle('wrap'), active: () => activeStyle().wrap },
    { tab: 'Home', group: 'number', node: nf, sync: () => {
      const cur = activeStyle().nf || 'General';
      nf.value = FORMATS.some(([, f]) => f === cur) ? cur : '__custom';
    } },
    { tab: 'Home', group: 'number', id: 'rm', label: 'RM', title: 'Ringgit currency format', run: () => applyStyle({ nf: '"RM"#,##0.00' }) },
    { tab: 'Home', group: 'number', id: 'percent', label: '%', title: 'Percent format', run: () => applyStyle({ nf: '0%' }) },
    { tab: 'Home', group: 'number', id: 'comma', label: ',', title: 'Thousands separator', run: () => applyStyle({ nf: '#,##0.00' }) },
    { tab: 'Home', group: 'number', id: 'dec+', label: '.00→', title: 'Increase decimals', run: () => decimals(1) },
    { tab: 'Home', group: 'number', id: 'dec-', label: '←.0', title: 'Decrease decimals', run: () => decimals(-1) },
  );

  grid.keys.push((e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return false;
    const k = { b: 'b', i: 'i', u: 'u' }[e.key.toLowerCase()];
    if (k) toggle(k);
    return !!k;
  });
  addEventListener('pointerup', (e) => { if (painter && e.target.id === 'grid') setTimeout(finishPainter); });
  app.on('show', () => { painter = null; redraw(); });
}

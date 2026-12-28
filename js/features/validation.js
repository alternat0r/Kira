// Data validation: drop-down lists and number / length limits.
import { app } from '../app.js';
import { el, modal, popup, toast } from '../ui.js';
import { inRange, overlaps, parseRange, setCell, getCell } from '../core/model.js';
import { parseInput, formatValue } from '../core/format.js';
import { grid } from '../grid/view.js';
import { rectOf } from '../grid/geometry.js';

const ruleAt = (sh, r, c) => sh.dv.find((d) => inRange(d.range, r, c));

export function listItems(rule, sh) {
  if (!rule.list.startsWith('=')) return rule.list.split(',').map((s) => s.trim()).filter(Boolean);
  let text = rule.list.slice(1).replace(/\$/g, ''), sheet = sh;
  const bang = text.lastIndexOf('!');
  if (bang >= 0) {
    const name = text.slice(0, bang).replace(/^'|'$/g, '').toLowerCase();
    sheet = app.wb.sheets.find((s) => s.name.toLowerCase() === name) || sh;
    text = text.slice(bang + 1);
  }
  const g = parseRange(text);
  const out = [];
  if (g) for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 2000); r++) for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 50); c++) {
    const v = app.calc.value(sheet, r, c);
    if (v !== null && v !== '') out.push(v?.code ?? formatValue(v, getCell(sheet, r, c)?.s?.nf).text);
  }
  return out;
}

function problem(rule, sh, value) {
  if (value === undefined || value === '') return null;
  if (rule.type === 'list') {
    const items = listItems(rule, sh).map((s) => s.toLowerCase());
    return items.includes(String(value).toLowerCase()) ? null : 'Choose a value from the list.';
  }
  const n = rule.type === 'textLength' ? String(value).length : value;
  if (typeof n !== 'number') return 'Enter a number.';
  if (rule.type === 'whole' && !Number.isInteger(n)) return 'Enter a whole number.';
  const lo = rule.min === '' ? -Infinity : Number(rule.min), hi = rule.max === '' || rule.max === undefined ? Infinity : Number(rule.max);
  if (n < lo || n > hi) return `The ${rule.type === 'textLength' ? 'length' : 'value'} must be ${hi === Infinity ? 'at least ' + lo : lo === -Infinity ? 'at most ' + hi : `between ${lo} and ${hi}`}.`;
  return null;
}

async function edit() {
  const cur = ruleAt(app.sheet, app.view.r, app.view.c);
  const type = el('select', {}, [['list', 'Drop-down list'], ['whole', 'Whole number'], ['decimal', 'Decimal number'], ['textLength', 'Text length']].map(([v, t]) => el('option', { value: v }, t)));
  type.value = cur?.type || 'list';
  const list = el('input', { value: cur?.list ?? '', placeholder: 'Yes,No,Maybe  or  =D1:D10' });
  const min = el('input', { type: 'number', step: 'any', value: cur?.min ?? '' });
  const max = el('input', { type: 'number', step: 'any', value: cur?.max ?? '' });
  const listL = el('label', {}, 'Items (comma separated) or a range', list);
  const limits = el('div', {}, el('label', {}, 'Minimum', min), el('label', {}, 'Maximum', max));
  const sync = () => { listL.hidden = type.value !== 'list'; limits.hidden = type.value === 'list'; };
  type.onchange = sync;
  sync();
  const action = await modal({
    title: 'Data validation',
    body: [el('label', {}, 'Allow', type), listL, limits],
    buttons: [{ label: 'Remove', value: 'remove' }, { label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', primary: true }],
  });
  if (!action) return;
  const range = { ...app.sel };
  if (action === 'ok' && type.value === 'list' && !list.value.trim()) return toast('Enter the list items.');
  app.change(() => {
    const rest = app.sheet.dv.filter((d) => !overlaps(d.range, range));
    if (action === 'ok') rest.push(type.value === 'list' ? { range, type: 'list', list: list.value.trim() } : { range, type: type.value, min: min.value, max: max.value });
    app.sheet.dv = rest;
  });
}

function dropdown(r, c) {
  const sh = app.sheet, rule = ruleAt(sh, r, c);
  const stage = document.getElementById('stage').getBoundingClientRect();
  const box = rectOf(grid.geo, { r1: r, c1: c, r2: r, c2: c }), z = grid.zoom;
  popup(stage.left + (46 + box.x) * z - document.getElementById('stage').scrollLeft, stage.top + (22 + box.y + box.h) * z - document.getElementById('stage').scrollTop,
    listItems(rule, sh).slice(0, 500).map((item) => ({
      label: item,
      run: () => app.change(() => {
        const cell = getCell(sh, r, c);
        const p = parseInput(item, cell?.s?.nf);
        setCell(sh, r, c, { ...cell, f: undefined, v: p.f ? item : p.v, s: p.nf ? { ...cell?.s, nf: p.nf } : cell?.s });
      }),
    })));
}

export default function validation() {
  const BTN = 16;
  grid.painters.push((g, env, { accent }) => {
    const { r, c } = app.view;
    if (ruleAt(env.sheet, r, c)?.type !== 'list') return;
    const x = env.geo.col.offset(c + 1) - BTN, y = env.geo.row.offset(r + 1) - BTN - 2;
    g.fillStyle = accent;
    g.fillRect(x - 2, y, BTN, BTN);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(x + 2, y + 6);
    g.lineTo(x + 10, y + 6);
    g.lineTo(x + 6, y + 11);
    g.fill();
  });
  const onButton = (hit) => {
    const { r, c } = app.view;
    if (hit.area !== 'cell' || hit.r !== r || hit.c !== c || ruleAt(app.sheet, r, c)?.type !== 'list') return false;
    return hit.x >= grid.geo.col.offset(c + 1) - BTN - 2 && hit.y >= grid.geo.row.offset(r + 1) - BTN - 2;
  };
  grid.cursors.push((hit) => onButton(hit) && 'pointer');
  grid.dragLayers.push((hit) => (onButton(hit) ? { up: () => dropdown(hit.r, hit.c) } : null));
  grid.keys.push((e) => {
    if (!(e.altKey && e.key === 'ArrowDown') || ruleAt(app.sheet, app.view.r, app.view.c)?.type !== 'list') return false;
    dropdown(app.view.r, app.view.c);
    return true;
  });
  // reject typed values that break the rule
  app.on('edited', (sh, r, c, value) => {
    const rule = ruleAt(sh, r, c);
    const message = rule && problem(rule, sh, value);
    if (!message) return;
    toast(message, 4500);
    setTimeout(() => app.undo());
  });
  app.ribbon({ tab: 'Data', group: 'tools', id: 'validation', label: '✔ Validation', title: 'Drop-down lists and input limits', run: edit });
}

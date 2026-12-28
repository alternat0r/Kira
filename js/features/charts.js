// Column, bar, line, area, pie, doughnut and scatter charts drawn on the sheet.
import { app } from '../app.js';
import { el, modal, toast } from '../ui.js';
import { uid, parseRange, rangeName, usedExtent } from '../core/model.js';
import { general } from '../core/format.js';
import { grid } from '../grid/view.js';
import { rectOf } from '../grid/geometry.js';
import { kinds, updateObject, selectObject } from './objects.js';

const TYPES = [['column', 'Column'], ['bar', 'Bar'], ['line', 'Line'], ['area', 'Area'], ['pie', 'Pie'], ['doughnut', 'Doughnut'], ['scatter', 'Scatter']];
const COLORS = ['#3f7d20', '#d9a400', '#0f8b8d', '#8fb82e', '#3d6bd1', '#b0472f', '#1f4a14', '#6b6f76'];

/** Read categories and series from a chart's range. */
export function chartData(chart, env) {
  let sheet = env.sheet, text = chart.range;
  const bang = text.lastIndexOf('!');
  if (bang >= 0) {
    const name = text.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase();
    sheet = env.wb.sheets.find((s) => s.name.toLowerCase() === name);
    text = text.slice(bang + 1);
  }
  const g = sheet && parseRange(text.replace(/\$/g, ''));
  if (!g) return null;
  const used = usedExtent(sheet);
  g.r2 = Math.min(g.r2, Math.max(used.r, g.r1), g.r1 + 2000);
  g.c2 = Math.min(g.c2, Math.max(used.c, g.c1), g.c1 + 50);
  const val = (r, c) => env.calc.value(sheet, r, c);
  const hasCats = g.c2 > g.c1;
  let hasHeader = g.r2 > g.r1;
  for (let c = g.c1 + (hasCats ? 1 : 0); c <= g.c2; c++) if (typeof val(g.r1, c) === 'number') hasHeader = false;
  const r1 = g.r1 + (hasHeader ? 1 : 0);
  const cats = [];
  for (let r = r1; r <= g.r2; r++) cats.push(hasCats ? String(val(r, g.c1) ?? '') : String(r - r1 + 1));
  const series = [];
  for (let c = g.c1 + (hasCats ? 1 : 0); c <= g.c2; c++) {
    const values = [];
    for (let r = r1; r <= g.r2; r++) { const v = val(r, c); values.push(typeof v === 'number' ? v : 0); }
    series.push({ name: hasHeader ? String(val(g.r1, c) ?? '') : `Series ${series.length + 1}`, values });
  }
  return { cats, series };
}

function niceScale(min, max) {
  if (min === max) max = min + 1;
  const raw = (max - min) / 5, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw) * mag;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}
const fit = (g, text, width) => {
  if (g.measureText(text).width <= width) return text;
  while (text.length > 1 && g.measureText(text + '…').width > width) text = text.slice(0, -1);
  return text + '…';
};

export function drawChart(g, o, env) {
  const th = env.theme;
  g.beginPath();
  g.rect(o.x, o.y, o.w, o.h);
  g.clip();
  g.fillStyle = th.cell;
  g.fillRect(o.x, o.y, o.w, o.h);
  g.strokeStyle = th.grid;
  g.lineWidth = 1;
  g.strokeRect(o.x + 0.5, o.y + 0.5, o.w - 1, o.h - 1);
  const data = chartData(o, env);
  g.fillStyle = th.text;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  let top = o.y + 10;
  if (o.title) {
    g.font = 'bold 14px system-ui, sans-serif';
    g.fillText(fit(g, o.title, o.w - 16), o.x + o.w / 2, top + 6);
    top += 22;
  }
  g.font = '11px system-ui, sans-serif';
  if (!data || !data.series.length) return g.fillText('No data to show', o.x + o.w / 2, o.y + o.h / 2);
  const { cats, series } = data;
  const round = o.type === 'pie' || o.type === 'doughnut';

  // legend
  const names = round ? cats : series.map((s) => s.name);
  let bottom = o.y + o.h - 8;
  if (names.length > 1 || round) {
    const items = names.slice(0, 12).map((n) => fit(g, n, 110));
    const widths = items.map((n) => g.measureText(n).width + 22);
    const rows = [[]];
    let w = 0;
    items.forEach((n, i) => {
      if (w + widths[i] > o.w - 16 && rows.at(-1).length) { rows.push([]); w = 0; }
      rows.at(-1).push(i);
      w += widths[i];
    });
    bottom -= rows.length * 15;
    rows.forEach((row, ri) => {
      let x = o.x + (o.w - row.reduce((s, i) => s + widths[i], 0)) / 2;
      const y = bottom + 9 + ri * 15;
      for (const i of row) {
        g.fillStyle = COLORS[i % COLORS.length];
        g.fillRect(x, y - 4, 9, 9);
        g.fillStyle = th.text;
        g.textAlign = 'left';
        g.fillText(items[i], x + 13, y + 1);
        x += widths[i];
      }
    });
  }

  if (round) {
    const values = series[0].values.map((v) => Math.max(0, v));
    const total = values.reduce((a, b) => a + b, 0);
    if (!total) return;
    const cx = o.x + o.w / 2, cy = (top + bottom) / 2, radius = Math.max(10, Math.min(o.w - 20, bottom - top - 8) / 2);
    let angle = -Math.PI / 2;
    values.forEach((v, i) => {
      const next = angle + (v / total) * Math.PI * 2;
      g.beginPath();
      g.arc(cx, cy, radius, angle, next);
      if (o.type === 'doughnut') g.arc(cx, cy, radius * 0.55, next, angle, true);
      else g.lineTo(cx, cy);
      g.closePath();
      g.fillStyle = COLORS[i % COLORS.length];
      g.fill();
      if (v / total > 0.05) {
        const mid = (angle + next) / 2, d = radius * (o.type === 'doughnut' ? 0.78 : 0.65);
        g.fillStyle = '#ffffff';
        g.textAlign = 'center';
        g.fillText(Math.round((v / total) * 100) + '%', cx + Math.cos(mid) * d, cy + Math.sin(mid) * d);
      }
      angle = next;
    });
    return;
  }

  const all = series.flatMap((s) => s.values);
  const { lo, hi, step } = niceScale(Math.min(0, ...all), Math.max(0, ...all));
  const horizontal = o.type === 'bar';
  const labels = [];
  for (let v = lo; v <= hi + step / 2; v += step) labels.push(+v.toPrecision(12));
  const short = (v) => (Math.abs(v) >= 1e6 ? general(v / 1e6) + 'M' : Math.abs(v) >= 1e4 ? general(v / 1e3) + 'k' : general(v));
  const catW = Math.min(o.w / 3, Math.max(...cats.map((c) => g.measureText(c).width)) + 8);
  const left = o.x + (horizontal ? catW + 6 : Math.max(...labels.map((v) => g.measureText(short(v)).width)) + 14);
  const right = o.x + o.w - 14, base = bottom - 18;
  const pos = (v) => (v - lo) / (hi - lo);
  const px = (v) => left + pos(v) * (right - left), py = (v) => base - pos(v) * (base - top);

  g.strokeStyle = th.grid;
  g.fillStyle = th.text;
  for (const v of labels) {
    g.beginPath();
    if (horizontal) { g.moveTo(px(v), top); g.lineTo(px(v), base); g.textAlign = 'center'; g.fillText(short(v), px(v), base + 10); }
    else { g.moveTo(left, py(v)); g.lineTo(right, py(v)); g.textAlign = 'right'; g.fillText(short(v), left - 6, py(v)); }
    g.stroke();
  }

  if (o.type === 'scatter') {
    const xs = cats.map((c, i) => (Number.isFinite(Number(c)) && c !== '' ? Number(c) : i + 1));
    const x = niceScale(Math.min(...xs), Math.max(...xs));
    const sx = (v) => left + ((v - x.lo) / (x.hi - x.lo)) * (right - left);
    g.textAlign = 'center';
    for (let v = x.lo; v <= x.hi + x.step / 2; v += x.step) g.fillText(short(+v.toPrecision(12)), sx(v), base + 10);
    series.forEach((s, i) => {
      g.fillStyle = COLORS[i % COLORS.length];
      s.values.forEach((v, j) => { g.beginPath(); g.arc(sx(xs[j]), py(v), 3.5, 0, Math.PI * 2); g.fill(); });
    });
    return;
  }

  const slot = (horizontal ? base - top : right - left) / cats.length;
  g.textAlign = horizontal ? 'right' : 'center';
  const every = Math.ceil((horizontal ? 14 : Math.min(catW, 60)) / slot) || 1;
  cats.forEach((c, i) => {
    if (i % every) return;
    if (horizontal) g.fillText(fit(g, c, catW), left - 6, top + slot * (i + 0.5));
    else g.fillText(fit(g, c, slot * every - 4), left + slot * (i + 0.5), base + 10);
  });
  series.forEach((s, k) => {
    g.fillStyle = g.strokeStyle = COLORS[k % COLORS.length];
    if (o.type === 'column' || o.type === 'bar') {
      const w = (slot * 0.75) / series.length;
      s.values.forEach((v, i) => {
        const start = slot * i + slot * 0.125 + w * k;
        if (horizontal) g.fillRect(Math.min(px(0), px(v)), top + start, Math.abs(px(v) - px(0)), Math.max(1, w - 1));
        else g.fillRect(left + start, Math.min(py(0), py(v)), Math.max(1, w - 1), Math.abs(py(v) - py(0)));
      });
      return;
    }
    const at = (i) => [left + slot * (i + 0.5), py(s.values[i])];
    g.lineWidth = 2;
    g.beginPath();
    s.values.forEach((_, i) => (i ? g.lineTo(...at(i)) : g.moveTo(...at(i))));
    g.stroke();
    if (o.type === 'area') {
      g.lineTo(left + slot * (cats.length - 0.5), py(0));
      g.lineTo(left + slot * 0.5, py(0));
      g.globalAlpha = 0.25;
      g.fill();
      g.globalAlpha = 1;
    } else if (cats.length <= 60) s.values.forEach((_, i) => { g.beginPath(); g.arc(...at(i), 3, 0, Math.PI * 2); g.fill(); });
  });
}

function chartDialog(chart, range) {
  const type = el('select', {}, TYPES.map(([v, t]) => el('option', { value: v }, t + ' chart')));
  type.value = chart?.type || 'column';
  const title = el('input', { value: chart?.title ?? '' });
  const data = el('input', { value: chart?.range ?? range });
  return modal({
    title: chart ? 'Edit chart' : 'Insert chart',
    body: [el('label', {}, 'Chart type', type), el('label', {}, 'Title', title),
      el('label', {}, 'Data range (first column = labels, first row = series names)', data)],
    buttons: [{ label: 'Cancel', value: false }, { label: chart ? 'Apply' : 'Insert', value: true, primary: true }],
  }).then((ok) => (ok ? { type: type.value, title: title.value.trim(), range: data.value.trim() } : null));
}

async function edit(chart) {
  const r = await chartDialog(chart);
  if (r) updateObject('charts', chart.id, r);
}

async function insert() {
  const sel = app.sel, used = usedExtent(app.sheet);
  if (sel.r1 === sel.r2 && sel.c1 === sel.c2) return toast('Select the cells you want to chart first.');
  const g = { ...sel, r2: Math.min(sel.r2, Math.max(used.r, sel.r1)), c2: Math.min(sel.c2, Math.max(used.c, sel.c1)) };
  const r = await chartDialog(null, rangeName(g));
  if (!r) return;
  const box = rectOf(grid.geo, g);
  const o = { id: uid(), ...r, x: box.x + box.w + 16, y: box.y, w: 420, h: 260 };
  app.change(() => (app.sheet.charts = [...app.sheet.charts, o]));
  selectObject('charts', o.id);
}

export default function charts() {
  kinds.charts = {
    draw: drawChart, edit,
    menu: (o) => [{ label: 'Edit chart…', run: () => edit(o) }],
  };
  app.ribbon({ tab: 'Insert', group: 'charts', id: 'chart', label: '📊 Chart', title: 'Chart the selected cells', run: insert });
}

// Cut / copy / paste (inside Kira and with other apps) and the fill handle.
import { app } from '../app.js';
import { toast } from '../ui.js';
import { getCell, setCell, usedExtent, inRange, MAX_ROWS, MAX_COLS } from '../core/model.js';
import { parseInput, formatValue } from '../core/format.js';
import { shiftFormula } from '../core/formula.js';
import { grid, redraw, scrollIntoView, clearSelection } from '../grid/view.js';
import { rectOf } from '../grid/geometry.js';

let clip = null; // {sheet, range, cells[][], merges, cut, text}

const clamp = (g) => {
  const u = usedExtent(app.sheet);
  return { ...g, r2: Math.min(g.r2, Math.max(u.r, g.r1)), c2: Math.min(g.c2, Math.max(u.c, g.c1)) };
};

function take(cut) {
  const g = clamp(app.sel), sh = app.sheet;
  const cells = [], lines = [], html = [];
  for (let r = g.r1; r <= g.r2; r++) {
    const row = [], text = [];
    for (let c = g.c1; c <= g.c2; c++) {
      const cell = getCell(sh, r, c);
      row.push(cell);
      const v = app.calc.value(sh, r, c);
      const t = v?.code ?? formatValue(v, cell?.s?.nf).text;
      text.push(/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
    }
    cells.push(row);
    lines.push(text.join('\t'));
    html.push('<tr>' + text.map((t) => `<td>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</td>`).join('') + '</tr>');
  }
  const merges = sh.merges.filter((m) => inRange(g, m.r1, m.c1) && inRange(g, m.r2, m.c2));
  clip = { sheet: sh, range: g, cells, merges, cut, text: lines.join('\n'), html: `<table>${html.join('')}</table>` };
  redraw();
  return clip;
}

function parseTSV(text) {
  const rows = [[]];
  let cur = '', q = false;
  text = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === '\t') { rows.at(-1).push(cur); cur = ''; }
    else if (ch === '\n') { rows.at(-1).push(cur); cur = ''; rows.push([]); }
    else cur += ch;
  }
  rows.at(-1).push(cur);
  return rows;
}

function paste(text, mode = 'all') {
  const sh = app.sheet, sel = app.sel;
  const internal = clip && (text === null || text === clip.text);
  const src = internal ? clip.cells : parseTSV(text || '');
  if (!src.length) return;
  const h = src.length, w = Math.max(...src.map((r) => r.length));
  // a selection that is a multiple of the source gets tiled
  const sh2 = sel.r2 - sel.r1 + 1, sw2 = sel.c2 - sel.c1 + 1;
  const H = sh2 % h === 0 && sh2 < 100000 ? sh2 : h, W = sw2 % w === 0 && sw2 < 1000 ? sw2 : w;
  const r0 = sel.r1, c0 = sel.c1;
  if (r0 + H > MAX_ROWS || c0 + W > MAX_COLS) return toast('The paste area does not fit on the sheet.');
  app.change(() => {
    if (internal && clip.cut) {
      for (let r = clip.range.r1; r <= clip.range.r2; r++)
        for (let c = clip.range.c1; c <= clip.range.c2; c++) setCell(clip.sheet, r, c, undefined);
      clip.sheet.merges = clip.sheet.merges.filter((m) => !clip.merges.includes(m));
    }
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const r = r0 + i, c = c0 + j;
      if (!internal) {
        const t = src[i % h][j % w] ?? '';
        const old = getCell(sh, r, c);
        const p = parseInput(t, old?.s?.nf);
        setCell(sh, r, c, { v: p.v, f: p.f, s: p.nf ? { ...old?.s, nf: p.nf } : old?.s, n: old?.n });
        continue;
      }
      const from = src[i % h][j % w];
      const old = getCell(sh, r, c);
      const dr = r - (clip.range.r1 + (i % h)), dc = c - (clip.range.c1 + (j % w));
      const f = from?.f && (clip.cut ? from.f : shiftFormula(from.f, dr, dc));
      if (mode === 'values') {
        const v = from?.f ? app.calc.value(clip.sheet, clip.range.r1 + (i % h), clip.range.c1 + (j % w)) : from?.v;
        setCell(sh, r, c, { ...old, f: undefined, v: v?.code ?? v });
      } else if (mode === 'formats') setCell(sh, r, c, { ...old, s: from?.s });
      else setCell(sh, r, c, from && { ...from, f });
    }
    if (internal && mode === 'all') {
      for (const m of clip.merges) {
        const moved = { r1: m.r1 - clip.range.r1 + r0, r2: m.r2 - clip.range.r1 + r0, c1: m.c1 - clip.range.c1 + c0, c2: m.c2 - clip.range.c1 + c0 };
        sh.merges = [...sh.merges.filter((x) => !(x.r1 <= moved.r2 && x.r2 >= moved.r1 && x.c1 <= moved.c2 && x.c2 >= moved.c1)), moved];
      }
    }
  });
  if (internal && clip.cut) clip = null;
  app.select(r0, c0, r0 + H - 1, c0 + W - 1);
}

// ---- fill handle ----
/** Continue a series: numbers/dates step, "Item 1" counts up, everything else repeats. */
export function series(cells, n, reverse) {
  const src = reverse ? [...cells].reverse() : cells;
  const nums = src.map((c) => (c && !c.f && typeof c.v === 'number' ? c.v : null));
  const text = src.map((c) => (c && !c.f && typeof c.v === 'string' ? /^(.*?)(\d+)$/.exec(c.v) : null));
  const isDate = src[0]?.s?.nf && /[dy]/i.test(src[0].s.nf);
  let step = null;
  if (nums.every((v) => v !== null)) {
    if (nums.length > 1) step = (nums.at(-1) - nums[0]) / (nums.length - 1);
    else if (isDate) step = reverse ? -1 : 1;
  }
  return Array.from({ length: n }, (_, i) => {
    const base = src[i % src.length];
    if (step !== null) return { cell: { ...base, v: +(nums.at(-1) + step * (i + 1)).toPrecision(15) } };
    const m = text[i % src.length];
    if (m && text.every((t) => t && t[1] === m[1])) {
      const last = +text.at(-1)[2];
      const d = text.length > 1 ? (last - +text[0][2]) / (text.length - 1) : reverse ? -1 : 1;
      return { cell: { ...base, v: m[1] + Math.abs(Math.round(last + d * (i + 1))) } };
    }
    return { cell: base, from: (reverse ? src.length - 1 - (i % src.length) : i % src.length) };
  });
}

let fillPreview = null;
function doFill(source, target) {
  const sh = app.sheet;
  const down = target.r2 > source.r2, up = target.r1 < source.r1, right = target.c2 > source.c2;
  const vertical = down || up;
  app.change(() => {
    const lines = vertical ? [source.c1, source.c2] : [source.r1, source.r2];
    for (let line = lines[0]; line <= lines[1]; line++) {
      const [a, b] = vertical ? [source.r1, source.r2] : [source.c1, source.c2];
      const at = (i) => (vertical ? [i, line] : [line, i]);
      const cells = [];
      for (let i = a; i <= b; i++) cells.push(getCell(sh, ...at(i)));
      const reverse = up || (!vertical && target.c1 < source.c1);
      const count = vertical ? (up ? source.r1 - target.r1 : target.r2 - source.r2) : right ? target.c2 - source.c2 : source.c1 - target.c1;
      series(cells, count, reverse).forEach(({ cell, from }, k) => {
        const i = reverse ? a - 1 - k : b + 1 + k;
        let out = cell;
        if (out?.f && from !== undefined) out = { ...out, f: shiftFormula(out.f, vertical ? i - (a + from) : 0, vertical ? 0 : i - (a + from)) };
        setCell(sh, ...at(i), out && { ...out });
      });
    }
  });
  app.select(target.r1, target.c1, target.r2, target.c2);
}

export default function clipboard() {
  const inGrid = () => app.doc && !grid.editing && !document.querySelector('dialog[open]') && document.activeElement?.id === 'stage';
  for (const type of ['copy', 'cut']) {
    document.addEventListener(type, (e) => {
      if (!inGrid()) return;
      const c = take(type === 'cut');
      e.clipboardData.setData('text/plain', c.text);
      e.clipboardData.setData('text/html', c.html);
      e.preventDefault();
    });
  }
  document.addEventListener('paste', (e) => {
    if (!inGrid()) return;
    const image = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    if (image && !text) return app.emit('pasteImage', image);
    paste(text);
  });

  const copy = (cut) => {
    const c = take(cut);
    navigator.clipboard?.writeText(c.text).catch(() => {});
  };
  const pasteButton = async (mode) => {
    if (clip) return paste(null, mode);
    try { paste(await navigator.clipboard.readText()); }
    catch { toast('Press Ctrl+V to paste from another app.'); }
  };
  app.ribbon(
    { tab: 'Home', group: 'clipboard', id: 'paste', label: '📋 Paste', title: 'Paste (Ctrl+V)', run: () => pasteButton('all') },
    { tab: 'Home', group: 'clipboard', id: 'cut', label: '✂', title: 'Cut (Ctrl+X)', run: () => copy(true) },
    { tab: 'Home', group: 'clipboard', id: 'copy', label: '⧉', title: 'Copy (Ctrl+C)', run: () => copy(false) },
  );
  app.cellMenu.unshift(() => [
    { label: 'Cut', hint: 'Ctrl+X', run: () => copy(true) },
    { label: 'Copy', hint: 'Ctrl+C', run: () => copy(false) },
    { label: 'Paste', hint: 'Ctrl+V', run: () => pasteButton('all') },
    { label: 'Paste values only', disabled: !clip, run: () => paste(null, 'values') },
    { label: 'Paste formatting only', disabled: !clip, run: () => paste(null, 'formats') },
    { label: 'Clear contents', hint: 'Del', run: clearSelection },
  ]);
  grid.keys.push((e) => {
    if (e.key === 'Escape' && clip) { clip = null; redraw(); return true; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'd' || k === 'r')) {
      const s = app.sel, one = k === 'd' ? { ...s, r2: s.r1 } : { ...s, c2: s.c1 };
      if ((k === 'd' ? s.r2 > s.r1 : s.c2 > s.c1) && s.r2 - s.r1 < 100000 && s.c2 - s.c1 < 1000) doFill(one, s);
      return true;
    }
    return false;
  });

  // marching outline around the copied range, plus the fill handle and its preview
  grid.painters.push((g, env, { sel, accent }) => {
    if (clip && clip.sheet === app.sheet) {
      const b = rectOf(env.geo, clip.range);
      g.save();
      g.setLineDash([5, 4]);
      g.strokeStyle = accent;
      g.lineWidth = 2;
      g.strokeRect(b.x + 1, b.y + 1, b.w - 3, b.h - 3);
      g.restore();
    }
    if (fillPreview) {
      const b = rectOf(env.geo, fillPreview);
      g.save();
      g.setLineDash([3, 3]);
      g.strokeStyle = accent;
      g.lineWidth = 1;
      g.strokeRect(b.x, b.y, b.w - 1, b.h - 1);
      g.restore();
    }
    g.fillStyle = accent;
    g.fillRect(sel.x + sel.w - 4, sel.y + sel.h - 4, 7, 7);
  });

  const onHandle = (hit) => {
    const b = rectOf(grid.geo, app.sel), slack = 6 / grid.zoom;
    return hit.area === 'cell' && Math.abs(hit.x - (b.x + b.w)) <= slack && Math.abs(hit.y - (b.y + b.h)) <= slack;
  };
  grid.cursors.push((hit) => onHandle(hit) && 'crosshair');
  grid.dragLayers.push((hit) => {
    if (!onHandle(hit)) return null;
    const source = { ...app.sel };
    return {
      move: (ev) => {
        const b = document.getElementById('stage').getBoundingClientRect();
        const z = grid.zoom, stage = document.getElementById('stage');
        const x = (ev.clientX - b.left) / z - 46 + stage.scrollLeft / z, y = (ev.clientY - b.top) / z - 22 + stage.scrollTop / z;
        const r = grid.geo.row.index(Math.max(0, y)), c = grid.geo.col.index(Math.max(0, x));
        const dr = r > source.r2 ? r - source.r2 : r < source.r1 ? r - source.r1 : 0;
        const dc = c > source.c2 ? c - source.c2 : c < source.c1 ? c - source.c1 : 0;
        const vertical = Math.abs(dr) >= Math.abs(dc);
        fillPreview = !dr && !dc ? null : vertical
          ? { ...source, r1: Math.min(source.r1, r), r2: Math.max(source.r2, r) }
          : { ...source, c1: Math.min(source.c1, c), c2: Math.max(source.c2, c) };
        if (fillPreview) scrollIntoView(r, c);
        redraw();
      },
      up: () => {
        const target = fillPreview;
        fillPreview = null;
        if (target) doFill(source, target);
        redraw();
      },
    };
  });
  app.on('show', () => (fillPreview = null));
}

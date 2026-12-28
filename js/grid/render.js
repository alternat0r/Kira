// Canvas painting of a sheet region, shared by the grid, the page thumbnails and printing.
import { getCell, key, overlaps } from '../core/model.js';
import { formatValue } from '../core/format.js';
import { FErr } from '../core/formula.js';
import { rectOf } from './geometry.js';

export const styleHooks = []; // (ctx) => (r, c, value) => partial style applied under the cell's own style
export const cellPainters = []; // (g, env, r, c, rect, style) => extra decoration inside a cell
export const overlayPainters = []; // (g, env) => floating objects such as images and charts

export const THEMES = {
  light: { cell: '#ffffff', grid: '#e1dbe8', text: '#221433' },
  dark: { cell: '#1a1425', grid: '#342a45', text: '#eee8f7' },
};
export const fontOf = (s) =>
  `${s.i ? 'italic ' : ''}${s.b ? 'bold ' : ''}${((s.size || 11) * 4) / 3}px "${s.font || 'Calibri'}", Carlito, system-ui, sans-serif`;

const isLight = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140;
};

export function displayText(env, r, c, style) {
  const cell = getCell(env.sheet, r, c);
  if (!cell) return { text: '' };
  const v = env.calc.value(env.sheet, r, c);
  if (v instanceof FErr) return { text: v.code, value: v, align: 'center' };
  if (v === null || v === undefined) return { text: '' };
  const f = formatValue(v, style.nf);
  return { ...f, value: v, align: typeof v === 'number' ? 'right' : typeof v === 'boolean' ? 'center' : 'left' };
}

function wrapLines(g, text, width) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (line && g.measureText(line + word).width > width) { out.push(line); line = ''; }
      line += word;
      while (g.measureText(line).width > width && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && g.measureText(line.slice(0, n)).width > width) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * Paint rows r1..r2 / cols c1..c2 in sheet coordinates. The caller has translated and clipped `g`.
 * env: {wb, sheet, calc, geo, theme, gridlines, r1, r2, c1, c2}
 */
export function paint(g, env) {
  const { sheet, geo, theme, r1, r2, c1, c2 } = env;
  const styleFns = styleHooks.map((h) => h(env));
  const styleOf = (r, c) => {
    let s = {};
    for (const f of styleFns) Object.assign(s, f(r, c));
    return Object.assign(s, getCell(sheet, r, c)?.s);
  };
  const area = rectOf(geo, { r1, c1, r2, c2 });
  g.fillStyle = theme.cell;
  g.fillRect(area.x, area.y, area.w, area.h);

  const merges = sheet.merges.filter((m) => overlaps(m, { r1, c1, r2, c2 }));
  const covered = new Set();
  for (const m of merges)
    for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) covered.add(key(r, c));

  const cells = [];
  for (let r = r1; r <= r2; r++) {
    const h = geo.row.size(r);
    if (!h) continue;
    for (let c = c1; c <= c2; c++) {
      const w = geo.col.size(c);
      if (!w || covered.has(key(r, c))) continue;
      cells.push({ r, c, s: styleOf(r, c), rect: { x: geo.col.offset(c), y: geo.row.offset(r), w, h } });
    }
  }
  for (const m of merges) cells.push({ r: m.r1, c: m.c1, s: styleOf(m.r1, m.c1), rect: rectOf(geo, m), merged: true });

  for (const { s, rect } of cells)
    if (s.fill) { g.fillStyle = s.fill; g.fillRect(rect.x, rect.y, rect.w, rect.h); }

  if (env.gridlines) {
    g.strokeStyle = theme.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let r = r1; r <= r2 + 1; r++) { const y = geo.row.offset(r) - 0.5; g.moveTo(area.x, y); g.lineTo(area.x + area.w, y); }
    for (let c = c1; c <= c2 + 1; c++) { const x = geo.col.offset(c) - 0.5; g.moveTo(x, area.y); g.lineTo(x, area.y + area.h); }
    g.stroke();
    for (const m of merges) {
      const b = rectOf(geo, m);
      g.fillStyle = styleOf(m.r1, m.c1).fill || theme.cell;
      g.fillRect(b.x, b.y, b.w - 1, b.h - 1);
    }
  }

  for (const cell of cells) {
    const { r, c, s, rect } = cell;
    for (const p of cellPainters) p(g, env, r, c, rect, s);
    const d = displayText(env, r, c, s);
    if (d.text !== '' && !s.hideValue) drawText(g, env, cell, d);
    if (getCell(sheet, r, c)?.n) {
      g.fillStyle = '#e5484d';
      g.beginPath();
      g.moveTo(rect.x + rect.w - 8, rect.y);
      g.lineTo(rect.x + rect.w, rect.y);
      g.lineTo(rect.x + rect.w, rect.y + 8);
      g.fill();
    }
  }

  // borders
  for (const { s, rect } of cells) {
    const sides = [
      ['bt', rect.x, rect.y, rect.x + rect.w, rect.y], ['bb', rect.x, rect.y + rect.h, rect.x + rect.w, rect.y + rect.h],
      ['bl', rect.x, rect.y, rect.x, rect.y + rect.h], ['br', rect.x + rect.w, rect.y, rect.x + rect.w, rect.y + rect.h],
    ];
    for (const [k, x1, y1, x2, y2] of sides) {
      if (!s[k]) continue;
      const [width, color] = s[k].split(' ');
      g.strokeStyle = color && color !== 'auto' ? color : theme.text;
      g.lineWidth = +width || 1;
      g.beginPath();
      g.moveTo(x1 - 0.5, y1 - 0.5);
      g.lineTo(x2 - 0.5, y2 - 0.5);
      g.stroke();
    }
  }
  for (const p of overlayPainters) p(g, env);
}

function drawText(g, env, { r, c, s, rect, merged }, d) {
  const { sheet, geo, theme } = env;
  g.font = fontOf(s);
  const align = s.h || d.align || 'left';
  const pad = 3 + (s.indent || 0) * 9;
  let { x, w } = rect;
  const { y, h } = rect;
  let text = d.text;
  const width = g.measureText(text).width;
  const overflows = width > w - pad - 2;
  if (overflows && !s.wrap) {
    if (typeof d.value === 'number') {
      if (!s.nf || /general/i.test(s.nf)) {
        for (let p = 10; p > 0 && g.measureText(text).width > w - 6; p--) text = String(+d.value.toPrecision(p));
      }
      if (g.measureText(text).width > w - 4) text = '#'.repeat(Math.max(1, Math.floor((w - 6) / g.measureText('#').width)));
    } else if (!merged && align === 'left') {
      for (let k = c + 1; k < c + 30 && w < width + pad + 3 && !getCell(sheet, r, k)?.v && !getCell(sheet, r, k)?.f && !sheet.merges.some((m) => r >= m.r1 && r <= m.r2 && k >= m.c1 && k <= m.c2); k++)
        w += geo.col.size(k);
    }
  }
  g.save();
  g.beginPath();
  g.rect(x, y, w - 1, h - 1);
  g.clip();
  if (w > rect.w) { // repaint over gridlines the text spills across
    g.fillStyle = s.fill || theme.cell;
    g.fillRect(x, y, w - 1, h - 1);
  }
  g.fillStyle = d.color || s.color || (s.fill ? (isLight(s.fill) ? '#221433' : '#ffffff') : theme.text);
  g.textBaseline = 'alphabetic';
  g.textAlign = align;
  const size = ((s.size || 11) * 4) / 3;
  const lineH = size * 1.22;
  const lines = s.wrap ? wrapLines(g, text, w - pad - 3) : [text];
  const total = lines.length * lineH;
  let ty = s.v === 'top' ? y + 2 : s.v === 'middle' ? y + (h - total) / 2 : y + h - total - 1;
  if (ty < y) ty = y + 1;
  const tx = align === 'right' ? x + w - 4 : align === 'center' ? x + w / 2 : x + pad;
  for (const line of lines) {
    const base = ty + lineH * 0.78;
    g.fillText(line, tx, base);
    if (s.u || s.st) {
      const lw = g.measureText(line).width;
      const lx = align === 'right' ? tx - lw : align === 'center' ? tx - lw / 2 : tx;
      if (s.u) g.fillRect(lx, base + 2, lw, 1);
      if (s.st) g.fillRect(lx, base - size * 0.3, lw, 1);
    }
    ty += lineH;
  }
  g.restore();
}

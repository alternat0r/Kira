// A4 pagination and page rendering, shared by the grid guides, thumbnails and printing.
import { usedExtent, unkey, overlaps } from './model.js';
import { geometry, rectOf } from '../grid/geometry.js';
import { paint, THEMES } from '../grid/render.js';

export const A4 = { w: 794, h: 1123 }; // 210 x 297 mm at 96 dpi

export function paperSize(sheet) {
  const landscape = sheet.page.orientation === 'landscape';
  return landscape ? { w: A4.h, h: A4.w } : { ...A4 };
}

/** Printable area in sheet pixels, plus the scale applied when "fit columns" is on. */
export function contentSize(sheet, geo = geometry(sheet)) {
  const p = paperSize(sheet), m = sheet.page.margin;
  let w = p.w - 2 * m, h = p.h - 2 * m, scale = 1;
  if (sheet.page.fitCols) {
    const total = geo.col.offset(extentWithObjects(sheet, geo).c + 1);
    if (total > w) scale = w / total;
  }
  return { w: w / scale, h: h / scale, scale };
}

export function extentWithObjects(sheet, geo) {
  const u = usedExtent(sheet);
  for (const o of [...sheet.images, ...sheet.charts]) {
    u.c = Math.max(u.c, geo.col.index(o.x + o.w - 1));
    u.r = Math.max(u.r, geo.row.index(o.y + o.h - 1));
  }
  return u;
}

function splits(ax, last, limit) {
  const out = [];
  let start = 0, acc = 0;
  for (let i = 0; i <= last; i++) {
    const s = ax.size(i);
    if (acc + s > limit + 0.5 && acc > 0) { out.push([start, i - 1]); start = i; acc = 0; }
    acc += s;
  }
  // the last page runs on to where the next break would fall
  let end = Math.max(start, last);
  while (acc + ax.size(end + 1) <= limit + 0.5 && end - start < 2000 && ax.size(end + 1) > 0) acc += ax.size(++end);
  out.push([start, end]);
  return out;
}

export function paginate(sheet, geo = geometry(sheet)) {
  const size = contentSize(sheet, geo);
  const used = extentWithObjects(sheet, geo);
  const colPages = splits(geo.col, Math.max(used.c, 0), size.w);
  const rowPages = splits(geo.row, Math.max(used.r, 0), size.h);
  // pages that hold something (blank ones are not printed)
  const find = (list, i) => {
    let lo = 0, hi = list.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m][1] < i) lo = m + 1; else hi = m; }
    return lo;
  };
  const filled = new Set();
  for (const k of sheet.cells.keys()) {
    const [r, c] = unkey(k);
    filled.add(find(colPages, c) * 100000 + find(rowPages, r));
  }
  const pages = [];
  colPages.forEach(([c1, c2], ci) => rowPages.forEach(([r1, r2], ri) => {
    const g = { r1, r2, c1, c2 };
    const box = rectOf(geo, g);
    const has = filled.has(ci * 100000 + ri) ||
      [...sheet.tables, ...sheet.merges].some((t) => overlaps(t, g)) ||
      [...sheet.images, ...sheet.charts].some((o) => o.x < box.x + box.w && o.x + o.w > box.x && o.y < box.y + box.h && o.y + o.h > box.y);
    if (has) pages.push(g);
  }));
  if (!pages.length) pages.push({ r1: 0, r2: rowPages[0][1], c1: 0, c2: colPages[0][1] });
  return { pages, colPages, rowPages, size };
}

/** Draw one page onto `canvas` at `dpi` scale (1 = 96dpi). Always uses the light paper theme. */
export function renderPage(canvas, doc, sheet, page, scale, geo = geometry(sheet)) {
  const paper = paperSize(sheet), m = sheet.page.margin;
  const fit = contentSize(sheet, geo).scale;
  canvas.width = Math.round(paper.w * scale);
  canvas.height = Math.round(paper.h * scale);
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.scale(scale, scale);
  g.translate(m, m);
  g.scale(fit, fit);
  const box = rectOf(geo, page);
  g.translate(-box.x, -box.y);
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  paint(g, {
    wb: doc.wb, sheet, calc: doc.calc, geo, theme: THEMES.light, gridlines: !!sheet.page.printGrid,
    r1: page.r1, r2: page.r2, c1: page.c1, c2: page.c2,
  });
}

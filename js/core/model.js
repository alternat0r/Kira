// Workbook data model. Everything is plain data so it survives structuredClone / IndexedDB.
export const MAX_ROWS = 1048576;
export const MAX_COLS = 16384;
export const DEF_COL_W = 80;
export const DEF_ROW_H = 21;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const key = (r, c) => r * MAX_COLS + c;
export const unkey = (k) => [Math.floor(k / MAX_COLS), k % MAX_COLS];

export function colName(c) {
  let s = '';
  for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s;
  return s;
}
export function colIndex(s) {
  let n = 0;
  for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
export const cellName = (r, c) => colName(c) + (r + 1);
export function parseCellName(s) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(s.trim());
  return m ? { r: +m[2] - 1, c: colIndex(m[1]) } : null;
}
export function parseRange(s) {
  const [a, b] = s.split(':');
  const p = parseCellName(a);
  const q = b ? parseCellName(b) : p;
  return p && q ? normRange(p.r, p.c, q.r, q.c) : null;
}
export const normRange = (r1, c1, r2, c2) => ({
  r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2),
});
export const rangeName = (g) =>
  g.r1 === g.r2 && g.c1 === g.c2 ? cellName(g.r1, g.c1) : `${cellName(g.r1, g.c1)}:${cellName(g.r2, g.c2)}`;
export const inRange = (g, r, c) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;
export const overlaps = (a, b) => a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;

export function newSheet(name = 'Sheet1') {
  return {
    name,
    cells: new Map(),
    colW: {}, rowH: {}, hiddenRows: {}, hiddenCols: {},
    merges: [], freeze: { r: 0, c: 0 },
    images: [], charts: [], tables: [], cf: [], dv: [], filter: null,
    page: { orientation: 'portrait', margin: 48, fitCols: false },
  };
}
export function newWorkbook(name = 'Book1') {
  return { id: uid(), name, sheets: [newSheet()], active: 0, names: {}, created: Date.now() };
}

// ---- cell access. `journal` records previous values while a change is being made (undo). ----
let journal = null;
export const setJournal = (j) => (journal = j);
export const getCell = (sh, r, c) => sh.cells.get(key(r, c));
export function setCell(sh, r, c, cell) {
  const k = key(r, c);
  const prev = sh.cells.get(k);
  if (cell && isEmptyCell(cell)) cell = undefined;
  if (prev === cell) return;
  if (journal) journal.push([sh, k, prev, cell]);
  if (cell) sh.cells.set(k, cell);
  else sh.cells.delete(k);
}
export function isEmptyCell(x) {
  return (x.v === undefined || x.v === null || x.v === '') && !x.f && !x.n && (!x.s || !Object.keys(x.s).length);
}
export function patchCell(sh, r, c, patch) {
  setCell(sh, r, c, { ...getCell(sh, r, c), ...patch });
}
export function patchStyle(sh, r, c, style) {
  const cell = getCell(sh, r, c);
  const s = { ...cell?.s, ...style };
  for (const k in s) if (s[k] === undefined || s[k] === null || s[k] === false || s[k] === '') delete s[k];
  setCell(sh, r, c, { ...cell, s: Object.keys(s).length ? s : undefined });
}

/** Last row/column that holds anything (-1 when the sheet is empty). */
export function usedExtent(sh) {
  let r = -1, c = -1;
  for (const k of sh.cells.keys()) {
    const [y, x] = unkey(k);
    if (y > r) r = y;
    if (x > c) c = x;
  }
  for (const t of sh.tables) { r = Math.max(r, t.r2); c = Math.max(c, t.c2); }
  for (const m of sh.merges) { r = Math.max(r, m.r2); c = Math.max(c, m.c2); }
  return { r, c };
}
export function uniqueSheetName(wb, base = 'Sheet') {
  const names = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
  if (base !== 'Sheet' && !names.has(base.toLowerCase())) return base;
  let i = 1;
  const make = () => (base === 'Sheet' ? `Sheet${i}` : `${base} (${i + 1})`);
  while (names.has(make().toLowerCase())) i++;
  return make();
}

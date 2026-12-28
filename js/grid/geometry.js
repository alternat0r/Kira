// Pixel positions of rows and columns, cheap even for a million rows because only
// non-default sizes are stored.
import { DEF_COL_W, DEF_ROW_H, MAX_COLS, MAX_ROWS } from '../core/model.js';

function axis(def, sizes, hidden, max) {
  const ids = [...new Set([...Object.keys(sizes), ...Object.keys(hidden)].map(Number))].sort((a, b) => a - b);
  const size = (i) => (hidden[i] ? 0 : (sizes[i] ?? def));
  const delta = [0];
  for (const i of ids) delta.push(delta[delta.length - 1] + size(i) - def);
  const before = (i) => {
    let lo = 0, hi = ids.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ids[m] < i) lo = m + 1; else hi = m; }
    return delta[lo];
  };
  const offset = (i) => i * def + before(i);
  const index = (px) => {
    let lo = 0, hi = max - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (offset(m) <= px) lo = m; else hi = m - 1; }
    return lo;
  };
  return { size, offset, index };
}

export const geometry = (sh) => ({
  col: axis(DEF_COL_W, sh.colW, sh.hiddenCols, MAX_COLS),
  row: axis(DEF_ROW_H, sh.rowH, sh.hiddenRows, MAX_ROWS),
});

export const rectOf = (geo, g) => {
  const x = geo.col.offset(g.c1), y = geo.row.offset(g.r1);
  return { x, y, w: geo.col.offset(g.c2 + 1) - x, h: geo.row.offset(g.r2 + 1) - y };
};

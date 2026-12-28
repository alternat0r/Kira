// Inserting and deleting rows/columns, keeping formulas and ranges pointing at the same data.
import { unkey, setCell, MAX_ROWS, MAX_COLS } from './model.js';
import { adjustForInsert } from './formula.js';

/** axis 'r' | 'c'; n > 0 inserts n before index `at`, n < 0 deletes -n starting at `at`. */
export function shiftLines(wb, sheet, axis, at, n) {
  const isRow = axis === 'r';
  const max = isRow ? MAX_ROWS : MAX_COLS;
  const end = at - Math.min(n, 0); // first index that survives a deletion
  const mapIndex = (i) => (i < at ? i : n > 0 ? i + n : i >= end ? i + n : null);

  // formulas and names everywhere
  for (const sh of wb.sheets) {
    for (const [k, cell] of [...sh.cells]) {
      if (!cell.f) continue;
      const f = adjustForInsert(cell.f, axis, at, n, sh === sheet, sheet.name);
      if (f !== cell.f) setCell(sh, ...unkey(k), { ...cell, f });
    }
    for (const ch of sh.charts) ch.range = adjustForInsert(ch.range, axis, at, n, sh === sheet, sheet.name);
  }
  for (const k in wb.names) wb.names[k] = adjustForInsert(wb.names[k], axis, at, n, false, sheet.name);

  // move cells
  const moving = [...sheet.cells].filter(([k]) => unkey(k)[isRow ? 0 : 1] >= at);
  for (const [k] of moving) setCell(sheet, ...unkey(k), undefined);
  for (const [k, cell] of moving) {
    const pos = unkey(k);
    const i = mapIndex(pos[isRow ? 0 : 1]);
    if (i === null || i >= max) continue;
    pos[isRow ? 0 : 1] = i;
    setCell(sheet, pos[0], pos[1], cell);
  }

  // sizes and hidden flags
  for (const prop of isRow ? ['rowH', 'hiddenRows'] : ['colW', 'hiddenCols']) {
    const next = {};
    for (const [i, v] of Object.entries(sheet[prop])) {
      const j = mapIndex(+i);
      if (j !== null) next[j] = v;
    }
    sheet[prop] = next;
  }

  // ranges: merges, tables, conditional formats, validation, filter
  const a = axis + '1', b = axis + '2';
  const moveRange = (g) => {
    let lo = g[a], hi = g[b];
    if (n > 0) { if (lo >= at) lo += n; if (hi >= at) hi += n; }
    else {
      if (lo >= at && hi < end) return null;
      lo = lo >= end ? lo + n : Math.min(lo, at);
      hi = hi >= end ? hi + n : Math.min(hi, at - 1);
    }
    return { ...g, [a]: lo, [b]: hi };
  };
  sheet.merges = sheet.merges.map(moveRange).filter((g) => g && (g.r1 !== g.r2 || g.c1 !== g.c2));
  sheet.tables = sheet.tables.map(moveRange).filter(Boolean);
  sheet.cf = sheet.cf.map((x) => { const g = moveRange(x.range); return g && { ...x, range: g }; }).filter(Boolean);
  sheet.dv = sheet.dv.map((x) => { const g = moveRange(x.range); return g && { ...x, range: g }; }).filter(Boolean);
  if (sheet.filter) {
    const g = moveRange(sheet.filter);
    sheet.filter = g ? { ...g, hidden: {}, cols: {} } : null;
  }
}

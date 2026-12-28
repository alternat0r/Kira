// The interactive grid: virtualised canvas, selection, keyboard, in-cell editing and resizing.
import { app } from '../app.js';
import { $, el, popup, closeMenus } from '../ui.js';
import {
  getCell, setCell, usedExtent, cellName, colName, parseRange, rangeName, normRange, overlaps,
  MAX_ROWS, MAX_COLS, DEF_COL_W, DEF_ROW_H,
} from '../core/model.js';
import { parseInput, formatValue } from '../core/format.js';
import { FUNCTION_NAMES } from '../core/functions.js';
import { geometry, rectOf } from './geometry.js';
import { paint, THEMES, displayText, fontOf } from './render.js';

export const HEAD_W = 46;
export const HEAD_H = 22;

export const grid = {
  zoom: 1,
  geo: null,
  dragLayers: [], // (hit) => drag handler {move, up} | null, tried before normal selection
  painters: [], // extra painting on top of each pane, in sheet coordinates
  keys: [], // (event) => true when handled
  editing: null,
};

let stage, canvas, g, editor, formulaInput, nameBox, acList;
let rows = 100, cols = 26, frame = 0;

export const theme = () => (document.documentElement.dataset.theme === 'dark' ? THEMES.dark : THEMES.light);
export const redraw = () => { if (!frame) frame = requestAnimationFrame(draw); };

export function setZoom(z) {
  if (!app.doc) return;
  app.doc.zoom = grid.zoom = Math.min(4, Math.max(0.25, z));
  $('#zoomPct').textContent = Math.round(grid.zoom * 100) + '%';
  layout();
}

export function layout() {
  if (!app.doc) return;
  const sh = app.sheet, v = app.view;
  grid.geo = geometry(sh);
  const used = usedExtent(sh);
  rows = Math.min(MAX_ROWS, Math.max(used.r + 60, v.r + 40, v.rows || 0, 100));
  cols = Math.min(MAX_COLS, Math.max(used.c + 12, v.c + 8, v.cols || 0, 26));
  const z = grid.zoom;
  $('#spacer').style.width = (HEAD_W + grid.geo.col.offset(cols)) * z + 'px';
  $('#spacer').style.height = (HEAD_H + grid.geo.row.offset(rows)) * z + 'px';
  redraw();
}

function resizeCanvas() {
  const dpr = devicePixelRatio || 1;
  const w = stage.clientWidth, h = stage.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }
  return dpr;
}

/** Visible panes (frozen and scrolling parts), in unzoomed units. */
function panes() {
  const { geo } = grid, sh = app.sheet, z = grid.zoom;
  const W = stage.clientWidth / z, H = stage.clientHeight / z;
  const sx = stage.scrollLeft / z, sy = stage.scrollTop / z;
  const axisPanes = (ax, frozen, scroll, total, head, limit) => {
    const f = ax.offset(frozen);
    const out = [];
    if (frozen) out.push({ i1: 0, i2: frozen - 1, shift: 0, from: head, to: Math.min(head + f, total) });
    const i1 = Math.max(frozen, ax.index(f + scroll));
    const i2 = Math.min(limit - 1, ax.index(scroll + total - head) + 1);
    out.push({ i1, i2, shift: scroll, from: head + f, to: total });
    return out;
  };
  const xs = axisPanes(geo.col, sh.freeze.c, sx, W, HEAD_W, cols);
  const ys = axisPanes(geo.row, sh.freeze.r, sy, H, HEAD_H, rows);
  return { xs, ys, W, H };
}

function draw() {
  frame = 0;
  if (!app.doc) return;
  const dpr = resizeCanvas(), z = grid.zoom, { geo } = grid;
  const sh = app.sheet, sel = app.sel, v = app.view;
  const { xs, ys, W, H } = panes();
  const th = theme();
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue('--accent').trim(), head = css.getPropertyValue('--head').trim();
  const headText = css.getPropertyValue('--muted').trim(), edge = css.getPropertyValue('--edge').trim(), soft = css.getPropertyValue('--soft').trim();
  app.calc.warmUp();
  g.setTransform(dpr * z, 0, 0, dpr * z, 0, 0);
  g.fillStyle = th.cell;
  g.fillRect(0, 0, W, H);

  const clip = (x, y, w, h) => { g.beginPath(); g.rect(x, y, Math.max(0, w), Math.max(0, h)); g.clip(); };
  for (const py of ys) for (const px of xs) {
    g.save();
    clip(px.from, py.from, px.to - px.from, py.to - py.from);
    g.translate(HEAD_W - px.shift, HEAD_H - py.shift);
    const env = {
      wb: app.wb, sheet: sh, calc: app.calc, geo, theme: th, gridlines: !sh.hideGrid, interactive: true,
      r1: py.i1, r2: py.i2, c1: px.i1, c2: px.i2,
    };
    paint(g, env);
    // selection
    const s = rectOf(geo, sel), a = rectOf(geo, cellRange(v.r, v.c));
    g.fillStyle = accent + '26';
    g.beginPath();
    g.rect(s.x, s.y, s.w, s.h);
    g.rect(a.x, a.y, a.w, a.h);
    g.fill('evenodd');
    g.strokeStyle = accent;
    g.lineWidth = 2;
    g.strokeRect(s.x - 0.5, s.y - 0.5, s.w, s.h);
    for (const p of grid.painters) p(g, env, { sel: s, accent });
    g.restore();
  }

  // headers
  g.font = '12px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  const header = (isCol, p) => {
    g.save();
    if (isCol) clip(p.from, 0, p.to - p.from, HEAD_H); else clip(0, p.from, HEAD_W, p.to - p.from);
    for (let i = p.i1; i <= p.i2; i++) {
      const ax = isCol ? geo.col : geo.row;
      const size = ax.size(i);
      if (!size) continue;
      const pos = (isCol ? HEAD_W : HEAD_H) + ax.offset(i) - p.shift;
      const on = isCol ? i >= sel.c1 && i <= sel.c2 : i >= sel.r1 && i <= sel.r2;
      const [x, y, w, h] = isCol ? [pos, 0, size, HEAD_H] : [0, pos, HEAD_W, size];
      g.fillStyle = on ? soft : head;
      g.fillRect(x, y, w, h);
      g.fillStyle = edge;
      g.fillRect(x + w - 1, y, 1, h);
      g.fillRect(x, y + h - 1, w, 1);
      if (on) { g.fillStyle = accent; if (isCol) g.fillRect(x, HEAD_H - 2, w, 2); else g.fillRect(HEAD_W - 2, y, 2, h); }
      g.fillStyle = on ? accent : headText;
      g.fillText(isCol ? colName(i) : i + 1, x + w / 2, y + h / 2 + 0.5);
    }
    g.restore();
  };
  for (const p of xs) header(true, p);
  for (const p of ys) header(false, p);
  g.fillStyle = head;
  g.fillRect(0, 0, HEAD_W, HEAD_H);
  g.fillStyle = edge;
  g.fillRect(HEAD_W - 1, 0, 1, HEAD_H);
  g.fillRect(0, HEAD_H - 1, HEAD_W, 1);
  // freeze lines
  g.fillStyle = headText;
  if (sh.freeze.c) g.fillRect(HEAD_W + geo.col.offset(sh.freeze.c) - 1, 0, 1.5, H);
  if (sh.freeze.r) g.fillRect(0, HEAD_H + geo.row.offset(sh.freeze.r) - 1, W, 1.5);
  placeEditor();
}

/** The merged range containing a cell, or the cell itself. */
export function cellRange(r, c) {
  return app.sheet.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) || { r1: r, c1: c, r2: r, c2: c };
}

/** Pointer position -> {r, c, x, y (sheet coords), area: 'cell'|'col'|'row'|'corner'} */
export function hitTest(e) {
  const b = stage.getBoundingClientRect(), z = grid.zoom, { geo } = grid, sh = app.sheet;
  const px = (e.clientX - b.left) / z, py = (e.clientY - b.top) / z;
  const fx = geo.col.offset(sh.freeze.c), fy = geo.row.offset(sh.freeze.r);
  let x = px - HEAD_W, y = py - HEAD_H;
  if (x > fx) x += stage.scrollLeft / z;
  if (y > fy) y += stage.scrollTop / z;
  const area = px < HEAD_W ? (py < HEAD_H ? 'corner' : 'row') : py < HEAD_H ? 'col' : 'cell';
  return { area, x: Math.max(0, x), y: Math.max(0, y), r: geo.row.index(Math.max(0, y)), c: geo.col.index(Math.max(0, x)), px, py };
}

// ---- selection ----
export function moveTo(r, c, extend = false) {
  const v = app.view, sh = app.sheet;
  r = Math.min(MAX_ROWS - 1, Math.max(0, r));
  c = Math.min(MAX_COLS - 1, Math.max(0, c));
  v.range = null;
  if (extend) {
    v.ar = r;
    v.ac = c;
    // grow the range so it never cuts through a merged cell
    let range = normRange(v.r, v.c, v.ar, v.ac), grew = true;
    while (grew) {
      grew = false;
      for (const m of sh.merges) {
        if (!overlaps(m, range)) continue;
        const u = { r1: Math.min(m.r1, range.r1), c1: Math.min(m.c1, range.c1), r2: Math.max(m.r2, range.r2), c2: Math.max(m.c2, range.c2) };
        if (u.r1 !== range.r1 || u.c1 !== range.c1 || u.r2 !== range.r2 || u.c2 !== range.c2) { range = u; grew = true; }
      }
    }
    v.range = range;
  } else {
    const m = cellRange(r, c);
    Object.assign(v, { r: m.r1, c: m.c1, ar: m.r1, ac: m.c1 });
    if (m.r1 !== m.r2 || m.c1 !== m.c2) v.range = m;
  }
  app.emit('select');
}

export function scrollIntoView(r, c) {
  const { geo } = grid, sh = app.sheet, z = grid.zoom;
  if (r >= rows - 2 || c >= cols - 1) layout();
  const adjust = (ax, i, frozen, scrollProp, clientSize, head) => {
    if (i < frozen) return;
    const f = ax.offset(frozen);
    const start = ax.offset(i) - f, end = start + ax.size(i);
    const view = clientSize / z - head - f;
    const cur = stage[scrollProp] / z;
    if (start < cur) stage[scrollProp] = start * z;
    else if (end > cur + view) stage[scrollProp] = Math.min(start, end - view) * z;
  };
  adjust(geo.col, c, sh.freeze.c, 'scrollLeft', stage.clientWidth, HEAD_W);
  adjust(geo.row, r, sh.freeze.r, 'scrollTop', stage.clientHeight, HEAD_H);
}

function step(dr, dc, extend) {
  const v = app.view, sh = app.sheet;
  let r = extend ? v.ar : v.r, c = extend ? v.ac : v.c;
  const m = extend ? null : cellRange(r, c);
  if (m) { if (dr > 0) r = m.r2; if (dc > 0) c = m.c2; }
  do { r += dr; } while (dr && r > 0 && r < MAX_ROWS - 1 && sh.hiddenRows[r]);
  do { c += dc; } while (dc && c > 0 && c < MAX_COLS - 1 && sh.hiddenCols[c]);
  moveTo(r, c, extend);
  scrollIntoView(Math.max(0, Math.min(r, MAX_ROWS - 1)), Math.max(0, Math.min(c, MAX_COLS - 1)));
}

// Ctrl+arrow: jump to the edge of the data block.
function jump(dr, dc, extend) {
  const v = app.view, sh = app.sheet, used = usedExtent(sh);
  let r = extend ? v.ar : v.r, c = extend ? v.ac : v.c;
  const has = (y, x) => { const cell = getCell(sh, y, x); return !!cell && (cell.f || (cell.v ?? '') !== ''); };
  const limit = () => (dr > 0 ? r >= used.r : dc > 0 ? c >= used.c : dr < 0 ? r <= 0 : c <= 0);
  const inBlock = has(r, c) && has(r + dr, c + dc);
  if (limit()) { if (dr > 0) r = MAX_ROWS - 1; if (dc > 0) c = MAX_COLS - 1; }
  else if (inBlock) while (has(r + dr, c + dc)) { r += dr; c += dc; }
  else {
    do { r += dr; c += dc; } while (!has(r, c) && !limit());
  }
  moveTo(Math.max(0, r), Math.max(0, c), extend);
  scrollIntoView(app.view.ar, app.view.ac);
}

// Tab / Enter movement. Like Excel, Enter after a run of Tabs returns to the column the row started in.
function advance(dr, dc) {
  const v = app.view;
  if (dc > 0) v.tabStart ??= v.c;
  const back = dr > 0 ? v.tabStart : undefined;
  if (dr) v.tabStart = undefined;
  if (back !== undefined) moveTo(v.r, back);
  step(dr, dc);
}

// ---- editing ----
const editText = (sh, r, c) => {
  const cell = getCell(sh, r, c);
  if (!cell) return '';
  if (cell.f) return '=' + cell.f;
  if (typeof cell.v === 'number') {
    const nf = cell.s?.nf;
    if (nf && /%/.test(nf)) return formatValue(cell.v, 'General').text && String(+(cell.v * 100).toPrecision(12)) + '%';
    if (nf && /[dmy]/i.test(nf.replace(/"[^"]*"|_./g, ''))) return formatValue(cell.v, cell.v % 1 ? 'yyyy-mm-dd h:mm' : 'yyyy-mm-dd').text;
    return String(cell.v);
  }
  if (cell.v === undefined || cell.v === null) return '';
  return typeof cell.v === 'string' && (/^[='']/.test(cell.v) || typeof parseInput(cell.v).v !== 'string') ? "'" + cell.v : String(cell.v);
};

export function startEdit(initial, mode = 'edit', source = editor) {
  if (grid.editing) return;
  const v = app.view;
  scrollIntoView(v.r, v.c);
  const text = initial ?? editText(app.sheet, v.r, v.c);
  grid.editing = { r: v.r, c: v.c, mode, sheet: app.wb.active, doc: app.current, ref: null };
  editor.hidden = false;
  editor.value = formulaInput.value = text;
  placeEditor();
  if (source === editor) {
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(text.length, text.length);
  }
}

function placeEditor() {
  const e = grid.editing;
  if (!e) return;
  if (e.sheet !== app.wb.active) { editor.hidden = true; return; }
  editor.hidden = false;
  const { geo } = grid, z = grid.zoom, sh = app.sheet;
  const rect = rectOf(geo, cellRange(e.r, e.c));
  const fx = e.c < sh.freeze.c ? stage.scrollLeft : 0, fy = e.r < sh.freeze.r ? stage.scrollTop : 0;
  const s = getCell(sh, e.r, e.c)?.s || {};
  Object.assign(editor.style, {
    left: (HEAD_W + rect.x) * z + fx - 1 + 'px',
    top: (HEAD_H + rect.y) * z + fy - 1 + 'px',
    font: fontOf({ ...s, size: (s.size || 11) * z }),
  });
  g.save();
  g.font = editor.style.font;
  const lines = editor.value.split('\n');
  const textW = Math.max(...lines.map((l) => g.measureText(l).width));
  g.restore();
  editor.style.width = Math.max(rect.w * z + 1, textW + 24) + 'px';
  editor.style.height = Math.max(rect.h * z + 1, lines.length * (s.size || 11) * z * 1.67 + 4) + 'px';
}

export function commitEdit(move) {
  const e = grid.editing;
  if (!e) return;
  grid.editing = null;
  const text = editor.value;
  editor.hidden = true;
  hideSuggest();
  if (app.current !== e.doc) return;
  app.wb.active = e.sheet;
  const sh = app.sheet, cell = getCell(sh, e.r, e.c);
  if (text !== editText(sh, e.r, e.c)) {
    const parsed = parseInput(text, cell?.s?.nf);
    let f = parsed.f;
    if (f !== undefined) {
      // close any brackets the user left open
      const open = (f.replace(/"[^"]*"/g, '').match(/\(/g) || []).length - (f.replace(/"[^"]*"/g, '').match(/\)/g) || []).length;
      if (open > 0) f += ')'.repeat(open);
    }
    app.change(() => {
      const style = parsed.nf ? { ...cell?.s, nf: parsed.nf } : cell?.s;
      setCell(sh, e.r, e.c, { v: f !== undefined ? undefined : parsed.v, f, s: style, n: cell?.n });
      app.emit('edited', sh, e.r, e.c, f !== undefined ? undefined : parsed.v);
    });
  }
  stage.focus({ preventScroll: true });
  if (move) { moveTo(e.r, e.c); advance(...move); }
  else app.emit('select');
}

export function cancelEdit() {
  if (!grid.editing) return;
  grid.editing = null;
  editor.hidden = true;
  hideSuggest();
  stage.focus({ preventScroll: true });
  app.emit('select');
}

// While typing a formula, clicking a cell inserts its address.
function pointTarget() {
  const e = grid.editing;
  if (!e) return null;
  const input = document.activeElement === formulaInput ? formulaInput : editor;
  const text = input.value;
  if (text[0] !== '=') return null;
  const pos = input.selectionStart;
  if (e.ref && pos === e.ref.end) return { input, start: e.ref.start, end: e.ref.end };
  return /[=(,+\-*/^&<>:]\s*$/.test(text.slice(0, pos)) ? { input, start: pos, end: input.selectionEnd } : null;
}
function insertRef(t, range) {
  const prefix = app.wb.active !== grid.editing.sheet
    ? (/^\w+$/.test(app.sheet.name) ? app.sheet.name : `'${app.sheet.name.replace(/'/g, "''")}'`) + '!' : '';
  const ref = prefix + rangeName(range);
  t.input.value = t.input.value.slice(0, t.start) + ref + t.input.value.slice(t.end);
  const end = t.start + ref.length;
  t.input.setSelectionRange(end, end);
  grid.editing.ref = { start: t.start, end };
  t.end = end;
  (t.input === editor ? formulaInput : editor).value = t.input.value;
  redraw();
}

// ---- function name suggestions ----
function suggest(input) {
  const m = input.value[0] === '=' && /(?:^=|[(,+\-*/^&<>=\s])([A-Za-z][A-Za-z.]*)$/.exec(input.value.slice(0, input.selectionStart));
  hideSuggest();
  if (!m) return;
  const word = m[1].toUpperCase();
  const names = FUNCTION_NAMES().filter((n) => n.startsWith(word)).slice(0, 8);
  if (!names.length) return;
  const b = input.getBoundingClientRect();
  acList = el('div', { class: 'menu' }, names.map((n) => el('button', {
    type: 'button',
    onmousedown: (e) => { e.preventDefault(); accept(input, m[1].length, n); },
  }, n)));
  acList.dataset.len = m[1].length;
  acList.style.left = b.left + 'px';
  acList.style.top = Math.min(b.bottom + 2, innerHeight - names.length * 32 - 16) + 'px';
  document.body.append(acList);
}
function accept(input, len, name) {
  const pos = input.selectionStart;
  input.value = input.value.slice(0, pos - len) + name + '(' + input.value.slice(pos);
  const p = pos - len + name.length + 1;
  input.setSelectionRange(p, p);
  input.focus();
  (input === editor ? formulaInput : editor).value = input.value;
  hideSuggest();
}
function hideSuggest() { acList?.remove(); acList = null; }

function onEditKey(e) {
  e.stopPropagation(); // the grid's own shortcuts must not see keys typed in the editor
  const input = e.target;
  if (acList && e.key === 'Tab') { e.preventDefault(); return accept(input, +acList.dataset.len, acList.firstChild.textContent); }
  if (e.key === 'Enter' && e.altKey) {
    e.preventDefault();
    input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end');
    placeEditor();
  } else if (e.key === 'Enter') { e.preventDefault(); commitEdit([e.shiftKey ? -1 : 1, 0]); }
  else if (e.key === 'Tab') { e.preventDefault(); commitEdit([0, e.shiftKey ? -1 : 1]); }
  else if (e.key === 'Escape') { e.preventDefault(); if (acList) hideSuggest(); else cancelEdit(); }
  else if (e.key === 'F4' && grid.editing) {
    e.preventDefault();
    const pos = input.selectionStart;
    const re = /\$?[A-Za-z]{1,3}\$?\d+/g;
    let m;
    while ((m = re.exec(input.value))) {
      if (pos >= m.index && pos <= m.index + m[0].length) {
        const [, a, col, b, row] = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(m[0]);
        const next = !a && !b ? `$${col}$${row}` : a && b ? `${col}$${row}` : b ? `$${col}${row}` : col + row;
        input.value = input.value.slice(0, m.index) + next + input.value.slice(m.index + m[0].length);
        input.setSelectionRange(m.index + next.length, m.index + next.length);
        break;
      }
    }
  } else if (grid.editing?.mode === 'enter' && input === editor && input.value[0] !== '=' && /^Arrow/.test(e.key)) {
    e.preventDefault();
    commitEdit({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]);
  }
}

// ---- keyboard on the grid ----
function onKey(e) {
  if (!app.doc || grid.editing) return;
  if (grid.keys.some((k) => k(e))) return e.preventDefault();
  const ctrl = e.ctrlKey || e.metaKey;
  const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const v = app.view;
  const page = Math.max(1, Math.floor(stage.clientHeight / grid.zoom / DEF_ROW_H) - 3);
  if (arrows[e.key]) { v.tabStart = undefined; (ctrl ? jump : step)(...arrows[e.key], e.shiftKey); }
  else if (e.key === 'Tab') advance(0, e.shiftKey ? -1 : 1);
  else if (e.key === 'Enter') advance(e.shiftKey ? -1 : 1, 0);
  else if (e.key === 'PageDown' || e.key === 'PageUp') {
    if (ctrl) return;
    step(e.key === 'PageDown' ? page : -page, 0, e.shiftKey);
  } else if (e.key === 'Home') {
    moveTo(ctrl ? 0 : e.shiftKey ? v.ar : v.r, 0, e.shiftKey);
    scrollIntoView(e.shiftKey ? v.ar : v.r, 0);
  } else if (e.key === 'End' && ctrl) {
    const u = usedExtent(app.sheet);
    moveTo(Math.max(0, u.r), Math.max(0, u.c), e.shiftKey);
    scrollIntoView(app.view.r, app.view.c);
  } else if (ctrl && e.key.toLowerCase() === 'a') {
    const u = usedExtent(app.sheet);
    v.range = { r1: 0, c1: 0, r2: Math.max(u.r, 0), c2: Math.max(u.c, 0) };
    app.emit('select');
  } else if (ctrl && e.key.toLowerCase() === 'z') (e.shiftKey ? app.redo() : app.undo());
  else if (ctrl && e.key.toLowerCase() === 'y') app.redo();
  else if (e.key === 'F2') startEdit();
  else if (e.key === 'Backspace') startEdit('', 'enter');
  else if (e.key === 'Delete') clearSelection();
  else if (e.key.length === 1 && (!ctrl && !e.altKey || e.getModifierState('AltGraph'))) startEdit(e.key, 'enter');
  else return;
  e.preventDefault();
}

/** Visit every existing cell inside the selection (safe for whole rows/columns). */
export function eachSelected(fn, range = app.sel) {
  const sh = app.sheet;
  const u = usedExtent(sh);
  const big = (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1) > 100000;
  const r2 = big ? Math.min(range.r2, u.r) : range.r2;
  const c2 = big ? Math.min(range.c2, u.c) : range.c2;
  for (let r = range.r1; r <= r2; r++) for (let c = range.c1; c <= c2; c++) fn(r, c, sh);
}
export function clearSelection() {
  app.change(() => eachSelected((r, c, sh) => {
    const cell = getCell(sh, r, c);
    if (cell) setCell(sh, r, c, { s: cell.s, n: cell.n });
  }));
}

// ---- pointer ----
let downInfo = null;
function onPointerDown(e) {
  if (e.button === 2 || !app.doc) return;
  if (e.target !== canvas) return;
  closeMenus();
  app.view.tabStart = undefined;
  const hit = hitTest(e), sh = app.sheet;
  const touch = e.pointerType === 'touch';

  const pt = hit.area === 'cell' && pointTarget();
  if (pt) {
    e.preventDefault();
    const anchor = { r: hit.r, c: hit.c };
    insertRef(pt, cellRange(hit.r, hit.c));
    return drag(e, (ev) => { const h = hitTest(ev); insertRef(pt, normRange(anchor.r, anchor.c, h.r, h.c)); });
  }
  commitEdit();
  if (!touch) { e.preventDefault(); stage.focus({ preventScroll: true }); }
  else stage.focus({ preventScroll: true });

  // column / row resize
  const edge = !touch && resizeEdge(hit);
  if (edge) return startResize(e, edge);

  if (!touch) {
    for (const layer of grid.dragLayers) {
      const handler = layer(hit, e);
      if (handler) return drag(e, handler.move, handler.up);
    }
  }
  if (touch) { downInfo = { x: e.clientX, y: e.clientY, t: Date.now() }; return; }
  selectAt(hit, e.shiftKey);
  drag(e, (ev) => {
    const h = hitTest(ev);
    if (hit.area === 'col') moveRangeHeader(true, hit.c, h.c);
    else if (hit.area === 'row') moveRangeHeader(false, hit.r, h.r);
    else if (hit.area === 'cell') { moveTo(h.r, h.c, true); scrollIntoView(h.r, h.c); }
  });
}

function moveRangeHeader(isCol, a, b) {
  const v = app.view;
  v.range = isCol
    ? { r1: 0, r2: MAX_ROWS - 1, c1: Math.min(a, b), c2: Math.max(a, b) }
    : { c1: 0, c2: MAX_COLS - 1, r1: Math.min(a, b), r2: Math.max(a, b) };
  app.emit('select');
}
function selectAt(hit, extend) {
  const v = app.view;
  if (hit.area === 'corner') {
    Object.assign(v, { r: 0, c: 0, ar: 0, ac: 0, range: { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 } });
    app.emit('select');
  } else if (hit.area === 'col') {
    Object.assign(v, { r: 0, c: extend ? v.c : hit.c });
    moveRangeHeader(true, v.c, hit.c);
  } else if (hit.area === 'row') {
    Object.assign(v, { c: 0, r: extend ? v.r : hit.r });
    moveRangeHeader(false, v.r, hit.r);
  } else moveTo(hit.r, hit.c, extend);
}

export function drag(e, move, up) {
  let last = e;
  const onMove = (ev) => { last = ev; move?.(ev); };
  // keep scrolling while the pointer is held outside the grid
  const auto = setInterval(() => {
    const b = stage.getBoundingClientRect();
    const dx = last.clientX > b.right - 10 ? 25 : last.clientX < b.left + HEAD_W ? -25 : 0;
    const dy = last.clientY > b.bottom - 10 ? 25 : last.clientY < b.top + HEAD_H ? -25 : 0;
    if ((dx || dy) && last !== e) { stage.scrollBy(dx, dy); move?.(last); }
  }, 60);
  const onUp = (ev) => {
    clearInterval(auto);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    up?.(ev);
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
}

function resizeEdge(hit) {
  const { geo } = grid, slack = 4 / grid.zoom + 1;
  if (hit.area === 'col') {
    const left = geo.col.offset(hit.c), right = left + geo.col.size(hit.c);
    if (right - hit.x < slack) return { axis: 'col', i: hit.c };
    if (hit.x - left < slack && hit.c > 0) return { axis: 'col', i: hit.c - 1 };
  } else if (hit.area === 'row') {
    const top = geo.row.offset(hit.r), bottom = top + geo.row.size(hit.r);
    if (bottom - hit.y < slack) return { axis: 'row', i: hit.r };
    if (hit.y - top < slack && hit.r > 0) return { axis: 'row', i: hit.r - 1 };
  }
  return null;
}
function startResize(e, { axis, i }) {
  const sh = app.sheet, isCol = axis === 'col';
  const map = () => (isCol ? sh.colW : sh.rowH);
  const start = grid.geo[axis].size(i), from = isCol ? e.clientX : e.clientY;
  const original = map()[i];
  let size = start;
  drag(e, (ev) => {
    size = Math.max(isCol ? 8 : 6, Math.round(start + ((isCol ? ev.clientX : ev.clientY) - from) / grid.zoom));
    map()[i] = size;
    layout();
  }, () => {
    if (original === undefined) delete map()[i]; else map()[i] = original;
    if (size === start) return layout();
    const sel = app.sel;
    const whole = isCol ? sel.r2 - sel.r1 >= MAX_ROWS - 1 && i >= sel.c1 && i <= sel.c2 : sel.c2 - sel.c1 >= MAX_COLS - 1 && i >= sel.r1 && i <= sel.r2;
    app.change(() => {
      const [a, b] = whole ? (isCol ? [sel.c1, sel.c2] : [sel.r1, sel.r2]) : [i, i];
      for (let k = a; k <= b; k++) map()[k] = size;
    });
  });
}

export function autofit(axis, i) {
  const sh = app.sheet, used = usedExtent(sh);
  app.change(() => {
    if (axis === 'row') { delete sh.rowH[i]; return; }
    let max = 0;
    for (let r = 0; r <= used.r; r++) {
      if (!getCell(sh, r, i) || sh.merges.some((m) => r >= m.r1 && r <= m.r2 && i >= m.c1 && i <= m.c2 && m.c1 !== m.c2)) continue;
      const s = getCell(sh, r, i).s || {};
      g.font = fontOf(s);
      max = Math.max(max, g.measureText(displayText({ sheet: sh, calc: app.calc }, r, i, s).text).width + 12);
    }
    if (max) sh.colW[i] = Math.min(600, Math.ceil(max)); else delete sh.colW[i];
  });
}

function onHover(e) {
  if (e.buttons || !app.doc) return;
  const hit = hitTest(e);
  const edge = resizeEdge(hit);
  let cursor = edge ? (edge.axis === 'col' ? 'col-resize' : 'row-resize') : hit.area === 'cell' ? 'cell' : 'default';
  if (hit.area === 'cell') for (const h of grid.cursors) cursor = h(hit) || cursor;
  canvas.style.cursor = cursor;
  const note = hit.area === 'cell' && getCell(app.sheet, hit.r, hit.c)?.n;
  canvas.title = note || '';
}
grid.cursors = [];

function onContext(e) {
  e.preventDefault();
  if (!app.doc) return;
  commitEdit();
  const hit = hitTest(e), sel = app.sel;
  const inside = hit.r >= sel.r1 && hit.r <= sel.r2 && hit.c >= sel.c1 && hit.c <= sel.c2;
  const insideHead = (hit.area === 'col' && hit.c >= sel.c1 && hit.c <= sel.c2) || (hit.area === 'row' && hit.r >= sel.r1 && hit.r <= sel.r2);
  if (hit.area === 'cell' ? !inside : !insideHead) selectAt(hit, false);
  const items = app.cellMenu.flatMap((f) => [...(f(hit) || []), '-']);
  items.pop();
  if (items.length) popup(e.clientX, e.clientY, items);
}

// ---- wiring ----
export function initGrid() {
  stage = $('#stage');
  canvas = $('#grid');
  g = canvas.getContext('2d');
  editor = $('#cellEditor');
  formulaInput = $('#formula');
  nameBox = $('#nameBox');

  stage.addEventListener('scroll', () => {
    if (!app.doc) return;
    const v = app.view;
    v.sx = stage.scrollLeft;
    v.sy = stage.scrollTop;
    // grow the scrollable area as the user approaches its end
    let grow = false;
    if (stage.scrollTop + stage.clientHeight * 1.5 > stage.scrollHeight && rows < MAX_ROWS) { v.rows = rows + 100; grow = true; }
    if (stage.scrollLeft + stage.clientWidth * 1.3 > stage.scrollWidth && cols < MAX_COLS) { v.cols = cols + 10; grow = true; }
    if (grow) layout(); else redraw();
  });
  new ResizeObserver(() => redraw()).observe(stage);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onHover);
  canvas.addEventListener('pointerup', (e) => {
    // a touch that did not turn into a scroll is a tap
    if (e.pointerType !== 'touch' || !downInfo) return;
    const moved = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
    downInfo = null;
    if (moved > 8) return;
    const hit = hitTest(e), v = app.view;
    for (const layer of grid.dragLayers) { const h = layer(hit, e); if (h) { h.up?.(e); return; } }
    if (hit.area === 'cell' && v.r === hit.r && v.c === hit.c) startEdit();
    else selectAt(hit, false);
  });
  canvas.addEventListener('dblclick', (e) => {
    const hit = hitTest(e), edge = resizeEdge(hit);
    if (edge) return autofit(edge.axis, edge.i);
    if (hit.area === 'cell' && !grid.dblclick.some((f) => f(hit))) startEdit();
  });
  canvas.addEventListener('contextmenu', onContext);
  stage.addEventListener('keydown', onKey);
  stage.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(grid.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });

  for (const input of [editor, formulaInput]) {
    input.addEventListener('keydown', onEditKey);
    input.addEventListener('input', () => {
      if (!grid.editing) return;
      grid.editing.ref = null;
      (input === editor ? formulaInput : editor).value = input.value;
      placeEditor();
      suggest(input);
    });
    input.addEventListener('pointerdown', () => { if (grid.editing) grid.editing.mode = 'edit'; });
    input.addEventListener('blur', () => setTimeout(hideSuggest, 150));
  }
  formulaInput.addEventListener('focus', () => { if (app.doc && !grid.editing) startEdit(undefined, 'edit', formulaInput); });

  nameBox.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { stage.focus(); app.emit('select'); }
    if (e.key !== 'Enter') return;
    let text = nameBox.value.trim();
    const def = Object.entries(app.wb.names).find(([k]) => k.toLowerCase() === text.toLowerCase());
    if (def) text = def[1];
    let sheetIndex = app.wb.active;
    const bang = text.lastIndexOf('!');
    if (bang >= 0) {
      const name = text.slice(0, bang).replace(/^'|'$/g, '').toLowerCase();
      sheetIndex = app.wb.sheets.findIndex((s) => s.name.toLowerCase() === name);
      text = text.slice(bang + 1);
    }
    const range = parseRange(text.replace(/\$/g, ''));
    if (range && sheetIndex >= 0) {
      if (sheetIndex !== app.wb.active) app.emit('gotoSheet', sheetIndex);
      app.select(range.r1, range.c1, range.r2, range.c2);
      scrollIntoView(range.r1, range.c1);
      stage.focus();
    } else app.emit('defineName', nameBox.value.trim());
  });

  app.on('select', () => {
    const v = app.view, sel = app.sel;
    if (!grid.editing) {
      formulaInput.value = editText(app.sheet, v.r, v.c);
      nameBox.value = sel.r1 === sel.r2 && sel.c1 === sel.c2 || v.range && isOneMerge(sel) ? cellName(v.r, v.c) : rangeName(sel);
    }
    redraw();
    app.updateRibbon();
  });
  app.on('change', () => { layout(); app.emit('select'); });
  app.on('commit', () => commitEdit());
  app.on('show', (doc) => {
    grid.editing = null;
    editor.hidden = true;
    if (!doc) return;
    const v = app.view, sx = v.sx, sy = v.sy;
    grid.zoom = doc.zoom || 1;
    $('#zoomPct').textContent = Math.round(grid.zoom * 100) + '%';
    layout();
    stage.scrollLeft = sx;
    stage.scrollTop = sy;
    app.emit('select');
    stage.focus({ preventScroll: true });
  });
}
grid.dblclick = [];
const isOneMerge = (sel) => app.sheet.merges.some((m) => m.r1 === sel.r1 && m.c1 === sel.c1 && m.r2 === sel.r2 && m.c2 === sel.c2);
export { DEF_COL_W };

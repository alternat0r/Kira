// Formula tokenizer, parser and evaluator with memoised, cycle-safe recalculation.
import { colIndex, colName, key, unkey, usedExtent, getCell, MAX_ROWS, MAX_COLS } from './model.js';
import { FUNCTIONS } from './functions.js';

export class FErr {
  constructor(code) { this.code = code; }
  toString() { return this.code; }
}
export class Range {
  constructor(sheet, r1, c1, r2, c2, ctx) { Object.assign(this, { sheet, r1, c1, r2, c2, ctx }); }
  get rows() { return this.r2 - this.r1 + 1; }
  get cols() { return this.c2 - this.c1 + 1; }
  at(i, j) { return this.ctx.value(this.sheet, this.r1 + i, this.c1 + j); }
  // Whole-column/row references are clamped to the used area.
  bounds() {
    let { r2, c2 } = this;
    if (r2 - this.r1 > 5000 || c2 - this.c1 > 500) {
      const u = this.ctx.extent(this.sheet);
      r2 = Math.min(r2, u.r);
      c2 = Math.min(c2, u.c);
    }
    return { r2, c2 };
  }
  matrix() {
    const { r2, c2 } = this.bounds();
    const out = [];
    for (let r = this.r1; r <= r2; r++) {
      const row = [];
      for (let c = this.c1; c <= c2; c++) row.push(this.ctx.value(this.sheet, r, c));
      out.push(row);
    }
    return out;
  }
  flat() { return this.matrix().flat(); }
}

const REF = /^(?:((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*))!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![\w(!])/;
const TOKENS = [
  ['ws', /^\s+/],
  ['str', /^"(?:[^"]|"")*"/],
  ['err', /^#(?:DIV\/0!|N\/A|NAME\?|REF!|VALUE!|NUM!|NULL!|CIRC!)/i],
  ['ref', REF],
  ['num', /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i],
  ['fn', /^[A-Za-z_][\w.]*(?=\()/],
  ['name', /^[A-Za-z_][\w.]*/],
  ['op', /^(?:<>|<=|>=|[-+*/^&=<>%(),])/],
];

export function tokenize(src) {
  const out = [];
  let rest = src;
  outer: while (rest) {
    for (const [type, re] of TOKENS) {
      const m = re.exec(rest);
      if (m) {
        out.push({ type, text: m[0], sheet: type === 'ref' ? m[1] : undefined, ref: type === 'ref' ? m[2] : undefined });
        rest = rest.slice(m[0].length);
        continue outer;
      }
    }
    throw new FErr('#NAME?');
  }
  return out;
}

const unquote = (s) => (s[0] === "'" ? s.slice(1, -1).replace(/''/g, "'") : s);
function parsePart(p) {
  const m = /^(\$?)([A-Za-z]*)(\$?)(\d*)$/.exec(p);
  const hasCol = !!m[2];
  return {
    c: hasCol ? colIndex(m[2]) : null,
    r: m[4] ? +m[4] - 1 : null,
    ac: hasCol && !!m[1],
    ar: !!m[4] && (!!m[3] || (!hasCol && !!m[1])),
  };
}
function refNode(sheet, ref) {
  const [a, b] = ref.split(':').map(parsePart);
  const q = b || a;
  const r1 = a.r ?? 0, r2 = q.r ?? MAX_ROWS - 1, c1 = a.c ?? 0, c2 = q.c ?? MAX_COLS - 1;
  return {
    t: b ? 'range' : 'cell', sheet: sheet ? unquote(sheet) : null,
    r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2),
  };
}

const cache = new Map();
export function parse(src) {
  let ast = cache.get(src);
  if (ast) return ast;
  const tk = tokenize(src).filter((t) => t.type !== 'ws');
  let i = 0;
  const peek = (v) => tk[i]?.type === 'op' && tk[i].text === v;
  const expect = (v) => { if (!peek(v)) throw new FErr('#NAME?'); i++; };
  const PREC = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };
  function expr(min = 0) {
    let left = unary();
    for (;;) {
      const t = tk[i];
      const p = t?.type === 'op' ? PREC[t.text] : undefined;
      if (p === undefined || p <= min) return left;
      i++;
      left = { t: 'bin', op: t.text, a: left, b: expr(p) };
    }
  }
  function unary() {
    if (peek('-')) { i++; return { t: 'neg', a: unary() }; }
    if (peek('+')) { i++; return unary(); }
    let node = primary();
    while (peek('%')) { i++; node = { t: 'bin', op: '/', a: node, b: { t: 'lit', v: 100 } }; }
    return node;
  }
  function primary() {
    const t = tk[i++];
    if (!t) throw new FErr('#NAME?');
    switch (t.type) {
      case 'num': return { t: 'lit', v: parseFloat(t.text) };
      case 'str': return { t: 'lit', v: t.text.slice(1, -1).replace(/""/g, '"') };
      case 'err': return { t: 'lit', v: new FErr(t.text.toUpperCase()) };
      case 'ref': return refNode(t.sheet, t.ref);
      case 'name': {
        const u = t.text.toUpperCase();
        if (u === 'TRUE' || u === 'FALSE') return { t: 'lit', v: u === 'TRUE' };
        return { t: 'name', name: t.text };
      }
      case 'fn': {
        const name = t.text.toUpperCase().replace(/^_XLFN\./, '');
        expect('(');
        const args = [];
        if (!peek(')')) {
          for (;;) {
            args.push(peek(',') || peek(')') ? { t: 'lit', v: null } : expr());
            if (!peek(',')) break;
            i++;
          }
        }
        expect(')');
        return { t: 'call', name, args };
      }
      default:
        if (t.text === '(') { const e = expr(); expect(')'); return e; }
        throw new FErr('#NAME?');
    }
  }
  ast = expr();
  if (i < tk.length) throw new FErr('#NAME?');
  if (cache.size > 20000) cache.clear();
  cache.set(src, ast);
  return ast;
}

export function toNumber(v) {
  if (v instanceof FErr) throw v;
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(String(v).replace(/,/g, ''));
  if (Number.isNaN(n)) throw new FErr('#VALUE!');
  return n;
}
export function toText(v) {
  if (v instanceof FErr) throw v;
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return String(parseFloat(v.toPrecision(15)));
  return v;
}
export function compare(a, b) {
  if (a instanceof FErr) throw a;
  if (b instanceof FErr) throw b;
  if (a === null || a === undefined) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null || b === undefined) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const rank = (x) => (typeof x === 'number' ? 0 : typeof x === 'string' ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Calculation context for one workbook. Call reset() after any edit. */
export class Calc {
  constructor(wb) { this.wb = wb; this.reset(); }
  reset() { this.memo = new Map(); this.visiting = new Set(); this.extents = new Map(); this.warm = false; }
  extent(sh) {
    let e = this.extents.get(sh);
    if (!e) this.extents.set(sh, (e = usedExtent(sh)));
    return e;
  }
  sheetByName(name, fallback) {
    if (!name) return fallback;
    const s = this.wb.sheets.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!s) throw new FErr('#REF!');
    return s;
  }
  // Evaluate formulas in row order first so long top-down chains never recurse deeply.
  warmUp() {
    if (this.warm) return;
    this.warm = true;
    for (const sh of this.wb.sheets) {
      const keys = [...sh.cells.keys()].filter((k) => sh.cells.get(k).f).sort((a, b) => a - b);
      for (const k of keys) this.value(sh, ...unkey(k));
    }
  }
  value(sh, r, c) {
    const cell = getCell(sh, r, c);
    if (!cell) return null;
    if (!cell.f) return cell.v ?? null;
    let m = this.memo.get(sh);
    if (!m) this.memo.set(sh, (m = new Map()));
    const k = key(r, c);
    if (m.has(k)) return m.get(k);
    const id = m;
    const tag = `${this.wb.sheets.indexOf(sh)}:${k}`;
    if (this.visiting.has(tag)) return new FErr('#CIRC!');
    this.visiting.add(tag);
    let v = this.evaluate(cell.f, sh, r, c);
    this.visiting.delete(tag);
    id.set(k, v);
    return v;
  }
  evaluate(src, sh, r = 0, c = 0) {
    try {
      let v = this.run(parse(src), { sh, r, c, depth: 0 });
      if (v instanceof Range) {
        if (v.rows === 1 && v.cols === 1) v = v.at(0, 0);
        else if (v.cols === 1 && r >= v.r1 && r <= v.r2) v = this.value(v.sheet, r, v.c1);
        else if (v.rows === 1 && c >= v.c1 && c <= v.c2) v = this.value(v.sheet, v.r1, c);
        else v = new FErr('#VALUE!');
      }
      if (Array.isArray(v)) v = v[0]?.[0] ?? null;
      if (typeof v === 'number' && !Number.isFinite(v)) v = new FErr('#NUM!');
      return v ?? 0;
    } catch (e) {
      if (e instanceof FErr) return e;
      if (e instanceof RangeError) return new FErr('#NUM!');
      return new FErr('#VALUE!');
    }
  }
  run(n, env) {
    switch (n.t) {
      case 'lit': return n.v;
      case 'cell':
      case 'range':
        return new Range(this.sheetByName(n.sheet, env.sh), n.r1, n.c1, n.r2, n.c2, this);
      case 'name': {
        const def = Object.entries(this.wb.names).find(([k]) => k.toLowerCase() === n.name.toLowerCase());
        if (!def || env.depth > 20) throw new FErr('#NAME?');
        return this.run(parse(def[1].replace(/^=/, '')), { ...env, depth: env.depth + 1 });
      }
      case 'neg': return -toNumber(this.scalar(n.a, env));
      case 'bin': {
        const a = this.scalar(n.a, env), b = this.scalar(n.b, env);
        switch (n.op) {
          case '+': return toNumber(a) + toNumber(b);
          case '-': return toNumber(a) - toNumber(b);
          case '*': return toNumber(a) * toNumber(b);
          case '/': { const d = toNumber(b); if (!d) throw new FErr('#DIV/0!'); return toNumber(a) / d; }
          case '^': return toNumber(a) ** toNumber(b);
          case '&': return toText(a) + toText(b);
          case '=': return compare(a, b) === 0;
          case '<>': return compare(a, b) !== 0;
          case '<': return compare(a, b) < 0;
          case '>': return compare(a, b) > 0;
          case '<=': return compare(a, b) <= 0;
          default: return compare(a, b) >= 0;
        }
      }
      case 'call': {
        const f = FUNCTIONS[n.name];
        if (!f) throw new FErr('#NAME?');
        if (f.lazy) return f.fn({ calc: this, env, args: n.args, get: (x) => this.scalar(x, env), raw: (x) => this.run(x, env) });
        return f.fn(...n.args.map((a) => this.run(a, env)));
      }
    }
  }
  scalar(n, env) {
    const v = this.run(n, env);
    if (v instanceof Range) {
      if (v.rows === 1 && v.cols === 1) return v.at(0, 0);
      if (v.cols === 1 && env.r >= v.r1 && env.r <= v.r2) return this.value(v.sheet, env.r, v.c1);
      if (v.rows === 1 && env.c >= v.c1 && env.c <= v.c2) return this.value(v.sheet, v.r1, env.c);
      throw new FErr('#VALUE!');
    }
    return v;
  }
}

const refText = (p) =>
  (p.c === null ? '' : (p.ac ? '$' : '') + colName(p.c)) + (p.r === null ? '' : (p.ar ? '$' : '') + (p.r + 1));

/** Rewrite every reference in a formula. `fn(parts, sheetName)` returns new parts or null (#REF!). */
export function mapRefs(src, fn) {
  let tk;
  try { tk = tokenize(src); } catch { return src; }
  return tk.map((t) => {
    if (t.type !== 'ref') return t.text;
    const parts = fn(t.ref.split(':').map(parsePart), t.sheet ? unquote(t.sheet) : null);
    if (!parts) return '#REF!';
    return (t.sheet ? t.sheet + '!' : '') + parts.map(refText).join(':');
  }).join('');
}

/** Move relative references, as when copying a formula. */
export const shiftFormula = (src, dr, dc) =>
  mapRefs(src, (parts) => {
    const out = parts.map((p) => ({
      ...p,
      r: p.r === null || p.ar ? p.r : p.r + dr,
      c: p.c === null || p.ac ? p.c : p.c + dc,
    }));
    return out.some((p) => p.r < 0 || p.c < 0) ? null : out;
  });

/** Adjust references after inserting (n>0) or deleting (n<0) rows/cols of `target` at index `at`. */
export const adjustForInsert = (src, axis, at, n, sameSheet, target) =>
  mapRefs(src, (parts, sheet) => {
    if (sheet ? sheet.toLowerCase() !== target.toLowerCase() : !sameSheet) return parts;
    const out = parts.map((p) => ({ ...p }));
    const v = out.map((p) => p[axis]);
    if (v[0] === null) return parts;
    if (n > 0) out.forEach((p) => { if (p[axis] >= at) p[axis] += n; });
    else {
      const end = at - n; // first index after the deleted block
      const lo = v[0], hi = v[v.length - 1];
      if (lo >= at && hi < end) return null;
      out.forEach((p, i) => {
        if (p[axis] >= end) p[axis] += n;
        else if (p[axis] >= at) p[axis] = i === 0 ? at : at - 1;
      });
    }
    return out;
  });

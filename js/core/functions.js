// Worksheet functions. Plain functions get evaluated args; `lazy` ones get the syntax nodes.
import { FErr, Range, toNumber, toText, compare } from './formula.js';
import { dateToSerial, serialToDate, formatValue, parseInput } from './format.js';

export const FUNCTIONS = {};
const def = (names, fn, lazy = false) => names.split(' ').forEach((n) => (FUNCTIONS[n] = { fn, lazy }));
const lazy = (names, fn) => def(names, fn, true);
const err = (c) => { throw new FErr(c); };

const scalar = (v) => (v instanceof Range ? v.at(0, 0) : v);
const num = (v) => toNumber(scalar(v));
const str = (v) => toText(scalar(v));
const matrix = (v) => (v instanceof Range ? v.matrix() : Array.isArray(v) ? v : [[v]]);
const list = (v) => matrix(v).flat();
const check = (v) => { if (v instanceof FErr) throw v; return v; };

// Numbers as SUM sees them: text/booleans inside ranges are ignored, direct arguments are converted.
function nums(args) {
  const out = [];
  for (const a of args) {
    if (a instanceof Range || Array.isArray(a)) {
      for (const v of list(a)) { check(v); if (typeof v === 'number') out.push(v); }
    } else if (a !== null) out.push(toNumber(a));
  }
  return out;
}
const sum = (a) => a.reduce((s, v) => s + v, 0);
const avg = (a) => (a.length ? sum(a) / a.length : err('#DIV/0!'));
const variance = (a, pop) => {
  if (a.length < (pop ? 1 : 2)) err('#DIV/0!');
  const m = avg(a);
  return sum(a.map((v) => (v - m) ** 2)) / (a.length - (pop ? 0 : 1));
};
const median = (a) => {
  if (!a.length) err('#NUM!');
  const s = [...a].sort((x, y) => x - y), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

def('SUM', (...a) => sum(nums(a)));
def('AVERAGE', (...a) => avg(nums(a)));
def('MIN', (...a) => { const n = nums(a); return n.length ? n.reduce((x, y) => Math.min(x, y)) : 0; });
def('MAX', (...a) => { const n = nums(a); return n.length ? n.reduce((x, y) => Math.max(x, y)) : 0; });
def('PRODUCT', (...a) => nums(a).reduce((x, y) => x * y, 1));
def('MEDIAN', (...a) => median(nums(a)));
def('MODE MODE.SNGL', (...a) => {
  const n = nums(a), count = new Map();
  n.forEach((v) => count.set(v, (count.get(v) || 0) + 1));
  let best, top = 1;
  for (const [v, c] of count) if (c > top) { best = v; top = c; }
  return best ?? err('#N/A');
});
def('STDEV STDEV.S', (...a) => Math.sqrt(variance(nums(a))));
def('STDEVP STDEV.P', (...a) => Math.sqrt(variance(nums(a), true)));
def('VAR VAR.S', (...a) => variance(nums(a)));
def('VARP VAR.P', (...a) => variance(nums(a), true));
def('COUNT', (...a) => a.reduce((s, x) => s + list(x).filter((v) => typeof v === 'number').length, 0));
def('COUNTA', (...a) => a.reduce((s, x) => s + list(x).filter((v) => v !== null && v !== '').length, 0));
def('COUNTBLANK', (r) => list(r).filter((v) => v === null || v === '').length);
def('LARGE', (r, k) => nums([r]).sort((a, b) => b - a)[num(k) - 1] ?? err('#NUM!'));
def('SMALL', (r, k) => nums([r]).sort((a, b) => a - b)[num(k) - 1] ?? err('#NUM!'));
def('RANK RANK.EQ', (x, r, order) => {
  const s = nums([r]).sort((a, b) => (order && num(order) ? a - b : b - a));
  const i = s.indexOf(num(x));
  return i < 0 ? err('#N/A') : i + 1;
});
def('SUBTOTAL', (code, ...a) => {
  const n = num(code) % 100;
  const map = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 9: 'SUM', 10: 'VAR' };
  return map[n] ? FUNCTIONS[map[n]].fn(...a) : err('#VALUE!');
});

// ---- criteria functions ----
function matcher(criteria) {
  const c = scalar(criteria);
  if (typeof c !== 'string') return (v) => v !== null && compare(v, c) === 0;
  const m = /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(c);
  const op = m[1] || '=';
  let target = m[2];
  const parsed = parseInput(target).v;
  if (typeof parsed !== 'string') target = parsed ?? '';
  const wild = typeof target === 'string' && /[*?]/.test(target)
    ? new RegExp('^' + target.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i')
    : null;
  return (v) => {
    if (v instanceof FErr) return false;
    let eq;
    if (target === '') eq = v === null || v === '';
    else if (wild) eq = typeof v === 'string' && wild.test(v);
    else eq = v !== null && typeof v === typeof target && compare(v, target) === 0;
    if (op === '=') return eq;
    if (op === '<>') return !eq;
    if (v === null || typeof v !== typeof target) return false;
    const d = compare(v, target);
    return op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0;
  };
}
function pick(pairs) {
  let keep = null;
  for (let i = 0; i < pairs.length; i += 2) {
    const test = matcher(pairs[i + 1]);
    const hit = list(pairs[i]).map(test);
    keep = keep ? keep.map((k, j) => k && hit[j]) : hit;
  }
  return keep || [];
}
const picked = (values, keep) => {
  const v = list(values);
  return keep.map((k, i) => (k ? v[i] : null)).filter((x) => typeof x === 'number');
};
def('COUNTIF COUNTIFS', (...a) => pick(a).filter(Boolean).length);
def('SUMIF', (r, c, s) => sum(picked(s || r, pick([r, c]))));
def('AVERAGEIF', (r, c, s) => avg(picked(s || r, pick([r, c]))));
def('SUMIFS', (s, ...p) => sum(picked(s, pick(p))));
def('AVERAGEIFS', (s, ...p) => avg(picked(s, pick(p))));
def('MAXIFS', (s, ...p) => { const v = picked(s, pick(p)); return v.length ? Math.max(...v) : 0; });
def('MINIFS', (s, ...p) => { const v = picked(s, pick(p)); return v.length ? Math.min(...v) : 0; });
def('SUMPRODUCT', (...a) => {
  const ms = a.map(list);
  if (ms.some((m) => m.length !== ms[0].length)) err('#VALUE!');
  return sum(ms[0].map((_, i) => ms.reduce((p, m) => p * (typeof check(m[i]) === 'number' ? m[i] : 0), 1)));
});

// ---- math ----
const round = (x, d, f) => {
  const p = 10 ** Math.trunc(d);
  const y = Math.abs(x) * p;
  return (Math.sign(x) * f(parseFloat(y.toPrecision(15)))) / p;
};
def('ROUND', (x, d) => round(num(x), d === undefined ? 0 : num(d), Math.round));
def('ROUNDUP', (x, d) => round(num(x), d === undefined ? 0 : num(d), Math.ceil));
def('ROUNDDOWN TRUNC', (x, d) => round(num(x), d === undefined ? 0 : num(d), Math.floor));
def('INT', (x) => Math.floor(num(x)));
def('CEILING CEILING.MATH', (x, s) => { const u = s === undefined ? 1 : num(s); return u ? Math.ceil(num(x) / u) * u : 0; });
def('FLOOR FLOOR.MATH', (x, s) => { const u = s === undefined ? 1 : num(s); return u ? Math.floor(num(x) / u) * u : 0; });
def('MROUND', (x, s) => { const u = num(s); return u ? Math.round(num(x) / u) * u : 0; });
def('MOD', (x, y) => { const d = num(y); if (!d) err('#DIV/0!'); return num(x) - d * Math.floor(num(x) / d); });
def('QUOTIENT', (x, y) => { const d = num(y); if (!d) err('#DIV/0!'); return Math.trunc(num(x) / d); });
def('ABS', (x) => Math.abs(num(x)));
def('SIGN', (x) => Math.sign(num(x)));
def('SQRT', (x) => (num(x) < 0 ? err('#NUM!') : Math.sqrt(num(x))));
def('POWER', (x, y) => num(x) ** num(y));
def('EXP', (x) => Math.exp(num(x)));
def('LN', (x) => Math.log(num(x)));
def('LOG10', (x) => Math.log10(num(x)));
def('LOG', (x, b) => Math.log(num(x)) / Math.log(b === undefined ? 10 : num(b)));
def('PI', () => Math.PI);
for (const f of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh']) def(f.toUpperCase(), (x) => Math[f](num(x)));
def('ATAN2', (x, y) => Math.atan2(num(y), num(x)));
def('RADIANS', (x) => (num(x) * Math.PI) / 180);
def('DEGREES', (x) => (num(x) * 180) / Math.PI);
def('RAND', () => Math.random());
def('RANDBETWEEN', (a, b) => Math.floor(Math.random() * (num(b) - num(a) + 1)) + num(a));
def('EVEN', (x) => Math.sign(num(x)) * Math.ceil(Math.abs(num(x)) / 2) * 2);
def('ODD', (x) => { const n = num(x); return (Math.sign(n) || 1) * (Math.ceil((Math.abs(n) - 1) / 2) * 2 + 1); });
const fact = (n) => { let r = 1; for (let i = 2; i <= n && r < Infinity; i++) r *= i; return r; };
def('FACT', (x) => (num(x) < 0 ? err('#NUM!') : fact(Math.floor(num(x)))));
def('COMBIN', (n, k) => Math.round(fact(num(n)) / (fact(num(k)) * fact(num(n) - num(k)))));
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
def('GCD', (...a) => nums(a).reduce(gcd, 0));
def('LCM', (...a) => nums(a).reduce((x, y) => (x && y ? (x * y) / gcd(x, y) : 0), 1));

// ---- logic ----
const truthy = (v) => {
  check(v);
  if (typeof v === 'string') {
    if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
    err('#VALUE!');
  }
  return !!v;
};
lazy('IF', ({ args, get, raw }) => (truthy(get(args[0])) ? (args[1] ? raw(args[1]) : true) : args[2] ? raw(args[2]) : false));
lazy('IFS', ({ args, get, raw }) => {
  for (let i = 0; i + 1 < args.length; i += 2) if (truthy(get(args[i]))) return raw(args[i + 1]);
  return err('#N/A');
});
const safe = (get, node) => { try { const v = get(node); return v; } catch (e) { if (e instanceof FErr) return e; throw e; } };
lazy('IFERROR', ({ args, get }) => { const v = safe(get, args[0]); return v instanceof FErr ? get(args[1]) : v; });
lazy('IFNA', ({ args, get }) => { const v = safe(get, args[0]); return v instanceof FErr && v.code === '#N/A' ? get(args[1]) : v; });
lazy('ISERROR', ({ args, get }) => safe(get, args[0]) instanceof FErr);
lazy('ISERR', ({ args, get }) => { const v = safe(get, args[0]); return v instanceof FErr && v.code !== '#N/A'; });
lazy('ISNA', ({ args, get }) => { const v = safe(get, args[0]); return v instanceof FErr && v.code === '#N/A'; });
lazy('CHOOSE', ({ args, get, raw }) => {
  const i = Math.floor(toNumber(get(args[0])));
  return i >= 1 && i < args.length ? raw(args[i]) : err('#VALUE!');
});
lazy('SWITCH', ({ args, get, raw }) => {
  const v = get(args[0]);
  let i = 1;
  for (; i + 1 < args.length; i += 2) if (compare(v, get(args[i])) === 0) return raw(args[i + 1]);
  return i < args.length ? raw(args[i]) : err('#N/A');
});
const bools = (a) => a.flatMap((x) => (x instanceof Range ? list(x).filter((v) => v !== null && typeof v !== 'string') : [x])).map(truthy);
def('AND', (...a) => bools(a).every(Boolean));
def('OR', (...a) => bools(a).some(Boolean));
def('XOR', (...a) => bools(a).filter(Boolean).length % 2 === 1);
def('NOT', (x) => !truthy(scalar(x)));
def('TRUE', () => true);
def('FALSE', () => false);
def('NA', () => err('#N/A'));

// ---- information ----
def('ISBLANK', (x) => scalar(x) === null);
def('ISNUMBER', (x) => typeof scalar(x) === 'number');
def('ISTEXT', (x) => typeof scalar(x) === 'string');
def('ISNONTEXT', (x) => typeof scalar(x) !== 'string');
def('ISLOGICAL', (x) => typeof scalar(x) === 'boolean');
def('ISEVEN', (x) => Math.trunc(num(x)) % 2 === 0);
def('ISODD', (x) => Math.abs(Math.trunc(num(x)) % 2) === 1);
def('N', (x) => (typeof scalar(x) === 'string' ? 0 : num(x)));

// ---- text ----
def('CONCAT CONCATENATE', (...a) => a.flatMap(list).map(toText).join(''));
def('TEXTJOIN', (d, skip, ...a) => {
  let v = a.flatMap(list).map(toText);
  if (truthy(scalar(skip))) v = v.filter((x) => x !== '');
  return v.join(str(d));
});
def('LEN', (x) => str(x).length);
def('LEFT', (x, n) => str(x).slice(0, n === undefined ? 1 : Math.max(0, num(n))));
def('RIGHT', (x, n) => { const s = str(x), k = n === undefined ? 1 : Math.max(0, num(n)); return k ? s.slice(-k) : ''; });
def('MID', (x, s, n) => (num(s) < 1 || num(n) < 0 ? err('#VALUE!') : str(x).substr(num(s) - 1, num(n))));
def('UPPER', (x) => str(x).toUpperCase());
def('LOWER', (x) => str(x).toLowerCase());
def('PROPER', (x) => str(x).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()));
def('TRIM', (x) => str(x).replace(/\s+/g, ' ').trim());
def('CLEAN', (x) => str(x).replace(/[\x00-\x1f]/g, ''));
def('REPT', (x, n) => str(x).repeat(Math.max(0, Math.min(num(n), 10000))));
def('EXACT', (a, b) => str(a) === str(b));
def('CHAR', (n) => String.fromCharCode(num(n)));
def('CODE', (s) => str(s).charCodeAt(0) || err('#VALUE!'));
def('FIND', (f, s, at) => { const i = str(s).indexOf(str(f), at === undefined ? 0 : num(at) - 1); return i < 0 ? err('#VALUE!') : i + 1; });
def('SEARCH', (f, s, at) => {
  const i = str(s).toLowerCase().indexOf(str(f).toLowerCase(), at === undefined ? 0 : num(at) - 1);
  return i < 0 ? err('#VALUE!') : i + 1;
});
def('REPLACE', (s, at, n, t) => { const x = str(s), i = num(at) - 1; return x.slice(0, i) + str(t) + x.slice(i + num(n)); });
def('SUBSTITUTE', (s, a, b, k) => {
  const x = str(s), old = str(a), neu = str(b);
  if (!old) return x;
  const parts = x.split(old);
  if (k === undefined) return parts.join(neu);
  const n = num(k);
  return parts.reduce((out, p, i) => out + (i ? (i === n ? neu : old) : '') + p, '');
});
def('TEXT', (v, f) => formatValue(scalar(v), str(f)).text);
def('FIXED', (v, d) => formatValue(num(v), '#,##0' + ((d === undefined ? 2 : num(d)) > 0 ? '.' + '0'.repeat(d === undefined ? 2 : num(d)) : '')).text);
def('VALUE', (s) => { const v = parseInput(str(s).trim()).v; return typeof v === 'number' ? v : err('#VALUE!'); });
def('T', (x) => (typeof scalar(x) === 'string' ? scalar(x) : ''));

// ---- date & time ----
const today = () => { const d = new Date(); return dateToSerial(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
const date = (x) => {
  const v = scalar(x);
  if (typeof v === 'string') { const p = parseInput(v).v; if (typeof p === 'number') return serialToDate(p); }
  return serialToDate(num(v));
};
def('TODAY', today);
def('NOW', () => { const d = new Date(); return today() + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; });
def('DATE', (y, m, d) => dateToSerial(num(y), num(m), num(d)));
def('TIME', (h, m, s) => ((num(h) * 3600 + num(m) * 60 + num(s)) / 86400) % 1);
def('YEAR', (x) => date(x).getUTCFullYear());
def('MONTH', (x) => date(x).getUTCMonth() + 1);
def('DAY', (x) => date(x).getUTCDate());
def('HOUR', (x) => date(x).getUTCHours());
def('MINUTE', (x) => date(x).getUTCMinutes());
def('SECOND', (x) => date(x).getUTCSeconds());
def('WEEKDAY', (x, t) => { const d = date(x).getUTCDay(); return t !== undefined && num(t) === 2 ? ((d + 6) % 7) + 1 : d + 1; });
const addMonths = (x, n, end) => {
  const d = date(x), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1 + Math.trunc(n);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return dateToSerial(y, m, end ? last : Math.min(d.getUTCDate(), last));
};
def('EDATE', (x, n) => addMonths(x, num(n)));
def('EOMONTH', (x, n) => addMonths(x, num(n), true));
def('DAYS', (a, b) => Math.floor(num(a)) - Math.floor(num(b)));
def('DATEDIF', (a, b, u) => {
  const s = date(a), e = date(b), unit = str(u).toUpperCase();
  if (e < s) err('#NUM!');
  let months = (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + e.getUTCMonth() - s.getUTCMonth();
  if (e.getUTCDate() < s.getUTCDate()) months--;
  if (unit === 'D') return Math.floor((e - s) / 864e5);
  if (unit === 'M') return months;
  if (unit === 'Y') return Math.floor(months / 12);
  if (unit === 'YM') return months % 12;
  return err('#NUM!');
});
def('NETWORKDAYS', (a, b, h) => {
  const off = new Set(h ? list(h).filter((v) => typeof v === 'number').map(Math.floor) : []);
  let s = Math.floor(num(a)), e = Math.floor(num(b)), sign = 1, n = 0;
  if (s > e) { [s, e] = [e, s]; sign = -1; }
  if (e - s > 200000) err('#NUM!');
  for (let d = s; d <= e; d++) { const w = serialToDate(d).getUTCDay(); if (w % 6 && !off.has(d)) n++; }
  return n * sign;
});

// ---- lookup & reference ----
function find(value, arr, mode) {
  const v = scalar(value);
  if (mode === 0) {
    const test = typeof v === 'string' && /[*?]/.test(v) ? matcher(v) : (x) => x !== null && !(x instanceof FErr) && typeof x === typeof v && compare(x, v) === 0;
    return arr.findIndex(test);
  }
  let best = -1;
  for (let i = 0; i < arr.length; i++) {
    const x = arr[i];
    if (x === null || x instanceof FErr || typeof x !== typeof v) continue;
    const d = compare(x, v) * mode;
    if (d === 0) return i;
    if (d < 0 && (best < 0 || compare(x, arr[best]) * mode > 0)) best = i;
  }
  return best;
}
def('MATCH', (v, r, t) => { const i = find(v, list(r), t === undefined ? 1 : Math.sign(num(t))); return i < 0 ? err('#N/A') : i + 1; });
def('VLOOKUP', (v, r, col, approx) => {
  const m = matrix(r), c = num(col) - 1;
  if (c < 0) err('#VALUE!');
  const i = find(v, m.map((row) => row[0]), approx === undefined || truthy(scalar(approx)) ? 1 : 0);
  if (i < 0) err('#N/A');
  return c < m[i].length ? m[i][c] : err('#REF!');
});
def('HLOOKUP', (v, r, row, approx) => {
  const m = matrix(r), k = num(row) - 1;
  const i = find(v, m[0] || [], approx === undefined || truthy(scalar(approx)) ? 1 : 0);
  if (i < 0) err('#N/A');
  return m[k] ? m[k][i] : err('#REF!');
});
def('XLOOKUP', (v, look, ret, missing, mode) => {
  const md = mode === undefined ? 0 : num(mode);
  const i = find(v, list(look), md === -1 ? 1 : md === 1 ? -1 : 0);
  if (i < 0) return missing !== undefined && missing !== null ? scalar(missing) : err('#N/A');
  return list(ret)[i] ?? null;
});
def('INDEX', (r, row, col) => {
  let i = row === undefined ? 0 : num(row), j = col === undefined ? 0 : num(col);
  if (r instanceof Range) {
    if (r.rows === 1 && col === undefined) { j = i; i = 1; }
    if (r.cols === 1 && !j) j = 1;
    if (r.rows === 1 && !i) i = 1;
    if (i > r.rows || j > r.cols || i < 0 || j < 0) err('#REF!');
    return new Range(r.sheet, i ? r.r1 + i - 1 : r.r1, j ? r.c1 + j - 1 : r.c1, i ? r.r1 + i - 1 : r.r2, j ? r.c1 + j - 1 : r.c2, r.ctx);
  }
  return matrix(r)[(i || 1) - 1]?.[(j || 1) - 1] ?? err('#REF!');
});
lazy('ROW', ({ args, raw, env }) => (args.length ? raw(args[0]).r1 + 1 : env.r + 1));
lazy('COLUMN', ({ args, raw, env }) => (args.length ? raw(args[0]).c1 + 1 : env.c + 1));
def('ROWS', (r) => (r instanceof Range ? r.rows : matrix(r).length));
def('COLUMNS', (r) => (r instanceof Range ? r.cols : matrix(r)[0].length));
def('OFFSET', (r, dr, dc, h, w) => {
  if (!(r instanceof Range)) err('#VALUE!');
  const r1 = r.r1 + num(dr), c1 = r.c1 + num(dc);
  const rows = h === undefined ? r.rows : num(h), cols = w === undefined ? r.cols : num(w);
  if (r1 < 0 || c1 < 0 || rows < 1 || cols < 1) err('#REF!');
  return new Range(r.sheet, r1, c1, r1 + rows - 1, c1 + cols - 1, r.ctx);
});
lazy('INDIRECT', ({ args, get, calc, env }) => calc.run(parseRef(toText(get(args[0]))), env));
import { parse } from './formula.js';
const parseRef = (s) => { const n = parse(s); return n.t === 'cell' || n.t === 'range' || n.t === 'name' ? n : err('#REF!'); };

// ---- finance ----
def('PMT', (r, n, pv, fv, type) => {
  const i = num(r), k = num(n), p = num(pv), f = fv === undefined ? 0 : num(fv), t = type === undefined ? 0 : num(type);
  if (!k) err('#NUM!');
  if (!i) return -(p + f) / k;
  const g = (1 + i) ** k;
  return (-i * (p * g + f)) / ((1 + i * t) * (g - 1));
});
def('FV', (r, n, pmt, pv, type) => {
  const i = num(r), k = num(n), m = num(pmt), p = pv === undefined ? 0 : num(pv), t = type === undefined ? 0 : num(type);
  if (!i) return -(p + m * k);
  const g = (1 + i) ** k;
  return -(p * g + (m * (1 + i * t) * (g - 1)) / i);
});
def('PV', (r, n, pmt, fv, type) => {
  const i = num(r), k = num(n), m = num(pmt), f = fv === undefined ? 0 : num(fv), t = type === undefined ? 0 : num(type);
  if (!i) return -(f + m * k);
  const g = (1 + i) ** k;
  return -(f + (m * (1 + i * t) * (g - 1)) / i) / g;
});
def('NPV', (r, ...a) => nums(a).reduce((s, v, i) => s + v / (1 + num(r)) ** (i + 1), 0));

export const FUNCTION_NAMES = () => Object.keys(FUNCTIONS).sort();

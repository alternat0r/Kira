// Excel-style number formats and typed-input parsing.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EPOCH = Date.UTC(1899, 11, 30);

export const dateToSerial = (y, m, d, h = 0, mi = 0, s = 0) => (Date.UTC(y, m - 1, d, h, mi, s) - EPOCH) / 864e5;
export const serialToDate = (n) => new Date(EPOCH + Math.round(n * 864e5));

export const FORMATS = [
  ['General', 'General'],
  ['Number', '#,##0.00'],
  ['Integer', '0'],
  ['Currency (RM)', '"RM"#,##0.00'],
  ['Currency ($)', '$#,##0.00'],
  ['Accounting', '_("RM"* #,##0.00_);_("RM"* (#,##0.00);_("RM"* "-"??_);_(@_)'],
  ['Percent', '0.00%'],
  ['Scientific', '0.00E+00'],
  ['Date (dd/mm/yyyy)', 'dd/mm/yyyy'],
  ['Date (yyyy-mm-dd)', 'yyyy-mm-dd'],
  ['Date (d mmm yyyy)', 'd mmm yyyy'],
  ['Time', 'h:mm AM/PM'],
  ['Date and time', 'dd/mm/yyyy h:mm'],
  ['Text', '@'],
];

export function general(n) {
  if (!isFinite(n)) return '#NUM!';
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e11 || a < 1e-9) return n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E');
  return String(parseFloat(n.toPrecision(11)));
}

export const isDateFormat = (nf) => /[ymdhs]/i.test(nf.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, '')) && !/general/i.test(nf);

function formatDate(n, fmt) {
  const d = serialToDate(n);
  const ampm = /am\/pm/i.test(fmt);
  const H = d.getUTCHours();
  const pad = (v) => String(v).padStart(2, '0');
  let lastH = false;
  return fmt.replace(/\[\$[^\]]*\]|"([^"]*)"|\\(.)|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|am\/pm/gi, (t, quoted, esc) => {
    if (quoted !== undefined) return quoted;
    if (esc !== undefined) return esc;
    const l = t.toLowerCase();
    if (l.startsWith('[')) return '';
    if (l === 'am/pm') return H < 12 ? 'AM' : 'PM';
    if (l[0] === 'h') { lastH = true; const h = ampm ? H % 12 || 12 : H; return l === 'hh' ? pad(h) : h; }
    if (l[0] === 's') return l === 'ss' ? pad(d.getUTCSeconds()) : d.getUTCSeconds();
    if (l === 'm' || l === 'mm') {
      const isMin = lastH;
      lastH = false;
      const v = isMin ? d.getUTCMinutes() : d.getUTCMonth() + 1;
      return l === 'mm' ? pad(v) : v;
    }
    lastH = false;
    if (l === 'yyyy') return d.getUTCFullYear();
    if (l === 'yy') return pad(d.getUTCFullYear() % 100);
    if (l === 'mmmm') return MONTHS[d.getUTCMonth()];
    if (l === 'mmm') return MONTHS[d.getUTCMonth()].slice(0, 3);
    if (l === 'dddd') return DAYS[d.getUTCDay()];
    if (l === 'ddd') return DAYS[d.getUTCDay()].slice(0, 3);
    if (l === 'dd') return pad(d.getUTCDate());
    return d.getUTCDate();
  });
}

function splitSections(fmt) {
  const out = [''];
  let q = false;
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '"') q = !q;
    if (ch === ';' && !q) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}

/** Returns {text, color?} for a value shown with format `nf`. */
export function formatValue(v, nf) {
  if (v === null || v === undefined) return { text: '' };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE' };
  if (!nf || /^general$/i.test(nf)) return { text: typeof v === 'number' ? general(v) : String(v) };
  const sections = splitSections(nf);
  if (typeof v === 'string') {
    const t = sections[3] ?? (sections[0].includes('@') ? sections[0] : null);
    return { text: t ? t.replace(/_./g, ' ').replace(/\*./g, '').replace(/"/g, '').replace(/@/g, v) : v };
  }
  if (nf === '@') return { text: general(v) };
  let sec = sections[0], n = v;
  if (v < 0 && sections.length > 1) { sec = sections[1]; n = -v; }
  else if (v === 0 && sections.length > 2) sec = sections[2];
  const colorM = /\[(red|blue|green|black|magenta|cyan|yellow|white)\]/i.exec(sec);
  const color = colorM ? colorM[1].toLowerCase() : undefined;
  sec = sec.replace(/\[(red|blue|green|black|magenta|cyan|yellow|white)\]/gi, '').replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"');
  if (isDateFormat(sec)) return { text: n < 0 ? '########' : formatDate(n, sec), color };

  // literal prefix / number pattern / literal suffix
  const clean = sec.replace(/_./g, ' ').replace(/\*./g, '');
  let pre = '', pat = '', post = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const add = (s) => (pat ? (post += s) : (pre += s));
    if (ch === '"') {
      const j = clean.indexOf('"', i + 1);
      add(clean.slice(i + 1, j < 0 ? clean.length : j));
      i = j < 0 ? clean.length : j;
    } else if (ch === '\\') add(clean[++i] ?? '');
    else if (/[0#?]/.test(ch) || (pat && !post && /[.,]/.test(ch)) || (!pat && ch === '.' && /[0#]/.test(clean[i + 1]))) pat += ch;
    else if (pat && !post && /e/i.test(ch) && /[+-]/.test(clean[i + 1])) { pat += 'E' + clean[++i]; }
    else add(ch);
  }
  const sign = v < 0 && sections.length === 1 ? '-' : '';
  n = Math.abs(n);
  if (!pat) return { text: pre + post, color };
  if ((pre + post).includes('%')) n *= 100;
  let body;
  const [intPat, decPat = ''] = pat.split(/E/)[0].split('.');
  const decimals = decPat.replace(/[^0#?]/g, '').length;
  const minDec = decPat.replace(/[^0]/g, '').length;
  if (/E/.test(pat)) {
    body = n.toExponential(decimals).replace(/e([+-])(\d+)/, (_, s, d) => 'E' + s + d.padStart(2, '0'));
  } else {
    const trailing = /,+$/.exec(pat);
    if (trailing) n /= 1000 ** trailing[0].length;
    let [i, d = ''] = n.toFixed(Math.min(decimals, 20)).split('.');
    while (d.length > minDec && d.endsWith('0')) d = d.slice(0, -1);
    const minInt = intPat.replace(/[^0]/g, '').length;
    i = i === '0' && minInt === 0 ? '' : i.padStart(minInt, '0');
    if (/[0#?],[0#?]/.test(intPat)) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    body = i + (d ? '.' + d : '');
  }
  return { text: sign + pre + body + post, color };
}

/** Interpret what a user typed: {v, nf?} or {f}. */
export function parseInput(text, currentNf) {
  if (currentNf === '@') return { v: text };
  if (text.length > 1 && text[0] === '=') return { f: text.slice(1) };
  if (text[0] === "'") return { v: text.slice(1) };
  const t = text.trim();
  if (!t) return { v: text === '' ? undefined : text };
  if (/^(true|false)$/i.test(t)) return { v: t.toLowerCase() === 'true' };
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d\d))?$/.exec(t)) && +m[2] <= 12 && +m[3] <= 31)
    return { v: dateToSerial(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0)), nf: currentNf || (m[4] ? 'dd/mm/yyyy h:mm' : 'yyyy-mm-dd') };
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)) && +m[2] <= 12 && +m[1] <= 31)
    return { v: dateToSerial(+m[3], +m[2], +m[1]), nf: currentNf || 'dd/mm/yyyy' };
  if ((m = /^(\d{1,2}):(\d\d)(?::(\d\d))?\s*(am|pm)?$/i.exec(t)) && +m[1] < 24 && +m[2] < 60) {
    let h = +m[1];
    if (m[4]) h = (h % 12) + (m[4].toLowerCase() === 'pm' ? 12 : 0);
    return { v: (h * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400, nf: currentNf || (m[4] ? 'h:mm AM/PM' : 'h:mm') };
  }
  m = /^([+-])?\s*(RM|\$|€|£)?\s*([+-])?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(e[+-]?\d+)?\s*(%)?$/i.exec(t);
  if (m && !(/^0\d/.test(t) && !t.includes('.'))) {
    let v = parseFloat(m[4].replace(/,/g, '') + (m[5] || ''));
    if (m[1] === '-' || m[3] === '-') v = -v;
    let nf = currentNf;
    if (m[6]) { v /= 100; nf = nf || (m[4].includes('.') ? '0.00%' : '0%'); }
    else if (m[2]) nf = nf || (m[2].toUpperCase() === 'RM' ? '"RM"#,##0.00' : `"${m[2]}"#,##0.00`);
    else if (m[4].includes(',')) nf = nf || (m[4].includes('.') ? '#,##0.00' : '#,##0');
    return nf ? { v, nf } : { v };
  }
  return { v: text };
}

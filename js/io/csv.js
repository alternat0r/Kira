// CSV / TSV import and export.
import { newWorkbook, setCell, getCell, usedExtent, MAX_ROWS, MAX_COLS } from '../core/model.js';
import { parseInput, formatValue } from '../core/format.js';

export function detectDelimiter(text) {
  const line = text.slice(0, 5000).split('\n')[0];
  const count = (d) => line.split(d).length;
  return [',', ';', '\t', '|'].sort((a, b) => count(b) - count(a))[0];
}

export function parseCSV(text, delim = detectDelimiter(text)) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch !== '"') cur += ch;
      else if (text[i + 1] === '"') { cur += '"'; i++; }
      else q = false;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export function readCSV(text, name, delim) {
  const wb = newWorkbook(name);
  const sh = wb.sheets[0];
  parseCSV(text.replace(/^\ufeff/, ''), delim).slice(0, MAX_ROWS).forEach((row, r) => row.slice(0, MAX_COLS).forEach((t, c) => {
    if (t === '') return;
    // formulas in CSV files are kept as text, so opening a file never runs anything
    const p = t[0] === '=' ? { v: t } : parseInput(t);
    setCell(sh, r, c, { v: p.v, s: p.nf ? { nf: p.nf } : undefined });
  }));
  return wb;
}

export function writeCSV(sheet, calc) {
  const { r, c } = usedExtent(sheet);
  const lines = [];
  for (let y = 0; y <= r; y++) {
    const row = [];
    for (let x = 0; x <= c; x++) {
      const v = calc.value(sheet, y, x);
      const nf = getCell(sheet, y, x)?.s?.nf;
      let t = v?.code ?? (typeof v === 'number' && !nf ? String(v) : formatValue(v, nf).text);
      // stop spreadsheet programs treating exported text as a formula
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t) && Number.isNaN(Number(t))) t = "'" + t;
      row.push(/[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
    }
    lines.push(row.join(','));
  }
  return '\ufeff' + lines.join('\r\n');
}

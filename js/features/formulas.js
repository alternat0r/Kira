// Formulas tab: AutoSum and the function list.
import { app } from '../app.js';
import { el, modal, popup } from '../ui.js';
import { getCell, setCell, rangeName, usedExtent } from '../core/model.js';
import { FUNCTION_NAMES } from '../core/functions.js';
import { startEdit } from '../grid/view.js';

const HELP = {
  SUM: ['SUM(number1, [number2], …)', 'Adds numbers.'],
  AVERAGE: ['AVERAGE(number1, …)', 'Mean of the numbers.'],
  COUNT: ['COUNT(value1, …)', 'How many cells hold numbers.'],
  COUNTA: ['COUNTA(value1, …)', 'How many cells are not empty.'],
  MIN: ['MIN(number1, …)', 'Smallest number.'],
  MAX: ['MAX(number1, …)', 'Largest number.'],
  IF: ['IF(test, value_if_true, [value_if_false])', 'Chooses between two values.'],
  IFS: ['IFS(test1, value1, …)', 'First value whose test is true.'],
  IFERROR: ['IFERROR(value, fallback)', 'Replaces errors.'],
  SUMIF: ['SUMIF(range, criteria, [sum_range])', 'Adds the cells that match.'],
  SUMIFS: ['SUMIFS(sum_range, range1, criteria1, …)', 'Adds cells matching every condition.'],
  COUNTIF: ['COUNTIF(range, criteria)', 'Counts the cells that match.'],
  VLOOKUP: ['VLOOKUP(value, table, column, [approximate])', 'Looks down the first column.'],
  XLOOKUP: ['XLOOKUP(value, lookup, return, [not_found])', 'Finds a value and returns its partner.'],
  INDEX: ['INDEX(range, row, [column])', 'The cell at a position.'],
  MATCH: ['MATCH(value, range, [type])', 'Position of a value.'],
  ROUND: ['ROUND(number, digits)', 'Rounds a number.'],
  TEXT: ['TEXT(value, format)', 'Formats a value as text.'],
  CONCAT: ['CONCAT(text1, …)', 'Joins text.'],
  TEXTJOIN: ['TEXTJOIN(delimiter, ignore_empty, text1, …)', 'Joins text with a separator.'],
  TODAY: ['TODAY()', "Today's date."],
  DATE: ['DATE(year, month, day)', 'Builds a date.'],
  PMT: ['PMT(rate, periods, present_value)', 'Loan repayment.'],
  SUMPRODUCT: ['SUMPRODUCT(range1, range2, …)', 'Multiplies pairs and adds.'],
};

function autosum(fn = 'SUM') {
  const sh = app.sheet, sel = app.sel;
  const isNum = (r, c) => r >= 0 && c >= 0 && typeof app.calc.value(sh, r, c) === 'number';
  if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) {
    // total each selected column (or row) underneath (or beside) the selection
    const u = usedExtent(sh);
    const r2 = Math.min(sel.r2, Math.max(u.r, sel.r1)), c2 = Math.min(sel.c2, Math.max(u.c, sel.c1));
    app.change(() => {
      if (sel.r1 !== r2 || r2 !== sel.r2) {
        for (let c = sel.c1; c <= c2; c++) setCell(sh, r2 + 1, c, { ...getCell(sh, r2 + 1, c), v: undefined, f: `${fn}(${rangeName({ r1: sel.r1, c1: c, r2, c2: c })})` });
      } else setCell(sh, sel.r1, c2 + 1, { ...getCell(sh, sel.r1, c2 + 1), v: undefined, f: `${fn}(${rangeName({ r1: sel.r1, c1: sel.c1, r2: sel.r1, c2 })})` });
    });
    return;
  }
  const { r, c } = app.view;
  let text = `=${fn}(`;
  let top = r;
  while (isNum(top - 1, c)) top--;
  let left = c;
  while (isNum(r, left - 1)) left--;
  if (top < r) text += rangeName({ r1: top, c1: c, r2: r - 1, c2: c }) + ')';
  else if (left < c) text += rangeName({ r1: r, c1: left, r2: r, c2: c - 1 }) + ')';
  startEdit(text, 'edit');
}

async function functionList() {
  const search = el('input', { type: 'search', placeholder: 'Search functions' });
  const list = el('div', { class: 'fnlist' });
  let close;
  const render = () => list.replaceChildren(...FUNCTION_NAMES().filter((n) => n.includes(search.value.toUpperCase())).map((n) =>
    el('button', { type: 'button', onclick: () => { close(); startEdit(`=${n}(`, 'edit'); } },
      el('b', {}, HELP[n]?.[0] || `${n}(…)`), el('small', {}, HELP[n]?.[1] || ''))));
  search.oninput = render;
  render();
  await modal({ title: `Functions (${FUNCTION_NAMES().length})`, body: [search, list], onOpen: (_, c) => { close = c; search.focus(); } });
}

export default function formulas() {
  const sumMenu = (e) => {
    const b = e.currentTarget.getBoundingClientRect();
    popup(b.left, b.bottom, ['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX'].map((f) => ({ label: f, run: () => autosum(f) })));
  };
  app.ribbon(
    { tab: 'Home', group: 'find', id: 'autosum', label: 'Σ AutoSum', title: 'Sum the numbers above or to the left (Alt+=)', run: () => autosum() },
    { tab: 'Formulas', group: 'auto', id: 'autosum2', label: 'Σ AutoSum ▾', run: sumMenu },
    { tab: 'Formulas', group: 'auto', id: 'functions', label: 'ƒx Insert function', run: functionList },
    { tab: 'Formulas', group: 'auto', id: 'recalc', label: '⟳ Recalculate', title: 'Recalculate now (F9)', run: () => { app.calc.reset(); app.emit('select'); } },
  );
  addEventListener('keydown', (e) => {
    if (!app.doc || document.querySelector('dialog[open]')) return;
    if (e.altKey && e.key === '=') { e.preventDefault(); autosum(); }
    if (e.key === 'F9') { e.preventDefault(); app.calc.reset(); app.emit('select'); }
  });
}

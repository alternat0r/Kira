import test from 'node:test';
import assert from 'node:assert/strict';
import { newWorkbook, setCell, getCell } from '../js/core/model.js';
import { Calc, shiftFormula, adjustForInsert } from '../js/core/formula.js';
import { formatValue, parseInput } from '../js/core/format.js';
import { History } from '../js/core/history.js';

const wb = newWorkbook();
const sh = wb.sheets[0];
[[1, 'apple', 10], [2, 'banana', 20], [3, 'cherry', 30]].forEach((row, r) => row.forEach((v, c) => setCell(sh, r, c, { v })));
const ev = (f) => { const v = new Calc(wb).evaluate(f, sh, 10, 10); return v?.code ?? v; };

test('arithmetic and precedence', () => {
  assert.equal(ev('1+2*3^2'), 19);
  assert.equal(ev('-(2+3)%'), -0.05);
  assert.equal(ev('"a"&1&TRUE'), 'a1TRUE');
  assert.equal(ev('1/0'), '#DIV/0!');
  assert.equal(ev('NOPE(1)'), '#NAME?');
});
test('functions', () => {
  assert.equal(ev('SUM(A1:A3,4)'), 10);
  assert.equal(ev('AVERAGE(C:C)'), 20);
  assert.equal(ev('VLOOKUP("banana",B1:C3,2,FALSE)'), 20);
  assert.equal(ev('INDEX(C1:C3,MATCH("cherry",B1:B3,0))'), 30);
  assert.equal(ev('SUMIF(A1:A3,">1",C1:C3)'), 50);
  assert.equal(ev('COUNTIF(B1:B3,"*an*")'), 1);
  assert.equal(ev('IFERROR(1/0,"x")'), 'x');
  assert.equal(ev('ROUND(2.675,2)'), 2.68);
  assert.equal(ev('TEXT(DATE(2026,12,28),"d mmm yyyy")'), '28 Dec 2026');
  assert.equal(ev('XLOOKUP(2,A1:A3,B1:B3)'), 'banana');
});
test('circular and long chains', () => {
  const w = newWorkbook(), s = w.sheets[0];
  setCell(s, 0, 0, { f: 'B1' });
  setCell(s, 0, 1, { f: 'A1' });
  assert.equal(new Calc(w).value(s, 0, 0).code, '#CIRC!');
  setCell(s, 0, 2, { v: 1 });
  for (let r = 1; r < 20000; r++) setCell(s, r, 2, { f: `C${r}+1` });
  const calc = new Calc(w);
  calc.warmUp();
  assert.equal(calc.value(s, 19999, 2), 20000);
});
test('reference rewriting', () => {
  assert.equal(shiftFormula('A1+$B$2+C$3+SUM(A:A)', 1, 1), 'B2+$B$2+D$3+SUM(B:B)');
  assert.equal(adjustForInsert('SUM(A1:A5)', 'r', 2, 2, true, 'Sheet1'), 'SUM(A1:A7)');
  assert.equal(adjustForInsert('A3+A9', 'r', 2, -1, true, 'Sheet1'), '#REF!+A8');
});
test('input and formats', () => {
  assert.deepEqual(parseInput('1,234.50'), { v: 1234.5, nf: '#,##0.00' });
  assert.equal(parseInput('45%').v, 0.45);
  assert.equal(parseInput('007').v, '007');
  assert.equal(formatValue(-1234.5, '"RM"#,##0.00').text, '-RM1,234.50');
  assert.equal(formatValue(parseInput('28/12/2026').v, 'dd/mm/yyyy').text, '28/12/2026');
});
test('undo / redo', () => {
  const w = newWorkbook(), h = new History();
  h.run(w, () => setCell(w.sheets[0], 0, 0, { v: 5 }));
  h.undo(w);
  assert.equal(getCell(w.sheets[0], 0, 0), undefined);
  h.redo(w);
  assert.equal(getCell(w.sheets[0], 0, 0).v, 5);
});

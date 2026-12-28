import test from 'node:test';
import assert from 'node:assert/strict';
import { newWorkbook, newSheet, setCell, getCell } from '../js/core/model.js';
import { writeXLSX } from '../js/io/xlsx-write.js';
import { readXLSX } from '../js/io/xlsx-read.js';
import { readCSV, writeCSV } from '../js/io/csv.js';
import { Calc } from '../js/core/formula.js';
import { paginate } from '../js/core/pages.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('xlsx round trip keeps values, formulas, styles and objects', async () => {
  const wb = newWorkbook('t');
  const sh = wb.sheets[0];
  setCell(sh, 0, 0, { v: 'Name & <co>', s: { b: true, fill: '#ffcc00', h: 'center' } });
  setCell(sh, 0, 1, { v: 'Total' });
  setCell(sh, 1, 0, { v: 'a' });
  setCell(sh, 1, 1, { v: 1234.5, s: { nf: '"RM"#,##0.00' } });
  setCell(sh, 2, 1, { f: 'SUM(B2:B2)', s: { bb: '2 #ff0000' } });
  setCell(sh, 3, 0, { v: true, n: 'a note' });
  sh.colW[0] = 150;
  sh.rowH[1] = 40;
  sh.merges.push({ r1: 5, c1: 0, r2: 5, c2: 2 });
  sh.freeze = { r: 1, c: 0 };
  sh.tables.push({ id: 't', r1: 0, c1: 0, r2: 2, c2: 1, style: 'TableStyleMedium2', header: true, banded: true });
  sh.images.push({ id: 'i', src: PNG, x: 100, y: 100, w: 120, h: 80, crop: { l: 0.1, t: 0, r: 0.2, b: 0 } });
  sh.charts.push({ id: 'c', type: 'column', title: 'Sales', range: 'A1:B2', x: 300, y: 50, w: 360, h: 220 });
  sh.cf.push({ range: { r1: 1, c1: 1, r2: 2, c2: 1 }, type: 'gt', a: '10', style: { fill: '#ffc7ce' } });
  sh.dv.push({ range: { r1: 1, c1: 2, r2: 4, c2: 2 }, type: 'list', list: 'yes,no' });
  wb.sheets.push(newSheet('Other sheet'));
  setCell(wb.sheets[1], 0, 0, { f: 'Sheet1!B3*2' });

  const back = await readXLSX(await writeXLSX(wb), 't');
  const s = back.sheets[0];
  assert.equal(back.sheets.length, 2);
  assert.equal(getCell(s, 0, 0).v, 'Name & <co>');
  assert.equal(getCell(s, 0, 0).s.b, true);
  assert.equal(getCell(s, 0, 0).s.fill, '#ffcc00');
  assert.equal(getCell(s, 1, 1).s.nf, '"RM"#,##0.00');
  assert.equal(getCell(s, 2, 1).f, 'SUM(B2:B2)');
  assert.equal(getCell(s, 2, 1).s.bb, '2 #ff0000');
  assert.equal(getCell(s, 3, 0).n, 'a note');
  assert.equal(s.colW[0], 150);
  assert.equal(s.rowH[1], 40);
  assert.deepEqual(s.merges, [{ r1: 5, c1: 0, r2: 5, c2: 2 }]);
  assert.deepEqual(s.freeze, { r: 1, c: 0 });
  assert.equal(s.tables[0].style, 'TableStyleMedium2');
  assert.equal(s.images[0].w, 120);
  assert.equal(s.images[0].crop.r, 0.2);
  assert.equal(s.charts[0].type, 'column');
  assert.equal(s.charts[0].title, 'Sales');
  assert.equal(s.charts[0].range, 'A1:B2');
  assert.equal(s.cf[0].type, 'gt');
  assert.equal(s.dv[0].list, 'yes,no');
  assert.equal(new Calc(back).value(back.sheets[1], 0, 0), 2469);
});

test('csv import never creates formulas and export guards them', () => {
  const wb = readCSV('a,b\n=1+1,"x,y"\n5%,007\n', 't');
  const sh = wb.sheets[0];
  assert.equal(getCell(sh, 1, 0).v, '=1+1');
  assert.equal(getCell(sh, 1, 0).f, undefined);
  assert.equal(getCell(sh, 2, 1).v, '007');
  assert.match(writeCSV(sh, new Calc(wb)), /'=1\+1,"x,y"/);
});

test('A4 pagination', () => {
  const wb = newWorkbook();
  const sh = wb.sheets[0];
  assert.equal(paginate(sh).pages.length, 1);
  for (let r = 0; r < 336; r++) setCell(sh, r, 0, { v: r });
  assert.equal(paginate(sh).pages.length, 7);
});

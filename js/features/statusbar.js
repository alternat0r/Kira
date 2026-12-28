// Live Sum / Average / Count of the selection.
import { app } from '../app.js';
import { $ } from '../ui.js';
import { unkey, inRange } from '../core/model.js';
import { general } from '../core/format.js';

function update() {
  const out = $('#statusCalc');
  const sel = app.sel;
  out.textContent = '';
  if (sel.r1 === sel.r2 && sel.c1 === sel.c2) return;
  let count = 0, n = 0, sum = 0, min = Infinity, max = -Infinity;
  for (const k of app.sheet.cells.keys()) {
    const [r, c] = unkey(k);
    if (!inRange(sel, r, c)) continue;
    const v = app.calc.value(app.sheet, r, c);
    if (v === null || v === '') continue;
    count++;
    if (typeof v === 'number') { n++; sum += v; min = Math.min(min, v); max = Math.max(max, v); }
  }
  if (!count) return;
  const f = (v) => general(+v.toPrecision(12));
  out.textContent = (n ? `Average: ${f(sum / n)}   Min: ${f(min)}   Max: ${f(max)}   Sum: ${f(sum)}   ` : '') + `Count: ${count}`;
  out.style.whiteSpace = 'pre';
}
export default function statusbar() {
  app.on('select', update);
}

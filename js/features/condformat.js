// Conditional formatting: highlight rules, colour scales and data bars.
import { app } from '../app.js';
import { el, modal, popup, toast } from '../ui.js';
import { inRange, overlaps, usedExtent } from '../core/model.js';
import { FErr, compare, shiftFormula } from '../core/formula.js';
import { parseInput } from '../core/format.js';
import { styleHooks, cellPainters } from '../grid/render.js';

const STYLES = {
  red: { label: 'Red highlight', fill: '#ffc7ce', color: '#9c0006' },
  yellow: { label: 'Yellow highlight', fill: '#ffeb9c', color: '#9c5700' },
  green: { label: 'Green highlight', fill: '#c6efce', color: '#006100' },
  purple: { label: 'Plum highlight', fill: '#e8d5fa', color: '#4a1a75' },
  bold: { label: 'Bold red text', color: '#c00000', b: true },
};

function stats(env, rule, cache) {
  let s = cache.get(rule);
  if (s) return s;
  const u = usedExtent(env.sheet), g = rule.range;
  const nums = [], seen = new Map();
  for (let r = g.r1; r <= Math.min(g.r2, u.r); r++) for (let c = g.c1; c <= Math.min(g.c2, u.c); c++) {
    const v = env.calc.value(env.sheet, r, c);
    if (typeof v === 'number') nums.push(v);
    if (v !== null && v !== '') { const k = String(v).toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); }
  }
  nums.sort((a, b) => a - b);
  s = { nums, seen, min: nums[0], max: nums.at(-1), avg: nums.reduce((a, b) => a + b, 0) / (nums.length || 1) };
  cache.set(rule, s);
  return s;
}

function mix(a, b, t) {
  return '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
}

function test(env, rule, r, c, v, cache) {
  const operand = (x) => {
    if (typeof x === 'string' && x.startsWith('=')) return env.calc.evaluate(x.slice(1), env.sheet, r, c);
    return parseInput(String(x ?? '')).v ?? '';
  };
  if (rule.type === 'formula') {
    const res = env.calc.evaluate(shiftFormula(rule.a.replace(/^=/, ''), r - rule.range.r1, c - rule.range.c1), env.sheet, r, c);
    return !(res instanceof FErr) && !!res;
  }
  if (v === null || v === '' || v instanceof FErr) return false;
  switch (rule.type) {
    case 'gt': case 'lt': case 'between': {
      if (typeof v !== typeof operand(rule.a)) return false;
      if (rule.type === 'gt') return compare(v, operand(rule.a)) > 0;
      if (rule.type === 'lt') return compare(v, operand(rule.a)) < 0;
      return compare(v, operand(rule.a)) >= 0 && compare(v, operand(rule.b)) <= 0;
    }
    case 'eq': return compare(v, operand(rule.a)) === 0;
    case 'contains': return String(v).toLowerCase().includes(String(rule.a).toLowerCase());
    case 'duplicate': return stats(env, rule, cache).seen.get(String(v).toLowerCase()) > 1;
    default: {
      if (typeof v !== 'number') return false;
      const s = stats(env, rule, cache);
      const n = Math.max(1, +rule.a || 10);
      if (rule.type === 'top') return v >= s.nums[Math.max(0, s.nums.length - n)];
      if (rule.type === 'bottom') return v <= s.nums[Math.min(n, s.nums.length) - 1];
      return rule.type === 'above' ? v > s.avg : v < s.avg;
    }
  }
}

const caches = new WeakMap();
const cacheFor = (env) => { let c = caches.get(env); if (!c) caches.set(env, (c = new Map())); return c; };

styleHooks.push((env) => (r, c) => {
  let out = null;
  for (const rule of env.sheet.cf) {
    if (rule.type === 'bar' || !inRange(rule.range, r, c)) continue;
    const v = env.calc.value(env.sheet, r, c);
    if (rule.type === 'scale') {
      const s = stats(env, rule, cacheFor(env));
      if (typeof v !== 'number' || !s.nums.length) continue;
      const t = s.max === s.min ? 0.5 : (v - s.min) / (s.max - s.min);
      const col = rule.colors;
      out = { ...out, fill: col.length === 3 ? (t < 0.5 ? mix(col[0], col[1], t * 2) : mix(col[1], col[2], (t - 0.5) * 2)) : mix(col[0], col[1], t) };
    } else {
      try { if (test(env, rule, r, c, v, cacheFor(env))) out = { ...out, ...rule.style }; } catch { /* mismatched types never match */ }
    }
  }
  return out;
});

cellPainters.push((g, env, r, c, rect) => {
  for (const rule of env.sheet.cf) {
    if (rule.type !== 'bar' || !inRange(rule.range, r, c)) continue;
    const v = env.calc.value(env.sheet, r, c);
    if (typeof v !== 'number') continue;
    const s = stats(env, rule, cacheFor(env));
    const max = Math.max(Math.abs(s.max), Math.abs(s.min)) || 1;
    g.save();
    g.globalAlpha = 0.45;
    g.fillStyle = v < 0 ? '#e5484d' : rule.colors[0];
    g.fillRect(rect.x + 2, rect.y + 3, Math.max(1, (rect.w - 5) * (Math.abs(v) / max)), rect.h - 7);
    g.restore();
  }
});

function add(rule) {
  const range = { ...app.sel };
  app.change(() => (app.sheet.cf = [...app.sheet.cf, { ...rule, range }]));
}

async function highlight(type, title) {
  const needs = { gt: 1, lt: 1, eq: 1, between: 2, contains: 1, top: 1, bottom: 1, formula: 1 }[type] || 0;
  const label = { top: 'How many items', bottom: 'How many items', formula: 'Formula for the first selected cell, e.g. =B2>A2', between: 'From' }[type] || 'Value';
  const a = el('input', { value: type === 'top' || type === 'bottom' ? '10' : '' });
  const b = el('input');
  const style = el('select', {}, Object.entries(STYLES).map(([k, v]) => el('option', { value: k }, v.label)));
  const ok = await modal({
    title, body: [needs ? el('label', {}, label, a) : '', needs === 2 ? el('label', {}, 'To', b) : '', el('label', {}, 'Format', style)],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Apply', value: true, primary: true }],
  });
  if (!ok) return;
  if (needs && a.value.trim() === '') return toast('Enter a value for the rule.');
  const { label: _, ...look } = STYLES[style.value];
  add({ type, a: a.value.trim(), b: b.value.trim(), style: look });
}

function menu(e) {
  const b = e.currentTarget.getBoundingClientRect();
  popup(b.left, b.bottom, [
    { label: 'Greater than…', run: () => highlight('gt', 'Greater than') },
    { label: 'Less than…', run: () => highlight('lt', 'Less than') },
    { label: 'Between…', run: () => highlight('between', 'Between') },
    { label: 'Equal to…', run: () => highlight('eq', 'Equal to') },
    { label: 'Text contains…', run: () => highlight('contains', 'Text contains') },
    { label: 'Duplicate values…', run: () => highlight('duplicate', 'Duplicate values') },
    { label: 'Top items…', run: () => highlight('top', 'Top items') },
    { label: 'Bottom items…', run: () => highlight('bottom', 'Bottom items') },
    { label: 'Above average…', run: () => highlight('above', 'Above average') },
    { label: 'Below average…', run: () => highlight('below', 'Below average') },
    { label: 'Custom formula…', run: () => highlight('formula', 'Custom formula') },
    '-',
    { label: 'Colour scale green → red', run: () => add({ type: 'scale', colors: ['#f8696b', '#ffeb84', '#63be7b'] }) },
    { label: 'Colour scale white → leaf', run: () => add({ type: 'scale', colors: ['#ffffff', '#8cc45a'] }) },
    { label: 'Data bars', run: () => add({ type: 'bar', colors: ['#5a9e2f'] }) },
    '-',
    { label: 'Clear rules from selection', run: () => app.change(() => (app.sheet.cf = app.sheet.cf.filter((x) => !overlaps(x.range, app.sel)))) },
    { label: `Clear all rules (${app.sheet.cf.length})`, run: () => app.change(() => (app.sheet.cf = [])) },
  ]);
}

export default function condformat() {
  app.ribbon({ tab: 'Home', group: 'styles', id: 'cf', label: '🌡 Conditional ▾', title: 'Conditional formatting', run: menu });
}

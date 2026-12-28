// Application state and the registries that feature modules plug into.
import { newWorkbook, normRange } from './core/model.js';
import { History } from './core/history.js';
import { Calc } from './core/formula.js';
import { el, $ } from './ui.js';

const listeners = {};
export const app = {
  docs: [],
  current: -1,

  get doc() { return this.docs[this.current]; },
  get wb() { return this.doc?.wb; },
  get sheet() { return this.wb?.sheets[this.wb.active]; },
  get calc() { return this.doc?.calc; },
  get view() {
    const d = this.doc;
    return (d.views[d.wb.active] ||= { r: 0, c: 0, ar: 0, ac: 0, sx: 0, sy: 0 });
  },
  /** The selected rectangle (merged cells are expanded by the grid when selecting). */
  get sel() {
    const v = this.view;
    return v.range || normRange(v.r, v.c, v.ar, v.ac);
  },
  select(r, c, r2 = r, c2 = c) {
    const v = this.view;
    Object.assign(v, { r, c, ar: r2, ac: c2, range: null });
    this.emit('select');
  },

  on(evt, fn) { (listeners[evt] ||= []).push(fn); },
  emit(evt, ...args) { listeners[evt]?.forEach((fn) => fn(...args)); },

  /** Apply an undoable modification to the current workbook. */
  change(fn) {
    const d = this.doc;
    if (!d) return;
    d.history.run(d.wb, fn);
    this.touched();
  },
  touched() {
    const d = this.doc;
    d.calc.reset();
    d.dirty = true;
    d.modified = Date.now();
    this.emit('change', d);
  },
  undo() { if (this.doc?.history.undo(this.wb)) this.touched(); },
  redo() { if (this.doc?.history.redo(this.wb)) this.touched(); },

  // ---- documents ----
  addDoc(wb, extra = {}) {
    const doc = { wb, history: new History(), calc: new Calc(wb), views: [], zoom: null, dirty: false, pristine: false, ...extra };
    this.docs.push(doc);
    this.show(this.docs.length - 1);
    this.emit('docs');
    return doc;
  },
  newDoc() {
    let n = 1;
    while (this.docs.some((d) => d.wb.name === `Book${n}`)) n++;
    return this.addDoc(newWorkbook(`Book${n}`), { pristine: true });
  },
  show(i) {
    this.emit('commit');
    this.current = i;
    const home = i < 0;
    document.body.classList.toggle('at-home', home);
    $('#editor').hidden = home;
    $('#home').hidden = !home;
    this.emit('show', this.doc);
  },

  // ---- ribbon ----
  ribbonTabs: ['Home', 'Insert', 'Page', 'Formulas', 'Data', 'View', 'File'],
  ribbonTab: 'Home',
  ribbonItems: [],
  /** item: {tab, group, label, title, run, active?} or {tab, group, node} */
  ribbon(...items) { this.ribbonItems.push(...items); },
  renderRibbon() {
    const tabs = $('#ribbonTabs'), bar = $('#ribbon');
    tabs.replaceChildren(...this.ribbonTabs.filter((t) => this.ribbonItems.some((i) => i.tab === t)).map((t) =>
      el('button', {
        role: 'tab', ariaSelected: String(t === this.ribbonTab),
        onclick: () => { this.ribbonTab = t; this.renderRibbon(); },
      }, t)));
    const groups = new Map();
    for (const item of this.ribbonItems) {
      if (item.tab !== this.ribbonTab) continue;
      if (!groups.has(item.group)) groups.set(item.group, el('div', { class: 'group', role: 'group', ariaLabel: item.group }));
      if (!item.el) {
        item.el = item.node || el('button', {
          type: 'button', title: item.title || item.label, 'data-cmd': item.id,
          onclick: (e) => item.run(e),
          onmousedown: (e) => e.preventDefault(),
          [item.html ? 'html' : 'textContent']: item.html || item.label,
        });
        if (item.html) item.el.setAttribute('aria-label', item.title);
      }
      groups.get(item.group).append(item.el);
    }
    bar.replaceChildren(...groups.values());
    this.updateRibbon();
  },
  updateRibbon() {
    if (!this.doc) return;
    for (const item of this.ribbonItems) {
      if (item.active && item.el) item.el.classList.toggle('active', !!item.active());
      item.sync?.();
    }
  },

  // Context menu entries: functions returning arrays of popup items.
  cellMenu: [],
};

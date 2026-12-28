import { setJournal } from './model.js';

// Cells are immutable objects (always replaced), so undo only needs the changed entries
// plus a copy of the non-cell sheet properties.
const meta = (sh) => {
  const { cells, ...rest } = sh;
  return structuredClone(rest);
};
const snap = (wb) => ({ sheets: wb.sheets.slice(), metas: wb.sheets.map(meta), names: { ...wb.names }, active: wb.active });
function restore(wb, s) {
  wb.sheets = s.sheets.slice();
  wb.sheets.forEach((sh, i) => Object.assign(sh, structuredClone(s.metas[i])));
  wb.names = { ...s.names };
  wb.active = Math.min(s.active, wb.sheets.length - 1);
}

export class History {
  constructor(limit = 100) { this.undos = []; this.redos = []; this.limit = limit; this.busy = false; }
  run(wb, fn) {
    if (this.busy) return fn();
    this.busy = true;
    const before = snap(wb);
    const log = [];
    setJournal(log);
    try {
      fn();
    } catch (e) {
      this.apply(wb, { log, before }, true);
      throw e;
    } finally {
      setJournal(null);
      this.busy = false;
    }
    this.undos.push({ log, before, after: snap(wb) });
    if (this.undos.length > this.limit) this.undos.shift();
    this.redos = [];
  }
  apply(wb, entry, backwards) {
    const list = backwards ? entry.log.slice().reverse() : entry.log;
    for (const [sh, k, prev, next] of list) {
      const v = backwards ? prev : next;
      if (v) sh.cells.set(k, v);
      else sh.cells.delete(k);
    }
    restore(wb, backwards ? entry.before : entry.after);
  }
  undo(wb) {
    const e = this.undos.pop();
    if (!e) return false;
    this.apply(wb, e, true);
    this.redos.push(e);
    return true;
  }
  redo(wb) {
    const e = this.redos.pop();
    if (!e) return false;
    this.apply(wb, e, false);
    this.undos.push(e);
    return true;
  }
}

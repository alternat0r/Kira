// Floating objects (pictures and charts): drawing, selecting, moving, resizing, deleting.
import { app } from '../app.js';
import { popup } from '../ui.js';
import { overlayPainters } from '../grid/render.js';
import { grid, redraw } from '../grid/view.js';

export const kinds = {}; // list name -> {draw(g, obj, env), menu(obj), edit(obj), keepRatio}
let selected = null; // {list, id}
let preview = null; // object being dragged

export const selectedObject = () => selected && app.sheet?.[selected.list].find((o) => o.id === selected.id);
export const selectObject = (list, id) => { selected = id ? { list, id } : null; redraw(); app.updateRibbon(); };
export function updateObject(list, id, patch) {
  app.change(() => (app.sheet[list] = app.sheet[list].map((o) => (o.id === id ? { ...o, ...patch } : o))));
}
function remove() {
  if (!selectedObject()) return false;
  const { list, id } = selected;
  selected = null;
  app.change(() => (app.sheet[list] = app.sheet[list].filter((o) => o.id !== id)));
  return true;
}

const HANDLES = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]];

function find(x, y) {
  const slack = 7 / grid.zoom;
  const cur = selectedObject();
  if (cur) {
    const h = HANDLES.find(([hx, hy]) => Math.abs(x - (cur.x + cur.w * hx)) <= slack && Math.abs(y - (cur.y + cur.h * hy)) <= slack);
    if (h) return { list: selected.list, obj: cur, handle: h };
  }
  for (const list of ['charts', 'images']) {
    const obj = [...(app.sheet[list] || [])].reverse().find((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h);
    if (obj) return { list, obj };
  }
  return null;
}

export default function objects() {
  overlayPainters.push((g, env) => {
    for (const list of ['images', 'charts']) {
      for (let o of env.sheet[list]) {
        if (env.interactive && preview?.id === o.id) o = preview;
        g.save();
        kinds[list]?.draw(g, o, env);
        g.restore();
        if (env.interactive && selected?.id === o.id) {
          g.save();
          g.strokeStyle = '#d98a00';
          g.lineWidth = 1.5;
          g.strokeRect(o.x, o.y, o.w, o.h);
          g.fillStyle = '#ffffff';
          const s = 8 / grid.zoom;
          for (const [hx, hy] of HANDLES) {
            g.fillRect(o.x + o.w * hx - s / 2, o.y + o.h * hy - s / 2, s, s);
            g.strokeRect(o.x + o.w * hx - s / 2, o.y + o.h * hy - s / 2, s, s);
          }
          g.restore();
        }
      }
    }
  });

  grid.cursors.push((hit) => {
    const f = find(hit.x, hit.y);
    if (!f) return null;
    if (!f.handle) return 'move';
    const [hx, hy] = f.handle;
    return hx === 0.5 ? 'ns-resize' : hy === 0.5 ? 'ew-resize' : hx === hy ? 'nwse-resize' : 'nesw-resize';
  });

  grid.dragLayers.unshift((hit, e) => {
    if (hit.area !== 'cell') return null;
    const f = find(hit.x, hit.y);
    if (!f) { if (selected) selectObject(null); return null; }
    selectObject(f.list, f.obj.id);
    const start = { ...f.obj }, sx = e.clientX, sy = e.clientY;
    return {
      move: (ev) => {
        const dx = (ev.clientX - sx) / grid.zoom, dy = (ev.clientY - sy) / grid.zoom;
        const o = { ...start };
        if (!f.handle) { o.x = Math.max(0, start.x + dx); o.y = Math.max(0, start.y + dy); }
        else {
          const [hx, hy] = f.handle;
          if (hx === 1) o.w = Math.max(20, start.w + dx);
          if (hx === 0) { o.w = Math.max(20, start.w - dx); o.x = start.x + start.w - o.w; }
          if (hy === 1) o.h = Math.max(20, start.h + dy);
          if (hy === 0) { o.h = Math.max(20, start.h - dy); o.y = start.y + start.h - o.h; }
          // corners keep a picture's proportions (hold Shift to stretch)
          if (kinds[f.list].keepRatio && hx !== 0.5 && hy !== 0.5 && !ev.shiftKey) {
            o.h = Math.max(20, (o.w * start.h) / start.w);
            if (hy === 0) o.y = start.y + start.h - o.h;
          }
        }
        preview = o;
        redraw();
      },
      up: () => {
        const p = preview;
        preview = null;
        if (p) updateObject(f.list, p.id, { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: Math.round(p.h) });
      },
    };
  });

  grid.keys.unshift((e) => {
    const o = selectedObject();
    if (!o) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') return remove();
    if (e.key === 'Escape') { selectObject(null); return true; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) { const k = e.shiftKey ? 10 : 1; updateObject(selected.list, o.id, { x: Math.max(0, o.x + d[0] * k), y: Math.max(0, o.y + d[1] * k) }); return true; }
    return false;
  });

  grid.dblclick.push((hit) => {
    const f = find(hit.x, hit.y);
    if (!f) return false;
    kinds[f.list].edit(f.obj);
    return true;
  });

  app.cellMenu.unshift((hit) => {
    const f = hit.area === 'cell' && find(hit.x, hit.y);
    if (!f) return [];
    selectObject(f.list, f.obj.id);
    return [...kinds[f.list].menu(f.obj), { label: 'Delete', hint: 'Del', run: remove }];
  });
  app.on('show', () => { selected = null; preview = null; });
  app.on('sheet', () => (selected = null));
}

// Insert pictures and crop them. Cropping is non-destructive, so it can always be changed.
import { app } from '../app.js';
import { el, modal, pickFiles, toast } from '../ui.js';
import { uid } from '../core/model.js';
import { grid, redraw } from '../grid/view.js';
import { rectOf } from '../grid/geometry.js';
import { kinds, updateObject, selectObject, selectedObject } from './objects.js';

const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };
const cache = new Map();

export function loadImage(src) {
  let img = cache.get(src);
  if (!img) {
    img = new Image();
    img.ready = new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('The picture could not be read.')); });
    img.ready.then(() => { redraw(); app.emit('imageLoaded'); }, () => {});
    img.src = src;
    cache.set(src, img);
  }
  return img;
}

kinds.images = {
  keepRatio: true,
  draw(g, o) {
    const img = loadImage(o.src);
    if (!img.complete || !img.naturalWidth) {
      g.fillStyle = '#8884';
      g.fillRect(o.x, o.y, o.w, o.h);
      return;
    }
    const c = o.crop || NO_CROP;
    g.drawImage(img, c.l * img.naturalWidth, c.t * img.naturalHeight,
      (1 - c.l - c.r) * img.naturalWidth, (1 - c.t - c.b) * img.naturalHeight, o.x, o.y, o.w, o.h);
  },
  edit: (o) => cropExisting(o),
  menu: (o) => [
    { label: 'Crop picture…', run: () => cropExisting(o) },
    { label: 'Reset crop', disabled: !o.crop || !Object.values(o.crop).some(Boolean), run: () => applyCrop(o, NO_CROP) },
  ],
};

/** Crop dialog. Resolves to {l,t,r,b} fractions, or null if cancelled. */
export function cropDialog(src, crop = NO_CROP, title = 'Crop picture') {
  let box = { x: crop.l, y: crop.t, w: 1 - crop.l - crop.r, h: 1 - crop.t - crop.b };
  let ratio = 0;
  const img = el('img', { src, alt: 'Picture being cropped', draggable: false });
  const frame = el('div', { class: 'cropbox', tabIndex: 0, ariaLabel: 'Crop area. Use arrow keys to move, Shift plus arrows to resize.' },
    ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map((d) => el('i', { class: 'h ' + d, 'data-d': d })));
  const stage = el('div', { class: 'cropstage' }, img, frame);
  const info = el('small', { class: 'cropinfo' });
  const paint = () => {
    Object.assign(frame.style, { left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.w * 100 + '%', height: box.h * 100 + '%' });
    if (img.naturalWidth) info.textContent = `${Math.round(box.w * img.naturalWidth)} × ${Math.round(box.h * img.naturalHeight)} px`;
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function adjust(start, d, dx, dy) {
    const MIN = 0.03;
    let { x, y, w, h } = start;
    if (d === 'move') { x = clamp(x + dx, 0, 1 - w); y = clamp(y + dy, 0, 1 - h); }
    else {
      let x2 = x + w, y2 = y + h;
      if (d.includes('w')) x = clamp(x + dx, 0, x2 - MIN);
      if (d.includes('e')) x2 = clamp(x2 + dx, x + MIN, 1);
      if (d.includes('n')) y = clamp(y + dy, 0, y2 - MIN);
      if (d.includes('s')) y2 = clamp(y2 + dy, y + MIN, 1);
      w = x2 - x;
      h = y2 - y;
      if (ratio) {
        const k = ratio * (img.naturalHeight / img.naturalWidth); // w/h in fraction units
        if (d === 'n' || d === 's') w = h * k; else h = w / k;
        if (d.includes('w')) x = x2 - w;
        if (d.includes('n')) y = y2 - h;
        const over = Math.max((x + w - 1) / w, -x / w, (y + h - 1) / h, -y / h, 0);
        if (over > 1e-9) return box;
      }
    }
    return { x, y, w, h };
  }
  stage.addEventListener('pointerdown', (e) => {
    const d = e.target.dataset.d || (e.target === frame ? 'move' : null);
    if (!d) return;
    e.preventDefault();
    const start = { ...box }, size = stage.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    const move = (ev) => { box = adjust(start, d, (ev.clientX - sx) / size.width, (ev.clientY - sy) / size.height); paint(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
  frame.addEventListener('keydown', (e) => {
    const v = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!v) return;
    e.preventDefault();
    box = adjust(box, e.shiftKey ? 'se' : 'move', ...v);
    paint();
  });
  const setRatio = (r) => {
    ratio = r;
    if (r) {
      // largest centred box with that shape
      const k = r * (img.naturalHeight / img.naturalWidth);
      const w = Math.min(1, k), h = Math.min(1, 1 / k);
      box = { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
    }
    paint();
  };
  const ratios = el('div', { class: 'ratios' },
    [['Free', 0], ['Square', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9]].map(([t, r]) => el('button', { type: 'button', onclick: () => setRatio(r) }, t)),
    el('button', { type: 'button', onclick: () => { ratio = 0; box = { x: 0, y: 0, w: 1, h: 1 }; paint(); } }, 'Reset'),
    info);
  img.onload = paint;
  paint();
  return modal({
    title, wide: true,
    body: [ratios, el('div', { class: 'cropwrap' }, stage)],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Apply', value: true, primary: true }],
  }).then((ok) => (ok ? { l: box.x, t: box.y, r: Math.max(0, 1 - box.x - box.w), b: Math.max(0, 1 - box.y - box.h) } : null));
}

/** New size keeps the on-sheet scale of the remaining part. */
function applyCrop(o, crop) {
  const old = o.crop || NO_CROP;
  const sx = o.w / (1 - old.l - old.r), sy = o.h / (1 - old.t - old.b);
  updateObject('images', o.id, { crop, w: Math.round(sx * (1 - crop.l - crop.r)), h: Math.round(sy * (1 - crop.t - crop.b)) });
}
async function cropExisting(o) {
  const crop = await cropDialog(o.src, o.crop);
  if (crop) applyCrop(o, crop);
}

const readDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function insertImage(file) {
  if (!file) return;
  if (!/^image\/(png|jpe?g|gif|webp|bmp)$/.test(file.type)) return toast('Use a PNG, JPEG, GIF, WebP or BMP picture.');
  if (file.size > 20 * 1024 * 1024) return toast('That picture is over 20 MB. Please use a smaller one.');
  try {
    let src = await readDataUrl(file);
    const img = loadImage(src);
    await img.ready;
    // keep very large photos from bloating the document
    const MAX = 2400;
    if (Math.max(img.naturalWidth, img.naturalHeight) > MAX) {
      const k = MAX / Math.max(img.naturalWidth, img.naturalHeight);
      const canvas = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      src = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
    }
    const final = loadImage(src);
    await final.ready;
    const crop = await cropDialog(src, NO_CROP, 'Insert picture — crop if you like');
    if (!crop) return;
    const w0 = final.naturalWidth * (1 - crop.l - crop.r), h0 = final.naturalHeight * (1 - crop.t - crop.b);
    const k = Math.min(1, 420 / w0, 420 / h0);
    const at = rectOf(grid.geo, app.sel);
    const o = { id: uid(), src, crop, x: at.x, y: at.y, w: Math.round(w0 * k), h: Math.round(h0 * k) };
    app.change(() => (app.sheet.images = [...app.sheet.images, o]));
    selectObject('images', o.id);
    document.getElementById('stage').focus({ preventScroll: true });
  } catch (e) {
    toast(e.message || 'The picture could not be read.');
  }
}

export default function images() {
  app.on('pasteImage', insertImage);
  app.ribbon(
    { tab: 'Insert', group: 'media', id: 'image', label: '🖼 Picture', title: 'Insert a picture from your device', run: async () => insertImage((await pickFiles('image/*', false))[0]) },
    { tab: 'Insert', group: 'media', id: 'crop', label: '✂ Crop', title: 'Crop the selected picture', run: () => {
      const o = selectedObject();
      if (o?.src) cropExisting(o); else toast('Select a picture first.');
    } },
  );
}

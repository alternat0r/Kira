// Small DOM helpers: elements, dialogs, toasts and popup menus.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v; // only for trusted, static markup
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
export const $ = (s, root = document) => root.querySelector(s);

export function toast(message, ms = 3200) {
  let box = $('#toasts');
  if (!box) document.body.append((box = el('div', { id: 'toasts', role: 'status' })));
  const t = el('div', { class: 'toast' }, message);
  box.append(t);
  setTimeout(() => t.remove(), ms);
}

/** Open a modal. `buttons`: [{label, value, primary}]. Resolves with the clicked value (null if dismissed). */
export function modal({ title, body, buttons = [{ label: 'Close', value: null }], wide, onOpen }) {
  return new Promise((resolve) => {
    let result = null;
    const form = el('form', { method: 'dialog' });
    const dlg = el('dialog', { class: wide ? 'wide' : '' }, form);
    form.append(
      title ? el('h2', {}, title) : '',
      ...[body].flat().filter(Boolean),
      el('div', { class: 'actions' }, buttons.map((b) =>
        el('button', {
          type: b.primary ? 'submit' : 'button',
          class: b.primary ? 'primary' : '',
          onclick: (e) => { e.preventDefault(); result = b.value; dlg.close(); },
        }, b.label))),
    );
    // Enter in a text field must pick the primary action, not the first button.
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const p = buttons.find((b) => b.primary);
      if (p) { result = p.value; dlg.close(); }
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
    onOpen?.(dlg, (v) => { result = v; dlg.close(); });
  });
}
export const confirmBox = (title, message, ok = 'OK') =>
  modal({ title, body: el('p', {}, message), buttons: [{ label: 'Cancel', value: false }, { label: ok, value: true, primary: true }] });

export async function promptBox(title, label, value = '') {
  const input = el('input', { value });
  const ok = await modal({
    title,
    body: el('label', {}, label, input),
    buttons: [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }],
    onOpen: () => input.select(),
  });
  return ok ? input.value : null;
}

export function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
}
/** items: [{label, run, hint, disabled} | '-'] */
export function popup(x, y, items) {
  closeMenus();
  const menu = el('div', { class: 'menu', role: 'menu' }, items.map((i) =>
    i === '-' ? el('hr') : el('button', {
      type: 'button', role: 'menuitem', disabled: !!i.disabled,
      onclick: () => { closeMenus(); i.run(); },
    }, el('span', {}, i.label), i.hint ? el('small', {}, i.hint) : '')));
  (document.querySelector('dialog[open]') || document.body).append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
}
addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu')) closeMenus(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

export function download(name, data, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function pickFiles(accept, multiple = true) {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', accept, multiple, hidden: true });
    input.onchange = () => { resolve([...input.files]); input.remove(); };
    input.oncancel = () => { resolve([]); input.remove(); };
    document.body.append(input);
    input.click();
  });
}

// Dark / light mode button in the top bar (visible on the main page and in the editor).
import { app } from '../app.js';
import { $, el } from '../ui.js';
import { redraw } from '../grid/view.js';

const ICONS = {
  light: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/></svg>',
  dark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/></svg>',
};

export default function theme() {
  const button = el('button', { id: 'themeToggle', type: 'button' });
  const set = (t, save) => {
    document.documentElement.dataset.theme = t;
    if (save) localStorage.setItem('kira.theme', t);
    button.innerHTML = ICONS[t];
    button.title = button.ariaLabel = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    $('meta[name="theme-color"]').content = t === 'dark' ? '#17220f' : '#2f6b1f';
    if (app.doc) redraw();
    app.emit('theme', t);
  };
  button.onclick = () => set(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  $('#topActions').append(button);
  set(document.documentElement.dataset.theme);
}

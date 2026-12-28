// The main page. Other features add sections and buttons to it.
import { app } from '../app.js';
import { $, el } from '../ui.js';

app.homeActions = []; // () => element
app.homeSections = []; // () => element | null (may be async)
app.homeDecor = null; // () => element behind the content

export async function renderHome() {
  if (app.doc) return;
  const home = $('#home');
  const sections = await Promise.all(app.homeSections.map((f) => f()));
  if (app.doc) return;
  home.replaceChildren(
    app.homeDecor?.() || '',
    el('div', { class: 'home-inner' },
      el('div', { class: 'hero' },
        el('h1', {}, el('span', {}, 'Kira'), ' spreadsheets'),
        el('p', { class: 'slogan' }, el('b', {}, 'Free. Offline. Private.')),
        el('p', {}, 'Work with Excel files right in your browser. Your files never leave your device.'),
        el('div', { class: 'home-actions' },
          el('button', { class: 'primary big', onclick: () => app.newDoc() }, '＋ New spreadsheet'),
          el('button', { class: 'big', onclick: () => app.pickAndOpen() }, '📂 Open file'),
          app.homeActions.map((f) => f())),
        el('p', { class: 'hint' }, 'or drop .xlsx / .csv files anywhere on this page')),
      sections.filter(Boolean)),
  );
}

export default function home() {
  app.on('show', (doc) => { if (!doc) renderHome(); });
  app.on('ready', renderHome);
}

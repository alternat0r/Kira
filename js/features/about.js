// About menu: documentation, keyboard shortcuts, release notes and version.
import { app } from '../app.js';
import { $, el, modal, popup } from '../ui.js';
import { APP_VERSION, RELEASE_DATE } from '../version.js';
import { share } from './share.js';

async function docs(anchor = '') {
  await modal({
    title: 'Kira documentation',
    wide: true,
    body: [
      el('iframe', { src: 'docs.html?embed=1' + anchor, title: 'Kira documentation', class: 'docsframe' }),
      el('p', {}, el('a', { href: 'docs.html' + anchor, target: '_blank', rel: 'noopener' }, 'Open in a new tab ↗')),
    ],
  });
}

const REPO = 'https://github.com/alternat0r/Kira';
const external = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

const HIGHLIGHTS = [
  ['📊', 'Excel compatible', 'Open and save .xlsx and CSV files, with formulas, tables and charts.'],
  ['🔒', 'Private by design', 'No server, account or tracking. Your files stay on your device.'],
  ['📶', 'Works offline', 'Install it once and keep working without an internet connection.'],
  ['📄', 'Ready to print', 'A4 page layout, page thumbnails and PDF output.'],
];

async function about() {
  const facts = [
    ['Version', APP_VERSION],
    ['Released', new Date(RELEASE_DATE + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })],
    ['Licence', external(`${REPO}/blob/main/LICENSE`, 'Apache License 2.0')],
    ['Developer', external('https://github.com/alternat0r', 'alternat0r')],
  ];
  const action = await modal({
    body: el('div', { class: 'about' },
      el('header', {},
        el('img', { src: 'icons/icon.svg', alt: '', width: 72, height: 72 }),
        el('h2', {}, 'Kira'),
        el('p', {}, 'Spreadsheets in your browser'),
        el('span', { class: 'badge' }, `Version ${APP_VERSION}`)),
      el('p', { class: 'lead' }, '“Kira” means “count” in Malay. It is a free spreadsheet for everyday work, made to be fast, private and simple to use.'),
      el('ul', { class: 'highlights' }, HIGHLIGHTS.map(([icon, title, text]) =>
        el('li', {}, el('span', { ariaHidden: 'true' }, icon), el('div', {}, el('strong', {}, title), el('small', {}, text))))),
      el('dl', {}, facts.map(([term, value]) => el('div', {}, el('dt', {}, term), el('dd', {}, value)))),
      el('nav', { ariaLabel: 'Project links' },
        external(REPO, 'Source code'), external(`${REPO}/issues`, 'Report a problem'), external(`${REPO}/blob/main/CHANGELOG.md`, 'Release notes')),
      el('p', { class: 'fine' }, 'Kira is an independent project. It is not affiliated with or endorsed by Microsoft. Microsoft and Excel are trademarks of the Microsoft group of companies.')),
    buttons: [{ label: 'Documentation', value: 'docs' }, { label: 'Share Kira', value: 'share' }, { label: 'Close', value: null, primary: true }],
    // start at the top on small screens instead of jumping to the first focusable item
    onOpen: (dialog) => { dialog.querySelector('.primary').focus({ preventScroll: true }); dialog.scrollTop = 0; },
  });
  if (action === 'docs') docs();
  if (action === 'share') share();
}

export default function aboutMenu() {
  const button = el('button', {
    id: 'aboutButton', type: 'button', ariaHasPopup: 'menu',
    onclick: () => {
      const r = button.getBoundingClientRect();
      popup(r.right - 210, r.bottom + 4, [
        { label: '📘 Documentation', hint: 'F1', run: () => docs() },
        { label: '⌨ Keyboard shortcuts', run: () => docs('#shortcuts') },
        { label: '✨ What’s new', run: () => docs('#changes') },
        '-',
        { label: `ℹ About Kira v${APP_VERSION}`, run: about },
      ]);
    },
  }, 'About');
  $('#topActions').append(button);
  addEventListener('keydown', (e) => {
    if (e.key === 'F1') { e.preventDefault(); if (!$('dialog[open]')) docs(); }
  });
}

// About menu: documentation, keyboard shortcuts, release notes and version.
import { app } from '../app.js';
import { $, el, modal, popup } from '../ui.js';
import { APP_VERSION, RELEASE_DATE } from '../version.js';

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

const about = () => modal({
  title: 'About Kira',
  body: [
    el('p', {}, el('b', {}, `Kira version ${APP_VERSION}`), ` · released ${RELEASE_DATE}`),
    el('p', {}, '"Kira" means "count" in Malay. It is a free spreadsheet that works offline. Your files stay on your device: Kira has no server and uploads nothing.'),
    el('p', {}, el('a', { href: 'https://github.com/alternat0r/Kira', target: '_blank', rel: 'noopener noreferrer' }, 'Source code on GitHub'), ' · Apache License 2.0'),
  ],
});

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

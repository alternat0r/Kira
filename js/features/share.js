// "Like it? Share it." button on the main page.
import { app } from '../app.js';
import { el, modal, toast } from '../ui.js';

export const SITE = 'https://alternat0r.github.io/Kira/';
const TEXT = 'Kira — a free, offline and private spreadsheet that runs in your browser.';

async function copy() {
  try { await navigator.clipboard.writeText(SITE); toast('Link copied.'); }
  catch { toast('Select the link and copy it.'); }
}

export async function share() {
  if (navigator.share) {
    try { return await navigator.share({ title: 'Kira', text: TEXT, url: SITE }); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const u = encodeURIComponent(SITE), t = encodeURIComponent(TEXT);
  const links = [
    ['WhatsApp', `https://wa.me/?text=${t}%20${u}`],
    ['Telegram', `https://t.me/share/url?url=${u}&text=${t}`],
    ['X', `https://x.com/intent/post?url=${u}&text=${t}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
    ['Email', `mailto:?subject=Kira&body=${t}%20${u}`],
  ];
  const input = el('input', { value: SITE, readOnly: true, ariaLabel: 'Link to Kira', onfocus: () => input.select() });
  await modal({
    title: 'Share Kira',
    body: [
      el('div', { class: 'copyrow' }, input, el('button', { type: 'button', onclick: copy }, 'Copy link')),
      el('div', { class: 'sharelinks' }, links.map(([name, href]) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, name))),
    ],
  });
}

export default function sharing() {
  app.homeActions.push(() => el('button', { class: 'big', id: 'shareApp', onclick: share }, '♥ Like it? Share it.'));
}

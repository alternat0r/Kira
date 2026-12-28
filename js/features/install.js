// Install button and offline support (Progressive Web App).
import { app } from '../app.js';
import { el, modal, toast } from '../ui.js';
import { renderHome } from './home.js';

let prompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function install() {
  if (installed()) return toast('Kira is already installed and running as an app.');
  if (prompt) {
    const p = prompt;
    prompt = null;
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome === 'accepted') toast('Installing Kira…');
    return;
  }
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  await modal({
    title: 'Install Kira',
    body: ios
      ? el('p', {}, 'In Safari, tap the Share button, then "Add to Home Screen".')
      : [el('p', {}, 'Your browser has not offered a one-click install. You can still install Kira from its menu:'),
        el('ul', {},
          el('li', {}, 'Chrome: menu ⋮ → Cast, save and share → Install page as app.'),
          el('li', {}, 'Edge: menu ⋯ → Apps → Install this site as an app.'),
          el('li', {}, 'Android: menu ⋮ → Add to Home screen.')),
        el('p', {}, 'If Kira is already installed, open it from your apps.')],
  });
}

export default function installer() {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; });
  addEventListener('appinstalled', () => { prompt = null; toast('Kira is installed.'); renderHome(); });
  app.homeActions.push(() => el('button', { class: 'big', id: 'installApp', onclick: install }, '⤓ Install'));
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline support is unavailable:', e));
  }
  // files opened from the operating system when installed
  window.launchQueue?.setConsumer(async (params) => {
    if (params.files?.length) app.openFiles(await Promise.all(params.files.map((h) => h.getFile())));
  });
}

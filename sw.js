// Offline support. Network first, so a new release is picked up as soon as you are online.
const CACHE = 'kira-v1.0.0';
const FILES = [
  './',
  'css/docs.css',
  'css/style.css',
  'docs.html',
  'docs/img/chart.png',
  'docs/img/conditional.png',
  'docs/img/crop.png',
  'docs/img/editor.png',
  'docs/img/filter.png',
  'docs/img/functions.png',
  'docs/img/home-dark.png',
  'docs/img/home.png',
  'docs/img/pages.png',
  'docs/img/pivot.png',
  'docs/img/table-dialog.png',
  'docs/img/versions.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
  'icons/maskable-512.png',
  'index.html',
  'js/app.js',
  'js/boot.js',
  'js/core/format.js',
  'js/core/formula.js',
  'js/core/functions.js',
  'js/core/history.js',
  'js/core/model.js',
  'js/core/pages.js',
  'js/core/structure.js',
  'js/db.js',
  'js/features/about.js',
  'js/features/batik.js',
  'js/features/charts.js',
  'js/features/clipboard.js',
  'js/features/condformat.js',
  'js/features/documents.js',
  'js/features/dragdrop.js',
  'js/features/files.js',
  'js/features/find.js',
  'js/features/format.js',
  'js/features/formulas.js',
  'js/features/home.js',
  'js/features/images.js',
  'js/features/install.js',
  'js/features/notes.js',
  'js/features/objects.js',
  'js/features/pagelayout.js',
  'js/features/pivot.js',
  'js/features/print.js',
  'js/features/recent.js',
  'js/features/share.js',
  'js/features/sheets.js',
  'js/features/sizeguard.js',
  'js/features/sortfilter.js',
  'js/features/statusbar.js',
  'js/features/structure.js',
  'js/features/tables.js',
  'js/features/theme.js',
  'js/features/thumbnails.js',
  'js/features/validation.js',
  'js/features/versions.js',
  'js/grid/geometry.js',
  'js/grid/render.js',
  'js/grid/view.js',
  'js/io/csv.js',
  'js/io/ooxml.js',
  'js/io/xlsx-read.js',
  'js/io/xlsx-write.js',
  'js/io/xml.js',
  'js/io/zip.js',
  'js/main.js',
  'js/ui.js',
  'js/version.js',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kira-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return response;
      })
      .catch(async () => (await caches.match(request, { ignoreSearch: true })) || (request.mode === 'navigate' ? caches.match('./') : Response.error())),
  );
});

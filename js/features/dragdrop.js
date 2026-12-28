// Drop files anywhere to open them (images are inserted into the current sheet).
import { app } from '../app.js';
import { $, el } from '../ui.js';

export default function dragdrop() {
  const overlay = el('div', { id: 'dropOverlay', hidden: true }, el('div', {}, 'Drop to open'));
  document.body.append(overlay);
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    overlay.hidden = false;
  });
  addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('dragleave', (e) => {
    if (hasFiles(e) && --depth <= 0) { depth = 0; overlay.hidden = true; }
  });
  addEventListener('drop', (e) => {
    depth = 0;
    overlay.hidden = true;
    if (!hasFiles(e)) return;
    e.preventDefault();
    if ($('dialog[open]')) return;
    const files = [...e.dataTransfer.files];
    const images = files.filter((f) => f.type.startsWith('image/'));
    const others = files.filter((f) => !f.type.startsWith('image/'));
    if (others.length) app.openFiles(others);
    else if (images.length) {
      if (!app.doc) app.newDoc();
      app.emit('pasteImage', images[0]);
    }
  });
}

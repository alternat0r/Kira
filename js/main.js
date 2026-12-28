import { app } from './app.js';
import { initGrid, setZoom, grid } from './grid/view.js';
import { $ } from './ui.js';

import format from './features/format.js';
import structure from './features/structure.js';
import clipboard from './features/clipboard.js';
import sheets from './features/sheets.js';
import statusbar from './features/statusbar.js';
import theme from './features/theme.js';
import home from './features/home.js';
import documents from './features/documents.js';
import files from './features/files.js';
import pagelayout from './features/pagelayout.js';
import thumbnails from './features/thumbnails.js';
import dragdrop from './features/dragdrop.js';
import sizeguard from './features/sizeguard.js';
import recent from './features/recent.js';
import versions from './features/versions.js';
import tables from './features/tables.js';
import objects from './features/objects.js';
import images from './features/images.js';
import charts from './features/charts.js';
import sortfilter from './features/sortfilter.js';
import find from './features/find.js';
import condformat from './features/condformat.js';
import validation from './features/validation.js';
import notes from './features/notes.js';
import pivot from './features/pivot.js';
import formulas from './features/formulas.js';
import print from './features/print.js';
import batik from './features/batik.js';
import sharing from './features/share.js';
import installer from './features/installer.js';
import aboutMenu from './features/aboutMenu.js';
// Each feature module registers its own ribbon buttons, menus and event handlers.
const features = [format, structure, clipboard, sheets, statusbar, theme, home, documents, files, pagelayout, thumbnails, dragdrop, sizeguard, recent, versions, tables, objects, images, charts, sortfilter, find, condformat, validation, notes, pivot, formulas, print, batik, sharing, installer, aboutMenu];

initGrid();
for (const feature of features) feature();

$('#zoomIn').onclick = () => setZoom(grid.zoom * 1.15);
$('#zoomOut').onclick = () => setZoom(grid.zoom / 1.15);
$('#logo').onclick = () => app.emit('goHome');
app.on('show', () => app.renderRibbon());
app.on('change', () => app.updateRibbon());
app.show(-1);
app.emit('ready');

window.kira = { app, grid };

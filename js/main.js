import { app } from './app.js';
import { initGrid, setZoom, grid } from './grid/view.js';
import { $ } from './ui.js';

import format from './features/format.js';
import structure from './features/structure.js';
import clipboard from './features/clipboard.js';
import sheets from './features/sheets.js';
import statusbar from './features/statusbar.js';
import theme from './features/theme.js';
// Each feature module registers its own ribbon buttons, menus and event handlers.
const features = [format, structure, clipboard, sheets, statusbar, theme];

initGrid();
for (const feature of features) feature();

$('#zoomIn').onclick = () => setZoom(grid.zoom * 1.15);
$('#zoomOut').onclick = () => setZoom(grid.zoom / 1.15);
$('#logo').onclick = () => app.emit('goHome');
app.on('show', () => app.renderRibbon());
app.on('change', () => app.updateRibbon());
app.newDoc();
app.emit('ready');

window.kira = { app, grid };

// Opening and saving XLSX / CSV files.
import { app } from '../app.js';
import { el, toast, modal, pickFiles, download } from '../ui.js';
import { readXLSX } from '../io/xlsx-read.js';
import { writeXLSX } from '../io/xlsx-write.js';
import { readCSV, writeCSV } from '../io/csv.js';

export const ACCEPT = '.xlsx,.xlsm,.csv,.tsv,.txt';
app.openChecks = []; // async (file) => false to skip a file
app.openTransforms = []; // async (workbook, file) before the document is shown

export async function parseFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '') || 'Book';
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'xlsx' || ext === 'xlsm') return readXLSX(await file.arrayBuffer(), name);
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return readCSV(await file.text(), name, ext === 'tsv' ? '\t' : undefined);
  if (ext === 'xls') throw new Error('Old .xls files are not supported. Save it as .xlsx first.');
  throw new Error('Kira opens .xlsx, .xlsm, .csv, .tsv and .txt files.');
}

/** Replace the untouched blank document (if any) so opening a file never leaves an empty one behind. */
function dropBlankDocs() {
  for (let i = app.docs.length - 1; i >= 0; i--) {
    const d = app.docs[i];
    if (d.pristine && !d.dirty) {
      app.docs.splice(i, 1);
      if (app.current >= i) app.current--;
    }
  }
}

export function openWorkbook(wb, extra) {
  dropBlankDocs();
  return app.addDoc(wb, extra);
}

export async function openFiles(files) {
  for (const file of files) {
    let ok = true;
    for (const check of app.openChecks) if (ok) ok = await check(file);
    if (!ok) continue;
    try {
      toast(`Opening ${file.name}…`, 1500);
      await new Promise((r) => setTimeout(r, 30)); // let the message paint before parsing
      const wb = await parseFile(file);
      for (const t of app.openTransforms) await t(wb, file);
      openWorkbook(wb);
      app.emit('opened', app.doc, file);
    } catch (e) {
      console.warn(e);
      await modal({ title: 'Could not open the file', body: el('p', {}, `${file.name}: ${e.message}`) });
    }
  }
}
app.openFiles = openFiles;
app.pickAndOpen = async () => openFiles(await pickFiles(ACCEPT));

const safeName = (s) => s.replace(/[\\/:*?"<>|]/g, '_');

async function saveXlsx() {
  app.emit('commit');
  const doc = app.doc;
  if (!doc) return;
  try {
    const bytes = await writeXLSX(doc.wb);
    download(safeName(doc.wb.name) + '.xlsx', bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    doc.dirty = false;
    app.emit('saved', doc);
    app.emit('docs');
    toast('Saved to your downloads.');
  } catch (e) {
    console.error(e);
    toast('Could not save: ' + e.message, 6000);
  }
}
function saveCsv() {
  app.emit('commit');
  download(safeName(`${app.wb.name}${app.wb.sheets.length > 1 ? ' - ' + app.sheet.name : ''}`) + '.csv', writeCSV(app.sheet, app.calc), 'text/csv;charset=utf-8');
}

export default function files() {
  app.ribbon(
    { tab: 'File', group: 'io', id: 'open', label: '📂 Open', title: 'Open a file (Ctrl+O)', run: () => app.pickAndOpen() },
    { tab: 'File', group: 'io', id: 'save', label: '💾 Download .xlsx', title: 'Save as an Excel file (Ctrl+S)', run: saveXlsx },
    { tab: 'File', group: 'io', id: 'csv', label: 'Export CSV', title: 'Export the current sheet as CSV', run: saveCsv },
  );
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); saveXlsx(); }
    if (k === 'o') { e.preventDefault(); app.pickAndOpen(); }
  });
}

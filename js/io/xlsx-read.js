// .xlsx -> Kira workbook.
import { unzip } from './zip.js';
import { parseXML } from './xml.js';
import { newWorkbook, newSheet, parseRange, parseCellName, setCell, uid, rangeName } from '../core/model.js';
import { shiftFormula } from '../core/formula.js';
import { geometry } from '../grid/geometry.js';
import { EMU, widthToPx, BUILTIN_NF, INDEXED, CHART_TAGS, DV_TYPES } from './ooxml.js';

const resolve = (base, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) if (p === '..') parts.pop(); else if (p !== '.') parts.push(p);
  return parts.join('/');
};
const relsPath = (path) => path.replace(/([^/]*)$/, '_rels/$1.rels');
const on = (node) => !!node && node.attrs.val !== '0' && node.attrs.val !== 'false' && node.attrs.val !== 'none';
const yes = (v) => v === '1' || v === 'true';

function tint(hex, t) {
  if (!t) return hex;
  const out = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(t < 0 ? v * (1 + t) : v + (255 - v) * t).toString(16).padStart(2, '0');
  });
  return '#' + out.join('');
}

export async function readXLSX(buffer, name = 'Book1') {
  const zipf = unzip(buffer);
  const xml = async (p) => { const t = await zipf.text(p); return t === null ? null : parseXML(t); };
  const rels = async (path) => {
    const map = {};
    const doc = await xml(relsPath(path));
    for (const r of doc?.all('Relationship') || [])
      map[r.attrs.Id] = { type: r.attrs.Type.split('/').pop(), path: r.attrs.TargetMode === 'External' ? r.attrs.Target : resolve(path, r.attrs.Target) };
    return map;
  };

  const rootRels = await rels('');
  const wbPath = Object.values(rootRels).find((r) => r.type === 'officeDocument')?.path || 'xl/workbook.xml';
  const wbXml = await xml(wbPath);
  if (!wbXml) throw new Error('This file has no workbook inside. Is it really an .xlsx file?');
  const wbRels = await rels(wbPath);
  const byType = (t) => Object.values(wbRels).find((r) => r.type === t)?.path;

  // theme colours
  let themeColors = ['#ffffff', '#000000', '#eeece1', '#1f497d', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47'];
  const theme = byType('theme') && (await xml(byType('theme')));
  const scheme = theme?.find('clrScheme');
  if (scheme) {
    const list = scheme.children.map((c) => '#' + (c.children[0]?.attrs.lastClr || c.children[0]?.attrs.val || '000000').toLowerCase());
    themeColors = [list[1], list[0], list[3], list[2], ...list.slice(4)];
  }
  const color = (n) => {
    if (!n) return undefined;
    const a = n.attrs;
    let hex;
    if (a.rgb) hex = '#' + a.rgb.slice(-6).toLowerCase();
    else if (a.theme !== undefined) hex = themeColors[+a.theme];
    else if (a.indexed !== undefined) hex = INDEXED[+a.indexed] && '#' + INDEXED[+a.indexed].toLowerCase();
    return hex && tint(hex, +a.tint || 0);
  };

  // shared strings
  const sst = [];
  const sstXml = byType('sharedStrings') && (await xml(byType('sharedStrings')));
  const richText = (si) => [...(si?.all('t') || []), ...(si?.all('r') || []).flatMap((r) => r.all('t'))].map((t) => t.text).join('');
  for (const si of sstXml?.all('si') || []) sst.push(richText(si));

  // styles
  const styles = [], dxfs = [];
  const st = byType('styles') && (await xml(byType('styles')));
  if (st) {
    const nfs = { ...BUILTIN_NF };
    for (const n of st.child('numFmts')?.all('numFmt') || []) nfs[n.attrs.numFmtId] = n.attrs.formatCode;
    const font = (f) => {
      const s = {};
      if (on(f.child('b'))) s.b = true;
      if (on(f.child('i'))) s.i = true;
      if (on(f.child('u'))) s.u = true;
      if (on(f.child('strike'))) s.st = true;
      const size = +f.child('sz')?.attrs.val;
      if (size && size !== 11) s.size = size;
      const fname = (f.child('name') || f.child('rFont'))?.attrs.val;
      if (fname && fname !== 'Calibri') s.font = fname;
      const c = color(f.child('color'));
      if (c && c !== '#000000') s.color = c;
      return s;
    };
    const fill = (f, dxf) => {
      const p = f?.child('patternFill');
      if (!p || (!dxf && (!p.attrs.patternType || p.attrs.patternType === 'none'))) return undefined;
      return color(dxf ? p.child('bgColor') || p.child('fgColor') : p.child('fgColor'));
    };
    const border = (b) => {
      const s = {};
      for (const [tag, k] of [['left', 'bl'], ['right', 'br'], ['top', 'bt'], ['bottom', 'bb']]) {
        const side = b?.child(tag) || (tag === 'left' ? b?.child('start') : tag === 'right' ? b?.child('end') : null);
        if (!side?.attrs.style) continue;
        const w = /thick|double/.test(side.attrs.style) ? 3 : /medium/.test(side.attrs.style) ? 2 : 1;
        s[k] = `${w} ${color(side.child('color')) || 'auto'}`;
        if (s[k].endsWith('#000000')) s[k] = `${w} auto`;
      }
      return s;
    };
    const fonts = st.child('fonts')?.all('font').map(font) || [];
    const fills = st.child('fills')?.all('fill').map((f) => fill(f)) || [];
    const borders = st.child('borders')?.all('border').map(border) || [];
    for (const x of st.child('cellXfs')?.all('xf') || []) {
      const s = { ...fonts[+x.attrs.fontId || 0], ...borders[+x.attrs.borderId || 0] };
      if (fills[+x.attrs.fillId]) s.fill = fills[+x.attrs.fillId];
      const nf = nfs[x.attrs.numFmtId];
      if (nf && !/^general$/i.test(nf)) s.nf = nf;
      const al = x.child('alignment')?.attrs;
      if (al) {
        if (['left', 'center', 'right'].includes(al.horizontal)) s.h = al.horizontal;
        if (al.vertical === 'top') s.v = 'top';
        if (al.vertical === 'center') s.v = 'middle';
        if (yes(al.wrapText)) s.wrap = true;
        if (+al.indent) s.indent = +al.indent;
      }
      styles.push(Object.keys(s).length ? s : undefined);
    }
    for (const d of st.child('dxfs')?.all('dxf') || []) {
      const f = d.child('font') ? font(d.child('font')) : {};
      const bg = fill(d.child('fill'), true);
      dxfs.push({ ...f, ...(bg ? { fill: bg } : {}) });
    }
  }

  const wb = newWorkbook(name);
  wb.sheets = [];
  const sheetNodes = wbXml.child('sheets')?.all('sheet') || [];
  for (const node of sheetNodes) {
    const rel = wbRels[node.attrs['r:id']];
    if (!rel || rel.type !== 'worksheet') continue;
    const sheet = newSheet(node.attrs.name);
    if (node.attrs.state === 'hidden' || node.attrs.state === 'veryHidden') sheet.hiddenSheet = true;
    wb.sheets.push(sheet);
    const doc = await xml(rel.path);
    if (doc) await readSheet(sheet, doc, rel.path);
  }
  if (!wb.sheets.length) throw new Error('No worksheets were found in this file.');

  async function readSheet(sh, doc, path) {
    const view = doc.find('sheetView');
    if (view?.attrs.showGridLines === '0') sh.hideGrid = true;
    const pane = view?.child('pane');
    if (pane && /frozen/i.test(pane.attrs.state || '')) sh.freeze = { r: +pane.attrs.ySplit || 0, c: +pane.attrs.xSplit || 0 };
    for (const col of doc.child('cols')?.all('col') || []) {
      const { min, max, width, hidden, customWidth } = col.attrs;
      // whole-sheet column ranges only need to cover what is visible
      for (let c = +min - 1; c < Math.min(+max, +min + 512); c++) {
        if (yes(hidden)) sh.hiddenCols[c] = true;
        if (width && (yes(customWidth) || Math.abs(width - 9.14) > 0.8)) sh.colW[c] = widthToPx(+width);
      }
    }
    const shared = {};
    let r = -1;
    for (const row of doc.child('sheetData')?.all('row') || []) {
      r = row.attrs.r ? +row.attrs.r - 1 : r + 1;
      if (yes(row.attrs.hidden)) sh.hiddenRows[r] = true;
      if (row.attrs.ht && yes(row.attrs.customHeight)) sh.rowH[r] = Math.round((+row.attrs.ht * 4) / 3);
      let c = -1;
      for (const x of row.all('c')) {
        c = x.attrs.r ? parseCellName(x.attrs.r).c : c + 1;
        const t = x.attrs.t, vn = x.child('v'), fn = x.child('f');
        let v;
        if (t === 's') v = sst[+vn?.text];
        else if (t === 'inlineStr') v = richText(x.child('is'));
        else if (vn) v = t === 'b' ? vn.text === '1' : t === 'str' || t === 'e' || t === 'd' ? vn.text : Number(vn.text);
        let f = fn?.text || undefined;
        if (fn?.attrs.t === 'shared') {
          const si = fn.attrs.si;
          if (f) shared[si] = { f, r, c };
          else if (shared[si]) f = shiftFormula(shared[si].f, r - shared[si].r, c - shared[si].c);
        }
        if (f) { f = f.replace(/_xlfn\.|_xlws\./g, ''); v = undefined; }
        const s = styles[+x.attrs.s || 0];
        if (v !== undefined || f || s) setCell(sh, r, c, { v, f, s });
      }
    }
    for (const m of doc.child('mergeCells')?.all('mergeCell') || []) {
      const g = parseRange(m.attrs.ref);
      if (g) sh.merges.push(g);
    }
    const setup = doc.child('pageSetup')?.attrs;
    if (setup?.orientation === 'landscape') sh.page.orientation = 'landscape';
    if (yes(doc.find('pageSetUpPr')?.attrs.fitToPage) && setup?.fitToHeight === '0') sh.page.fitCols = true;
    if (yes(doc.child('printOptions')?.attrs.gridLines)) sh.page.printGrid = true;
    const margins = doc.child('pageMargins')?.attrs;
    if (margins) {
      const px = +margins.left * 96;
      sh.page.margin = px < 10 ? 0 : px < 36 ? 24 : px < 75 ? 48 : 96;
    }
    const af = doc.child('autoFilter');
    if (af) { const g = parseRange(af.attrs.ref); if (g) sh.filter = { ...g, cols: {}, hidden: {} }; }
    for (const block of doc.all('conditionalFormatting')) {
      const range = parseRange((block.attrs.sqref || '').split(' ')[0]);
      if (!range) continue;
      for (const rule of block.all('cfRule')) {
        const a = rule.attrs, f = rule.all('formula').map((x) => x.text);
        const unq = (s) => s?.replace(/^"(.*)"$/, '$1').replace(/""/g, '"');
        const base = { range, style: dxfs[+a.dxfId] || { fill: '#ffc7ce' } };
        const ops = { greaterThan: 'gt', lessThan: 'lt', equal: 'eq', between: 'between' };
        if (a.type === 'cellIs' && ops[a.operator]) sh.cf.push({ ...base, type: ops[a.operator], a: unq(f[0]), b: unq(f[1]) });
        else if (a.type === 'containsText') sh.cf.push({ ...base, type: 'contains', a: a.text });
        else if (a.type === 'top10') sh.cf.push({ ...base, type: yes(a.bottom) ? 'bottom' : 'top', a: a.rank });
        else if (a.type === 'aboveAverage') sh.cf.push({ ...base, type: a.aboveAverage === '0' ? 'below' : 'above' });
        else if (a.type === 'duplicateValues') sh.cf.push({ ...base, type: 'duplicate' });
        else if (a.type === 'expression' && f[0]) sh.cf.push({ ...base, type: 'formula', a: f[0] });
        else if (a.type === 'colorScale') sh.cf.push({ range, type: 'scale', colors: rule.child('colorScale').all('color').map(color) });
        else if (a.type === 'dataBar') sh.cf.push({ range, type: 'bar', colors: [color(rule.child('dataBar').child('color')) || '#638ec6'] });
      }
    }
    for (const d of doc.child('dataValidations')?.all('dataValidation') || []) {
      const range = parseRange((d.attrs.sqref || '').split(' ')[0]);
      const type = d.attrs.type;
      if (!range || !DV_TYPES.includes(type)) continue;
      const f1 = d.child('formula1')?.text || '', f2 = d.child('formula2')?.text;
      sh.dv.push(type === 'list'
        ? { range, type, list: f1.startsWith('"') ? f1.slice(1, -1) : '=' + f1 }
        : { range, type, min: f1, max: f2 ?? '' });
    }

    const sheetRels = await rels(path);
    for (const rel of Object.values(sheetRels)) {
      if (rel.type === 'table') {
        const t = await xml(rel.path);
        const g = t && parseRange(t.attrs.ref);
        if (!g) continue;
        const info = t.child('tableStyleInfo')?.attrs || {};
        sh.tables.push({
          id: uid(), ...g, style: info.name || 'TableStyleLight1', header: t.attrs.headerRowCount !== '0',
          total: +t.attrs.totalsRowCount > 0, banded: info.showRowStripes !== '0', firstCol: yes(info.showFirstColumn),
        });
        if (t.child('autoFilter')) sh.filter ||= { ...parseRange(t.child('autoFilter').attrs.ref), cols: {}, hidden: {} };
      } else if (rel.type === 'comments') {
        const cm = await xml(rel.path);
        for (const c of cm?.find('commentList')?.all('comment') || []) {
          const p = parseCellName(c.attrs.ref);
          if (p) setCell(sh, p.r, p.c, { ...sh.cells.get(p.r * 16384 + p.c), n: richText(c.child('text')) });
        }
      } else if (rel.type === 'drawing') await readDrawing(sh, rel.path);
    }
  }

  async function readDrawing(sh, path) {
    const doc = await xml(path);
    if (!doc) return;
    const drels = await rels(path);
    const geo = geometry(sh);
    const point = (n) => ({
      x: geo.col.offset(+n.child('col').text) + +n.child('colOff').text / EMU,
      y: geo.row.offset(+n.child('row').text) + +n.child('rowOff').text / EMU,
    });
    for (const anchor of doc.children) {
      let box;
      const from = anchor.child('from'), to = anchor.child('to'), ext = anchor.child('ext'), pos = anchor.child('pos');
      if (from && to) {
        const a = point(from), b = point(to);
        box = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
      } else if (ext && (from || pos)) {
        const a = from ? point(from) : { x: pos.attrs.x / EMU, y: pos.attrs.y / EMU };
        box = { ...a, w: ext.attrs.cx / EMU, h: ext.attrs.cy / EMU };
      } else continue;
      for (const k in box) box[k] = Math.round(box[k]);
      const pic = anchor.find('pic'), chartRef = anchor.find('chart');
      if (pic) {
        const rel = drels[pic.find('blip')?.attrs['r:embed']];
        const data = rel && (await zipf.read(rel.path));
        if (!data) continue;
        const extn = rel.path.split('.').pop().toLowerCase();
        const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }[extn];
        if (!mime) continue;
        const sr = pic.find('srcRect')?.attrs || {};
        const crop = { l: (+sr.l || 0) / 1e5, t: (+sr.t || 0) / 1e5, r: (+sr.r || 0) / 1e5, b: (+sr.b || 0) / 1e5 };
        sh.images.push({ id: uid(), src: `data:${mime};base64,${base64(data)}`, ...box, crop });
      } else if (chartRef) {
        const rel = drels[chartRef.attrs['r:id']];
        const chart = rel && readChart(await xml(rel.path), sh);
        if (chart) sh.charts.push({ id: uid(), ...chart, ...box });
      }
    }
  }

  function readChart(doc, sh) {
    const plot = doc?.find('plotArea');
    const node = plot?.children.find((c) => CHART_TAGS[c.name]);
    if (!node) return null;
    let type = CHART_TAGS[node.name];
    if (type === 'column' && node.child('barDir')?.attrs.val === 'bar') type = 'bar';
    let box = null, sheetName = null;
    for (const f of node.findAll('f')) {
      const bang = f.text.lastIndexOf('!');
      const g = parseRange(f.text.slice(bang + 1).replace(/\$/g, ''));
      if (!g) continue;
      sheetName = f.text.slice(0, bang).replace(/^'|'$/g, '');
      box = box ? { r1: Math.min(box.r1, g.r1), c1: Math.min(box.c1, g.c1), r2: Math.max(box.r2, g.r2), c2: Math.max(box.c2, g.c2) } : g;
    }
    if (!box) return null;
    const title = doc.find('title')?.findAll('t').map((t) => t.text).join('') || '';
    const prefix = sheetName && sheetName !== sh.name ? `'${sheetName.replace(/'/g, "''")}'!` : '';
    return { type, title, range: prefix + rangeName(box) };
  }

  for (const d of wbXml.child('definedNames')?.all('definedName') || []) {
    if (!d.attrs.name.startsWith('_xlnm')) wb.names[d.attrs.name] = d.text;
  }
  const activeTab = +wbXml.find('workbookView')?.attrs.activeTab || 0;
  wb.sheets = wb.sheets.filter((s) => !s.hiddenSheet).concat(wb.sheets.filter((s) => s.hiddenSheet));
  wb.active = Math.min(activeTab, wb.sheets.length - 1);
  return wb;
}

export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

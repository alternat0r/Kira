// Kira workbook -> .xlsx
import { zip } from './zip.js';
import { escape as x } from './xml.js';
import { cellName, rangeName, unkey, usedExtent, parseRange } from '../core/model.js';
import { Calc, FErr } from '../core/formula.js';
import { geometry } from '../grid/geometry.js';
import { EMU, pxToWidth, BUILTIN_NF, FUTURE } from './ooxml.js';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument';
const abs = (g) => `$${rangeName(g).replace(/([A-Z]+)(\d+)/g, '$1$$$2').replace(/:/, ':$')}`;
const argb = (hex) => 'FF' + hex.slice(1).toUpperCase();
const rels = (list) => HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((r, i) =>
  `<Relationship Id="rId${i + 1}" Type="${R}/${r[0]}" Target="${x(r[1])}"/>`).join('')}</Relationships>`;

const fileFormula = (f) => {
  let out = f;
  for (const fn of FUTURE) out = out.replace(new RegExp(`(?<![\\w.])${fn.replace('.', '\\.')}\\(`, 'gi'), `_xlfn.${fn}(`);
  return out;
};

function makeStyles() {
  const pool = (seed) => {
    const list = [...seed], index = new Map(seed.map((s, i) => [s, i]));
    return { list, add(s) { if (!index.has(s)) { index.set(s, list.length); list.push(s); } return index.get(s); } };
  };
  const fontXml = (s, dxf) =>
    `<font>${s.b ? '<b/>' : ''}${s.i ? '<i/>' : ''}${s.st ? '<strike/>' : ''}${s.u ? '<u/>' : ''}` +
    (dxf ? (s.color ? `<color rgb="${argb(s.color)}"/>` : '') : `<sz val="${s.size || 11}"/>${s.color ? `<color rgb="${argb(s.color)}"/>` : '<color theme="1"/>'}<name val="${x(s.font || 'Calibri')}"/>`) +
    '</font>';
  const side = (tag, v) => {
    if (!v) return `<${tag}/>`;
    const [w, c] = v.split(' ');
    return `<${tag} style="${+w >= 3 ? 'thick' : +w === 2 ? 'medium' : 'thin'}">${c && c !== 'auto' ? `<color rgb="${argb(c)}"/>` : '<color indexed="64"/>'}</${tag}>`;
  };
  const fonts = pool([fontXml({})]);
  const fills = pool(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']);
  const borders = pool(['<border><left/><right/><top/><bottom/><diagonal/></border>']);
  const xfs = pool(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);
  const numFmts = new Map();
  const dxfs = pool([]);
  const cache = new Map();
  const nfId = (code) => {
    if (!code) return 0;
    const builtin = Object.entries(BUILTIN_NF).find(([, f]) => f === code);
    if (builtin && builtin[0] !== '14') return +builtin[0];
    if (!numFmts.has(code)) numFmts.set(code, 164 + numFmts.size);
    return numFmts.get(code);
  };
  return {
    id(s) {
      if (!s) return 0;
      const key = JSON.stringify(s);
      if (cache.has(key)) return cache.get(key);
      const font = fonts.add(fontXml(s));
      const fill = s.fill ? fills.add(`<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const border = borders.add(`<border>${side('left', s.bl)}${side('right', s.br)}${side('top', s.bt)}${side('bottom', s.bb)}<diagonal/></border>`);
      const nf = nfId(s.nf);
      const al = s.h || s.v || s.wrap || s.indent
        ? `<alignment${s.h ? ` horizontal="${s.h}"` : ''}${s.v ? ` vertical="${s.v === 'middle' ? 'center' : s.v}"` : ''}${s.wrap ? ' wrapText="1"' : ''}${s.indent ? ` indent="${s.indent}"` : ''}/>` : '';
      const id = xfs.add(`<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`);
      cache.set(key, id);
      return id;
    },
    dxf(s) {
      return dxfs.add(`<dxf>${s.color || s.b || s.i ? fontXml(s, true) : ''}${s.fill ? `<fill><patternFill><bgColor rgb="${argb(s.fill)}"/></patternFill></fill>` : ''}</dxf>`);
    },
    xml() {
      const list = (tag, items) => `<${tag} count="${items.length}">${items.join('')}</${tag}>`;
      return HEAD + `<styleSheet ${NS}>` +
        (numFmts.size ? list('numFmts', [...numFmts].map(([c, i]) => `<numFmt numFmtId="${i}" formatCode="${x(c)}"/>`)) : '') +
        list('fonts', fonts.list) + list('fills', fills.list) + list('borders', borders.list) +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        list('cellXfs', xfs.list) + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        list('dxfs', dxfs.list) + '</styleSheet>';
    },
  };
}

function cfXml(rule, styles, priority) {
  const first = cellName(rule.range.r1, rule.range.c1);
  const val = (v) => (v !== '' && !Number.isNaN(Number(v)) ? v : String(v).startsWith('=') ? v.slice(1) : `"${String(v).replace(/"/g, '""')}"`);
  const open = (type, extra = '') => `<cfRule type="${type}" priority="${priority}"${rule.style ? ` dxfId="${styles.dxf(rule.style)}"` : ''}${extra}>`;
  const f = (s) => `<formula>${x(s)}</formula>`;
  const ops = { gt: 'greaterThan', lt: 'lessThan', eq: 'equal', between: 'between' };
  let body;
  if (ops[rule.type]) body = open('cellIs', ` operator="${ops[rule.type]}"`) + f(val(rule.a)) + (rule.type === 'between' ? f(val(rule.b)) : '') + '</cfRule>';
  else if (rule.type === 'contains') body = open('containsText', ` operator="containsText" text="${x(rule.a)}"`) + f(`NOT(ISERROR(SEARCH("${String(rule.a).replace(/"/g, '""')}",${first})))`) + '</cfRule>';
  else if (rule.type === 'top' || rule.type === 'bottom') body = open('top10', ` rank="${+rule.a || 10}"${rule.type === 'bottom' ? ' bottom="1"' : ''}`) + '</cfRule>';
  else if (rule.type === 'above' || rule.type === 'below') body = open('aboveAverage', rule.type === 'below' ? ' aboveAverage="0"' : '') + '</cfRule>';
  else if (rule.type === 'duplicate') body = open('duplicateValues') + '</cfRule>';
  else if (rule.type === 'formula') body = open('expression') + f(rule.a.replace(/^=/, '')) + '</cfRule>';
  else if (rule.type === 'scale') {
    const mid = rule.colors.length === 3;
    body = `<cfRule type="colorScale" priority="${priority}"><colorScale><cfvo type="min"/>${mid ? '<cfvo type="percentile" val="50"/>' : ''}<cfvo type="max"/>${rule.colors.map((c) => `<color rgb="${argb(c)}"/>`).join('')}</colorScale></cfRule>`;
  } else body = `<cfRule type="dataBar" priority="${priority}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="${argb(rule.colors[0])}"/></dataBar></cfRule>`;
  return `<conditionalFormatting sqref="${rangeName(rule.range)}">${body}</conditionalFormatting>`;
}

export function chartXml(chart, wb, sheet, calc) {
  const bang = chart.range.lastIndexOf('!');
  const name = bang >= 0 ? chart.range.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'") : sheet.name;
  const data = wb.sheets.find((s) => s.name === name) || sheet;
  const g = parseRange(chart.range.slice(bang + 1).replace(/\$/g, ''));
  const q = `'${data.name.replace(/'/g, "''")}'!`;
  const hasHeader = g.r2 > g.r1 && (() => { for (let c = g.c1 + 1; c <= g.c2; c++) if (typeof calc.value(data, g.r1, c) !== 'string') return false; return g.c2 > g.c1; })();
  const hasCats = g.c2 > g.c1;
  const r1 = g.r1 + (hasHeader ? 1 : 0);
  const ref = (c1, a, c2, b) => x(q + abs({ r1: a, c1, r2: b, c2 }));
  const series = [];
  for (let c = g.c1 + (hasCats ? 1 : 0); c <= g.c2; c++) {
    const i = series.length;
    const tx = hasHeader ? `<c:tx><c:strRef><c:f>${ref(c, g.r1, c, g.r1)}</c:f></c:strRef></c:tx>` : '';
    const cat = hasCats ? ref(g.c1, r1, g.c1, g.r2) : null;
    const values = `<c:numRef><c:f>${ref(c, r1, c, g.r2)}</c:f></c:numRef>`;
    series.push(`<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}${chart.type === 'scatter'
      ? `<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${cat ? `<c:xVal><c:numRef><c:f>${cat}</c:f></c:numRef></c:xVal>` : ''}<c:yVal>${values}</c:yVal>`
      : `${cat ? `<c:cat><c:strRef><c:f>${cat}</c:f></c:strRef></c:cat>` : ''}<c:val>${values}</c:val>`}</c:ser>`);
  }
  const ax = '<c:axId val="1"/><c:axId val="2"/>';
  const s = series.join('');
  const plot = {
    column: `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${s}${ax}</c:barChart>`,
    bar: `<c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/>${s}${ax}</c:barChart>`,
    line: `<c:lineChart><c:grouping val="standard"/>${s}<c:marker val="1"/>${ax}</c:lineChart>`,
    area: `<c:areaChart><c:grouping val="standard"/>${s}${ax}</c:areaChart>`,
    pie: `<c:pieChart><c:varyColors val="1"/>${s}<c:firstSliceAng val="0"/></c:pieChart>`,
    doughnut: `<c:doughnutChart><c:varyColors val="1"/>${s}<c:firstSliceAng val="0"/><c:holeSize val="55"/></c:doughnutChart>`,
    scatter: `<c:scatterChart><c:scatterStyle val="marker"/>${s}${ax}</c:scatterChart>`,
  }[chart.type];
  const axis = (tag, id, cross, pos) => `<c:${tag}><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/><c:crossAx val="${cross}"/></c:${tag}>`;
  const axes = chart.type === 'pie' || chart.type === 'doughnut' ? ''
    : chart.type === 'scatter' ? axis('valAx', 1, 2, 'b') + axis('valAx', 2, 1, 'l')
    : axis('catAx', 1, 2, chart.type === 'bar' ? 'l' : 'b') + axis('valAx', 2, 1, chart.type === 'bar' ? 'b' : 'l');
  const title = chart.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>${x(chart.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    : '<c:autoTitleDeleted val="1"/>';
  return HEAD + `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}"><c:chart>${title}<c:plotArea><c:layout/>${plot}${axes}</c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`;
}

export async function writeXLSX(wb) {
  const calc = new Calc(wb);
  calc.warmUp();
  const styles = makeStyles();
  const sst = [], sstIndex = new Map();
  const str = (s) => {
    if (!sstIndex.has(s)) { sstIndex.set(s, sst.length); sst.push(s); }
    return sstIndex.get(s);
  };
  const files = [], overrides = [], media = new Set();
  let drawingNo = 0, chartNo = 0, imageNo = 0, tableNo = 0, commentNo = 0;
  const add = (name, data, type) => {
    files.push({ name, data });
    if (type) overrides.push(`<Override PartName="/${name}" ContentType="${type}"/>`);
  };

  wb.sheets.forEach((sh, i) => {
    const n = i + 1;
    const geo = geometry(sh);
    const sheetRels = [];
    const rel = (type, target) => `rId${sheetRels.push([type, target])}`;

    // tables need their header cells to be distinct text
    const headerText = new Map();
    const tables = sh.tables.map((t) => {
      const used = new Set(), cols = [];
      for (let c = t.c1; c <= t.c2; c++) {
        const v = t.header ? calc.value(sh, t.r1, c) : null;
        let name = v === null || v === '' || v instanceof FErr ? `Column${c - t.c1 + 1}` : String(v);
        for (let k = 2; used.has(name.toLowerCase()); k++) name = `${String(v)}${k}`;
        used.add(name.toLowerCase());
        cols.push(name);
        if (t.header) headerText.set(t.r1 * 16384 + c, name);
      }
      // a totals row can only hold labels and formulas; with typed numbers it is exported as a data row
      let total = t.total;
      for (let c = t.c1; total && c <= t.c2; c++) {
        const cell = sh.cells.get(t.r2 * 16384 + c);
        if (cell && !cell.f && (cell.v ?? '') !== '' && typeof cell.v !== 'string') total = false;
      }
      return { ...t, total, cols };
    });

    const rows = new Map();
    for (const k of new Set([...sh.cells.keys(), ...headerText.keys()])) {
      const [r, c] = unkey(k);
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push(c);
    }
    for (const r of [...Object.keys(sh.rowH), ...Object.keys(sh.hiddenRows), ...Object.keys(sh.filter?.hidden || {})]) if (!rows.has(+r)) rows.set(+r, []);

    let data = '';
    for (const r of [...rows.keys()].sort((a, b) => a - b)) {
      const h = sh.rowH[r], hidden = sh.hiddenRows[r] || sh.filter?.hidden?.[r];
      data += `<row r="${r + 1}"${h ? ` ht="${h * 0.75}" customHeight="1"` : ''}${hidden ? ' hidden="1"' : ''}>`;
      for (const c of rows.get(r).sort((a, b) => a - b)) {
        const cell = sh.cells.get(r * 16384 + c) || {};
        const s = styles.id(cell.s);
        const attr = `r="${cellName(r, c)}"${s ? ` s="${s}"` : ''}`;
        const head = headerText.get(r * 16384 + c);
        let v = head ?? (cell.f ? calc.value(sh, r, c) : cell.v);
        const f = cell.f && head === undefined ? `<f>${x(fileFormula(cell.f))}</f>` : '';
        if (v instanceof FErr) data += `<c ${attr} t="e">${f}<v>${v.code === '#CIRC!' ? '#REF!' : v.code}</v></c>`;
        else if (typeof v === 'number') data += `<c ${attr}>${f}<v>${v}</v></c>`;
        else if (typeof v === 'boolean') data += `<c ${attr} t="b">${f}<v>${+v}</v></c>`;
        else if (typeof v === 'string') data += f ? `<c ${attr} t="str">${f}<v>${x(v)}</v></c>` : `<c ${attr} t="s"><v>${str(v)}</v></c>`;
        else data += `<c ${attr}>${f}</c>`;
      }
      data += '</row>';
    }

    const colIds = [...new Set([...Object.keys(sh.colW), ...Object.keys(sh.hiddenCols)].map(Number))].sort((a, b) => a - b);
    const cols = colIds.map((c) => `<col min="${c + 1}" max="${c + 1}" width="${pxToWidth(sh.colW[c] ?? 80)}" customWidth="1"${sh.hiddenCols[c] ? ' hidden="1"' : ''}/>`).join('');
    const { r: fr, c: fc } = sh.freeze;
    const paneName = fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight';
    const pane = fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${cellName(fr, fc)}" activePane="${paneName}" state="frozen"/>` : '';
    const used = usedExtent(sh);

    let body = HEAD + `<worksheet ${NS} xmlns:r="${R}">` +
      (sh.page.fitCols ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '') +
      `<dimension ref="A1:${cellName(Math.max(used.r, 0), Math.max(used.c, 0))}"/>` +
      `<sheetViews><sheetView workbookViewId="0"${sh.hideGrid ? ' showGridLines="0"' : ''}${i === wb.active ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews>` +
      '<sheetFormatPr defaultRowHeight="15.75" defaultColWidth="10.71"/>' +
      (cols ? `<cols>${cols}</cols>` : '') + `<sheetData>${data}</sheetData>`;
    if (sh.filter && !tables.some((t) => t.r1 === sh.filter.r1 && t.c1 === sh.filter.c1)) body += `<autoFilter ref="${rangeName(sh.filter)}"/>`;
    if (sh.merges.length) body += `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${rangeName(m)}"/>`).join('')}</mergeCells>`;
    body += sh.cf.map((rule, k) => cfXml(rule, styles, k + 1)).join('');
    if (sh.dv.length) body += `<dataValidations count="${sh.dv.length}">${sh.dv.map((d) => {
      const f1 = d.type === 'list' ? (d.list.startsWith('=') ? d.list.slice(1) : `"${d.list}"`) : d.min;
      const two = d.type !== 'list' && d.max !== '';
      return `<dataValidation type="${d.type}"${d.type !== 'list' && !two ? ' operator="greaterThanOrEqual"' : ''} allowBlank="1" showErrorMessage="1" sqref="${rangeName(d.range)}"><formula1>${x(f1)}</formula1>${two ? `<formula2>${x(d.max)}</formula2>` : ''}</dataValidation>`;
    }).join('')}</dataValidations>`;
    if (sh.page.printGrid) body += '<printOptions gridLines="1"/>';
    const m = sh.page.margin / 96;
    body += `<pageMargins left="${m}" right="${m}" top="${m}" bottom="${m}" header="0" footer="0"/>` +
      `<pageSetup paperSize="9" orientation="${sh.page.orientation}"${sh.page.fitCols ? ' fitToHeight="0"' : ''}/>`;

    // drawing: images and charts
    if (sh.images.length || sh.charts.length) {
      const d = ++drawingNo;
      const drels = [];
      const anchor = (o, inner) => {
        const pt = (px, py) => {
          const c = geo.col.index(px), r = geo.row.index(py);
          return `<xdr:col>${c}</xdr:col><xdr:colOff>${Math.round((px - geo.col.offset(c)) * EMU)}</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>${Math.round((py - geo.row.offset(r)) * EMU)}</xdr:rowOff>`;
        };
        return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from>${pt(o.x, o.y)}</xdr:from><xdr:to>${pt(o.x + o.w, o.y + o.h)}</xdr:to>${inner}<xdr:clientData/></xdr:twoCellAnchor>`;
      };
      let xml = '', id = 1;
      for (const img of sh.images) {
        const match = /^data:image\/(\w+);base64,(.*)$/s.exec(img.src);
        if (!match) continue;
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const file = `image${++imageNo}.${ext}`;
        media.add(ext);
        add(`xl/media/${file}`, Uint8Array.from(atob(match[2]), (ch) => ch.charCodeAt(0)));
        const rid = `rId${drels.push(['image', `../media/${file}`])}`;
        const cr = img.crop || { l: 0, t: 0, r: 0, b: 0 };
        xml += anchor(img, `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${++id}" name="Picture ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${rid}"/><a:srcRect l="${Math.round(cr.l * 1e5)}" t="${Math.round(cr.t * 1e5)}" r="${Math.round(cr.r * 1e5)}" b="${Math.round(cr.b * 1e5)}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`);
      }
      for (const chart of sh.charts) {
        const c = ++chartNo;
        add(`xl/charts/chart${c}.xml`, chartXml(chart, wb, sh, calc), `${CT}.drawingml.chart+xml`);
        const rid = `rId${drels.push(['chart', `../charts/chart${c}.xml`])}`;
        xml += anchor(chart, `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${++id}" name="Chart ${id}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame>`);
      }
      add(`xl/drawings/drawing${d}.xml`, HEAD + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}">${xml}</xdr:wsDr>`, `${CT}.drawing+xml`);
      add(`xl/drawings/_rels/drawing${d}.xml.rels`, rels(drels));
      body += `<drawing r:id="${rel('drawing', `../drawings/drawing${d}.xml`)}"/>`;
    }

    // comments (Excel also wants a VML shape for each)
    const notes = [...sh.cells].filter(([, c]) => c.n).map(([k, c]) => [...unkey(k), c.n]);
    if (notes.length) {
      const k = ++commentNo;
      add(`xl/comments${k}.xml`, HEAD + `<comments ${NS}><authors><author>Kira</author></authors><commentList>${notes.map(([r, c, t]) =>
        `<comment ref="${cellName(r, c)}" authorId="0"><text><t xml:space="preserve">${x(t)}</t></text></comment>`).join('')}</commentList></comments>`, `${CT}.spreadsheetml.comments+xml`);
      add(`xl/drawings/vmlDrawing${k}.vml`, `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">${notes.map(([r, c], j) =>
        `<v:shape id="_x0000_s${1025 + j}" type="#_x0000_t202" style="position:absolute;width:120pt;height:60pt;visibility:hidden" fillcolor="#ffffe1"><v:textbox/><x:ClientData ObjectType="Note"><x:Row>${r}</x:Row><x:Column>${c}</x:Column></x:ClientData></v:shape>`).join('')}</xml>`);
      rel('comments', `../comments${k}.xml`);
      body += `<legacyDrawing r:id="${rel('vmlDrawing', `../drawings/vmlDrawing${k}.vml`)}"/>`;
    }

    if (tables.length) {
      body += `<tableParts count="${tables.length}">`;
      for (const t of tables) {
        const id = ++tableNo;
        const filterRef = rangeName({ ...t, r2: t.total ? t.r2 - 1 : t.r2 });
        add(`xl/tables/table${id}.xml`, HEAD + `<table ${NS} id="${id}" name="Table${id}" displayName="Table${id}" ref="${rangeName(t)}"${t.header ? '' : ' headerRowCount="0"'}${t.total ? ' totalsRowCount="1"' : ''}>` +
          (t.header ? `<autoFilter ref="${filterRef}"/>` : '') +
          `<tableColumns count="${t.cols.length}">${t.cols.map((name, j) => {
            // Excel treats a totals row as damaged unless every filled cell is declared here
            const cell = t.total && sh.cells.get(t.r2 * 16384 + t.c1 + j);
            const open = `<tableColumn id="${j + 1}" name="${x(name)}"`;
            if (cell?.f) return `${open} totalsRowFunction="custom"><totalsRowFormula>${x(fileFormula(cell.f))}</totalsRowFormula></tableColumn>`;
            return cell && (cell.v ?? '') !== '' ? `${open} totalsRowLabel="${x(cell.v)}"/>` : `${open}/>`;
          }).join('')}</tableColumns>` +
          `<tableStyleInfo name="${x(t.style)}" showFirstColumn="${+!!t.firstCol}" showLastColumn="0" showRowStripes="${+!!t.banded}" showColumnStripes="0"/></table>`, `${CT}.spreadsheetml.table+xml`);
        body += `<tablePart r:id="${rel('table', `../tables/table${id}.xml`)}"/>`;
      }
      body += '</tableParts>';
    }
    body += '</worksheet>';
    add(`xl/worksheets/sheet${n}.xml`, body, `${CT}.spreadsheetml.worksheet+xml`);
    if (sheetRels.length) add(`xl/worksheets/_rels/sheet${n}.xml.rels`, rels(sheetRels));
  });

  const wbRels = wb.sheets.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]);
  wbRels.push(['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']);
  const names = Object.entries(wb.names).map(([k, v]) => `<definedName name="${x(k)}">${x(v.replace(/^=/, ''))}</definedName>`).join('');
  add('xl/workbook.xml', HEAD + `<workbook ${NS} xmlns:r="${R}"><bookViews><workbookView activeTab="${wb.active}"/></bookViews><sheets>${wb.sheets.map((s, i) =>
    `<sheet name="${x(s.name)}" sheetId="${i + 1}"${s.hiddenSheet ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets>${names ? `<definedNames>${names}</definedNames>` : ''}<calcPr fullCalcOnLoad="1"/></workbook>`, `${CT}.spreadsheetml.sheet.main+xml`);
  add('xl/_rels/workbook.xml.rels', rels(wbRels));
  add('xl/sharedStrings.xml', HEAD + `<sst ${NS} count="${sst.length}" uniqueCount="${sst.length}">${sst.map((s) => `<si><t xml:space="preserve">${x(s)}</t></si>`).join('')}</sst>`, `${CT}.spreadsheetml.sharedStrings+xml`);
  add('xl/styles.xml', styles.xml(), `${CT}.spreadsheetml.styles+xml`);
  add('_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']]));
  const mime = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
  files.unshift({
    name: '[Content_Types].xml',
    data: HEAD + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="${CT}.vmlDrawing"/>${[...media].map((e) => `<Default Extension="${e}" ContentType="${mime[e] || 'application/octet-stream'}"/>`).join('')}${overrides.join('')}</Types>`,
  });
  return zip(files);
}

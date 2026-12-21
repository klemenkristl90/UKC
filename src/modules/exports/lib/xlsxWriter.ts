// Minimal .xlsx (SpreadsheetML) writer: values, formulas with cached results, fills, fonts, borders,
// merged cells, column widths, conditional fills, frozen panes, landscape print setup.
// Written by hand (instead of a general library) to keep the single-file build small; pure function.
import { strToU8, zipSync } from 'fflate';

export interface XStyle {
  fill?: string; // '#rrggbb'
  color?: string;
  bold?: boolean;
  size?: number;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
  border?: boolean;
  numFmt?: string;
}
export interface XCell {
  /** Value, or the cached result when `f` is set. */
  v?: string | number;
  /** Formula without the leading '='. */
  f?: string;
  s?: XStyle;
}
export interface XCondRule { formula: string; fill: string; color?: string }
export interface XSheet {
  name: string;
  /** Keyed by A1 reference. */
  cells: Record<string, XCell>;
  colWidths: Record<string, number>;
  rowHeights: Record<number, number>;
  defaultRowHeight?: number;
  merges: string[];
  conditional: { ref: string; rules: XCondRule[] }[];
  freeze?: string; // top-left cell of the scrolling pane, e.g. 'C6'
}
export interface XWorkbook { title: string; author: string; sheets: XSheet[] }

export function colName(index: number): string {
  let s = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function splitRef(ref: string): { col: number; row: number } {
  const mt = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!mt) throw new Error(`Bad cell reference ${ref}`);
  return { col: colIndex(mt[1]), row: Number(mt[2]) };
}
/** Used range of a sheet as [maxCol, maxRow]. */
export function sheetExtent(sheet: XSheet): { cols: number; rows: number } {
  let cols = 1, rows = 1;
  for (const ref of Object.keys(sheet.cells)) {
    const { col, row } = splitRef(ref);
    cols = Math.max(cols, col); rows = Math.max(rows, row);
  }
  return { cols, rows };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;

class StyleBook {
  private fonts = ['<font><sz val="10"/><name val="Arial"/><family val="2"/></font>'];
  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FF9E9E9E"/></left><right style="thin"><color rgb="FF9E9E9E"/></right>' +
    '<top style="thin"><color rgb="FF9E9E9E"/></top><bottom style="thin"><color rgb="FF9E9E9E"/></bottom><diagonal/></border>',
  ];
  private numFmts: string[] = [];
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private xfIndex = new Map<string, number>();
  dxfs: string[] = [];

  private intern(list: string[], xml: string): number {
    const i = list.indexOf(xml);
    return i >= 0 ? i : list.push(xml) - 1;
  }
  id(s: XStyle | undefined): number {
    if (!s) return 0;
    const key = JSON.stringify(s);
    const hit = this.xfIndex.get(key);
    if (hit !== undefined) return hit;
    const font = this.intern(this.fonts,
      `<font>${s.bold ? '<b/>' : ''}<sz val="${s.size ?? 10}"/>${s.color ? `<color rgb="${argb(s.color)}"/>` : ''}<name val="Arial"/><family val="2"/></font>`);
    const fill = s.fill
      ? this.intern(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;
    const numFmtId = s.numFmt ? 164 + this.intern(this.numFmts, s.numFmt) : 0;
    const xf =
      `<xf numFmtId="${numFmtId}" fontId="${font}" fillId="${fill}" borderId="${s.border ? 1 : 0}" xfId="0"` +
      `${numFmtId ? ' applyNumberFormat="1"' : ''} applyFont="1"${fill ? ' applyFill="1"' : ''}${s.border ? ' applyBorder="1"' : ''} applyAlignment="1">` +
      `<alignment horizontal="${s.align ?? 'general'}" vertical="center"${s.wrap ? ' wrapText="1"' : ''}/></xf>`;
    const id = this.xfs.push(xf) - 1;
    this.xfIndex.set(key, id);
    return id;
  }
  dxf(rule: XCondRule): number {
    return this.intern(this.dxfs,
      `<dxf>${rule.color ? `<font><color rgb="${argb(rule.color)}"/></font>` : ''}<fill><patternFill patternType="solid"><fgColor rgb="${argb(rule.fill)}"/><bgColor rgb="${argb(rule.fill)}"/></patternFill></fill></dxf>`);
  }
  xml(): string {
    const list = (tag: string, items: string[]) => `<${tag} count="${items.length}">${items.join('')}</${tag}>`;
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (this.numFmts.length ? list('numFmts', this.numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`)) : '') +
      list('fonts', this.fonts) + list('fills', this.fills) + list('borders', this.borders) +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      list('cellXfs', this.xfs) +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      list('dxfs', this.dxfs) +
      '</styleSheet>'
    );
  }
}

function sheetXml(sheet: XSheet, styles: StyleBook, strings: Map<string, number>, priority: { n: number }): string {
  const byRow = new Map<number, { col: number; ref: string; cell: XCell }[]>();
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const { col, row } = splitRef(ref);
    if (!byRow.has(row)) byRow.set(row, []);
    byRow.get(row)!.push({ col, ref, cell });
  }
  const { cols, rows } = sheetExtent(sheet);
  const rowNumbers = [...new Set([...byRow.keys(), ...Object.keys(sheet.rowHeights).map(Number)])].sort((a, b) => a - b);
  const rowsXml = rowNumbers.map((r) => {
    const cells = (byRow.get(r) ?? []).sort((a, b) => a.col - b.col).map(({ ref, cell }) => {
      const s = styles.id(cell.s);
      const sAttr = s ? ` s="${s}"` : '';
      if (cell.f !== undefined) {
        const str = typeof cell.v === 'string';
        return `<c r="${ref}"${sAttr}${str ? ' t="str"' : ''}><f>${esc(cell.f)}</f>${cell.v !== undefined ? `<v>${esc(String(cell.v))}</v>` : ''}</c>`;
      }
      if (typeof cell.v === 'number') return `<c r="${ref}"${sAttr}><v>${cell.v}</v></c>`;
      if (typeof cell.v === 'string' && cell.v !== '') {
        if (!strings.has(cell.v)) strings.set(cell.v, strings.size);
        return `<c r="${ref}"${sAttr} t="s"><v>${strings.get(cell.v)}</v></c>`;
      }
      return `<c r="${ref}"${sAttr}/>`;
    }).join('');
    const h = sheet.rowHeights[r];
    return `<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells}</row>`;
  }).join('');

  const colsXml = Object.entries(sheet.colWidths)
    .map(([name, w]) => ({ i: colIndex(name), w })).sort((a, b) => a.i - b.i)
    .map(({ i, w }) => `<col min="${i}" max="${i}" width="${w}" customWidth="1"/>`).join('');

  let pane = '';
  if (sheet.freeze) {
    const { col, row } = splitRef(sheet.freeze);
    pane = `<pane xSplit="${col - 1}" ySplit="${row - 1}" topLeftCell="${sheet.freeze}" activePane="bottomRight" state="frozen"/>` +
      `<selection pane="bottomRight" activeCell="${sheet.freeze}" sqref="${sheet.freeze}"/>`;
  }
  const cond = sheet.conditional.map((cf) =>
    `<conditionalFormatting sqref="${cf.ref}">${cf.rules.map((rule) =>
      `<cfRule type="expression" dxfId="${styles.dxf(rule)}" priority="${priority.n++}"><formula>${esc(rule.formula)}</formula></cfRule>`).join('')}</conditionalFormatting>`).join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="A1:${colName(cols)}${rows}"/>` +
    `<sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="${sheet.defaultRowHeight ?? 15}"${sheet.defaultRowHeight ? ' customHeight="1"' : ''}/>` +
    (colsXml ? `<cols>${colsXml}</cols>` : '') +
    `<sheetData>${rowsXml}</sheetData>` +
    (sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>` : '') +
    cond +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    '<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
    '</worksheet>'
  );
}

/** Serialise the workbook to .xlsx bytes. */
export function writeXlsx(wb: XWorkbook, created: Date): Uint8Array {
  const styles = new StyleBook();
  const strings = new Map<string, number>();
  const priority = { n: 1 };
  const sheets = wb.sheets.map((s) => sheetXml(s, styles, strings, priority));
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const stamp = created.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '</Types>'),
    '_rels/.rels': strToU8(
      `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '</Relationships>'),
    'docProps/core.xml': strToU8(
      `${head}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${esc(wb.title)}</dc:title><dc:creator>${esc(wb.author)}</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>` +
      '</cp:coreProperties>'),
    'xl/workbook.xml': strToU8(
      `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      '<bookViews><workbookView activeTab="0"/></bookViews>' +
      `<sheets>${wb.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8(
      `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
      '</Relationships>'),
    'xl/styles.xml': strToU8(styles.xml()),
    'xl/sharedStrings.xml': strToU8(
      `${head}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.size}" uniqueCount="${strings.size}">` +
      [...strings.keys()].map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('') + '</sst>'),
  };
  sheets.forEach((xml, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml); });
  return zipSync(files, { level: 6, mtime: created });
}

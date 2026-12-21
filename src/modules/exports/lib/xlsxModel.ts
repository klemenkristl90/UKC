// Workbook in the layout of the existing "Razpored UC <MM> <MESEC> <LLLL>.xlsx":
// sheets SPECIALISTI / SPECIALIZANTI / GOSTUJOČI; row 2 title, row 4 weekdays, row 5 dates, people from row 6;
// name in B, days in C..AG, AH = number of shifts, AI = hours; on the right the table with employment %,
// COUNTIF per code, ŠTEVILO IZMEN, ŠTEVILO UR, SALDO UR; below legend, header block and control rows.
// Unlike the hand-kept file, every range is generated, so no shifted ranges and no #REF!.
import { dayOf, formatDate, formatMonth, isWeekend, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import type { ShiftType } from '@/domain/types';
import { inkOn, type ScheduleExport, type ScheduleRow } from './scheduleData';
import { colName, sheetExtent, splitRef, type XCell, type XSheet, type XStyle, type XWorkbook } from './xlsxWriter';

export const FIRST_PERSON_ROW = 6;
export const FIRST_DAY_COL = 3; // C
export const LAST_DAY_COL = 33; // AG (always 31 day columns, as in the original)
const SPARE_ROWS = 2;

/** Column order of the right-hand table in the original file; other used codes are appended. */
// 13 shift + 5 absence columns = AM..BD, so the totals land in BE, BF, BG as in the original.
const BASE_SHIFT_CODES = ['BD1', 'BD2', 'BD3', 'BD4', 'BN1', 'BN2', 'ADM', 'PA1D', 'PAN', 'POD', 'PA2D', 'V', 'BD-8'];
const BASE_ABSENCE_CODES = ['SI', 'PT', 'LD', 'KU', 'BS'];
const CONTROL_BASE = ['BD1', 'BD2', 'BD3', 'BD4', 'BN1', 'BN2', 'PA1D', 'PAN', 'POD'];

const HEAD: XStyle = { fill: '#F2F2F2', bold: true, align: 'center', border: true, wrap: true };
const TITLE: XStyle = { fill: '#D8D8D8', bold: true, size: 14, align: 'center' };
const NAME: XStyle = { fill: '#F2F2F2', bold: true, align: 'left', border: true };
const DAY: XStyle = { align: 'center', border: true };
const OFF_DAY: XStyle = { align: 'center', border: true, fill: '#D0D0D0' };
const NUM: XStyle = { align: 'center', border: true };
const SUM: XStyle = { align: 'center', border: true, fill: '#F2F2F2', bold: true };
const TABLE_HEAD: XStyle = { fill: '#D8D8D8', bold: true, align: 'center', border: true, wrap: true };
const LABEL: XStyle = { bold: true, align: 'left' };
const VALUE: XStyle = { align: 'left' };

export interface XlsxLayout {
  shiftCodes: string[];
  absenceCodes: string[];
  /** Column letters of the right-hand table. */
  nameCol: string; pctCol: string; codeCols: Record<string, string>;
  shiftsCol: string; hoursCol: string; balanceCol: string;
  firstRow: number; lastRow: number;
  obligationCell: string;
  controlRows: Record<string, number>;
}

/** Code columns for a schedule: the original order first, then whatever else is in use. */
export function codeColumns(d: ScheduleExport, types: ShiftType[]): { shiftCodes: string[]; absenceCodes: string[] } {
  const kind = new Map(types.map((t) => [t.code, t.kind]));
  const used = new Set(d.groups.flatMap((g) => g.rows.flatMap((r) => r.codes.filter(Boolean).flatMap((c) => c.split('/')))));
  const extra = [...used].filter((c) => !BASE_SHIFT_CODES.includes(c) && !BASE_ABSENCE_CODES.includes(c)).sort();
  return {
    shiftCodes: [...BASE_SHIFT_CODES, ...extra.filter((c) => (kind.get(c) ?? 'shift') === 'shift')],
    absenceCodes: [...BASE_ABSENCE_CODES, ...extra.filter((c) => kind.get(c) === 'absence')],
  };
}

function buildSheet(d: ScheduleExport, types: ShiftType[], group: ScheduleExport['groups'][number]): { sheet: XSheet; layout: XlsxLayout } {
  const cells: Record<string, XCell> = {};
  const set = (col: number | string, row: number, cell: XCell) => { cells[`${typeof col === 'number' ? colName(col) : col}${row}`] = cell; };
  const tmap = new Map(types.map((t) => [t.code, t]));
  const credit = (code: string) => tmap.get(code)?.creditHours ?? 12;
  const { shiftCodes, absenceCodes } = codeColumns(d, types);
  const codes = [...shiftCodes, ...absenceCodes];
  const holidaySet = new Set(d.holidays.map((h) => h.date));

  const first = FIRST_PERSON_ROW;
  const nRows = group.rows.length + SPARE_ROWS;
  const last = first + nRows - 1;
  const firstDay = colName(FIRST_DAY_COL), lastDay = colName(LAST_DAY_COL);
  const AH = colName(LAST_DAY_COL + 1), AI = colName(LAST_DAY_COL + 2);
  const nameCol = colName(LAST_DAY_COL + 4), pctCol = colName(LAST_DAY_COL + 5); // AK, AL
  const codeCol0 = LAST_DAY_COL + 6; // AM
  const codeCols: Record<string, string> = {};
  codes.forEach((c, i) => { codeCols[c] = colName(codeCol0 + i); });
  const shiftsCol = colName(codeCol0 + codes.length), hoursCol = colName(codeCol0 + codes.length + 1), balanceCol = colName(codeCol0 + codes.length + 2);

  // Legend and header block sit under the people, control rows under those.
  const legendTop = last + 2;
  const shiftLegend = d.legend.filter((l) => l.kind !== 'absence');
  const absLegend = d.legend.filter((l) => l.kind === 'absence');
  const info: [string, string | number][] = [
    ['Mesec:', formatMonth(d.month)],
    ['Število delovnih dni:', d.workingDays],
    ['Število praznikov:', d.holidays.length],
    ['Število delovnih ur:', d.obligation],
    ['Različica:', `${d.version.number}${d.draft ? ' (OSNUTEK)' : ''}, ${formatDate((d.version.publishedAt ?? d.version.createdAt).slice(0, 10))}`],
    ['Urnik pripravil(a):', d.preparedBy],
    ['Predstojnik UC:', ''],
    ['Namestnik predstojnika UC:', ''],
  ];
  const obligationCell = `AD${legendTop + 3}`;
  const controlTop = legendTop + Math.max(shiftLegend.length, absLegend.length, info.length) + 2;
  const controlCodes = [...CONTROL_BASE, ...shiftCodes.filter((c) => !BASE_SHIFT_CODES.includes(c))];

  // Title and column headers.
  set('B', 2, { v: `RAZPORED ${d.unitLabel.toUpperCase()} – ${group.sheet} – ${formatMonth(d.month).toUpperCase()}${d.draft ? ' – OSNUTEK' : ''}`, s: TITLE });
  set('B', 4, { v: group.sheet, s: { ...HEAD, align: 'left' } });
  set('B', 5, { s: HEAD });
  for (let i = 0; i < 31; i++) {
    const date = d.dates[i];
    const off = !date || isWeekend(date) || holidaySet.has(date);
    const style: XStyle = { ...HEAD, ...(off ? { fill: '#BFBFBF' } : {}), ...(date && holidaySet.has(date) ? { color: '#C00000' } : {}) };
    set(FIRST_DAY_COL + i, 4, { v: date ? WEEKDAYS_SHORT[weekday(date)] : undefined, s: style });
    set(FIRST_DAY_COL + i, 5, { v: date ? dayOf(date) : undefined, s: style });
  }
  set(AH, 4, { v: 'Število izmen UC', s: HEAD }); set(AH, 5, { s: HEAD });
  set(AI, 4, { v: 'Število delovnih ur', s: HEAD }); set(AI, 5, { s: HEAD });
  set(nameCol, 5, { v: group.sheet, s: TABLE_HEAD });
  set(pctCol, 5, { v: 'ZAPOSLITEV', s: TABLE_HEAD });
  codes.forEach((c) => set(codeCols[c], 5, { v: c, s: TABLE_HEAD }));
  set(shiftsCol, 5, { v: 'ŠTEVILO IZMEN', s: TABLE_HEAD });
  set(hoursCol, 5, { v: 'ŠTEVILO UR', s: TABLE_HEAD });
  set(balanceCol, 5, { v: 'SALDO UR', s: TABLE_HEAD });

  // People (plus spare rows that already carry the formulas).
  for (let i = 0; i < nRows; i++) {
    const r = first + i;
    const row: ScheduleRow | undefined = group.rows[i];
    set('B', r, { v: row?.person.displayName, s: NAME });
    const count: Record<string, number> = {};
    for (let di = 0; di < 31; di++) {
      const date = d.dates[di];
      const code = row?.codes[di] ?? '';
      if (code) count[code] = (count[code] ?? 0) + 1;
      set(FIRST_DAY_COL + di, r, { v: code || undefined, s: !date || isWeekend(date) || holidaySet.has(date) ? OFF_DAY : DAY });
    }
    const range = `$${firstDay}${r}:$${lastDay}${r}`;
    codes.forEach((c) => set(codeCols[c], r, { f: `COUNTIF(${range},"${xlText(c)}")`, v: count[c] ?? 0, s: NUM }));
    const shifts = shiftCodes.reduce((n, c) => n + (count[c] ?? 0), 0);
    const hours = codes.reduce((n, c) => n + (count[c] ?? 0) * credit(c), 0);
    const pct = row?.person.employmentPct;
    set(nameCol, r, { f: `IF(B${r}="","",B${r})`, v: row?.person.displayName ?? '', s: NAME });
    set(pctCol, r, { v: pct, s: NUM });
    set(shiftsCol, r, { f: `SUM(${codeCols[shiftCodes[0]]}${r}:${codeCols[shiftCodes[shiftCodes.length - 1]]}${r})`, v: shifts, s: SUM });
    set(hoursCol, r, { f: codes.map((c) => `${codeCols[c]}${r}*${credit(c)}`).join('+'), v: hours, s: SUM });
    const obligationCol = obligationCell.replace(/\d+$/, ''), obligationRow = obligationCell.replace(/^[A-Z]+/, '');
    set(balanceCol, r, {
      f: `${hoursCol}${r}-($${obligationCol}$${obligationRow}*(${pctCol}${r}/100))`,
      v: Math.round((hours - d.obligation * ((pct ?? 0) / 100)) * 10) / 10, s: SUM,
    });
    set(AH, r, { f: `${shiftsCol}${r}`, v: shifts, s: SUM });
    set(AI, r, { f: `${hoursCol}${r}`, v: hours, s: SUM });
  }

  // Legend (left: shifts, middle: absences) and header block (right).
  const merges = ['B2:AG2', `${AH}4:${AH}5`, `${AI}4:${AI}5`];
  const legendRow = (items: typeof d.legend, codeFrom: string, codeTo: string, textFrom: string, textTo: string) => {
    items.forEach((l, i) => {
      const r = legendTop + i;
      set(codeFrom, r, { v: l.code, s: { fill: l.color, color: inkOn(l.color), bold: true, align: 'center', border: true } });
      set(textFrom, r, { v: `${l.name}${l.times ? ` (${l.times})` : ''}`, s: VALUE });
      merges.push(`${codeFrom}${r}:${codeTo}${r}`, `${textFrom}${r}:${textTo}${r}`);
    });
  };
  legendRow(shiftLegend, 'C', 'D', 'E', 'M');
  legendRow(absLegend, 'O', 'P', 'Q', 'W');
  info.forEach(([label, value], i) => {
    const r = legendTop + i;
    set('Y', r, { v: label, s: LABEL });
    set('AD', r, { v: value === '' ? undefined : value, s: VALUE });
    merges.push(`Y${r}:AC${r}`, `AD${r}:AG${r}`);
  });

  // Control rows: how many of each code per day on this sheet. Ranges always cover exactly the people rows.
  const controlRows: Record<string, number> = {};
  controlCodes.forEach((code, i) => {
    const r = controlTop + i;
    controlRows[code] = r;
    set('B', r, { v: `ŠTEVILO ${code}`, s: { bold: true, align: 'left', border: true } });
    for (let di = 0; di < 31; di++) {
      const col = colName(FIRST_DAY_COL + di);
      const n = group.rows.filter((row) => row.codes[di] === code).length;
      set(col, r, { f: `COUNTIF(${col}$${first}:${col}$${last},"${xlText(code)}")`, v: n, s: NUM });
    }
  });

  const colWidths: Record<string, number> = { A: 3, B: 26, [AH]: 11, [AI]: 11, [colName(LAST_DAY_COL + 3)]: 3, [nameCol]: 26, [pctCol]: 13, [shiftsCol]: 12, [hoursCol]: 12, [balanceCol]: 12 };
  for (let i = 0; i < 31; i++) colWidths[colName(FIRST_DAY_COL + i)] = 6.2;
  codes.forEach((c) => { colWidths[codeCols[c]] = 6.5; });
  const rowHeights: Record<number, number> = { 2: 30, 4: 30, 5: 18 };
  for (let r = first; r <= last; r++) rowHeights[r] = 20;

  // Colours as conditional formats, so they follow the code when somebody edits a cell in Excel.
  const used = new Set([...d.legend.map((l) => l.code), ...codes]);
  const rules = [...used].map((code) => {
    const fill = tmap.get(code)?.color ?? '#FFFFFF';
    return { formula: `${firstDay}${first}="${code}"`, fill, color: inkOn(fill) };
  });
  const sheet: XSheet = {
    name: group.sheet, cells, colWidths, rowHeights, merges, freeze: `${firstDay}${first}`,
    conditional: [
      { ref: `${firstDay}${first}:${lastDay}${last}`, rules },
      { ref: `${firstDay}${controlTop}:${lastDay}${controlTop + controlCodes.length - 1}`, rules: [{ formula: `${firstDay}${controlTop}=0`, fill: '#F4CCCC' }] },
    ],
  };
  return {
    sheet,
    layout: { shiftCodes, absenceCodes, nameCol, pctCol, codeCols, shiftsCol, hoursCol, balanceCol, firstRow: first, lastRow: last, obligationCell, controlRows },
  };
}

/** Pripravniki: one sheet, days in rows and work posts in columns. */
function buildPostsSheet(d: ScheduleExport): XSheet {
  const cells: Record<string, XCell> = {};
  const posts = d.posts?.posts ?? [];
  const holidaySet = new Set(d.holidays.map((h) => h.date));
  cells.B2 = { v: `RAZPORED ${d.unitLabel.toUpperCase()} – ${formatMonth(d.month).toUpperCase()}${d.draft ? ' – OSNUTEK' : ''}`, s: { ...TITLE, align: 'left' } };
  cells.A4 = { v: 'Dan', s: HEAD }; cells.B4 = { v: 'Datum', s: HEAD };
  posts.forEach((p, i) => { cells[`${colName(3 + i)}4`] = { v: p, s: HEAD }; });
  d.dates.forEach((date, ri) => {
    const off = isWeekend(date) || holidaySet.has(date);
    const st: XStyle = off ? { ...DAY, fill: '#D0D0D0' } : DAY;
    cells[`A${5 + ri}`] = { v: WEEKDAYS_SHORT[weekday(date)], s: { ...st, bold: true } };
    cells[`B${5 + ri}`] = { v: dayOf(date), s: { ...st, bold: true } };
    posts.forEach((_, i) => { cells[`${colName(3 + i)}${5 + ri}`] = { v: d.posts!.rows[ri][i] || undefined, s: st }; });
  });
  if (!posts.length) cells.B6 = { v: 'Za ta mesec še ni razporeda po deloviščih.', s: VALUE };
  const colWidths: Record<string, number> = { A: 6, B: 7 };
  posts.forEach((_, i) => { colWidths[colName(3 + i)] = 16; });
  return { name: 'PRIPRAVNIKI', cells, colWidths, rowHeights: { 2: 26 }, merges: [], conditional: [], freeze: 'C5' };
}

export interface XlsxExport { workbook: XWorkbook; layouts: Record<string, XlsxLayout> }

/** The whole workbook for one schedule version. */
export function buildWorkbook(d: ScheduleExport, types: ShiftType[]): XlsxExport {
  const title = `Razpored ${d.unitLabel} ${formatMonth(d.month)}`;
  if (d.unit.layout === 'posts') return { workbook: { title, author: 'Urnik UC', sheets: [buildPostsSheet(d)] }, layouts: {} };
  const layouts: Record<string, XlsxLayout> = {};
  const sheets = d.groups.map((g) => {
    const { sheet, layout } = buildSheet(d, types, g);
    layouts[g.sheet] = layout;
    return sheet;
  });
  return { workbook: { title, author: 'Urnik UC', sheets }, layouts };
}

/** File name in the style of the existing files, e.g. "Razpored EzB 01 JANUAR 2027.xlsx". */
export function xlsxFileName(d: ScheduleExport): string {
  const [y, mo] = d.month.split('-');
  const name = formatMonth(d.month).split(' ')[0].toUpperCase();
  return `Razpored ${d.unitLabel} ${mo} ${name} ${y}${d.draft ? ' OSNUTEK' : ''}.xlsx`;
}

/** A text constant inside a formula string literal: double the quotes. */
function xlText(s: string): string {
  return s.replace(/"/g, '""');
}

/**
 * Text that a spreadsheet would read as a formula when pasted (=, +, -, @, tab, CR at the start) gets a
 * leading apostrophe, so a name or code typed by a user can never run as a formula (CSV/TSV injection).
 */
export function pasteSafe(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/**
 * Sheet as a rectangular array for the on-page preview and for copying (values or formulas).
 * `forPaste` escapes text cells that would otherwise be read as formulas (see pasteSafe).
 */
export function sheetGrid(sheet: XSheet, mode: 'values' | 'formulas' = 'values', argSeparator: ',' | ';' = ',', forPaste = false): string[][] {
  const { cols, rows } = sheetExtent(sheet);
  const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ''));
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const { col, row } = splitRef(ref);
    grid[row - 1][col - 1] = mode === 'formulas' && cell.f !== undefined ? `=${cell.f.replace(/,/g, argSeparator)}`
      : cell.v === undefined ? '' : typeof cell.v === 'string' && forPaste ? pasteSafe(cell.v) : String(cell.v);
  }
  return grid;
}

/**
 * Tab-separated text for pasting into Excel (paste at A1 when copying formulas).
 * Slovenian Excel separates function arguments with ';', English with ','.
 */
export function sheetTsv(sheet: XSheet, mode: 'values' | 'formulas' = 'values', argSeparator: ',' | ';' = ','): string {
  return sheetGrid(sheet, mode, argSeparator, true).map((row) => row.map((v) => v.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n');
}

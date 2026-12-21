/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { unzlibSync } from 'fflate';
import '@/data/db'; // first: resolves the db <-> seed <-> modules import cycle the way the app does
import { buildSeed, SEED_MONTH, SEED_VERSION_ID } from '@/data/seed';
import { personMonthStats } from '@/domain/hours';
import type { Assignment, Person, ScheduleVersion } from '@/domain/types';
import { allLatestPublished, buildPersonalExport, buildScheduleExport, exportableVersions, latestPublished } from './scheduleData';
import { parseTtf } from './ttf';
import { measureWith, writePdf, type PdfFonts } from './pdfWriter';
import { layoutPersonal, layoutUnitSchedule } from './schedulePdf';
import { buildWorkbook, pasteSafe, sheetTsv, xlsxFileName } from './xlsxModel';
import { colName, writeXlsx } from './xlsxWriter';

const fontDir = path.resolve(import.meta.dirname, '../fonts');
const fonts: PdfFonts = {
  regular: parseTtf(new Uint8Array(readFileSync(path.join(fontDir, 'DejaVuSans-subset.ttf'))), 'DejaVuSans'),
  bold: parseTtf(new Uint8Array(readFileSync(path.join(fontDir, 'DejaVuSans-Bold-subset.ttf'))), 'DejaVuSans-Bold'),
};
const measure = measureWith(fonts);
const NOW = new Date('2026-12-21T12:00:00Z');
/** Set EXPORT_OUT=/some/dir to keep the generated files for a visual check. */
const out = process.env.EXPORT_OUT;
const keep = (name: string, bytes: Uint8Array | string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, name), bytes);
};

// Seed plus invented guests, a draft version and a pripravniki month (all anonymous, with č/š/ž on purpose).
// The tests assert on the original UC January 2027 data only, so the other modules' demo rows are filtered out.
const fullSeed = buildSeed();
const seed = {
  ...fullSeed,
  persons: fullSeed.persons.filter((p) => /^(SPEC|SPZ)\d+$/.test(p.id)),
  assignments: fullSeed.assignments.filter((a) => a.versionId === SEED_VERSION_ID),
  versions: fullSeed.versions.filter((v) => v.id === SEED_VERSION_ID),
};
const guests: Person[] = [
  { id: 'GOST01', firstName: 'Žarnica', lastName: 'Čebula', displayName: 'Gost Žarnica Čebula', email: 'gost01@demo.invalid', category: 'guest', employmentPct: 20, units: ['EZB'], independent: true, active: true },
  { id: 'KROZ01', firstName: 'Špranja', lastName: 'Đuveč', displayName: 'Krožeča Špranja Đuveč', email: 'kroz01@demo.invalid', category: 'rotating_specializant', employmentPct: 100, units: ['EZB'], independent: false, active: true },
];
const draft: ScheduleVersion = { id: 'ver_draft', month: SEED_MONTH, unit: 'EZB', status: 'draft', number: 2, createdBy: 'SPEC01', createdAt: '2027-01-04T09:00:00Z' };
const prip: ScheduleVersion = { id: 'ver_prip', month: SEED_MONTH, unit: 'PRIP', status: 'published', number: 1, createdBy: 'SPEC01', createdAt: '2026-12-20T09:00:00Z', publishedAt: '2026-12-22T09:00:00Z' };
const extra: Assignment[] = [
  { id: 'g1', versionId: SEED_VERSION_ID, personId: 'GOST01', date: '2027-01-05', code: 'BD2', source: 'manual' },
  { id: 'g2', versionId: SEED_VERSION_ID, personId: 'KROZ01', date: '2027-01-06', code: 'D', source: 'manual' },
  { id: 'g3', versionId: SEED_VERSION_ID, personId: 'KROZ01', date: '2027-01-07', code: 'N', source: 'manual' },
  { id: 'd1', versionId: 'ver_draft', personId: 'SPEC01', date: '2027-01-05', code: 'BN2', source: 'manual' },
  ...['DOP1', 'DOP2', 'POP1', 'NOČNI INP', 'A1D', 'Opaz. Dop'].flatMap((post, pi) =>
    [1, 2, 3, 4, 5, 6, 7, 8].map((day): Assignment => ({
      id: `p_${pi}_${day}`, versionId: 'ver_prip', personId: guests[(pi + day) % 2].id, date: `2027-01-0${day}`, code: 'D', post, source: 'manual',
    }))),
];
const tables = { ...seed, persons: [...seed.persons, ...guests], assignments: [...seed.assignments, ...extra], versions: [...seed.versions, draft, prip] };
const published = tables.versions.find((v) => v.id === SEED_VERSION_ID)!;

describe('version selection', () => {
  it('takes the published version with the highest number', () => {
    const v3: ScheduleVersion = { ...published, id: 'v3', number: 3 };
    const v4draft: ScheduleVersion = { ...published, id: 'v4', number: 4, status: 'draft' };
    const all = [published, v4draft, v3, prip];
    expect(latestPublished(all, SEED_MONTH, 'EZB')?.id).toBe('v3');
    expect(latestPublished(all, SEED_MONTH, 'EZP')).toBeUndefined();
    expect(allLatestPublished(all).map((v) => v.id).sort()).toEqual(['v3', 'ver_prip']);
    expect(exportableVersions(all, SEED_MONTH, 'EZB', false).map((v) => v.id)).toEqual(['v3']);
    expect(exportableVersions(all, SEED_MONTH, 'EZB', true).map((v) => v.id)).toEqual(['v4', 'v3', SEED_VERSION_ID]);
  });
});

describe('schedule export data', () => {
  const d = buildScheduleExport(published, tables);
  it('groups people and reports the month header', () => {
    expect(d.groups.map((g) => [g.sheet, g.rows.length])).toEqual([['SPECIALISTI', 29], ['SPECIALIZANTI', 14], ['GOSTUJOČI', 2]]);
    expect(d.workingDays).toBe(20);
    expect(d.obligation).toBe(160);
    expect(d.holidays.map((h) => h.date)).toEqual(['2027-01-01', '2027-01-02']);
    expect(d.draft).toBe(false);
    expect(d.legend.find((l) => l.code === 'PA1D')?.times).toBe('7.30–15.30, vikend/praznik 7.30–19.30');
  });
  it('builds the posts table for pripravniki', () => {
    const p = buildScheduleExport(prip, tables);
    expect(p.posts?.posts).toEqual(['DOP1', 'DOP2', 'POP1', 'NOČNI INP', 'A1D', 'Opaz. Dop']);
    expect(p.posts?.rows[0][0]).toBe('Đuveč');
    expect(p.posts?.rows[10].every((c) => c === '')).toBe(true);
  });
});

/** Text of a page's content stream, decoded through the font's cmap (as a PDF reader would). */
function pdfText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString('latin1');
  const glyphToChar = [fonts.regular, fonts.bold].map((f) => new Map([...f.cmap].map(([cp, g]) => [g, String.fromCodePoint(cp)])));
  let text = '';
  for (const m of raw.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
    const start = m.index! + m[0].length;
    let body: string;
    try { body = Buffer.from(unzlibSync(bytes.subarray(start, start + Number(m[1])))).toString('latin1'); } catch { continue; }
    for (const t of body.matchAll(/\/F([12]) [\d.]+ Tf[^<]*<([0-9A-F]+)> Tj/g)) {
      const map = glyphToChar[Number(t[1]) - 1];
      text += `${t[2].match(/.{4}/g)!.map((h) => map.get(parseInt(h, 16)) ?? '?').join('')}\n`;
    }
  }
  return text;
}

describe('PDF', () => {
  const d = buildScheduleExport(published, tables);
  it('writes the unit schedule on one A3 page with correct Slovenian letters', () => {
    const doc = layoutUnitSchedule(d, { size: 'A3', showTotals: true, showBalance: false, generatedOn: '21. 12. 2026' }, measure);
    const bytes = writePdf(doc, fonts, NOW);
    keep('urnik-EzB-A3.pdf', bytes);
    expect(Buffer.from(bytes.subarray(0, 8)).toString('latin1')).toBe('%PDF-1.4');
    expect(Buffer.from(bytes.subarray(bytes.length - 6)).toString('latin1')).toBe('%%EOF\n');
    expect(doc.pages).toHaveLength(1);
    const text = pdfText(bytes);
    expect(text).toContain('Gost Žarnica Čebula');
    expect(text).toContain('Krožeča Špranja Đuveč');
    expect(text).toContain('GOSTUJOČI IN KROŽEČI');
    expect(text).toContain('JANUAR 2027');
    expect(text).toContain('Izmene');
    expect(text).not.toContain('Saldo');
    expect(text).not.toContain('OSNUTEK');
    // Nothing is drawn outside the page.
    for (const p of doc.pages) for (const op of p.ops) {
      if (op.t === 'rect') { expect(op.x).toBeGreaterThanOrEqual(0); expect(op.x + op.w).toBeLessThanOrEqual(p.w + 0.01); expect(op.y + op.h).toBeLessThanOrEqual(p.h + 0.01); }
    }
  });
  it('splits A4 into pages instead of shrinking the type, and can add the balance column', () => {
    const doc = layoutUnitSchedule(d, { size: 'A4', showTotals: true, showBalance: true, generatedOn: '21. 12. 2026' }, measure);
    const bytes = writePdf(doc, fonts, NOW);
    keep('urnik-EzB-A4-saldo.pdf', bytes);
    expect(doc.pages.length).toBeGreaterThan(1);
    expect(pdfText(bytes)).toContain('Saldo');
    const sizes = doc.pages.flatMap((p) => p.ops).filter((op) => op.t === 'text' && /^(BD1|BN1|PA1D)$/.test(op.text)).map((op) => (op as { size: number }).size);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(5.5);
  });
  it('stamps drafts with OSNUTEK', () => {
    const doc = layoutUnitSchedule(buildScheduleExport(draft, tables), { size: 'A4', showTotals: false, showBalance: false, generatedOn: '21. 12. 2026' }, measure);
    const bytes = writePdf(doc, fonts, NOW);
    keep('urnik-EzB-osnutek.pdf', bytes);
    expect(pdfText(bytes)).toContain('OSNUTEK');
    expect(Buffer.from(bytes).toString('latin1')).toContain('/ExtGState');
  });
  it('writes the pripravniki table (days × posts) and a friendly page when there is no data', () => {
    const bytes = writePdf(layoutUnitSchedule(buildScheduleExport(prip, tables), { size: 'A4', showTotals: false, showBalance: false, generatedOn: '21. 12. 2026' }, measure), fonts, NOW);
    keep('urnik-PRIP.pdf', bytes);
    expect(pdfText(bytes)).toContain('NOČNI INP');
    const empty = layoutUnitSchedule(buildScheduleExport({ ...prip, id: 'none' }, tables), { size: 'A4', showTotals: false, showBalance: false, generatedOn: '21. 12. 2026' }, measure);
    expect(pdfText(writePdf(empty, fonts, NOW))).toContain('še ni razporeda po deloviščih');
  });
  it('writes the personal calendar with shift times', () => {
    const person = tables.persons.find((p) => p.id === 'SPEC01')!;
    const data = buildPersonalExport(person, SEED_MONTH, allLatestPublished(tables.versions), tables);
    const bytes = writePdf(layoutPersonal(data, { generatedOn: '21. 12. 2026' }, measure), fonts, NOW);
    keep('osebni-SPEC01.pdf', bytes);
    const text = pdfText(bytes);
    expect(text).toContain('Specialist 01');
    expect(text).toContain('19.00–7.00'); // BN1
    expect(text).toContain('15.30–7.30'); // PAN on a weekday
    expect(data.stats).toEqual(personMonthStats(person, SEED_MONTH, tables.assignments.filter((a) => a.personId === 'SPEC01' && a.versionId === SEED_VERSION_ID), tables.shiftTypes, tables.holidays));
  });
});

describe('Excel in the existing layout', () => {
  const d = buildScheduleExport(published, tables);
  const { workbook, layouts } = buildWorkbook(d, tables.shiftTypes);
  const bytes = writeXlsx(workbook, NOW);
  keep(xlsxFileName(d), bytes);

  it('reads back with the sheets, names, dates, codes and formulas in place', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['SPECIALISTI', 'SPECIALIZANTI', 'GOSTUJOČI']);
    expect(xlsxFileName(d)).toBe('Razpored EzB 01 JANUAR 2027.xlsx');

    const ws = wb.getWorksheet('SPECIALISTI')!;
    const L = layouts.SPECIALISTI;
    // Weekdays in row 4, dates in row 5, C..AG. 1 January 2027 is a Friday.
    expect(ws.getCell('C4').value).toBe('Pet');
    expect(ws.getCell('C5').value).toBe(1);
    expect(ws.getCell('AG4').value).toBe('Ned');
    expect(ws.getCell('AG5').value).toBe(31);
    expect(ws.getCell('AH4').value).toBe('Število izmen UC');
    expect(ws.getCell('AI4').value).toBe('Število delovnih ur');
    // Names in column B from row 6; codes as in the schedule.
    expect(ws.getCell('B6').value).toBe('Specialist 01');
    expect(ws.getCell('B34').value).toBe('Specialist 29');
    expect(ws.getCell('C6').value).toBe('KU'); // 1. 1.
    expect(ws.getCell('E6').value).toBe('BD1'); // 3. 1.
    expect(ws.getCell('H6').value).toBe('BN1'); // 6. 1.
    const row6 = d.groups[0].rows[0];
    row6.codes.forEach((code, i) => expect(ws.getCell(`${colName(3 + i)}6`).value ?? '').toBe(code));
    // Right-hand table in the original columns: AK name, AL %, AM.. codes, then the three totals.
    expect([L.nameCol, L.pctCol, L.codeCols.BD1, L.codeCols.BN1, L.codeCols.PA2D]).toEqual(['AK', 'AL', 'AM', 'AQ', 'AW']);
    // Without codes beyond the original list the totals sit exactly where the old file has them.
    const plain = buildWorkbook(buildScheduleExport(published, seed), seed.shiftTypes).layouts.SPECIALISTI;
    expect([plain.codeCols.BS, plain.shiftsCol, plain.hoursCol, plain.balanceCol]).toEqual(['BD', 'BE', 'BF', 'BG']);
    expect(ws.getCell('AL5').value).toBe('ZAPOSLITEV');
    expect(ws.getCell('AM5').value).toBe('BD1');
    expect(ws.getCell(`${L.shiftsCol}5`).value).toBe('ŠTEVILO IZMEN');
    expect(ws.getCell(`${L.hoursCol}5`).value).toBe('ŠTEVILO UR');
    expect(ws.getCell(`${L.balanceCol}5`).value).toBe('SALDO UR');
    expect(ws.getCell('AL6').value).toBe(100);
    // exceljs drops a cached result of 0, hence the default.
    const f = (ref: string) => ({ result: 0, ...(ws.getCell(ref).value as { formula: string; result?: number }) });
    expect(f('AM6').formula).toBe('COUNTIF($C6:$AG6,"BD1")');
    expect(f('AM6').result).toBe(row6.codes.filter((c) => c === 'BD1').length);
    expect(f(`${L.codeCols.LD}20`).formula).toBe('COUNTIF($C20:$AG20,"LD")');
    expect(f('AH6').formula).toBe(`${L.shiftsCol}6`);
    expect(f('AI6').formula).toBe(`${L.hoursCol}6`);
    expect(f(`${L.shiftsCol}6`).formula).toBe(`SUM(AM6:${L.codeCols[L.shiftCodes[L.shiftCodes.length - 1]]}6)`);
    expect(f(`${L.balanceCol}6`).formula).toBe(`${L.hoursCol}6-($AD$${L.obligationCell.slice(2)}*(AL6/100))`);
    expect(ws.getCell(L.obligationCell).value).toBe(160);
    // Cached results equal the app's own calculation for every person.
    d.groups[0].rows.forEach((row, i) => {
      const r = 6 + i;
      expect(f(`${L.shiftsCol}${r}`).result).toBe(row.stats.shifts);
      expect(f(`${L.hoursCol}${r}`).result).toBe(row.stats.hours);
      expect(f(`${L.balanceCol}${r}`).result).toBeCloseTo(row.stats.balance, 5);
    });
    // Control rows: every range covers exactly the people rows of its own column (no shifted ranges).
    expect(ws.getCell(`B${L.controlRows.BD1}`).value).toBe('ŠTEVILO BD1');
    for (const [code, r] of Object.entries(L.controlRows)) {
      for (const col of ['C', 'R', 'AG']) expect(f(`${col}${r}`).formula).toBe(`COUNTIF(${col}$${L.firstRow}:${col}$${L.lastRow},"${code}")`);
    }
    expect(f(`H${L.controlRows.BN1}`).result).toBe(d.groups[0].rows.filter((row) => row.codes[5] === 'BN1').length);
    // Formatting: widths, weekend fill, merged title, colour rule per code.
    expect(ws.getColumn('B').width).toBe(26);
    expect(ws.getColumn('C').width).toBe(6.2);
    expect((ws.getCell('D6').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFD0D0D0'); // Saturday 2. 1.
    expect(ws.getCell('F6').fill?.type === 'pattern' && (ws.getCell('F6').fill as ExcelJS.FillPattern).pattern === 'solid').toBe(false);
    expect(ws.getCell('B2').isMerged).toBe(true);
    const cf = (ws as unknown as { conditionalFormattings: { ref: string; rules: { formulae: string[] }[] }[] }).conditionalFormattings;
    expect(cf[0].ref).toBe(`C6:AG${L.lastRow}`);
    expect(cf[0].rules.some((rule) => rule.formulae[0] === 'C6="BN1"')).toBe(true);

    // The other sheets keep the same layout; names with č, š, ž and đ survive.
    const guestsSheet = wb.getWorksheet('GOSTUJOČI')!;
    expect(guestsSheet.getCell('B6').value).toBe('Gost Žarnica Čebula');
    expect(guestsSheet.getCell('B7').value).toBe('Krožeča Špranja Đuveč');
    expect(guestsSheet.getCell('G6').value).toBe('BD2');
    expect(guestsSheet.getCell('AL6').value).toBe(20);
    expect(layouts['GOSTUJOČI'].codeCols.D).toBeDefined();
    expect((guestsSheet.getCell(`${layouts['GOSTUJOČI'].balanceCol}6`).value as { result: number }).result).toBe(12 - 32);
    expect(wb.getWorksheet('SPECIALIZANTI')!.getCell('B6').value).toBe(d.groups[1].rows[0].person.displayName);
  });

  it('copies sheets as TSV with values or formulas', () => {
    const values = sheetTsv(workbook.sheets[0]).split('\r\n');
    expect(values[5].split('\t').slice(1, 4)).toEqual(['Specialist 01', 'KU', '']);
    const formulas = sheetTsv(workbook.sheets[0], 'formulas', ';').split('\r\n');
    expect(formulas[5].split('\t')[38]).toBe('=COUNTIF($C6:$AG6;"BD1")');
  });

  it('never lets a name typed by a user run as a formula when the TSV is pasted', () => {
    const evil: Person = { ...guests[0], id: 'EVIL', displayName: '=HYPERLINK("x","y")', firstName: '=HYPERLINK("x"', lastName: '"y")' };
    const t = { ...tables, persons: [...tables.persons, evil], assignments: [...tables.assignments, { id: 'e1', versionId: SEED_VERSION_ID, personId: 'EVIL', date: '2027-01-09', code: 'BD3', source: 'manual' as const }] };
    const wbk = buildWorkbook(buildScheduleExport(published, t), t.shiftTypes).workbook;
    for (const mode of ['values', 'formulas'] as const) {
      const text = wbk.sheets.map((s) => sheetTsv(s, mode)).join('\r\n');
      expect(text).toContain(`'=HYPERLINK("x","y")`);
      expect(text.split(/[\t\r\n]+/).filter((c) => c.startsWith('=HYPERLINK'))).toEqual([]);
    }
    expect(pasteSafe('-5')).toBe("'-5");
    expect(pasteSafe('BD-8')).toBe('BD-8');
  });

  it('gives pripravniki a days × posts sheet', async () => {
    const p = buildWorkbook(buildScheduleExport(prip, tables), tables.shiftTypes);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(writeXlsx(p.workbook, NOW)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('PRIPRAVNIKI')!;
    expect(ws.getCell('C4').value).toBe('DOP1');
    expect(ws.getCell('B5').value).toBe(1);
    expect(ws.getCell('C5').value).toBe('Đuveč');
  });
});

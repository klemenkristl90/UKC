// Page layouts for the PDF exports. Pure: export data + options + a text measurer in, DrawDoc out.
import { dayOf, formatDate, formatMonth, isWeekend, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import type { ISODate } from '@/domain/types';
import { Canvas, PAGE_SIZES, type DrawDoc, type DrawPage, type Measure, type PageSize } from './draw';
import { inkOn, type LegendItem, type PersonalExport, type ScheduleExport, type ScheduleRow } from './scheduleData';

const INK = '#111111', MUTE = '#666666', LINE = '#bdbdbd', SOFT = '#ececec', RED = '#e4002b', ABSENCE_INK = '#555555';

export interface UnitPdfOptions {
  size: PageSize;
  /** Columns "Izmene" and "Ure". */
  showTotals: boolean;
  /** Column "Saldo" (leave off for the notice board). */
  showBalance: boolean;
  /** Printed in the footer, e.g. "21. 12. 2026". */
  generatedOn: string;
}

const fmtNum = (n: number) => String(n).replace('.', ',').replace('-', '−');
const signed = (n: number) => (n > 0 ? `+${fmtNum(n)}` : fmtNum(n));

function watermark(c: Canvas) {
  const size = Math.min(c.w, c.h) * 0.3;
  c.text(c.w / 2, c.h / 2 + size * 0.2, 'OSNUTEK', size, {
    bold: true, color: RED, align: 'c', rotate: (Math.atan2(c.h, c.w) * 180) / Math.PI * 0.75, opacity: 0.16,
  });
}

function headerMeta(d: ScheduleExport): string[] {
  const holidays = d.holidays.length
    ? d.holidays.map((h) => `${dayOf(h.date)}. ${Number(h.date.slice(5, 7))}. ${h.name}`).join(', ')
    : 'brez';
  return [
    `Delovni dnevi: ${d.workingDays}`,
    `Prazniki: ${holidays}`,
    `Obveza pri 100 %: ${fmtNum(d.obligation)} h`,
    d.versionLabel,
    ...(d.preparedBy ? [`Pripravil(a): ${d.preparedBy}`] : []),
  ];
}

/** Title block. Returns the y where content may start. */
function drawHeader(c: Canvas, d: ScheduleExport, m: number, k: number): number {
  c.rect(0, 0, c.w, 6 * k, INK);
  const y = m + 20 * k;
  c.text(m, y, `Urnik UC · ${d.unit.name}${d.unitLabel !== d.unit.name ? ` (${d.unitLabel})` : ''}`, 17 * k, { bold: true });
  c.text(c.w - m, y, formatMonth(d.month).toUpperCase(), 17 * k, { bold: true, align: 'r', color: RED });
  const size = 7.5 * k;
  let ty = y + 13 * k;
  for (const line of c.wrap(headerMeta(d).join('   ·   '), size, c.w - 2 * m)) {
    c.text(m, ty, line, size, { color: INK });
    ty += size * 1.35;
  }
  return ty - size * 0.6;
}

/** Legend as a flowing list of swatches. With `draw=false` only measures. Returns the height used. */
function legendBlock(c: Canvas, items: LegendItem[], x: number, y: number, width: number, k: number, draw: boolean): number {
  const size = 6.8 * k, boxH = 10 * k, gap = 10 * k, lineH = 13 * k;
  let cx = x, cy = y;
  for (const it of items) {
    const label = `${it.name}${it.times ? ` (${it.times})` : ''}`;
    const boxW = Math.max(22 * k, c.width(it.code, size, true) + 6 * k);
    const w = boxW + 3 * k + c.width(label, size);
    if (cx > x && cx + w > x + width) { cx = x; cy += lineH; }
    if (draw) {
      c.rect(cx, cy, boxW, boxH, it.color, LINE, 0.4);
      c.text(cx + boxW / 2, cy + boxH * 0.74, it.code, size, { bold: true, align: 'c', color: it.kind === 'absence' ? ABSENCE_INK : inkOn(it.color) });
      c.text(cx + boxW + 3 * k, cy + boxH * 0.74, label, size);
    }
    cx += w + gap;
  }
  return cy - y + lineH;
}

function drawFooter(c: Canvas, d: ScheduleExport, m: number, k: number, opts: UnitPdfOptions, pageNo: number, pages: number) {
  const y = c.h - m + 4 * k;
  c.text(m, y, `Vikendi in prazniki so osenčeni. Izpisano ${opts.generatedOn}.${d.draft ? ' OSNUTEK – ni objavljeno.' : ''}`, 6.5 * k, { color: MUTE });
  c.text(c.w - m, y, `Stran ${pageNo}/${pages}`, 6.5 * k, { color: MUTE, align: 'r' });
}

type GridRow = { kind: 'group'; label: string } | { kind: 'person'; row: ScheduleRow };

/** Unit schedule: people in rows, days in columns, grouped; one or more landscape pages. */
export function layoutUnitSchedule(d: ScheduleExport, opts: UnitPdfOptions, measure: Measure): DrawDoc {
  if (d.unit.layout === 'posts') return layoutPosts(d, opts, measure);
  const { w: W, h: H } = PAGE_SIZES[opts.size];
  const k = opts.size === 'A3' ? 1.32 : 1;
  const m = 24 * k;
  const title = `Urnik ${d.unitLabel} ${formatMonth(d.month)}`;

  const groups = d.groups.filter((g) => g.rows.length);
  const holidaySet = new Set(d.holidays.map((h) => h.date));
  const special = (date: ISODate) => isWeekend(date) || holidaySet.has(date);
  const colorOf = new Map(d.legend.map((l) => [l.code, l]));

  // Measure the fixed blocks on a scratch canvas to know how much room the grid has.
  const scratch = new Canvas(W, H, measure);
  const gridTop = drawHeader(scratch, d, m, k) + 8 * k;
  const legendH = legendBlock(scratch, d.legend, m, 0, W - 2 * m, k, false);
  const headH = 22 * k;
  const gridBottom = H - m - 6 * k - legendH - 6 * k;
  const avail = gridBottom - gridTop - headH;
  const minRow = 10.5, maxRow = 17 * k; // 10.5 pt rows keep the codes at about 6.3 pt: the smallest that still reads in print

  // Pagination: keep groups together where possible.
  const cap = Math.max(4, Math.floor(avail / minRow));
  const pagesRows: GridRow[][] = [[]];
  for (const g of groups) {
    let rest = g.rows;
    let first = true;
    while (rest.length) {
      let page = pagesRows[pagesRows.length - 1];
      const wholeFits = page.length + 1 + rest.length <= cap;
      if (!wholeFits && page.length > 0 && (first || cap - page.length < 4)) {
        page = [];
        pagesRows.push(page);
      }
      const take = Math.min(rest.length, cap - page.length - 1);
      page.push({ kind: 'group', label: first ? g.label : `${g.label} (nadaljevanje)` });
      for (const row of rest.slice(0, take)) page.push({ kind: 'person', row });
      rest = rest.slice(take);
      first = false;
      if (rest.length) pagesRows.push([]);
    }
  }

  const sums: { label: string; get: (r: ScheduleRow) => string; neg?: (r: ScheduleRow) => boolean }[] = [];
  if (opts.showTotals) {
    sums.push({ label: 'Izmene', get: (r) => String(r.stats.shifts) }, { label: 'Ure', get: (r) => fmtNum(r.stats.hours) });
  }
  if (opts.showBalance) sums.push({ label: 'Saldo', get: (r) => signed(r.stats.balance), neg: (r) => r.stats.balance < 0 });

  const nameSize = 7.6 * k;
  const allRows = groups.flatMap((g) => g.rows);
  const longest = Math.max(60 * k, ...allRows.map((r) => measure(r.person.displayName, nameSize, false) + (r.person.employmentPct !== 100 ? 26 * k : 0)));
  const nameW = Math.min(longest + 8 * k, 150 * k);
  const sumW = 30 * k;
  const dayW = (W - 2 * m - nameW - sums.length * sumW) / d.dates.length;
  const gridW = nameW + dayW * d.dates.length + sums.length * sumW;

  const pages: DrawPage[] = pagesRows.map((rows, pi) => {
    const c = new Canvas(W, H, measure);
    drawHeader(c, d, m, k);
    const rowH = Math.min(maxRow, avail / Math.max(rows.length, 1));
    const bodyTop = gridTop + headH;
    const bodyH = rowH * rows.length;
    const x0 = m, xDays = m + nameW;

    // Weekend and holiday columns: shaded through the whole grid.
    d.dates.forEach((date, i) => {
      if (special(date)) c.rect(xDays + i * dayW, gridTop, dayW, headH + bodyH, SOFT);
    });
    // Column header.
    c.text(x0 + 4 * k, gridTop + headH * 0.62, 'Oseba', 7.5 * k, { bold: true });
    d.dates.forEach((date, i) => {
      const cx = xDays + (i + 0.5) * dayW;
      const color = holidaySet.has(date) ? RED : INK;
      c.text(cx, gridTop + headH * 0.42, WEEKDAYS_SHORT[weekday(date)], 6.2 * k, { align: 'c', color });
      c.text(cx, gridTop + headH * 0.86, String(dayOf(date)), 8 * k, { align: 'c', bold: true, color });
    });
    sums.forEach((s, i) => {
      c.text(xDays + d.dates.length * dayW + (i + 0.5) * sumW, gridTop + headH * 0.62, s.label, c.fit(s.label, 6.6 * k, sumW - 3 * k, true), { align: 'c', bold: true });
    });

    const cellSize = Math.min(rowH * 0.6, 7.4 * k);
    rows.forEach((r, ri) => {
      const y = bodyTop + ri * rowH;
      const base = y + rowH / 2 + cellSize * 0.36;
      if (r.kind === 'group') {
        c.rect(x0, y, gridW, rowH, INK);
        c.text(x0 + 4 * k, base, r.label.toUpperCase(), cellSize, { bold: true, color: '#ffffff' });
        return;
      }
      const p = r.row.person;
      const pct = p.employmentPct !== 100 ? `${p.employmentPct} %` : '';
      const pctW = pct ? c.width(pct, cellSize * 0.85) + 4 * k : 0;
      const ns = Math.min(nameSize, rowH * 0.62);
      c.text(x0 + 4 * k, y + rowH / 2 + ns * 0.36, c.clip(p.displayName, ns, nameW - 8 * k - pctW), ns);
      if (pct) c.text(x0 + nameW - 3 * k, base, pct, cellSize * 0.85, { align: 'r', color: MUTE });
      r.row.codes.forEach((code, i) => {
        if (!code) return;
        const first = colorOf.get(code.split('/')[0]);
        const x = xDays + i * dayW;
        c.rect(x, y, dayW, rowH, first?.color ?? '#ffffff');
        c.text(x + dayW / 2, base, code, c.fit(code, cellSize, dayW - 2 * k, true), {
          align: 'c', bold: true, color: first?.kind === 'absence' ? ABSENCE_INK : inkOn(first?.color ?? '#ffffff'),
        });
      });
      sums.forEach((s, i) => {
        c.text(xDays + d.dates.length * dayW + (i + 1) * sumW - 4 * k, base, s.get(r.row), cellSize, { align: 'r', color: s.neg?.(r.row) ? RED : INK });
      });
    });

    // Grid lines on top of the fills.
    for (let ri = 0; ri <= rows.length; ri++) c.line(x0, bodyTop + ri * rowH, x0 + gridW, bodyTop + ri * rowH, LINE, 0.35);
    for (let i = 0; i <= d.dates.length; i++) {
      const monday = i < d.dates.length && weekday(d.dates[i]) === 0;
      c.line(xDays + i * dayW, gridTop, xDays + i * dayW, bodyTop + bodyH, monday || i === 0 || i === d.dates.length ? INK : LINE, monday ? 0.7 : i === 0 || i === d.dates.length ? 1 : 0.35);
    }
    for (let i = 1; i <= sums.length; i++) c.line(xDays + d.dates.length * dayW + i * sumW, gridTop, xDays + d.dates.length * dayW + i * sumW, bodyTop + bodyH, LINE, 0.35);
    // Group bars again over the vertical lines.
    rows.forEach((r, ri) => {
      if (r.kind !== 'group') return;
      const y = bodyTop + ri * rowH;
      c.rect(x0, y, gridW, rowH, INK);
      c.text(x0 + 4 * k, y + rowH / 2 + cellSize * 0.36, r.label.toUpperCase(), cellSize, { bold: true, color: '#ffffff' });
    });
    c.line(x0, bodyTop, x0 + gridW, bodyTop, INK, 1);
    c.rect(x0, gridTop, gridW, headH + bodyH, undefined, INK, 1);

    legendBlock(c, d.legend, m, bodyTop + bodyH + 8 * k, W - 2 * m, k, true);
    drawFooter(c, d, m, k, opts, pi + 1, pagesRows.length);
    if (d.draft) watermark(c);
    return c.page();
  });
  return { title, subject: d.versionLabel, pages };
}

/** Pripravniki: days in rows, work posts in columns, names in cells. */
export function layoutPosts(d: ScheduleExport, opts: UnitPdfOptions, measure: Measure): DrawDoc {
  const { w: W, h: H } = PAGE_SIZES[opts.size];
  const k = opts.size === 'A3' ? 1.32 : 1;
  const m = 24 * k;
  const c = new Canvas(W, H, measure);
  const top = drawHeader(c, d, m, k) + 8 * k;
  const posts = d.posts?.posts ?? [];
  const holidaySet = new Set(d.holidays.map((h) => h.date));
  if (!posts.length) {
    c.text(m, top + 24 * k, 'Za ta mesec še ni razporeda po deloviščih.', 11 * k, { color: MUTE });
  } else {
    const headH = 18 * k, dayW = 46 * k;
    const rowH = Math.min(18 * k, (H - m - 14 * k - top - headH) / d.dates.length);
    const colW = (W - 2 * m - dayW) / posts.length;
    const size = Math.min(rowH * 0.6, 7.4 * k);
    const gridW = dayW + colW * posts.length, bodyTop = top + headH;
    c.rect(m, top, gridW, headH, INK);
    c.text(m + 4 * k, top + headH * 0.66, 'Dan', 7.5 * k, { bold: true, color: '#ffffff' });
    posts.forEach((p, i) => c.text(m + dayW + (i + 0.5) * colW, top + headH * 0.66, p, c.fit(p, 7.5 * k, colW - 3 * k, true), { bold: true, color: '#ffffff', align: 'c' }));
    d.dates.forEach((date, ri) => {
      const y = bodyTop + ri * rowH, base = y + rowH / 2 + size * 0.36;
      const off = isWeekend(date) || holidaySet.has(date);
      if (off) c.rect(m, y, gridW, rowH, SOFT);
      c.text(m + 4 * k, base, `${WEEKDAYS_SHORT[weekday(date)]} ${dayOf(date)}.`, size, { bold: true, color: holidaySet.has(date) ? RED : INK });
      d.posts!.rows[ri].forEach((name, i) => {
        if (name) c.text(m + dayW + (i + 0.5) * colW, base, c.clip(name, c.fit(name, size, colW - 3 * k, false, size * 0.7), colW - 3 * k), c.fit(name, size, colW - 3 * k, false, size * 0.7), { align: 'c' });
      });
    });
    for (let ri = 1; ri < d.dates.length; ri++) c.line(m, bodyTop + ri * rowH, m + gridW, bodyTop + ri * rowH, LINE, 0.35);
    for (let i = 0; i <= posts.length; i++) c.line(m + dayW + i * colW, bodyTop, m + dayW + i * colW, bodyTop + rowH * d.dates.length, LINE, 0.35);
    c.rect(m, top, gridW, headH + rowH * d.dates.length, undefined, INK, 1);
  }
  drawFooter(c, d, m, k, opts, 1, 1);
  if (d.draft) watermark(c);
  return { title: `Urnik ${d.unitLabel} ${formatMonth(d.month)}`, subject: d.versionLabel, pages: [c.page()] };
}

/** "Moj mesec": one person's month as a calendar with shift times. A4 portrait. */
export function layoutPersonal(d: PersonalExport, opts: { generatedOn: string }, measure: Measure): DrawDoc {
  const W = PAGE_SIZES.A4.h, H = PAGE_SIZES.A4.w;
  const m = 32;
  const c = new Canvas(W, H, measure);
  c.rect(0, 0, W, 6, INK);
  c.text(m, m + 22, d.person.displayName, 20, { bold: true });
  c.text(W - m, m + 22, formatMonth(d.month).toUpperCase(), 20, { bold: true, align: 'r', color: RED });
  c.text(m, m + 38, `Moj urnik · ${d.versionLabel}`, 8.5, { color: MUTE });

  const s = d.stats;
  const facts: [string, string, boolean?][] = [
    ['Izmene', String(s.shifts)], ['Ure', fmtNum(s.hours)], ['Obveza', fmtNum(s.obligation)],
    ['Saldo', signed(s.balance), s.balance < 0], ['Nočne', String(s.nights)], ['Vikend', String(s.weekendShifts)],
    ['Praznik', String(s.holidayShifts)], ['Odsotnost (dni)', String(s.absenceDays)],
  ];
  const factW = (W - 2 * m) / facts.length;
  const fy = m + 52;
  c.line(m, fy, W - m, fy, INK, 2);
  facts.forEach(([label, value, neg], i) => {
    c.text(m + i * factW, fy + 13, label, 7, { color: MUTE });
    c.text(m + i * factW, fy + 31, value, 15, { bold: true, color: neg ? RED : INK });
  });

  // Calendar: weeks start on Monday.
  const top = fy + 46, headH = 16;
  const lead = weekday(d.days[0].date);
  const weeks = Math.ceil((lead + d.days.length) / 7);
  const colW = (W - 2 * m) / 7;
  const rowH = Math.min(124, (H - m - 46 - top - headH) / weeks);
  c.rect(m, top, W - 2 * m, headH, INK);
  WEEKDAYS_SHORT.forEach((wd, i) => c.text(m + (i + 0.5) * colW, top + 11.5, wd.toUpperCase(), 8, { bold: true, color: '#ffffff', align: 'c' }));
  const holidayName = new Map(d.holidays.map((h) => [h.date, h.name]));
  d.days.forEach((day, idx) => {
    const col = (lead + idx) % 7, row = Math.floor((lead + idx) / 7);
    const x = m + col * colW, y = top + headH + row * rowH;
    const hol = holidayName.get(day.date);
    if (col >= 5 || hol) c.rect(x, y, colW, rowH, SOFT);
    c.text(x + 5, y + 14, String(dayOf(day.date)), 11, { bold: true, color: hol ? RED : INK });
    if (hol) c.text(x + colW - 4, y + 12, c.clip(hol, 5.6, colW - 26), 5.6, { color: RED, align: 'r' });
    const n = day.entries.length;
    day.entries.forEach((e, ei) => {
      const bh = Math.min(rowH - 24, (rowH - 22) / n - 2), by = y + 20 + ei * (bh + 2);
      const ink = e.kind === 'absence' ? ABSENCE_INK : inkOn(e.color);
      c.rect(x + 3, by, colW - 6, bh, e.color, LINE, 0.4);
      const big = Math.min(15, bh * 0.36);
      c.text(x + 7, by + big + 3, e.code, c.fit(e.code, big, colW - 14, true), { bold: true, color: ink });
      let ty = by + big + 3;
      if (e.times && bh > 30) { ty += 11; c.text(x + 7, ty, e.times, c.fit(e.times, 8.5, colW - 14), { color: ink }); }
      const label = [e.name, e.post].filter(Boolean).join(' · ');
      for (const line of c.wrap(label, 6.2, colW - 14).slice(0, 2)) {
        ty += 8.5;
        if (ty < by + bh - 2) c.text(x + 7, ty, c.clip(line, 6.2, colW - 14), 6.2, { color: ink });
      }
    });
  });
  for (let r = 0; r <= weeks; r++) c.line(m, top + headH + r * rowH, W - m, top + headH + r * rowH, LINE, 0.5);
  for (let i = 0; i <= 7; i++) c.line(m + i * colW, top + headH, m + i * colW, top + headH + weeks * rowH, LINE, 0.5);
  c.rect(m, top, W - 2 * m, headH + weeks * rowH, undefined, INK, 1);

  const fy2 = H - m + 4;
  c.text(m, fy2 - 12, 'Časi izmen ob vikendih in praznikih se lahko razlikujejo od delavnikov; nočna izmena se konča naslednji dan.', 6.8, { color: MUTE });
  c.text(m, fy2, `Izpisano ${opts.generatedOn}.${d.draft ? ' OSNUTEK – ni objavljeno.' : ''} Datum: ${formatDate(d.days[0].date)} – ${formatDate(d.days[d.days.length - 1].date)}`, 6.8, { color: MUTE });
  if (d.draft) watermark(c);
  return { title: `Moj urnik ${d.person.displayName} ${formatMonth(d.month)}`, subject: d.versionLabel, pages: [c.page()] };
}

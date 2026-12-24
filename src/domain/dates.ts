import type { ISODate, YearMonth } from './types';

export const WEEKDAYS_SHORT = ['Pon', 'Tor', 'Sre', 'Čet', 'Pet', 'Sob', 'Ned'];
export const MONTHS = [
  'januar', 'februar', 'marec', 'april', 'maj', 'junij',
  'julij', 'avgust', 'september', 'oktober', 'november', 'december',
];

const pad = (n: number) => String(n).padStart(2, '0');

export function iso(y: number, m: number, d: number): ISODate {
  return `${y}-${pad(m)}-${pad(d)}`;
}
export function parseMonth(ym: YearMonth): { year: number; month: number } {
  const [y, m] = ym.split('-').map(Number);
  return { year: y, month: m };
}
export function daysInMonth(ym: YearMonth): number {
  const { year, month } = parseMonth(ym);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
export function monthDates(ym: YearMonth): ISODate[] {
  const { year, month } = parseMonth(ym);
  return Array.from({ length: daysInMonth(ym) }, (_, i) => iso(year, month, i + 1));
}
/** 0 = Monday … 6 = Sunday. */
export function weekday(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}
export function isWeekend(date: ISODate): boolean {
  return weekday(date) >= 5;
}
export function dayOf(date: ISODate): number {
  return Number(date.slice(8, 10));
}
export function addDays(date: ISODate, n: number): ISODate {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export function addMonths(ym: YearMonth, n: number): YearMonth {
  const { year, month } = parseMonth(ym);
  const t = new Date(Date.UTC(year, month - 1 + n, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
}
/** Slovenian format: "5. 1. 2027". */
export function formatDate(date: ISODate): string {
  // A bad stored value must not show "undefined. undefined. NaN".
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'neveljaven datum';
  const [y, m, d] = date.split('-').map(Number);
  return `${d}. ${m}. ${y}`;
}
export function formatMonth(ym: YearMonth): string {
  const { year, month } = parseMonth(ym);
  return `${MONTHS[month - 1]} ${year}`;
}

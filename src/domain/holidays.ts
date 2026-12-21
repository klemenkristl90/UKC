import type { Holiday, ISODate, YearMonth } from './types';
import { addDays, iso, isWeekend, monthDates } from './dates';

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easterSunday(year: number): ISODate {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** Work-free public holidays of Slovenia for a year. */
export function slovenianHolidays(year: number): Holiday[] {
  const easter = easterSunday(year);
  const fixed: [number, number, string][] = [
    [1, 1, 'Novo leto'], [1, 2, 'Novo leto'], [2, 8, 'Prešernov dan'],
    [4, 27, 'Dan upora proti okupatorju'], [5, 1, 'Praznik dela'], [5, 2, 'Praznik dela'],
    [6, 25, 'Dan državnosti'], [8, 15, 'Marijino vnebovzetje'], [10, 31, 'Dan reformacije'],
    [11, 1, 'Dan spomina na mrtve'], [12, 25, 'Božič'], [12, 26, 'Dan samostojnosti in enotnosti'],
  ];
  const list: Holiday[] = fixed.map(([m, d, name]) => ({ date: iso(year, m, d), name }));
  list.push({ date: easter, name: 'Velika noč' });
  list.push({ date: addDays(easter, 1), name: 'Velikonočni ponedeljek' });
  list.push({ date: addDays(easter, 49), name: 'Binkošti' });
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

export function isHoliday(date: ISODate, holidays: Holiday[]): boolean {
  return holidays.some((h) => h.date === date);
}

/** Working days = Monday to Friday that are not public holidays. */
export function workingDays(month: YearMonth, holidays: Holiday[]): number {
  return monthDates(month).filter((d) => !isWeekend(d) && !isHoliday(d, holidays)).length;
}

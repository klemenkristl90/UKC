// Record of work and the informative pay calculation (Ure in obračun). Pure functions.
// Hours follow the rule of the whole app: every shift and absence day counts its creditHours.
// Night, Sunday and holiday hours come from the clock times of the shift (they only drive allowances).
// The pay figures are an informative MVP calculation with adjustable rates, not a payroll system.
import type { Assignment, Holiday, ISODate, PayRates, Person, PersonCategory, ShiftType, TimeAdjustment, YearMonth } from './types';
import { addDays, isWeekend, weekday } from './dates';
import { isHoliday } from './holidays';
import { obligationHours, round1 } from './hours';
import { shiftTypeMap } from './shiftTypes';

/** Night work: 22:00–06:00. Assumption, adjustable here. */
export const NIGHT_FROM = 22;
export const NIGHT_TO = 6;

export const DEFAULT_PAY_RATES: PayRates = {
  id: 'default',
  hourly: { specialist: 24, specializant: 15, rotating_specializant: 15, sekundarij: 13, pripravnik: 11, guest: 24 },
  overtimePct: 30, nightPct: 40, sundayPct: 90, holidayPct: 120, dutyPct: 0, standbyHourly: 3,
};

const mins = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

export interface ShiftClock { hours: number; night: number; sunday: number; holiday: number }
/** Clock hours of one shift, split into night / Sunday / holiday hours. null when the shift has no times. */
export function shiftClock(type: ShiftType, date: ISODate, holidays: Holiday[]): ShiftClock | null {
  const special = isWeekend(date) || isHoliday(date, holidays);
  const start = (special && type.weekendStart) || type.start;
  const end = (special && type.weekendEnd) || type.end;
  if (!start || !end) return null;
  const s = mins(start);
  let e = mins(end);
  if (e <= s) e += 1440;
  const out = { hours: 0, night: 0, sunday: 0, holiday: 0 };
  // Day by day: the part before midnight belongs to `date`, the rest to the next day.
  for (const [day, a, b] of [[date, s, Math.min(e, 1440)], [addDays(date, 1), 0, e - 1440]] as [ISODate, number, number][]) {
    if (b <= a) continue;
    const h = (b - a) / 60;
    out.hours += h;
    out.night += (overlap(a, b, 0, NIGHT_TO * 60) + overlap(a, b, NIGHT_FROM * 60, 1440)) / 60;
    if (weekday(day) === 6) out.sunday += h;
    if (isHoliday(day, holidays)) out.holiday += h;
  }
  return out;
}

export interface Timesheet {
  /** Normirane ure: working days × 8 h × employment share. */
  norm: number;
  /** Dejansko opravljene ure (shifts, by creditHours) incl. manual corrections. */
  worked: number;
  /** Priznane ure odsotnosti (leave, sick ...), by code. */
  absences: { code: string; name: string; days: number; hours: number }[];
  absenceHours: number;
  /** worked + absences: compared with the norm. */
  credited: number;
  regular: number;
  overtime: number;
  night: number;
  sunday: number;
  holiday: number;
  duty: number;
  standby: number;
  /** Manual corrections included in `worked`. */
  adjustments: number;
  /** credited − norm (+ = more than the norm). */
  difference: number;
  shifts: number;
  rows: { date: ISODate; code: string; name: string; kind: 'shift' | 'absence' | 'standby'; hours: number; night: number; sunday: number; holiday: number }[];
}

/** `assignments`: the person's rows of the published schedule (any months; filtered here). */
export function timesheet(person: Pick<Person, 'id' | 'employmentPct'>, month: YearMonth, assignments: Assignment[], types: ShiftType[], holidays: Holiday[], adjustments: TimeAdjustment[] = []): Timesheet {
  const tmap = shiftTypeMap(types);
  const t: Timesheet = { norm: obligationHours(month, person.employmentPct, holidays), worked: 0, absences: [], absenceHours: 0, credited: 0, regular: 0, overtime: 0, night: 0, sunday: 0, holiday: 0, duty: 0, standby: 0, adjustments: 0, difference: 0, shifts: 0, rows: [] };
  const abs = new Map<string, { code: string; name: string; days: number; hours: number }>();
  const mine = assignments.filter((a) => a.personId === person.id && a.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
  for (const a of mine) {
    const type = tmap.get(a.code);
    if (!type) continue;
    if (type.kind === 'absence') {
      const cur = abs.get(type.code) ?? { code: type.code, name: type.name, days: 0, hours: 0 };
      cur.days += 1; cur.hours += type.creditHours;
      abs.set(type.code, cur);
      t.absenceHours += type.creditHours;
      t.rows.push({ date: a.date, code: a.code, name: type.name, kind: 'absence', hours: type.creditHours, night: 0, sunday: 0, holiday: 0 });
      continue;
    }
    const clock = shiftClock(type, a.date, holidays);
    if (type.payKind === 'standby') {
      const h = clock?.hours ?? 0;
      t.standby += h;
      t.rows.push({ date: a.date, code: a.code, name: type.name, kind: 'standby', hours: h, night: 0, sunday: 0, holiday: 0 });
      continue;
    }
    t.shifts += 1;
    t.worked += type.creditHours;
    if (type.payKind === 'duty') t.duty += type.creditHours;
    // Allowance hours never exceed the hours credited for the shift.
    const cap = (h: number) => Math.min(h, type.creditHours);
    const night = cap(clock?.night ?? 0), sunday = cap(clock?.sunday ?? (weekday(a.date) === 6 ? type.creditHours : 0)), holiday = cap(clock?.holiday ?? (isHoliday(a.date, holidays) ? type.creditHours : 0));
    t.night += night; t.sunday += sunday; t.holiday += holiday;
    t.rows.push({ date: a.date, code: a.code, name: type.name, kind: 'shift', hours: type.creditHours, night, sunday, holiday });
  }
  t.adjustments = adjustments.filter((x) => x.personId === person.id && x.month === month).reduce((s, x) => s + x.hours, 0);
  t.worked += t.adjustments;
  t.absences = [...abs.values()];
  t.credited = t.worked + t.absenceHours;
  t.overtime = Math.max(0, t.credited - t.norm);
  t.regular = Math.max(0, t.worked - t.overtime);
  t.difference = t.credited - t.norm;
  for (const k of ['norm', 'worked', 'absenceHours', 'credited', 'regular', 'overtime', 'night', 'sunday', 'holiday', 'duty', 'standby', 'adjustments', 'difference'] as const) t[k] = round1(t[k]);
  return t;
}

export interface PayLine { label: string; hours: number; rate: number; amount: number }
export interface PayEstimate { lines: PayLine[]; gross: number; hourly: number }
const eur = (n: number) => Math.round(n * 100) / 100;

/** Informative gross amount from the timesheet and the adjustable rates. */
export function payEstimate(t: Timesheet, category: PersonCategory, rates: PayRates): PayEstimate {
  const h = rates.hourly[category] ?? 0;
  const line = (label: string, hours: number, rate: number): PayLine => ({ label, hours, rate: eur(rate), amount: eur(hours * rate) });
  const lines = [
    line('Redno delo', t.regular, h),
    line('Odsotnosti (nadomestilo)', t.absenceHours, h),
    line(`Nadure (+${rates.overtimePct} %)`, t.overtime, h * (1 + rates.overtimePct / 100)),
    line(`Dodatek za nočno delo (${rates.nightPct} %)`, t.night, h * rates.nightPct / 100),
    line(`Dodatek za nedeljo (${rates.sundayPct} %)`, t.sunday, h * rates.sundayPct / 100),
    line(`Dodatek za praznik (${rates.holidayPct} %)`, t.holiday, h * rates.holidayPct / 100),
    line(`Dodatek za dežurstvo (${rates.dutyPct} %)`, t.duty, h * rates.dutyPct / 100),
    line('Pripravljenost', t.standby, rates.standbyHourly),
  ].filter((l) => l.hours !== 0);
  return { lines, hourly: h, gross: eur(lines.reduce((s, l) => s + l.amount, 0)) };
}

/** CSV for a spreadsheet: semicolons and decimal commas (Slovenian Excel), with a BOM so that č, š, ž survive. */
export function timesheetCsv(month: YearMonth, rows: { name: string; category: string; pct: number; t: Timesheet; gross: number }[]): string {
  const n = (x: number) => String(x).replace('.', ',');
  const head = ['Mesec', 'Oseba', 'Kategorija', 'Delež %', 'Normirane ure', 'Opravljene ure', 'Odsotnosti ure', 'Priznane ure', 'Redne ure', 'Nadure', 'Nočne ure', 'Nedeljske ure', 'Praznične ure', 'Dežurstvo ure', 'Pripravljenost ure', 'Popravki ur', 'Razlika', 'Informativni bruto EUR'];
  const body = rows.map(({ name, category, pct, t, gross }) => [month, `"${name.replace(/"/g, '""')}"`, category, pct, t.norm, t.worked, t.absenceHours, t.credited, t.regular, t.overtime, t.night, t.sunday, t.holiday, t.duty, t.standby, t.adjustments, t.difference, gross].map((v) => (typeof v === 'number' ? n(v) : v)).join(';'));
  return `\uFEFF${[head.join(';'), ...body].join('\r\n')}\r\n`;
}

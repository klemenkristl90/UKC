// Version selection and the neutral "schedule for export" shape shared by PDF, Excel and previews.
// Pure functions: table rows in, plain data out (the server can call them the same way later).
import type {
  Assignment, Holiday, ISODate, Person, PersonCategory, ScheduleVersion, ShiftType, Unit, UnitId, YearMonth,
} from '@/domain/types';
import { formatDate, monthDates } from '@/domain/dates';
import { obligationHours, personMonthStats, type PersonMonthStats } from '@/domain/hours';
import { workingDays } from '@/domain/holidays';
import { shiftTypeMap } from '@/domain/shiftTypes';
import { shiftTimes } from '@/domain/ical';
import { isRostered } from '@/domain/persons';

/** Short unit labels as people write them. */
export const UNIT_LABEL: Record<UnitId, string> = { EZB: 'EzB', EZP: 'EzP', MK: 'MK', POD: 'POD', PRIP: 'Pripravniki' };

/** The published schedule of a month and unit = the published version with the highest number. */
export function latestPublished(versions: ScheduleVersion[], month: YearMonth, unit: UnitId): ScheduleVersion | undefined {
  return versions
    .filter((v) => v.status === 'published' && v.month === month && v.unit === unit)
    .sort((a, b) => b.number - a.number)[0];
}

/** Every month/unit pair's latest published version. */
export function allLatestPublished(versions: ScheduleVersion[]): ScheduleVersion[] {
  const keys = new Set(versions.filter((v) => v.status === 'published').map((v) => `${v.month}|${v.unit}`));
  return [...keys].sort().map((k) => {
    const [month, unit] = k.split('|');
    return latestPublished(versions, month, unit as UnitId)!;
  });
}

/**
 * Versions a user may export for a month and unit, newest first.
 * Employees: only the latest published one. Admin: all, drafts included.
 */
export function exportableVersions(versions: ScheduleVersion[], month: YearMonth, unit: UnitId, isAdmin: boolean): ScheduleVersion[] {
  if (!isAdmin) {
    const v = latestPublished(versions, month, unit);
    return v ? [v] : [];
  }
  return versions.filter((v) => v.month === month && v.unit === unit).sort((a, b) => b.number - a.number);
}

export function isDraft(version: Pick<ScheduleVersion, 'status'>): boolean {
  return version.status !== 'published';
}

export type GroupKey = 'specialists' | 'residents' | 'guests';
export const GROUPS: { key: GroupKey; label: string; sheet: string; categories: PersonCategory[] }[] = [
  { key: 'specialists', label: 'Specialisti', sheet: 'SPECIALISTI', categories: ['specialist'] },
  { key: 'residents', label: 'Specializanti', sheet: 'SPECIALIZANTI', categories: ['specializant'] },
  { key: 'guests', label: 'Gostujoči in krožeči', sheet: 'GOSTUJOČI', categories: ['rotating_specializant', 'sekundarij', 'guest', 'pripravnik'] },
];

export interface ScheduleRow {
  person: Person;
  /** One code per day of the month ('' = nothing). Two entries on a day are joined with '/'. */
  codes: string[];
  stats: PersonMonthStats;
}
export interface LegendItem {
  code: string;
  name: string;
  kind: ShiftType['kind'];
  color: string;
  times: string;
}
export interface PostsTable {
  posts: string[];
  /** rows[dayIndex][postIndex] = names in that post on that day. */
  rows: string[][];
}
export interface ScheduleExport {
  unit: Unit;
  unitLabel: string;
  month: YearMonth;
  version: ScheduleVersion;
  draft: boolean;
  dates: ISODate[];
  holidays: Holiday[]; // of this month only
  workingDays: number;
  /** Monthly obligation at 100 % employment. */
  obligation: number;
  groups: { key: GroupKey; label: string; sheet: string; rows: ScheduleRow[] }[];
  /** Filled for units with layout 'posts' (pripravniki). */
  posts: PostsTable | null;
  legend: LegendItem[];
  preparedBy: string;
  versionLabel: string;
}

export interface ScheduleTables {
  units: Unit[];
  persons: Person[];
  assignments: Assignment[];
  shiftTypes: ShiftType[];
  holidays: Holiday[];
}

const hm = (t: string) => t.replace(':', '.').replace(/^0/, '');
export function typeTimes(t: ShiftType): string {
  if (!t.start || !t.end) return '';
  const weekday = `${hm(t.start)}–${hm(t.end)}`;
  const ws = t.weekendStart ?? t.start, we = t.weekendEnd ?? t.end;
  return ws !== t.start || we !== t.end ? `${weekday}, vikend/praznik ${hm(ws)}–${hm(we)}` : weekday;
}

export function versionLabel(v: ScheduleVersion): string {
  const state = v.status === 'published' ? 'objavljena' : v.status === 'review' ? 'v pregledu' : 'osnutek';
  const when = v.status === 'published' && v.publishedAt ? v.publishedAt : v.createdAt;
  return `Različica ${v.number} (${state} ${formatDate(when.slice(0, 10))})`;
}

/** Build the export shape of one schedule version. */
export function buildScheduleExport(version: ScheduleVersion, t: ScheduleTables): ScheduleExport {
  const unit = t.units.find((u) => u.id === version.unit) ?? { id: version.unit, name: version.unit, layout: 'people' as const };
  const dates = monthDates(version.month);
  const mine = t.assignments.filter((a) => a.versionId === version.id && a.date.startsWith(version.month));
  const holidays = t.holidays.filter((h) => h.date.startsWith(version.month)).sort((a, b) => a.date.localeCompare(b.date));
  const tmap = shiftTypeMap(t.shiftTypes);
  const byPerson = new Map<string, Assignment[]>();
  for (const a of mine) byPerson.set(a.personId, [...(byPerson.get(a.personId) ?? []), a]);

  // Rows: everyone with an entry in this version, plus active people whose first (home) unit this is.
  const inSchedule = t.persons.filter((p) => byPerson.has(p.id) || (isRostered(p) && p.units[0] === version.unit));
  const groups = GROUPS.map((g) => ({
    key: g.key, label: g.label, sheet: g.sheet,
    rows: inSchedule.filter((p) => g.categories.includes(p.category)).map((person): ScheduleRow => {
      const own = byPerson.get(person.id) ?? [];
      const codes = dates.map((d) => own.filter((a) => a.date === d).map((a) => a.code).join('/'));
      return { person, codes, stats: personMonthStats(person, version.month, own, t.shiftTypes, t.holidays) };
    }),
  }));

  let posts: PostsTable | null = null;
  if (unit.layout === 'posts') {
    const names = new Map(t.persons.map((p) => [p.id, p.lastName || p.displayName]));
    const cols = [...new Set(mine.map((a) => a.post ?? a.code))];
    posts = {
      posts: cols,
      rows: dates.map((d) => cols.map((c) =>
        mine.filter((a) => a.date === d && (a.post ?? a.code) === c).map((a) => names.get(a.personId) ?? a.personId).join(', '))),
    };
  }

  const used = [...new Set(mine.map((a) => a.code))];
  const order = new Map(t.shiftTypes.map((s, i) => [s.code, i]));
  const legend = used
    .sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999) || a.localeCompare(b))
    .map((code): LegendItem => {
      const s = tmap.get(code);
      return { code, name: s?.name ?? 'Neznana koda', kind: s?.kind ?? 'other', color: s?.color ?? '#ffffff', times: s ? typeTimes(s) : '' };
    });

  return {
    unit, unitLabel: UNIT_LABEL[unit.id] ?? unit.id, month: version.month, version, draft: isDraft(version), dates, holidays,
    workingDays: workingDays(version.month, t.holidays), obligation: obligationHours(version.month, 100, t.holidays),
    groups, posts, legend,
    preparedBy: t.persons.find((p) => p.id === version.createdBy)?.displayName ?? '',
    versionLabel: versionLabel(version),
  };
}

export interface PersonalDay {
  date: ISODate;
  entries: { code: string; name: string; kind: ShiftType['kind']; color: string; times: string; unitLabel: string; post?: string }[];
}
export interface PersonalExport {
  person: Person;
  month: YearMonth;
  days: PersonalDay[];
  stats: PersonMonthStats;
  holidays: Holiday[];
  versions: ScheduleVersion[];
  draft: boolean;
  versionLabel: string;
}

/** One person's month across the given versions (normally the latest published one of every unit). */
export function buildPersonalExport(
  person: Person, month: YearMonth, versions: ScheduleVersion[], t: Omit<ScheduleTables, 'units' | 'persons'>,
): PersonalExport {
  const tmap = shiftTypeMap(t.shiftTypes);
  const vmap = new Map(versions.filter((v) => v.month === month).map((v) => [v.id, v]));
  const own = t.assignments.filter((a) => a.personId === person.id && vmap.has(a.versionId) && a.date.startsWith(month));
  const holidays = t.holidays.filter((h) => h.date.startsWith(month));
  const days = monthDates(month).map((date): PersonalDay => ({
    date,
    entries: own.filter((a) => a.date === date).map((a) => {
      const s = tmap.get(a.code);
      const tm = s && s.kind === 'shift' ? shiftTimes(s, date, t.holidays) : null;
      return {
        code: a.code, name: s?.name ?? 'Neznana koda', kind: s?.kind ?? 'other', color: s?.color ?? '#ffffff',
        times: tm ? `${hm(tm.start)}–${hm(tm.end)}` : '',
        unitLabel: UNIT_LABEL[vmap.get(a.versionId)!.unit], post: a.post,
      };
    }),
  }));
  const used = [...vmap.values()].filter((v) => own.some((a) => a.versionId === v.id));
  return {
    person, month, days, holidays, versions: used,
    stats: personMonthStats(person, month, own, t.shiftTypes, t.holidays),
    draft: used.some(isDraft),
    versionLabel: used.length ? used.map((v) => `${UNIT_LABEL[v.unit]}: ${versionLabel(v).toLowerCase()}`).join(' · ') : 'ni razporeda',
  };
}

/** Text colour that stays readable on a fill ('#rrggbb'). */
export function inkOn(fill: string): string {
  const n = parseInt(fill.replace('#', ''), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum < 0.5 ? '#ffffff' : '#111111';
}

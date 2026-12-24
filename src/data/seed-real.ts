// REAL schedules of UC Maribor, January 2026 - January 2027 (src/data/real-uc.json, made by scripts/import-real-uc.py).
// Klemen decided on 21. 12. 2026 that the app shows real data (names), the repository is private. E-mails and phones are
// NOT in the workbooks: persons get placeholder addresses on the reserved .invalid domain.
import { DEMO_PAYSLIPS } from './seed-payslips';
import real from './real-uc.json';
import type { Assignment, Person, Tables, TableName, UserAccount, ScheduleVersion } from '@/domain/types';
import { DEFAULT_SHIFT_TYPES, normalizeCode } from '@/domain/shiftTypes';
import { DEFAULT_COVERAGE_RULES } from '@/domain/coverage';
import { slovenianHolidays } from '@/domain/holidays';
import { iso } from '@/domain/dates';
import { personMonthStats } from '@/domain/hours';
import { ezpElsewhere } from './seed-real-ezp';

interface RawPerson { id: string; displayName: string; category: 'specialist' | 'specializant' | 'guest'; pct: number }
const data = real as unknown as { persons: RawPerson[]; months: Record<string, Record<string, Record<string, string>>> };
type State = { [K in TableName]: Tables[K][] };

/** Dragana Stojnić prepares the schedule ("Urnik pripravila") = superadmin; Jasmina (Mina) Golc is the employee view. */
export const REAL_ADMIN_ID = 'dragana_stojnic';
export const REAL_EMPLOYEE_ID = 'golc_jasmina';
export const REAL_VERSION_ID = (month: string) => `ver_EZB_${month}_1`;

/** Head of the emergency centre, deputy and the person who prepares the schedule (UC workbook legend). */
const ORG_ROLES: Record<string, Person['orgRole']> = { gregor_prosen: 'head', andrej_hohnec: 'deputy', dragana_stojnic: 'scheduler' };

export function buildRealSeed(): State {
  const REAL_MONTHS = Object.keys(data.months).sort();
  const persons: Person[] = data.persons.map((o) => {
    const [first, ...rest] = o.displayName.split(' ');
    const guest = o.category === 'guest';
    return {
      id: o.id, firstName: first, lastName: rest.join(' '), displayName: o.displayName, email: `${o.id}@ukc.invalid`,
      category: guest ? 'rotating_specializant' : o.category, employmentPct: o.pct, units: ['EZB', 'EZP', 'POD'],
      independent: o.category === 'specialist', active: true,
      ...(ORG_ROLES[o.id] ? { orgRole: ORG_ROLES[o.id] } : {}),
    };
  });
  const accounts: UserAccount[] = persons.map((p) => ({
    id: `acc_${p.id}`, personId: p.id, email: p.email, status: 'active',
    roles: p.id === REAL_ADMIN_ID ? ['superadmin', 'employee'] : ['employee'], editorOf: [], createdAt: '2026-01-01T08:00:00Z',
  }));
  const versions: ScheduleVersion[] = [];
  const assignments: Assignment[] = [];
  for (const month of REAL_MONTHS) {
    const [y, m] = month.split('-').map(Number);
    const vid = REAL_VERSION_ID(month);
    const prev = new Date(Date.UTC(y, m - 2, 20)).toISOString();
    versions.push({ id: vid, month, unit: 'EZB', status: 'published', number: 1, createdBy: REAL_ADMIN_ID, createdAt: prev, publishedAt: prev });
    for (const [pid, days] of Object.entries(data.months[month])) {
      for (const [day, code] of Object.entries(days)) {
        assignments.push({ id: `as_${pid}_${month}_${day}`, versionId: vid, personId: pid, date: iso(y, m, Number(day)), code: normalizeCode(code), source: 'import' });
      }
    }
  }
  const periods = REAL_MONTHS.map((month) => ({ id: month, month, wishDeadline: `${month}-15`, status: 'published' as const }));
  periods.push({ id: '2027-02', month: '2027-02', wishDeadline: '2027-01-15', status: 'collecting' as never });
  const shiftTypes = DEFAULT_SHIFT_TYPES.map((t) => ({ ...t, id: t.code }));
  const holidays = [2026, 2027, 2028, 2029, 2030].flatMap(slovenianHolidays).map((h) => ({ ...h, id: h.date }));
  const timeAdjustments = ezpElsewhere(persons, data.months, holidays, (pid, month) => {
    const p = persons.find((x) => x.id === pid)!;
    const vid = REAL_VERSION_ID(month);
    return personMonthStats(p, month, assignments.filter((a) => a.personId === pid && a.versionId === vid), shiftTypes, holidays).hours;
  }, REAL_ADMIN_ID);
  return {
    units: [
      { id: 'EZB', name: 'Enota za bolezni', layout: 'people' }, { id: 'EZP', name: 'Enota za poškodbe', layout: 'people' },
      { id: 'MK', name: 'Mali kirurški', layout: 'people' }, { id: 'POD', name: 'Opazovalnica', layout: 'people' },
      { id: 'PRIP', name: 'Pripravniki', layout: 'posts' },
    ],
    persons, accounts,
    shiftTypes,
    coverageRules: DEFAULT_COVERAGE_RULES,
    holidays,
    periods, wishes: [], standingWishes: [], wishSubmissions: [], versions, assignments,
    absences: [], swaps: [], notifications: [], audit: [], posts: [], openShifts: [], sickReports: [], payslips: DEMO_PAYSLIPS, requests: [], timeAdjustments, payRates: [], monthConfirmations: [], scheduleChat: [], messages: [],
  };
}

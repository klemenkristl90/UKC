// Synthetic, deterministic demo rows of the schedule module. No real names: people are "Kirurg 01",
// "Pripravnik 01" … with @demo.invalid addresses. Only the shape and code frequencies follow the real sheets.
import raw from '@/data/seed-uc-2027-01.json';
import type {
  Assignment, CoverageRule, Person, PersonCategory, Role, ScheduleVersion, ShiftType, StandingWish, Tables, UnitId, UserAccount, Wish, WishType,
} from '@/domain/types';
import type { ModuleSeed } from '@/ui/routes';
import { isWeekend, monthDates } from '@/domain/dates';
import { isHoliday, slovenianHolidays } from '@/domain/holidays';
import { obligationHours } from '@/domain/hours';
import { DEFAULT_POSTS } from '@/domain/posts';
import { DEFAULT_SHIFT_TYPES, normalizeCode, shiftTypeMap } from '@/domain/shiftTypes';
import { wishesForPerson, wishViolation } from '@/domain/scheduleWishes';

export const EZP_JAN_VERSION = 'sch_ver_EZP_2027-01_1';
export const PRIP_JAN_VERSION = 'sch_ver_PRIP_2027-01_1';
export const EZB_FEB_VERSION = 'sch_ver_EZB_2027-02_1';

interface RawPerson { id: string; vloga: string; zaposlitev_pct: number; izmene: Record<string, string> }
const base = (raw as unknown as { osebe: RawPerson[] }).osebe;

/** Small deterministic PRNG so the demo looks the same on every load. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pad = (n: number) => String(n).padStart(2, '0');

const mark = (code: string, name: string): ShiftType => ({
  code, name, unit: 'EZP', kind: 'other', creditHours: 0, isNight: false, group: code, color: '#ececec', assumption: true,
});
/** Codes of the EzP/MK and pripravniki sheets that the base list does not have. */
export const EXTRA_SHIFT_TYPES: ShiftType[] = [
  mark('MD', 'Kroženje MD (oddelek)'), mark('DM', 'Kroženje DM (oddelek)'), mark('PD', 'Kroženje PD (oddelek)'),
  mark('SB', 'Kroženje SB (oddelek)'), mark('OIIM', 'Kroženje OIIM (oddelek)'), mark('EZB', 'Dela na EzB (oznaka v urniku EzP)'),
  mark('X', 'Ni na voljo (oznaka v urniku EzP)'),
  { code: 'PRD', name: 'Pripravnik dopoldne', unit: 'PRIP', kind: 'shift', start: '07:30', end: '15:30', creditHours: 8, isNight: false, group: 'PRD', color: '#fff4c2', assumption: true },
  { code: 'PRP', name: 'Pripravnik popoldne', unit: 'PRIP', kind: 'shift', start: '15:00', end: '23:00', creditHours: 8, isNight: false, group: 'PRP', color: '#dfe9ff', assumption: true },
  { code: 'PRN', name: 'Pripravnik nočna', unit: 'PRIP', kind: 'shift', start: '23:00', end: '07:00', creditHours: 8, isNight: true, group: 'PRN', color: '#1d1d1d', assumption: true },
];

const EXTRA_RULES: CoverageRule[] = [
  { id: 'sch_cov-mk', unit: 'MK', group: 'MK', dayType: 'all', min: 1, max: 1, assumption: true },
];

function person(id: string, name: string, category: PersonCategory, units: UnitId[], pct = 100): Person {
  const i = name.lastIndexOf(' ');
  return {
    id, firstName: name.slice(0, i), lastName: name.slice(i + 1), displayName: name, email: `${id.toLowerCase().replace(/_/g, '.')}@demo.invalid`,
    category, employmentPct: pct, units, independent: category === 'specialist', active: true,
  };
}
function account(p: Person, roles: Role[], editorOf: UnitId[] = []): UserAccount {
  return { id: `sch_acc_${p.id}`, personId: p.id, email: p.email, status: 'active', roles, editorOf, createdAt: '2026-12-01T08:00:00Z' };
}

const surgeons = Array.from({ length: 8 }, (_, i) => person(`sch_KIR${pad(i + 1)}`, `Kirurg ${pad(i + 1)}`, 'specialist', ['EZP', 'MK'], i === 6 ? 50 : 100));
const surgTrainees = Array.from({ length: 6 }, (_, i) => person(`sch_SKIR${pad(i + 1)}`, `Specializant kirurgije ${pad(i + 1)}`, 'specializant', ['EZP', 'MK']));
const rotating = Array.from({ length: 5 }, (_, i) => person(`sch_KROZ${pad(i + 1)}`, `Krožeči ${pad(i + 1)}`, 'rotating_specializant', ['EZP']));
const interns = Array.from({ length: 28 }, (_, i) => person(`sch_PRIP${pad(i + 1)}`, `Pripravnik ${pad(i + 1)}`, 'pripravnik', ['PRIP']));
const coordinator = person('sch_KOORD01', 'Koordinator pripravnikov 01', 'specialist', ['PRIP']);

const holidays = [...slovenianHolidays(2027)];
const types = [...DEFAULT_SHIFT_TYPES, ...EXTRA_SHIFT_TYPES];
const tmap = shiftTypeMap(types);

/** EzP/MK January 2027: surgeons cover what the UC sheet leaves open; a few UM specialists appear in both schedules. */
function ezpJanuary(): Assignment[] {
  const month = '2027-01';
  const dates = monthDates(month);
  const cells = new Map<string, string>(); // personId|date -> code
  const set = (pid: string, date: string, code: string) => cells.set(`${pid}|${date}`, code);
  const get = (pid: string, date: string) => cells.get(`${pid}|${date}`);
  const ucCount = (code: string, day: number) => base.filter((o) => normalizeCode(o.izmene[String(day)] ?? '') === code).length;

  // Leave and "not available" blocks.
  for (let d = 11; d <= 17; d++) set('sch_KIR03', dates[d - 1], 'LD');
  for (let d = 25; d <= 31; d++) set('sch_KIR06', dates[d - 1], 'LD');
  for (let d = 13; d <= 15; d++) set('sch_SKIR02', dates[d - 1], 'SI');
  for (let d = 1; d <= 3; d++) set('sch_KIR08', dates[d - 1], 'X');
  for (let d = 18; d <= 24; d++) set('sch_KROZ04', dates[d - 1], 'X');

  // UM specialists that the EzP editor also writes into their sheet (same entries as the UC schedule) …
  for (const id of ['SPEC01', 'SPEC02', 'SPEC03', 'SPEC04']) {
    const o = base.find((b) => b.id === id)!;
    for (const [day, c] of Object.entries(o.izmene)) {
      const code = normalizeCode(c);
      if (code === 'PA1D' || code === 'PA2D' || code === 'PAN') set(id, dates[Number(day) - 1], code);
    }
  }
  // … and two entries that disagree with the UC schedule, to show real conflicts between the units:
  set('SPEC02', dates[9], 'PA1D'); // 10. 1.: day shift after BN1 on 9. 1. in the UC schedule
  set('SPEC03', dates[11], 'PAN'); // 12. 1.: UC schedule has BD1 on the same day

  const isNightCode = (c: string | undefined) => !!c && !!tmap.get(c)?.isNight;
  const free = (pid: string, i: number) => !get(pid, dates[i]) && !(i > 0 && isNightCode(get(pid, dates[i - 1])));
  const load = new Map<string, number>();
  const pick = (pool: Person[], i: number): Person | undefined => {
    const ok = pool.filter((p) => free(p.id, i));
    ok.sort((a, b) => (load.get(a.id) ?? 0) / a.employmentPct - (load.get(b.id) ?? 0) / b.employmentPct || a.id.localeCompare(b.id));
    return ok[0];
  };
  const give = (pool: Person[], i: number, code: string) => {
    const p = pick(pool, i);
    if (!p) return;
    set(p.id, dates[i], code);
    load.set(p.id, (load.get(p.id) ?? 0) + 1);
  };
  const seniors = [...surgeons, ...surgTrainees.slice(0, 3)];
  const juniors = [...surgTrainees.slice(3), ...rotating];
  dates.forEach((date, i) => {
    const day = i + 1;
    const taken = (code: string) => ucCount(code, day) > 0 || [...cells].some(([k, c]) => c === code && k.endsWith(`|${date}`));
    if (!taken('PAN')) give(seniors, i, 'PAN');
    give(surgeons, i, 'MK');
    if (!taken('PA1D')) give(seniors, i, 'PA1D');
    if (!taken('PA2D')) give(juniors, i, 'PA2D');
  });
  // Rotation marks ("Kje krožiš?") on free working days of trainees and rotating doctors.
  const marks = ['MD', 'DM', 'PD', 'SB', 'OIIM', 'EZB'];
  [...surgTrainees, ...rotating].forEach((p, n) => {
    dates.forEach((date, i) => {
      if (isWeekend(date) || isHoliday(date, holidays) || !free(p.id, i)) return;
      set(p.id, date, marks[n % marks.length]);
    });
  });
  return [...cells].map(([k, code]) => {
    const [personId, date] = k.split('|');
    return { id: `sch_as_EZP_${personId}_${date}`, versionId: EZP_JAN_VERSION, personId, date, code, source: 'import' as const };
  });
}

/** Pripravniki January 2027: days in rows, work posts in columns, one rotation block per intern. */
function internsJanuary(): Assignment[] {
  const dates = monthDates('2027-01');
  const rnd = mulberry32(2027);
  const blocks: [string, number][] = [
    ['UC EzB', 12], ['UC EzP', 5], ['EHP (ZD)', 3], ['NRV', 2], ['Pediatrija', 2], ['Anestezija', 1], ['Nevrologija', 1], ['Ginekologija', 1], ['ORL', 1],
  ];
  const weekendPosts = new Set(['DOP4', 'POP1', 'NOCNI', 'OPAZ-D', 'AD1', 'AP1', 'NRV-D']);
  const order: Record<string, string[]> = { 'UC EzP': ['A1D', 'A1P', 'OPAZ-D', 'A2D', 'A2P', 'OPAZ-P', 'MOP-D', 'MOP-P'] };
  const out: Assignment[] = [];
  let from = 0;
  for (const [section, n] of blocks) {
    const people = interns.slice(from, from + n);
    from += n;
    const all = DEFAULT_POSTS.filter((p) => p.section === section);
    const posts = order[section] ? order[section].map((id) => all.find((p) => p.id === id)!) : all;
    let hadNight: string | null = null;
    dates.forEach((date, i) => {
      const special = isWeekend(date) || isHoliday(date, holidays);
      const todays = special ? posts.filter((p) => weekendPosts.has(p.id)) : posts;
      const avail = people.map((_, k) => people[(k + i) % people.length]).filter((p) => p.id !== hadNight && (special || rnd() > 0.08));
      let night: string | null = null;
      todays.forEach((post, k) => {
        const p = avail[k];
        if (!p) return;
        if (post.code === 'PRN') night = p.id;
        out.push({ id: `sch_as_PRIP_${date}_${post.id}`, versionId: PRIP_JAN_VERSION, personId: p.id, date, code: post.code, post: post.id, source: 'import' });
      });
      hadNight = night;
    });
  }
  return out;
}

/** Wishes for February 2027 so the draft grid has backgrounds even before the wishes module adds its own. */
function februaryWishes(): { wishes: Wish[]; standing: StandingWish[] } {
  const wishes: Wish[] = [];
  const w = (personId: string, days: number[], type: WishType, priority: 'must' | 'nice' = 'must', extra: Partial<Wish> = {}) => {
    for (const d of days) wishes.push({ id: `sch_w_${personId}_${pad(d)}_${type}`, personId, date: `2027-02-${pad(d)}`, type, priority, ...extra });
  };
  w('SPEC02', [12, 13, 14], 'X');
  w('SPEC03', [15, 16, 17, 18, 19], 'LD');
  w('SPEC04', [3, 4], 'XN'); w('SPEC04', [10], 'WD', 'nice');
  w('SPEC05', [20, 21], 'F');
  w('SPEC07', [5], 'X', 'must', { note: 'Sestanek, ne morem zamenjati.' }); w('SPEC07', [17], 'WN', 'nice');
  w('SPEC09', [22, 23, 24], 'SI', 'must', { label: 'Tečaj' });
  w('SPEC10', [1, 2], 'XD');
  w('SPEC12', [23, 24, 25], 'WD', 'nice', { altGroup: 'sch_alt_SPEC12' });
  w('SPEC15', [27, 28], 'F');
  w('SPEC18', [6, 7], 'X'); w('SPEC18', [12], 'WN', 'nice');
  w('SPZ01', [6], 'WN', 'nice'); w('SPZ01', [13, 14], 'X');
  w('SPZ03', [9], 'WN', 'nice'); w('SPZ03', [24, 25, 26], 'LD');
  w('SPZ05', [8], 'X'); w('SPZ05', [16], 'WD', 'nice');
  w('SPZ07', [11], 'EXT', 'must', { from: '08:00', to: '13:00', label: 'FZV do 13.00' });
  w('SPZ09', [2, 3, 4, 5], 'SI', 'must', { label: 'Seminar' });
  const standing: StandingWish[] = [
    { id: 'sch_sw_SPEC06', personId: 'SPEC06', weekday: 1, type: 'XN', note: 'Nikoli nočna ob torkih.' },
    { id: 'sch_sw_SPZ02', personId: 'SPZ02', weekday: null, weekendOnly: true, type: 'XN', note: 'Ne vikend nočnih.' },
    { id: 'sch_sw_SPEC22', personId: 'SPEC22', weekday: 2, type: 'MENTOR', note: 'Mentorski dan je sreda.' },
  ];
  return { wishes, standing };
}

/** EzB February 2027 draft: days 1–18 filled, nights up to the 22nd, the rest still empty; a few planted violations. */
function ezbFebruaryDraft(wishes: Wish[], standing: StandingWish[]): Assignment[] {
  const month = '2027-02';
  const dates = monthDates(month);
  const people = base.map((o) => ({ id: o.id, spec: o.vloga === 'specialist', pct: o.zaposlitev_pct > 10 ? o.zaposlitev_pct : 100 }));
  const wishMap = new Map(people.map((p) => [p.id, wishesForPerson(p.id, dates, wishes, standing)]));
  const cells = new Map<string, string>();
  const hours = new Map<string, number>();
  const get = (pid: string, i: number) => (i >= 0 && i < dates.length ? cells.get(`${pid}|${dates[i]}`) : undefined);
  const set = (pid: string, i: number, code: string) => {
    cells.set(`${pid}|${dates[i]}`, code);
    hours.set(pid, (hours.get(pid) ?? 0) + (tmap.get(code)?.creditHours ?? 0));
  };
  // Leave and education from wishes go straight into the grid.
  for (const p of people) {
    dates.forEach((date, i) => {
      const abs = wishMap.get(p.id)!.get(date)?.find((x) => x.type === 'LD' || x.type === 'SI');
      if (abs && !isWeekend(date)) set(p.id, i, abs.type);
    });
  }
  set('SPEC01', 5, 'BN1'); // 6. 2., locked below
  const reserved = new Set(['SPEC07|4', 'SPEC07|3', 'SPZ03|8', 'SPZ03|7']); // kept free for the planted wish violations
  const eligible = (p: { id: string }, i: number, code: string) => {
    const t = tmap.get(code)!;
    if (get(p.id, i) || reserved.has(`${p.id}|${i}`)) return false;
    if (tmap.get(get(p.id, i - 1) ?? '')?.isNight) return false;
    if (t.isNight && tmap.get(get(p.id, i + 1) ?? '')?.kind === 'shift') return false;
    if (get(p.id, i - 1) && get(p.id, i - 2) && get(p.id, i - 3)) return false;
    return !wishViolation(wishMap.get(p.id)!.get(dates[i]), t);
  };
  const pick = (pool: typeof people, i: number, code: string) => {
    const ok = pool.filter((p) => eligible(p, i, code));
    const ratio = (p: { id: string; pct: number }) => (hours.get(p.id) ?? 0) / obligationHours(month, p.pct, holidays);
    ok.sort((a, b) => ratio(a) - ratio(b) || a.id.localeCompare(b.id));
    if (ok[0]) set(ok[0].id, i, code);
  };
  const specs = people.filter((p) => p.spec), trainees = people.filter((p) => !p.spec);
  dates.forEach((date, i) => {
    const day = i + 1;
    if (day > 22) return;
    if (!people.some((p) => get(p.id, i) === 'BN1')) pick(specs, i, 'BN1');
    pick(trainees, i, 'BN2');
    if (day > 18) return;
    pick(specs, i, 'BD1'); pick(specs, i, 'BD2'); pick(trainees, i, 'BD3'); pick(i % 2 ? specs : trainees, i, 'BD4');
    const special = isWeekend(date) || isHoliday(date, holidays);
    if (!special) { pick(specs, i, 'PA1D'); if (day % 2 === 0) pick(specs, i, 'POD'); }
    if (day % 4 === 0) pick(specs, i, 'PAN');
  });
  // Planted problems for the demo:
  const drop = (i: number, code: string) => { for (const [k, c] of cells) if (c === code && k.endsWith(`|${dates[i]}`)) cells.delete(k); };
  drop(10, 'BN2'); // 11. 2.: only one person on BN (coverage)
  drop(4, 'BD3'); cells.set(`SPEC07|${dates[4]}`, 'BD3'); // 5. 2.: against a "cannot" wish
  drop(8, 'BD3'); cells.set(`SPZ03|${dates[8]}`, 'BD3'); // 9. 2.: wanted a night, got a day (soft)
  const tired = specs.find((p) => get(p.id, 13) === 'BN1'); // 14. 2. night …
  if (tired) cells.set(`${tired.id}|${dates[14]}`, 'BD2'); // … and a day shift on 15. 2. (rest after night)
  const locked = new Set([`SPEC01|${dates[5]}`, `SPEC03|${dates[14]}`]);
  return [...cells].map(([k, code]) => {
    const [personId, date] = k.split('|');
    return {
      id: `sch_as_EZB_${personId}_${date}`, versionId: EZB_FEB_VERSION, personId, date, code,
      source: 'generator' as const, ...(locked.has(k) ? { locked: true } : {}),
    };
  });
}

let cache: ModuleSeed | null = null;

export function scheduleSeed(): ModuleSeed {
  if (cache) return cache;
  const newPersons = [...surgeons, ...surgTrainees, ...rotating, ...interns, coordinator];
  const accounts: UserAccount[] = newPersons.map((p) => {
    if (p.id === 'sch_KIR01') return account(p, ['unit_editor', 'employee'], ['EZP', 'MK']);
    if (p.id === 'sch_KOORD01') return account(p, ['unit_editor', 'employee'], ['PRIP']);
    return account(p, [p.category === 'specialist' || p.category === 'specializant' ? 'employee' : 'rotating']);
  });
  const versions: ScheduleVersion[] = [
    { id: EZP_JAN_VERSION, month: '2027-01', unit: 'EZP', status: 'published', number: 1, createdBy: 'sch_KIR01', createdAt: '2026-12-19T09:00:00Z', publishedAt: '2026-12-23T09:00:00Z' },
    { id: PRIP_JAN_VERSION, month: '2027-01', unit: 'PRIP', status: 'published', number: 1, createdBy: 'sch_KOORD01', createdAt: '2026-12-21T09:00:00Z', publishedAt: '2026-12-24T09:00:00Z' },
    { id: EZB_FEB_VERSION, month: '2027-02', unit: 'EZB', status: 'draft', number: 1, createdBy: 'SPEC01', createdAt: '2027-01-07T16:00:00Z' },
  ];
  const { wishes, standing } = februaryWishes();
  const shiftTypes: Tables['shiftTypes'][] = EXTRA_SHIFT_TYPES.map((t) => ({ ...t, id: t.code }));
  cache = {
    shiftTypes, coverageRules: EXTRA_RULES, posts: DEFAULT_POSTS, persons: newPersons, accounts, versions,
    assignments: [...ezpJanuary(), ...internsJanuary(), ...ezbFebruaryDraft(wishes, standing)],
    wishes, standingWishes: standing,
  };
  return cache;
}


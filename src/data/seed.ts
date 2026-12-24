// Anonymised demo data. Never put real names or e-mails here.
import raw from './seed-uc-2027-01.json';
import rawDec from './seed-uc-2026-12.json';
import type { Assignment, Person, Tables, TableName, UserAccount } from '@/domain/types';
import { DEFAULT_SHIFT_TYPES, normalizeCode } from '@/domain/shiftTypes';
import { DEFAULT_COVERAGE_RULES } from '@/domain/coverage';
import { slovenianHolidays } from '@/domain/holidays';
import { iso } from '@/domain/dates';
import { AVATAR_PRESETS } from '@/domain/accounts';
import { moduleSeeds } from '@/modules';
import { buildRealSeed } from './seed-real';

// Same ids as in seed-real.ts (kept here so the data file can be dropped from builds that must not contain it).
const REAL_ADMIN_ID = 'dragana_stojnic';
const REAL_EMPLOYEE_ID = 'golc_jasmina';

/** Real UC data in the app; the anonymised demo data only in tests and the SQL/RLS tooling (no Vite mode there). */
// Written as plain comparisons so the bundler can drop the real data from the anonymised export (mode perspective-demo).
const MODE = import.meta.env?.MODE;
export const USE_REAL_DATA = MODE === 'development' || MODE === 'production' || MODE === 'single' || MODE === 'admin' || MODE === 'employee' || MODE === 'perspective';

interface RawPerson { id: string; ime: string; vloga: string; zaposlitev_pct: number; izmene: Record<string, string> }
const seed = raw as unknown as { mesec: string; osebe: RawPerson[] };
// December 2026: the published schedule of the month before, anonymised from the real sheet (persons are matched to January ids).
const dec = rawDec as unknown as { mesec: string; novi: Omit<RawPerson, 'izmene'>[]; osebe: { id: string; izmene: Record<string, string> }[] };
export const DEC_MONTH = dec.mesec; // '2026-12'
export const DEC_VERSION_ID = 'ver_EZB_2026-12_1';

export const SEED_MONTH = seed.mesec; // '2027-01'
export const SEED_VERSION_ID = 'ver_EZB_2027-01_1';
export const ADMIN_PERSON_ID = USE_REAL_DATA ? REAL_ADMIN_ID : 'SPEC01';
export const EMPLOYEE_PERSON_ID = USE_REAL_DATA ? REAL_EMPLOYEE_ID : 'SPEC02';

type State = { [K in TableName]: Tables[K][] };

/** Base seed plus the rows each module adds (src/modules/<m>/index.tsx -> seed()). */
export function buildSeed(): State {
  return USE_REAL_DATA ? withPrivateOverlay(buildRealSeed()) : withSimState(buildDemoSeed());
}

// Mode `sim` only: the end state of the simulated scheduler's day (sim/README.md). Anonymised demo data, never committed with real names.
const simFiles = MODE === 'sim' ? import.meta.glob('./sim-state.json', { eager: true, import: 'default' }) : {};
function withSimState(state: State): State {
  const sim = Object.values(simFiles)[0] as { tables: Partial<State> } | undefined;
  return sim ? ({ ...state, ...sim.tables } as State) : state;
}

// Private preview only (mode perspective): rows from private/overlay.json, a file that is never committed (see
// scripts/build-private-overlay.ts). Where the file does not exist, as in the repository and on the host, nothing is added.
const overlayFiles = MODE === 'perspective' ? import.meta.glob('../../private/overlay.json', { eager: true, import: 'default' }) : {};
export const HAS_PRIVATE_OVERLAY = Object.keys(overlayFiles).length > 0;
function withPrivateOverlay(state: State): State {
  const overlay = Object.values(overlayFiles)[0] as { replace?: TableName[]; tables: Partial<State> } | undefined;
  if (!overlay) return state;
  const out = { ...state } as Record<string, unknown[]>;
  for (const [name, rows] of Object.entries(overlay.tables)) {
    const ids = new Set((rows as { id: string }[]).map((r) => r.id));
    const keep = overlay.replace?.includes(name as TableName) ? [] : (out[name] as { id: string }[]).filter((r) => !ids.has(r.id));
    out[name] = [...keep, ...(rows as unknown[])];
  }
  return out as State;
}

export function buildDemoSeed(): State {
  const base = baseSeed();
  for (const extra of moduleSeeds()) {
    for (const k of Object.keys(extra) as TableName[]) {
      (base[k] as unknown[]) = [...base[k], ...(extra[k] as unknown[])];
    }
  }
  base.persons = withDemoProfiles(base.persons);
  return base;
}

/**
 * Fictitious contact data and profile extras, deterministic by position: phone numbers from the reserved
 * demo range, some preset avatars, a few people who do not share their contact, a few job titles.
 */
function withDemoProfiles(persons: Person[]): Person[] {
  return persons.map((p, i) => {
    const extra: Partial<Person> = { phone: `+386 40 000 ${String(i + 1).padStart(3, '0')}` };
    if (i % 3 === 0) extra.avatar = { kind: 'preset', id: AVATAR_PRESETS[(i * 5) % AVATAR_PRESETS.length].id };
    if (i % 7 === 3) extra.shareContact = false;
    if (i % 4 === 1) extra.preferredContact = i % 8 === 1 ? 'phone' : 'email';
    if (p.category === 'specialist' && i % 2 === 0) extra.title = 'specialist urgentne medicine';
    else if (p.category === 'specializant' && i % 2 === 0) extra.title = 'specializant urgentne medicine';
    // The demo employee of the phone app and the demo admin always share (the screenshots rely on it).
    if (p.id === 'SPEC02' || p.id === ADMIN_PERSON_ID) { delete extra.shareContact; }
    if (p.id === 'SPEC02') extra.avatar = { kind: 'preset', id: 'kri' };
    return { ...p, ...extra };
  });
}

function baseSeed(): State {
  const [year, month] = SEED_MONTH.split('-').map(Number);
  const persons: Person[] = seed.osebe.map((o) => {
    // The source sheet has junk in the percent column for some rows (0–6): treat as 100 %.
    const pct = o.zaposlitev_pct > 10 ? o.zaposlitev_pct : 100;
    const [first, ...rest] = o.ime.split(' ');
    return {
      id: o.id, firstName: first, lastName: rest.join(' '), displayName: o.ime,
      email: `${o.id.toLowerCase()}@demo.invalid`,
      category: o.vloga === 'specialist' ? 'specialist' : 'specializant',
      employmentPct: pct, units: ['EZB', 'EZP', 'POD'], independent: o.vloga === 'specialist', active: true,
    };
  });
  for (const o of dec.novi) {
    const [first, ...rest] = o.ime.split(' ');
    const guest = o.vloga === 'guest';
    persons.push({
      id: o.id, firstName: first, lastName: rest.join(' '), displayName: o.ime, email: `${o.id.toLowerCase()}@demo.invalid`,
      category: guest ? 'rotating_specializant' : o.vloga === 'specialist' ? 'specialist' : 'specializant',
      employmentPct: guest ? 100 : o.zaposlitev_pct, units: ['EZB'], independent: o.vloga === 'specialist', active: true,
    });
  }
  const accounts: UserAccount[] = persons.map((p) => ({
    id: `acc_${p.id}`, personId: p.id, email: p.email, status: 'active',
    roles: p.id === ADMIN_PERSON_ID ? ['superadmin', 'employee'] : ['employee'],
    editorOf: [], createdAt: '2026-12-01T08:00:00Z',
  }));
  const assignments: Assignment[] = seed.osebe.flatMap((o) =>
    Object.entries(o.izmene).map(([day, code]) => ({
      id: `as_${o.id}_${day}`, versionId: SEED_VERSION_ID, personId: o.id,
      date: iso(year, month, Number(day)), code: normalizeCode(code), source: 'import' as const,
    })),
  );
  const [decYear, decMonth] = DEC_MONTH.split('-').map(Number);
  const decAssignments: Assignment[] = dec.osebe.flatMap((o) =>
    Object.entries(o.izmene).map(([day, code]) => ({
      id: `as_${o.id}_dec${day}`, versionId: DEC_VERSION_ID, personId: o.id,
      date: iso(decYear, decMonth, Number(day)), code: normalizeCode(code), source: 'import' as const,
    })),
  );
  return {
    units: [
      { id: 'EZB', name: 'Enota za bolezni', layout: 'people' },
      { id: 'EZP', name: 'Enota za poškodbe', layout: 'people' },
      { id: 'MK', name: 'Mali kirurški', layout: 'people' },
      { id: 'POD', name: 'Opazovalnica', layout: 'people' },
      { id: 'PRIP', name: 'Pripravniki', layout: 'posts' },
    ],
    persons,
    accounts,
    shiftTypes: DEFAULT_SHIFT_TYPES.map((t) => ({ ...t, id: t.code })),
    coverageRules: DEFAULT_COVERAGE_RULES,
    // Several years ahead: without them a later month would count holidays as working days (obligation too high).
    holidays: [2026, 2027, 2028, 2029, 2030].flatMap(slovenianHolidays).map((h) => ({ ...h, id: h.date })),
    periods: [
      { id: '2026-12', month: '2026-12', wishDeadline: '2026-11-15', status: 'published' },
      { id: '2027-01', month: '2027-01', wishDeadline: '2026-12-15', status: 'published' },
      { id: '2027-02', month: '2027-02', wishDeadline: '2027-01-15', status: 'collecting' },
    ],
    wishes: [],
    standingWishes: [],
    wishSubmissions: [],
    versions: [{
      id: DEC_VERSION_ID, month: DEC_MONTH, unit: 'EZB', status: 'published', number: 1,
      createdBy: ADMIN_PERSON_ID, createdAt: '2026-11-20T10:00:00Z', publishedAt: '2026-11-25T10:00:00Z',
    }, {
      id: SEED_VERSION_ID, month: SEED_MONTH, unit: 'EZB', status: 'published', number: 1,
      createdBy: ADMIN_PERSON_ID, createdAt: '2026-12-20T10:00:00Z', publishedAt: '2026-12-22T10:00:00Z',
    }],
    assignments: [...decAssignments, ...assignments],
    absences: [],
    swaps: [],
    notifications: [],
    audit: [],
    posts: [],
    openShifts: [],
    sickReports: [], payslips: [], requests: [], timeAdjustments: [], payRates: [], monthConfirmations: [], scheduleChat: [], messages: [],
  };
}

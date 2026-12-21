import { describe, expect, it } from 'vitest';
import type { Assignment, ScheduleVersion, ShiftType, StandingWish, Wish } from './types';
import { BOARDS, boardPersons, canEditBoard, diffAssignments, diffPersons, latestPublished, latestVersion, nextVersionNumber } from './schedule';
import { crossUnitConflicts, uniqueAssignments } from './scheduleConflicts';
import { wishesForPerson, wishTone, wishViolation } from './scheduleWishes';
import { emptyStack, pushChange, redo, undo } from './undoStack';
import { myShifts, nextShift, publishedVersions, shiftTimes } from './mySchedule';
import { DEFAULT_SHIFT_TYPES, shiftTypeMap } from './shiftTypes';
import { DEFAULT_POSTS } from './posts';
import { slovenianHolidays } from './holidays';
import { monthDates } from './dates';

const types: ShiftType[] = [
  ...DEFAULT_SHIFT_TYPES,
  { code: 'MD', name: 'Kroženje MD', unit: 'EZP', kind: 'other', creditHours: 0, isNight: false, group: 'MD', color: '#eee' },
  { code: 'PRD', name: 'Pripravnik dopoldne', unit: 'PRIP', kind: 'shift', creditHours: 8, isNight: false, group: 'PRD', color: '#eee' },
];
const tmap = shiftTypeMap(types);
const v = (id: string, month: string, unit: ScheduleVersion['unit'], number: number, status: ScheduleVersion['status']): ScheduleVersion =>
  ({ id, month, unit, number, status, createdBy: 'P1', createdAt: '2026-12-20T10:00:00Z' });
const a = (versionId: string, personId: string, day: number, code: string, post?: string): Assignment =>
  ({ id: `${versionId}_${personId}_${day}_${post ?? ''}`, versionId, personId, date: `2027-01-${String(day).padStart(2, '0')}`, code, post, source: 'manual' });

describe('versions', () => {
  const versions = [
    v('a1', '2027-01', 'EZB', 1, 'published'), v('a2', '2027-01', 'EZB', 2, 'published'), v('a3', '2027-01', 'EZB', 3, 'draft'),
    v('b1', '2027-01', 'EZP', 1, 'review'), v('c1', '2027-02', 'EZB', 1, 'draft'),
  ];
  it('latestPublished = published version with the highest number for month and unit', () => {
    expect(latestPublished(versions, '2027-01', 'EZB')?.id).toBe('a2');
    expect(latestPublished(versions, '2027-01', 'EZP')).toBeUndefined();
    expect(latestPublished(versions, '2027-02', 'EZB')).toBeUndefined();
  });
  it('latestVersion and next number ignore status', () => {
    expect(latestVersion(versions, '2027-01', 'EZB')?.id).toBe('a3');
    expect(nextVersionNumber(versions, '2027-01', 'EZB')).toBe(4);
    expect(nextVersionNumber(versions, '2027-03', 'EZB')).toBe(1);
  });
  it('publishedVersions returns one per month and unit', () => {
    expect(publishedVersions(versions).map((x) => x.id)).toEqual(['a2']);
  });
});

describe('boards and permissions', () => {
  const [ezb, ezp, prip] = BOARDS;
  it('superadmin edits all, unit_editor only own boards, employee none', () => {
    expect(canEditBoard({ roles: ['superadmin'], editorOf: [] }, prip)).toBe(true);
    expect(canEditBoard({ roles: ['unit_editor'], editorOf: ['MK'] }, ezp)).toBe(true);
    expect(canEditBoard({ roles: ['unit_editor'], editorOf: ['MK'] }, ezb)).toBe(false);
    expect(canEditBoard({ roles: ['employee'], editorOf: ['EZB'] }, ezb)).toBe(false);
    expect(canEditBoard(null, ezb)).toBe(false);
  });
  it('rows are home-unit people plus people with entries', () => {
    const p = (id: string, units: string[]) => ({ id, units, active: true }) as never;
    const persons = [p('A', ['EZB', 'EZP']), p('B', ['EZP', 'MK']), p('C', ['PRIP'])];
    expect(boardPersons(persons, ezp, []).map((x) => x.id)).toEqual(['B']);
    expect(boardPersons(persons, ezp, ['A']).map((x) => x.id)).toEqual(['A', 'B']);
    expect(boardPersons(persons, ezb, [], ['C']).map((x) => x.id)).toEqual(['A', 'C']);
  });
});

describe('diff of two versions', () => {
  it('lists changed, removed and added cells (people layout)', () => {
    const older = [a('v1', 'P1', 3, 'BD1'), a('v1', 'P1', 4, 'BN1'), a('v1', 'P2', 5, 'LD')];
    const newer = [a('v2', 'P1', 3, 'BD1'), a('v2', 'P1', 4, 'BD2'), a('v2', 'P3', 6, 'BN2')];
    const d = diffAssignments(older, newer, 'people');
    expect(d).toEqual([
      { rowId: 'P1', colId: '2027-01-04', date: '2027-01-04', before: 'BN1', after: 'BD2' },
      { rowId: 'P2', colId: '2027-01-05', date: '2027-01-05', before: 'LD', after: null },
      { rowId: 'P3', colId: '2027-01-06', date: '2027-01-06', before: null, after: 'BN2' },
    ]);
    expect([...diffPersons(d, 'people')].sort()).toEqual(['P1', 'P2', 'P3']);
    expect(diffAssignments(older, older, 'people')).toEqual([]);
  });
  it('compares by day and post in the posts layout', () => {
    const d = diffAssignments([a('v1', 'P1', 3, 'PRD', 'DOP1')], [a('v2', 'P2', 3, 'PRD', 'DOP1'), a('v2', 'P1', 3, 'PRD', 'DOP2')], 'posts');
    expect(d).toEqual([
      { rowId: '2027-01-03', colId: 'DOP1', date: '2027-01-03', before: 'P1', after: 'P2' },
      { rowId: '2027-01-03', colId: 'DOP2', date: '2027-01-03', before: null, after: 'P1' },
    ]);
    expect([...diffPersons(d, 'posts')].sort()).toEqual(['P1', 'P2']);
  });
});

describe('conflicts between units', () => {
  const u = (unit: string, personId: string, day: number, code: string) => ({ unit, personId, date: `2027-01-${String(day).padStart(2, '0')}`, code });
  it('same day in two schedules is a conflict, the same code in both is not', () => {
    const c = crossUnitConflicts([u('EZB', 'P1', 12, 'BD1'), u('EZP', 'P1', 12, 'PAN'), u('EZB', 'P2', 4, 'PA1D'), u('EZP', 'P2', 4, 'PA1D')], types);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'same_day', personId: 'P1', date: '2027-01-12', codes: ['BD1', 'PAN'] });
  });
  it('day shift after a night from another unit', () => {
    const c = crossUnitConflicts([u('EZB', 'P1', 9, 'BN1'), u('EZP', 'P1', 10, 'PA1D'), u('EZB', 'P2', 9, 'BN1'), u('EZP', 'P2', 10, 'PAN')], types);
    expect(c).toEqual([expect.objectContaining({ kind: 'day_after_night', personId: 'P1', date: '2027-01-10', units: ['EZB', 'EZP'] })]);
  });
  it('works across the month boundary and ignores rotation marks and absences after a night', () => {
    const c = crossUnitConflicts([
      { unit: 'EZB', personId: 'P1', date: '2027-01-31', code: 'BN1' }, { unit: 'EZP', personId: 'P1', date: '2027-02-01', code: 'PA2D' },
      u('EZB', 'P2', 5, 'BN1'), u('EZP', 'P2', 6, 'MD'), u('EZP', 'P2', 5, 'MD'), u('EZB', 'P3', 5, 'BN1'), u('EZP', 'P3', 6, 'LD'),
    ], types);
    expect(c.map((x) => `${x.personId} ${x.date} ${x.kind}`)).toEqual(['P1 2027-02-01 day_after_night']);
  });
  it('a conflict inside one unit is not a cross-unit conflict', () => {
    expect(crossUnitConflicts([u('EZB', 'P1', 9, 'BN1'), u('EZB', 'P1', 10, 'BD1'), u('EZB', 'P1', 9, 'BD2')], types)).toEqual([]);
  });
  it('uniqueAssignments keeps one copy of an entry written in two units', () => {
    expect(uniqueAssignments([u('EZB', 'P2', 4, 'PA1D'), u('EZP', 'P2', 4, 'PA1D'), u('EZP', 'P2', 5, 'PA1D')])).toHaveLength(2);
  });
});

describe('wishes behind the grid', () => {
  const dates = monthDates('2027-02');
  const wishes: Wish[] = [
    { id: 'w1', personId: 'P1', date: '2027-02-03', type: 'X', priority: 'must' },
    { id: 'w2', personId: 'P1', date: '2027-02-04', type: 'WN', priority: 'nice' },
    { id: 'w3', personId: 'P1', date: '2027-02-05', type: 'F', priority: 'must' },
    { id: 'w4', personId: 'P1', date: '2027-02-10', type: 'LD', priority: 'must' },
    { id: 'w5', personId: 'P2', date: '2027-02-03', type: 'XD', priority: 'must' },
    { id: 'w6', personId: 'P1', date: '2027-03-01', type: 'X', priority: 'must' },
  ];
  const standing: StandingWish[] = [
    { id: 's1', personId: 'P1', weekday: 1, type: 'XN' }, // Tuesdays
    { id: 's2', personId: 'P2', weekday: null, weekendOnly: true, type: 'XN' },
  ];
  const p1 = wishesForPerson('P1', dates, wishes, standing);
  const p2 = wishesForPerson('P2', dates, wishes, standing);
  it('expands standing wishes onto matching days', () => {
    expect(p1.get('2027-02-02')?.map((w) => w.type)).toEqual(['XN']); // Tuesday
    expect(p1.get('2027-02-01')).toBeUndefined();
    expect(p2.get('2027-02-06')?.[0]).toMatchObject({ type: 'XN', standing: true }); // Saturday
    expect(p2.get('2027-02-08')).toBeUndefined(); // Monday (holiday, but not a weekend)
    expect(p1.has('2027-03-01')).toBe(false);
  });
  it('maps wishes to background tones', () => {
    expect(wishTone(p1.get('2027-02-03'))).toBe('no');
    expect(wishTone(p1.get('2027-02-04'))).toBe('want');
    expect(wishTone(p1.get('2027-02-05'))).toBe('free');
    expect(wishTone(p1.get('2027-02-10'))).toBe('away');
    expect(wishTone(undefined)).toBeNull();
  });
  it('flags entries that go against a wish', () => {
    expect(wishViolation(p1.get('2027-02-03'), tmap.get('BD1'))).toMatchObject({ hard: true });
    expect(wishViolation(p1.get('2027-02-03'), tmap.get('LD'))).toBeNull();
    expect(wishViolation(p1.get('2027-02-02'), tmap.get('BN1'))).toMatchObject({ hard: true });
    expect(wishViolation(p1.get('2027-02-02'), tmap.get('BD1'))).toBeNull();
    expect(wishViolation(p2.get('2027-02-03'), tmap.get('BD1'))).toMatchObject({ hard: true });
    expect(wishViolation(p2.get('2027-02-03'), tmap.get('BN1'))).toBeNull();
    expect(wishViolation(p1.get('2027-02-04'), tmap.get('BD1'))).toMatchObject({ hard: false });
    expect(wishViolation(p1.get('2027-02-04'), tmap.get('BN1'))).toBeNull();
    expect(wishViolation(p1.get('2027-02-05'), tmap.get('BD1'))).toMatchObject({ hard: false });
    expect(wishViolation(p1.get('2027-02-10'), tmap.get('PAN'))).toMatchObject({ hard: true });
    expect(wishViolation(p1.get('2027-02-10'), tmap.get('MD'))).toBeNull();
  });
});

describe('undo stack', () => {
  it('undoes and redoes in order, a new change clears redo', () => {
    let s = emptyStack<string>();
    expect(undo(s)).toBeNull();
    s = pushChange(pushChange(s, 'a'), 'b');
    const u1 = undo(s)!;
    expect(u1.change).toBe('b');
    const u2 = undo(u1.stack)!;
    expect(u2.change).toBe('a');
    expect(undo(u2.stack)).toBeNull();
    const r1 = redo(u2.stack)!;
    expect(r1.change).toBe('a');
    const s2 = pushChange(r1.stack, 'c');
    expect(redo(s2)).toBeNull();
    expect(s2.past).toEqual(['a', 'c']);
  });
  it('keeps at most `limit` changes', () => {
    let s = emptyStack<number>();
    for (let i = 0; i < 10; i++) s = pushChange(s, i, 3);
    expect(s.past).toEqual([7, 8, 9]);
  });
});

describe('my schedule', () => {
  const h27 = slovenianHolidays(2027);
  it('uses weekend and holiday times where they differ', () => {
    expect(shiftTimes(tmap.get('PA2D'), '2027-01-05', h27)).toEqual({ start: '07:30', end: '15:30', special: false });
    expect(shiftTimes(tmap.get('PA2D'), '2027-01-09', h27)).toEqual({ start: '10:00', end: '22:00', special: true });
    expect(shiftTimes(tmap.get('PAN'), '2027-01-01', h27)).toEqual({ start: '19:30', end: '07:30', special: true });
    expect(shiftTimes(tmap.get('BD1'), '2027-01-09', h27)).toEqual({ start: '07:00', end: '19:00', special: false });
    expect(shiftTimes(tmap.get('LD'), '2027-01-09', h27)).toBeNull();
  });
  it('merges units, drops rotation marks, finds co-workers and the next shift', () => {
    const versions = [v('e1', '2027-01', 'EZB', 1, 'published'), v('p1', '2027-01', 'EZP', 1, 'published'), v('r1', '2027-01', 'PRIP', 1, 'published')];
    const list = [
      a('e1', 'P1', 4, 'PA1D'), a('p1', 'P1', 4, 'PA1D'), a('e1', 'P1', 9, 'BD1'), a('e1', 'P2', 9, 'BD2'), a('e1', 'P3', 9, 'BN1'),
      a('p1', 'P1', 6, 'MD'), a('e1', 'P1', 7, 'LD'), a('old', 'P1', 8, 'BN1'),
      a('r1', 'I1', 5, 'PRD', 'DOP1'), a('r1', 'I2', 5, 'PRD', 'DOP2'), a('r1', 'I3', 5, 'PRD', 'A1D'),
    ];
    const mine = myShifts('P1', versions, list, types, DEFAULT_POSTS, h27);
    expect(mine.map((s) => `${s.date.slice(8)} ${s.code}`)).toEqual(['04 PA1D', '07 LD', '09 BD1']);
    expect(mine[2].coworkers).toEqual(['P2']);
    expect(nextShift(mine, '2027-01-05')?.code).toBe('BD1');
    expect(nextShift(mine, '2027-01-10')).toBeUndefined();
    const intern = myShifts('I1', versions, list, types, DEFAULT_POSTS, h27);
    expect(intern[0]).toMatchObject({ label: 'DOP1 (INP)', coworkers: ['I2'], times: { start: '07:30', end: '15:30' } });
  });
});

describe('boardPersons and non-rostered people', () => {
  it('leaves out the secretary, the head and pending accounts unless they already have an entry', () => {
    const p = (id: string, extra: Partial<import('./types').Person> = {}): import('./types').Person => ({
      id, firstName: id, lastName: '', displayName: id, email: `${id}@demo.invalid`, category: 'specialist',
      employmentPct: 100, units: ['EZP'], independent: true, active: true, ...extra,
    });
    const people = [p('A'), p('HEAD', { rostered: false }), p('NEW', { active: false }), p('TAJ', { units: [], rostered: false })];
    const ezp = BOARDS.find((b) => b.id === 'EZP')!;
    expect(boardPersons(people, ezp, []).map((x) => x.id)).toEqual(['A']);
    expect(boardPersons(people, ezp, ['HEAD']).map((x) => x.id)).toEqual(['A', 'HEAD']);
  });
});

import { describe, expect, it } from 'vitest';
import { slovenianHolidays } from './holidays';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import type { Assignment, ScheduleVersion, StandingWish, Wish, WishSnapshotItem } from './types';
import { wishTone, wishViolation } from './scheduleWishes';
import { WISH_LABELS, wishesForPerson } from './scheduleWishes';
import {
  altGroups, calendarWeeks, collectState, dateRange, daySummary, daysUntil, deadlineText, describeStanding,
  diffWishes, effectiveWishes, expandStandingWishes, manualWishIds, obligationCounter, publishedBalance, snapshotWishes,
  submittedShare, summarizeWishDiff, WISH_ASSUMPTIONS, wishDiffCount, wishEditRules, wishInfo, WISH_TYPES, daySummary as daySum,
} from './wishes';
import { wishesSeed } from '@/modules/wishes/seedData';

const h27 = slovenianHolidays(2027);
const FEB = '2027-02'; // starts on a Monday, 28 days, holiday on Monday 8 Feb
const wish = (personId: string, day: number, type: Wish['type'], extra: Partial<Wish> = {}): Wish => ({
  id: `w_${personId}_${day}`, personId, date: `${FEB}-${String(day).padStart(2, '0')}`, type, priority: 'must', ...extra,
});
const noTuesdayNights: StandingWish = { id: 's1', personId: 'A', weekday: 1, type: 'XN' };
const noWeekendNights: StandingWish = { id: 's2', personId: 'A', weekday: null, weekendOnly: true, type: 'XN' };

describe('standing wishes', () => {
  it('expands a weekday rule into every such day of the month', () => {
    const days = expandStandingWishes('A', FEB, [noTuesdayNights], h27).map((o) => o.date);
    expect(days).toEqual(['2027-02-02', '2027-02-09', '2027-02-16', '2027-02-23']);
  });
  it('expands a weekend rule into Saturdays and Sundays only', () => {
    const days = expandStandingWishes('A', FEB, [noWeekendNights], h27).map((o) => Number(o.date.slice(8)));
    expect(days).toEqual([6, 7, 13, 14, 20, 21, 27, 28]);
    expect(WISH_ASSUMPTIONS.standingWeekendIncludesHolidays).toBe(false); // 8 Feb (holiday, Monday) not included
  });
  it('applies an every-day rule to all days and ignores other people', () => {
    const every: StandingWish = { id: 's3', personId: 'A', weekday: null, type: 'XD' };
    expect(expandStandingWishes('A', FEB, [every], h27)).toHaveLength(28);
    expect(expandStandingWishes('B', FEB, [every], h27)).toHaveLength(0);
  });
  it('marks days the person switched off', () => {
    const out = expandStandingWishes('A', FEB, [{ ...noTuesdayNights, exceptDates: ['2027-02-09'] }], h27);
    expect(out.filter((o) => o.cancelled).map((o) => o.date)).toEqual(['2027-02-09']);
  });
  it('describes rules in Slovenian', () => {
    expect(describeStanding(noTuesdayNights)).toBe('Ne noč · ob torkih');
    expect(describeStanding(noWeekendNights)).toBe('Ne noč · ob vikendih');
  });
});

describe('effectiveWishes', () => {
  it('merges manual and standing wishes; a manual entry wins on its day; cancelled days drop out', () => {
    const out = effectiveWishes('A', FEB,
      [wish('A', 2, 'WN', { priority: 'nice' }), wish('A', 5, 'X'), wish('B', 9, 'X')],
      [{ ...noTuesdayNights, exceptDates: ['2027-02-16'] }], h27);
    expect(out.map((w) => `${w.date.slice(8)}:${w.type}:${w.source}`)).toEqual([
      '02:WN:manual', '05:X:manual', '09:XN:standing', '23:XN:standing',
    ]);
    expect(out[2].priority).toBe(WISH_ASSUMPTIONS.standingPriority);
  });
  it('only returns the asked month and person', () => {
    const other: Wish = { ...wish('A', 1, 'X'), id: 'x', date: '2027-03-01' };
    expect(effectiveWishes('A', FEB, [other], [], h27)).toEqual([]);
  });
});

describe('alternatives, ranges and the calendar', () => {
  it('letters groups by first date and drops groups with a single day', () => {
    const g = altGroups([
      wish('A', 23, 'WD', { altGroup: 'g2' }), wish('A', 25, 'WD', { altGroup: 'g2' }),
      wish('A', 2, 'WN', { altGroup: 'g1' }), wish('A', 3, 'WN', { altGroup: 'g1' }), wish('A', 9, 'X', { altGroup: 'solo' }),
    ]);
    expect(g.map((x) => [x.letter, x.dates.length, x.type])).toEqual([['A', 2, 'WN'], ['B', 2, 'WD']]);
  });
  it('builds an inclusive range in either direction, across months', () => {
    expect(dateRange('2027-02-27', '2027-03-02')).toEqual(['2027-02-27', '2027-02-28', '2027-03-01', '2027-03-02']);
    expect(dateRange('2027-02-03', '2027-02-01')).toEqual(['2027-02-01', '2027-02-02', '2027-02-03']);
  });
  it('lays out weeks from Monday', () => {
    expect(calendarWeeks(FEB)).toHaveLength(4);
    const jan = calendarWeeks('2027-01'); // 1 Jan 2027 is a Friday
    expect(jan[0].slice(0, 5)).toEqual([null, null, null, null, '2027-01-01']);
    expect(jan.every((r) => r.length === 7)).toBe(true);
  });
});

describe('obligation counter', () => {
  it('February 2027: 19 working days, 1 holiday, 152 h at 100 %', () => {
    const c = obligationCounter({ month: FEB, employmentPct: 100, holidays: h27, wishes: [], carryOver: null });
    expect(c).toMatchObject({ workingDays: 19, holidays: 1, holidaysOnWeekdays: 1, obligation: 152, remainingHours: 152, shiftsMissing: 13 });
  });
  it('subtracts leave (8 h per working day by default) and scales with employment share', () => {
    const wishes = [15, 16, 17].map((d) => wish('A', d, 'LD'));
    const c = obligationCounter({ month: FEB, employmentPct: 50, holidays: h27, wishes, carryOver: null });
    expect(c.obligation).toBe(76);
    expect(c.leaveDays).toBe(3);
    expect(c.absenceHours).toBe(36);
    expect(c.shiftsMissing).toBe(4); // 40 h left
    const excel = obligationCounter({ month: FEB, employmentPct: 50, holidays: h27, wishes, carryOver: null, leaveHoursPerDay: 12 });
    expect(excel.remainingHours).toBe(40);
  });
  it('does not count leave on weekends and holidays, counts SI like leave', () => {
    const wishes = [6, 7, 8, 9].map((d) => wish('A', d, 'LD')).concat(wish('A', 10, 'SI'));
    const c = obligationCounter({ month: FEB, employmentPct: 100, holidays: h27, wishes, carryOver: null });
    expect(c.leaveDays).toBe(1);
    expect(c.educationDays).toBe(1);
    expect(c.absenceHours).toBe(24);
  });
  it('applies the carry-over: surplus lowers, deficit raises the missing shifts', () => {
    const base = { month: FEB, employmentPct: 100, holidays: h27, wishes: [] };
    expect(obligationCounter({ ...base, carryOver: 20 }).shiftsMissing).toBe(11);
    expect(obligationCounter({ ...base, carryOver: -16 }).shiftsMissing).toBe(14);
    expect(obligationCounter({ ...base, carryOver: 500 })).toMatchObject({ shiftsMissing: 0, remainingHours: -348 });
  });
  it('reads the previous balance from the latest published version only', () => {
    const versions: ScheduleVersion[] = [
      { id: 'v1', month: '2027-01', unit: 'EZB', status: 'published', number: 1, createdBy: 'X', createdAt: '' },
      { id: 'v2', month: '2027-01', unit: 'EZB', status: 'published', number: 2, createdBy: 'X', createdAt: '' },
      { id: 'v3', month: '2027-01', unit: 'EZB', status: 'draft', number: 3, createdBy: 'X', createdAt: '' },
    ];
    const a = (versionId: string, day: number): Assignment => ({ id: `${versionId}${day}`, versionId, personId: 'A', date: `2027-01-${String(day).padStart(2, '0')}`, code: 'BD1', source: 'manual' });
    const assignments = [a('v1', 4), ...[4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21].map((d) => a('v2', d)), a('v3', 25)];
    const person = { id: 'A', employmentPct: 100 };
    // January 2027: 20 working days = 160 h; 14 shifts × 12 h = 168 h
    expect(publishedBalance(person, '2027-01', versions, assignments, DEFAULT_SHIFT_TYPES, h27)).toBe(8);
    expect(publishedBalance(person, '2027-02', versions, assignments, DEFAULT_SHIFT_TYPES, h27)).toBeNull();
  });
});

describe('deadline', () => {
  it('counts days and words them', () => {
    expect(daysUntil('2027-01-08', '2027-01-15')).toBe(7);
    expect(deadlineText('2027-01-08', '2027-01-15')).toBe('še 7 dni');
    expect(deadlineText('2027-01-14', '2027-01-15')).toBe('še 1 dan');
    expect(deadlineText('2027-01-13', '2027-01-15')).toBe('še 2 dneva');
    expect(deadlineText('2027-01-15', '2027-01-15')).toBe('rok je danes');
    expect(deadlineText('2027-01-16', '2027-01-15')).toBe('rok je potekel');
  });
  it('derives whether wishes can be edited', () => {
    const p = { wishDeadline: '2027-01-15' };
    expect(collectState({ ...p, status: 'collecting' }, '2027-01-15')).toBe('open');
    expect(collectState({ ...p, status: 'collecting' }, '2027-01-16')).toBe('past_deadline');
    expect(collectState({ ...p, status: 'locked' }, '2027-01-08')).toBe('locked');
    expect(collectState({ ...p, status: 'published' }, '2027-01-08')).toBe('closed');
    expect(collectState(undefined, '2027-01-08')).toBe('none');
  });
});

describe('admin summary', () => {
  it('counts who cannot work a day or a night, including standing wishes and whole-month absence', () => {
    const s = daySummary(FEB, ['A', 'B', 'C'],
      [wish('A', 2, 'XD'), wish('B', 2, 'LD'), wish('B', 3, 'WD'), wish('A', 4, 'EXT')],
      [noTuesdayNights], h27, [{ personId: 'C', month: FEB, awayWholeMonth: true }]);
    const day = (d: number) => s[d - 1];
    expect(day(2)).toMatchObject({ noDay: ['A', 'B', 'C'], noNight: ['B', 'C'], leave: ['B'] }); // manual XD replaces A's standing XN
    expect(day(9).noNight).toEqual(['A', 'C']);
    expect(day(3).wantDay).toEqual(['B']);
    expect(day(4).noDay).toEqual(['A', 'C']);
    expect(day(4).noNight).toEqual(['C']);
  });
  it('computes the share of submitted', () => {
    const subs = [{ personId: 'A', month: FEB, status: 'submitted' as const }, { personId: 'B', month: FEB, status: 'draft' as const }, { personId: 'C', month: '2027-03', status: 'submitted' as const }];
    expect(submittedShare(['A', 'B', 'C'], FEB, subs)).toEqual({ submitted: 1, total: 3, pct: 33 });
    expect(submittedShare([], FEB, subs).pct).toBe(0);
  });
});

describe('demo seed', () => {
  it('is deterministic, about 60 % submitted, one draft, unique ids, all in February 2027', () => {
    const a = wishesSeed(), b = wishesSeed();
    expect(a).toEqual(b);
    const subs = a.wishSubmissions!, wishes = a.wishes!;
    const submitted = subs.filter((s) => s.status === 'submitted').length;
    expect(submitted / 43).toBeGreaterThan(0.55);
    expect(submitted / 43).toBeLessThan(0.65);
    expect(subs.filter((s) => s.status === 'draft')).toHaveLength(1);
    expect(new Set(wishes.map((w) => w.id)).size).toBe(wishes.length);
    expect(wishes.every((w) => /^2027-02-(0[1-9]|1\d|2[0-8])$/.test(w.date))).toBe(true);
    expect(subs.filter((s) => s.awayWholeMonth)).toHaveLength(1);
    expect(a.standingWishes!.length).toBeGreaterThan(2);
  });
});

describe('sick leave (BS)', () => {
  it('is in the catalogue as an absence-like type', () => {
    expect(WISH_TYPES.map((t) => t.type)).toContain('BS');
    expect(wishInfo('BS')).toMatchObject({ code: 'BS', label: 'Bolniška', tone: 'leave', defaultPriority: 'must' });
  });
  it('counts like leave: 12 h per working day, weekends do not count', () => {
    const base = { month: FEB, employmentPct: 100, holidays: h27, carryOver: null };
    const none = obligationCounter({ ...base, wishes: [] });
    const sick = obligationCounter({ ...base, wishes: [{ date: '2027-02-02', type: 'BS' }, { date: '2027-02-03', type: 'BS' }, { date: '2027-02-06', type: 'BS' }] });
    expect(sick.sickDays).toBe(2);
    expect(sick.absenceHours).toBe(2 * WISH_ASSUMPTIONS.leaveHoursPerDay);
    expect(sick.remainingHours).toBe(none.remainingHours - 24);
    const mixed = obligationCounter({ ...base, wishes: [{ date: '2027-02-02', type: 'LD' }, { date: '2027-02-03', type: 'SI' }, { date: '2027-02-04', type: 'BS' }] });
    expect(mixed.absenceHours).toBe(36);
  });
  it('is unavailable on the day summary and counted as leave', () => {
    const out = daySum(FEB, ['A'], [wish('A', 3, 'BS')], [], h27, []);
    const d = out.find((s) => s.date === '2027-02-03')!;
    expect(d.noDay).toEqual(['A']);
    expect(d.noNight).toEqual(['A']);
    expect(d.leave).toEqual(['A']);
  });
  it('colours the schedule cell as an absence and is flagged against a shift', () => {
    const m = wishesForPerson('A', ['2027-02-03'], [wish('A', 3, 'BS')], []);
    expect(wishTone(m.get('2027-02-03'))).toBe('away');
    expect(WISH_LABELS.BS).toBe('bolniška');
    expect(wishViolation(m.get('2027-02-03'), { kind: 'shift', isNight: false, code: 'BD1' })?.hard).toBe(true);
  });
});

describe('notes in the schedule read model', () => {
  it('drops wish notes unless the viewer may see them', () => {
    const w = [wish('A', 3, 'X', { note: 'tajno' })];
    const st: StandingWish[] = [{ ...noTuesdayNights, note: 'stalno' }];
    expect(wishesForPerson('A', ['2027-02-03'], w, st).get('2027-02-03')![0].note).toBeUndefined();
    expect(wishesForPerson('A', ['2027-02-03'], w, st, { notes: true }).get('2027-02-03')![0].note).toBe('tajno');
    expect(wishesForPerson('A', ['2027-02-02'], [], st).get('2027-02-02')![0].note).toBeUndefined();
  });
});

describe('remove all', () => {
  it('selects only the manual wishes of that person and month', () => {
    const list = [wish('A', 2, 'X'), wish('A', 3, 'F'), wish('B', 3, 'X'), { ...wish('A', 1, 'X'), id: 'mar', date: '2027-03-01' }];
    expect(manualWishIds(list, 'A', FEB).sort()).toEqual(['w_A_2', 'w_A_3']);
  });
  it('standing wishes stay in the effective wishes after removing all manual ones', () => {
    const eff = effectiveWishes('A', FEB, [], [noTuesdayNights], h27);
    expect(eff.every((w) => w.source === 'standing')).toBe(true);
    expect(eff).toHaveLength(4);
  });
  it('is allowed only while the wishes are a draft', () => {
    const period = { status: 'collecting' as const, wishDeadline: '2027-01-10' };
    expect(wishEditRules(period, undefined, '2027-01-05').canRemoveAll).toBe(true);
    expect(wishEditRules(period, { status: 'draft' }, '2027-01-05').canRemoveAll).toBe(true);
    expect(wishEditRules(period, { status: 'submitted' }, '2027-01-05').canRemoveAll).toBe(false);
  });
});

describe('lock rules by deadline and status', () => {
  const period = { status: 'collecting' as const, wishDeadline: '2027-01-10' };
  it('draft before the deadline: editable, nothing to unlock', () => {
    expect(wishEditRules(period, { status: 'draft' }, '2027-01-05')).toEqual({ canEdit: true, canUnlock: false, canRequestChange: false, canRemoveAll: true });
  });
  it('submitted before the deadline: locked, but the person may unlock', () => {
    expect(wishEditRules(period, { status: 'submitted' }, '2027-01-05')).toEqual({ canEdit: false, canUnlock: true, canRequestChange: false, canRemoveAll: false });
  });
  it('the deadline day still counts', () => {
    expect(wishEditRules(period, { status: 'submitted' }, '2027-01-10').canUnlock).toBe(true);
    expect(wishEditRules(period, { status: 'draft' }, '2027-01-10').canEdit).toBe(true);
  });
  it('after the deadline: read-only, no unlock, only a request for the admin', () => {
    for (const status of ['draft', 'submitted'] as const) {
      expect(wishEditRules(period, { status }, '2027-01-11')).toEqual({ canEdit: false, canUnlock: false, canRequestChange: true, canRemoveAll: false });
    }
    expect(wishEditRules(period, undefined, '2027-01-11').canEdit).toBe(false);
  });
  it('locked month: same as after the deadline, even before the date', () => {
    expect(wishEditRules({ ...period, status: 'locked' }, { status: 'submitted' }, '2027-01-05')).toEqual({ canEdit: false, canUnlock: false, canRequestChange: true, canRemoveAll: false });
  });
  it('schedule already made, or no period: neither editing nor a request', () => {
    expect(wishEditRules({ ...period, status: 'draft' }, { status: 'submitted' }, '2027-01-05')).toEqual({ canEdit: false, canUnlock: false, canRequestChange: false, canRemoveAll: false });
    expect(wishEditRules(undefined, undefined, '2027-01-05').canEdit).toBe(false);
  });
});

describe('wish change summary', () => {
  const item = (day: number, type: Wish['type'], extra: Partial<WishSnapshotItem> = {}): WishSnapshotItem => ({ date: `${FEB}-${String(day).padStart(2, '0')}`, type, ...extra });
  it('snapshots the manual wishes of one person and month, sorted', () => {
    const snap = snapshotWishes([wish('A', 9, 'X'), wish('A', 2, 'EXT', { label: 'FZV', from: '08:00', to: '13:00' }), wish('B', 3, 'X')], 'A', FEB);
    expect(snap).toEqual([item(2, 'EXT', { label: 'FZV', from: '08:00', to: '13:00' }), item(9, 'X')]);
  });
  it('finds added, removed and changed days', () => {
    const before = [item(2, 'X'), item(3, 'F'), item(4, 'LD')];
    const after = [item(2, 'X'), item(3, 'WD'), item(5, 'BS')];
    const d = diffWishes(before, after);
    expect(d.added.map((w) => w.date)).toEqual([`${FEB}-05`]);
    expect(d.removed.map((w) => w.date)).toEqual([`${FEB}-04`]);
    expect(d.changed.map((c) => [c.before.type, c.after.type])).toEqual([['F', 'WD']]);
    expect(wishDiffCount(d)).toBe(3);
  });
  it('treats a changed external obligation (hours or label) as a change', () => {
    const d = diffWishes([item(2, 'EXT', { label: 'FZV', from: '08:00', to: '13:00' })], [item(2, 'EXT', { label: 'FZV', from: '08:00', to: '14:00' })]);
    expect(d.changed).toHaveLength(1);
  });
  it('no differences: empty summary', () => {
    expect(summarizeWishDiff(diffWishes([item(2, 'X')], [item(2, 'X')]))).toBe('');
  });
  it('writes a short Slovenian summary ordered by date', () => {
    const d = diffWishes([item(3, 'F'), item(4, 'LD')], [item(3, 'WD'), item(5, 'BS')]);
    expect(summarizeWishDiff(d)).toBe('spremenjeno 3. 2. Prosto prosim → Želim dan; odstranjeno 4. 2. Dopust; dodano 5. 2. Bolniška');
  });
  it('lists at most 6 items and counts the rest', () => {
    const after = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => item(d, 'X'));
    const s = summarizeWishDiff(diffWishes([], after));
    expect(s.split('; ')).toHaveLength(7);
    expect(s.endsWith('in še 3 spremembe')).toBe(true);
    expect(summarizeWishDiff(diffWishes([], [1, 2, 3, 4, 5, 6, 7].map((d) => item(d, 'X'))))).toMatch(/in še 1 sprememba$/);
  });
});

describe('isValidWish (invalid rows must not break pages)', () => {
  it('rejects unknown type, impossible dates and non-strings', async () => {
    const { isValidWish } = await import('./wishes');
    expect(isValidWish({ type: 'LD', date: '2027-02-10' })).toBe(true);
    expect(isValidWish({ type: 'ZZZ', date: '2027-02-10' })).toBe(false);
    expect(isValidWish({ type: 'X', date: '2027-02-31' })).toBe(false);
    expect(isValidWish({ type: 'X', date: '<img>' })).toBe(false);
    expect(isValidWish({ type: 'X', date: undefined })).toBe(false);
  });
  it('wishesForPerson ignores bad rows', async () => {
    const { wishesForPerson } = await import('./scheduleWishes');
    const rows = [
      { id: '1', personId: 'p', date: '2027-02-10', type: 'ZZZ', priority: 'must' },
      { id: '2', personId: 'p', date: '2027-02-11', type: 'X', priority: 'must' },
    ] as never;
    const m = wishesForPerson('p', ['2027-02-10', '2027-02-11'], rows, []);
    expect([...m.keys()]).toEqual(['2027-02-11']);
  });
});

describe('formatDate with a bad value', () => {
  it('does not print undefined / NaN', async () => {
    const { formatDate } = await import('./dates');
    expect(formatDate('a' as never)).toBe('neveljaven datum');
    expect(formatDate(undefined as never)).toBe('neveljaven datum');
    expect(formatDate('2027-02-05')).toBe('5. 2. 2027');
  });
});

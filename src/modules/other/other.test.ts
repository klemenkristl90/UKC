import { describe, expect, it } from 'vitest';
import type { ScheduleVersion } from '@/domain/types';
// db first: it is the entry of the import cycle db -> seed -> modules -> db, same order as in the app.
import '@/data/db';
import { buildSeed } from '@/data/seed';
import { evaluateSwap } from '@/domain/swaps';
import { absenceImpact } from '@/domain/absences';
import { latestPublished, publishedAssignments, publishedMonths, versionForDate } from './published';

const v = (id: string, month: string, unit: ScheduleVersion['unit'], number: number, status: ScheduleVersion['status']): ScheduleVersion =>
  ({ id, month, unit, number, status, createdBy: 'x', createdAt: '' });

describe('published schedule', () => {
  const versions = [
    v('a1', '2027-01', 'EZB', 1, 'published'), v('a2', '2027-01', 'EZB', 2, 'published'), v('a3', '2027-01', 'EZB', 3, 'draft'),
    v('b1', '2027-01', 'EZP', 1, 'published'), v('c1', '2027-02', 'EZB', 1, 'review'),
  ];
  it('takes the highest published number per month and unit', () => {
    expect(latestPublished(versions).map((x) => x.id)).toEqual(['a2', 'b1']);
    expect(publishedMonths(versions, 2027)).toEqual(['2027-01']);
    expect(versionForDate(versions, '2027-01-15')).toBe('a2');
    expect(versionForDate(versions, '2027-02-15')).toBeNull();
  });
  it('keeps only assignments of those versions', () => {
    const rows = ['a1', 'a2', 'a3', 'b1'].map((versionId) => ({ id: versionId, versionId, personId: 'p', date: '2027-01-05', code: 'BD1', source: 'manual' as const }));
    expect(publishedAssignments(versions, rows).map((r) => r.id)).toEqual(['a2', 'b1']);
  });
});

describe('demo seed of the module matches the January 2027 schedule', () => {
  const s = buildSeed();
  const ctx = {
    assignments: publishedAssignments(s.versions, s.assignments), persons: s.persons, types: s.shiftTypes,
    rules: s.coverageRules, holidays: s.holidays,
  };
  const swap = (id: string) => s.swaps.find((x) => x.id === id)!;
  it('every open request points at an existing shift', () => {
    for (const x of s.swaps.filter((r) => r.status !== 'approved')) {
      expect(ctx.assignments.some((a) => a.personId === x.requesterId && a.date === x.fromDate && a.code === x.fromCode), x.id).toBe(true);
    }
  });
  it('the request waiting for the counterpart would be approved automatically', () => {
    expect(evaluateSwap(swap('swp_demo_1'), ctx).decision).toBe('auto');
  });
  it('the request waiting for the admin changes the team composition as its note says', () => {
    const e = evaluateSwap(swap('swp_demo_2'), ctx);
    expect(e.decision).toBe('admin');
    expect(e.reasons.join('; ')).toBe(swap('swp_demo_2').checkNote);
  });
  it('the approved swap is already reflected in the schedule', () => {
    const x = swap('swp_demo_3');
    expect(ctx.assignments.some((a) => a.personId === x.requesterId && a.date === x.toDate && a.code === x.toCode)).toBe(true);
    expect(ctx.assignments.some((a) => a.personId === x.counterpartId && a.date === x.fromDate && a.code === x.fromCode)).toBe(true);
  });
  it('the leave request drops two shifts and coverage below the minimum', () => {
    const i = absenceImpact(s.absences[0], ctx.assignments, ctx.types, ctx.rules, ctx.holidays, () => s.versions[0].id);
    expect(i.dropped.map((a) => a.code)).toEqual(['PA1D', 'BN1']);
    expect(i.belowMin.map((b) => b.group)).toEqual(['PA1D', 'BN']);
  });
});

describe('changes of the published schedule reach newer drafts', () => {
  it('a swap approved after a draft was copied is also in the draft', async () => {
    const { db } = await import('@/data/db');
    const { respondSwap, writePublishedChange } = await import('./actions');
    db.reset();
    const pub = db.list('versions').find((x) => x.month === '2027-01' && x.unit === 'EZB' && x.status === 'published')!;
    const draft: ScheduleVersion = { ...pub, id: 'ver_draft_test', number: pub.number + 1, status: 'draft', publishedAt: undefined };
    db.upsert('versions', draft);
    db.upsert('assignments', ...db.list('assignments').filter((a) => a.versionId === pub.id).map((a) => ({ ...a, id: `${a.id}_d`, versionId: draft.id })));
    expect(respondSwap('SPEC01', 'swp_demo_1', true).ok).toBe(true);
    const inDraft = (date: string) => db.list('assignments').filter((a) => a.versionId === draft.id && a.date === date && a.code === 'BD1').map((a) => a.personId).sort();
    expect(inDraft('2027-01-22')).toContain('SPEC01');
    expect(inDraft('2027-01-22')).not.toContain('SPEC03');
    expect(inDraft('2027-01-10')).toContain('SPEC03');
    expect(inDraft('2027-01-10')).not.toContain('SPEC01');
    // A cell the editor already changed in the draft is left alone.
    const edited = db.list('assignments').find((a) => a.versionId === draft.id && a.date === '2027-01-15')!;
    db.upsert('assignments', { ...edited, code: 'ADM' });
    writePublishedChange([], [{ id: 'x1', versionId: pub.id, personId: edited.personId, date: '2027-01-15', code: 'BD4', source: 'swap' }]);
    expect(db.list('assignments').filter((a) => a.versionId === draft.id && a.personId === edited.personId && a.date === '2027-01-15').map((a) => a.code)).toEqual(['ADM']);
    db.reset();
  });
});

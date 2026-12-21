import { describe, expect, it } from 'vitest';
import type { ScheduleVersion } from '@/domain/types';
// db first: it is the entry of the import cycle db -> seed -> modules -> db, same order as in the app.
import '@/data/db';
import { buildSeed } from '@/data/seed';
import { evaluateSwap } from '@/domain/swaps';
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

describe('demo seed of the module matches the December 2026 and January 2027 schedules', () => {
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
  it('the request waiting for the counterpart has no warnings, but nothing is approved automatically', () => {
    expect(evaluateSwap(swap('swp_demo_1'), ctx).decision).toBe('clean');
    expect(swap('swp_demo_1').status).toBe('waiting_counterpart');
  });
  it('the requests waiting for the admin carry the check note the rules give', () => {
    const e = evaluateSwap(swap('swp_demo_2'), ctx);
    expect(e.decision).toBe('review');
    expect(e.reasons.join('; ')).toBe(swap('swp_demo_2').checkNote);
    const clean = evaluateSwap(swap('swp_demo_6'), ctx);
    expect(clean.decision).toBe('clean');
    expect(swap('swp_demo_6').checkNote).toMatch(/^Brez opozoril/);
  });
  it('no demo swap was approved by the system: the approved one names the admin', () => {
    expect(s.swaps.filter((x) => x.status === 'approved').every((x) => x.decidedBy === 'SPEC01')).toBe(true);
    expect(JSON.stringify([s.audit, s.notifications])).not.toMatch(/samodejno|vnaprej odobren/);
  });
  it('the approved swap is already reflected in the schedule', () => {
    const x = swap('swp_demo_3');
    expect(ctx.assignments.some((a) => a.personId === x.requesterId && a.date === x.toDate && a.code === x.toCode)).toBe(true);
    expect(ctx.assignments.some((a) => a.personId === x.counterpartId && a.date === x.fromDate && a.code === x.fromCode)).toBe(true);
  });
  it('has no leave requests; sick reports in the states reported, confirmed (with a replacement) and rejected', () => {
    expect(s.absences.filter((x) => x.status === 'requested')).toEqual([]);
    expect(s.sickReports.map((x) => x.status).sort()).toEqual(['confirmed', 'rejected', 'reported', 'reported']);
  });
  it('open reports point at shifts of the person and leave the schedule untouched', () => {
    for (const r of s.sickReports.filter((x) => x.status === 'reported')) {
      for (const x of r.shifts) expect(ctx.assignments.some((a) => a.personId === r.personId && a.date === x.date && a.code === x.code), r.id).toBe(true);
    }
  });
  it('the confirmed report is reflected in the schedule: BS for the sick person, the shift with the replacement', () => {
    const r = s.sickReports.find((x) => x.status === 'confirmed')!;
    expect(r.decidedBy).toBe('SPEC01');
    expect(ctx.assignments.some((a) => a.personId === r.personId && a.date === r.from && a.code === 'BS')).toBe(true);
    const x = r.resolution![0];
    expect(ctx.assignments.some((a) => a.personId === x.replacementId && a.date === x.date && a.code === x.code)).toBe(true);
  });
});

describe('changes of the published schedule reach newer drafts', () => {
  it('a swap approved after a draft was copied is also in the draft', async () => {
    const { db } = await import('@/data/db');
    const { respondSwap, adminDecideSwap, writePublishedChange } = await import('./actions');
    db.reset();
    const pub = db.list('versions').find((x) => x.month === '2027-01' && x.unit === 'EZB' && x.status === 'published')!;
    const draft: ScheduleVersion = { ...pub, id: 'ver_draft_test', number: pub.number + 1, status: 'draft', publishedAt: undefined };
    db.upsert('versions', draft);
    db.upsert('assignments', ...db.list('assignments').filter((a) => a.versionId === pub.id).map((a) => ({ ...a, id: `${a.id}_d`, versionId: draft.id })));
    expect(respondSwap('SPEC01', 'swp_demo_1', true).ok).toBe(true);
    expect(adminDecideSwap('SPEC01', 'swp_demo_1', true, '').ok).toBe(true);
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

describe('swaps always wait for the admin', () => {
  it('the counterpart agrees, the schedule stays until the admin confirms', async () => {
    const { db } = await import('@/data/db');
    const { respondSwap, adminDecideSwap } = await import('./actions');
    db.reset();
    const has = (personId: string, date: string) => db.list('assignments').some((a) => a.personId === personId && a.date === date && a.code === 'BD1');
    expect(respondSwap('SPEC01', 'swp_demo_1', true).ok).toBe(true);
    expect(db.get('swaps', 'swp_demo_1')!.status).toBe('waiting_admin');
    expect(has('SPEC03', '2027-01-22')).toBe(true);
    expect(has('SPEC01', '2027-01-22')).toBe(false);
    expect(adminDecideSwap('SPEC02', 'swp_demo_1', true, '').ok).toBe(false);
    expect(adminDecideSwap('SPEC01', 'swp_demo_1', true, '').ok).toBe(true);
    expect(db.get('swaps', 'swp_demo_1')).toMatchObject({ status: 'approved', decidedBy: 'SPEC01' });
    expect(has('SPEC01', '2027-01-22')).toBe(true);
    expect(has('SPEC03', '2027-01-22')).toBe(false);
    expect(db.list('audit').some((a) => a.action === 'schedule.change' && a.detail.includes('potrdil(a) Specialist 01'))).toBe(true);
    db.reset();
  });
  it('a market shift taken by someone also waits for the admin', async () => {
    const { db } = await import('@/data/db');
    const { takeFromMarket } = await import('./actions');
    db.reset();
    expect(takeFromMarket('SPEC02', 'swp_demo_4').ok).toBe(true);
    expect(db.get('swaps', 'swp_demo_4')).toMatchObject({ status: 'waiting_admin', counterpartId: 'SPEC02' });
    expect(db.list('assignments').some((a) => a.personId === 'SPEC02' && a.date === '2027-01-16' && a.code === 'BD1')).toBe(false);
    db.reset();
  });
  it('the admin swaps directly: approved at once, both people are told; employees cannot', async () => {
    const { db } = await import('@/data/db');
    const { adminSwapNow } = await import('./actions');
    db.reset();
    const op = { type: 'swap' as const, requesterId: 'SPEC07', fromDate: '2027-01-24', fromCode: 'BD1', counterpartId: 'SPEC02', toDate: '2027-01-28', toCode: 'BD1' };
    const has = (personId: string, date: string) => db.list('assignments').some((a) => a.personId === personId && a.date === date && a.code === 'BD1');
    expect(adminSwapNow('SPEC02', op, '').ok).toBe(false);
    const r = adminSwapNow('SPEC01', op, 'Dogovor po telefonu', true);
    expect(r.ok).toBe(true);
    expect(has('SPEC02', '2027-01-24')).toBe(true);
    expect(has('SPEC07', '2027-01-28')).toBe(true);
    expect(db.list('swaps').find((x) => x.requesterId === 'SPEC07' && x.fromDate === '2027-01-24')).toMatchObject({ status: 'approved', decidedBy: 'SPEC01' });
    const told = db.list('notifications').filter((n) => n.kind === 'swap_approved' && n.text.includes('24. 1. 2027')).map((n) => n.personId);
    expect(told).toEqual(expect.arrayContaining(['SPEC07', 'SPEC02']));
    db.reset();
  });
});

describe('sick leave: report, confirm with a replacement, reject', () => {
  it('a report changes nothing until the admin confirms; then BS and the replacement are written', async () => {
    const { db } = await import('@/data/db');
    const { confirmSick, reportSick, candidatesFor } = await import('./actions');
    db.reset();
    const day = '2027-01-28';
    const codes = (p: string, d = day) => db.list('assignments').filter((a) => a.personId === p && a.date === d).map((a) => a.code);
    expect(codes('SPEC07')).toEqual(['BD1']);
    const r = reportSick('SPEC07', 'SPEC07', day, day);
    expect(r.ok).toBe(true);
    expect(codes('SPEC07')).toEqual(['BD1']);
    expect(db.list('notifications').some((n) => n.personId === 'SPEC01' && n.kind === 'sick_reported' && n.link === 'bolniska')).toBe(true);
    expect(reportSick('SPEC07', 'SPEC07', day, day).ok).toBe(false);
    const cand = candidatesFor({ date: day, code: 'BD1', fromPersonId: 'SPEC07' }).find((c) => c.eligible)!;
    expect(confirmSick('SPEC07', r.id!, {}).ok).toBe(false);
    expect(confirmSick('SPEC01', r.id!, { [`${day}|BD1`]: { kind: 'assign', personId: cand.personId } }).ok).toBe(true);
    expect(codes('SPEC07')).toEqual(['BS']);
    expect(codes(cand.personId)).toContain('BD1');
    expect(db.get('sickReports', r.id!)).toMatchObject({ status: 'confirmed', decidedBy: 'SPEC01' });
    expect(db.list('notifications').some((n) => n.personId === 'SPEC07' && n.kind === 'sick_confirmed')).toBe(true);
    expect(db.list('notifications').some((n) => n.personId === cand.personId && n.kind === 'schedule_change')).toBe(true);
    expect(db.list('absences').some((a) => a.personId === 'SPEC07' && a.type === 'BS' && a.status === 'approved')).toBe(true);
    expect(db.list('openShifts').filter((o) => o.status === 'open' && o.fromPersonId === 'SPEC07')).toEqual([]);
    db.reset();
  });
  it('a rejection needs a reason and leaves the schedule alone; without a candidate the shift stays open', async () => {
    const { db } = await import('@/data/db');
    const { confirmSick, rejectSick, reportSick } = await import('./actions');
    db.reset();
    const r2 = reportSick('SPEC10', 'SPEC10', '2027-01-16', '2027-01-16');
    expect(r2.ok).toBe(true);
    expect(rejectSick('SPEC01', r2.id!, '').ok).toBe(false);
    expect(rejectSick('SPEC01', r2.id!, 'Podvojeno').ok).toBe(true);
    expect(db.list('assignments').some((a) => a.personId === 'SPEC10' && a.date === '2027-01-16' && a.code === 'BD1')).toBe(true);
    const r3 = reportSick('SPEC04', 'SPEC04', '2027-01-16', '2027-01-16');
    expect(confirmSick('SPEC01', r3.id!, {}).ok).toBe(true);
    const shifts = db.get('sickReports', r3.id!)!.shifts.length;
    expect(db.list('openShifts').filter((o) => o.status === 'open' && o.fromPersonId === 'SPEC04')).toHaveLength(shifts);
    db.reset();
  });
  it('refuses a report for a past day or a missing period', async () => {
    const { db } = await import('@/data/db');
    const { reportSick } = await import('./actions');
    db.reset();
    expect(reportSick('SPEC02', 'SPEC02', '2020-01-01', '2020-01-01').ok).toBe(false);
    expect(reportSick('SPEC02', 'SPEC02', '', '').ok).toBe(false);
    db.reset();
  });
});

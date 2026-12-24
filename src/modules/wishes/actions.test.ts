import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { ADMIN_PERSON_ID } from '@/data/seed';
import {
  adminSaved, removeAllWishes, restoreWishes, setWishes, submit, unlock,
} from './actions';
import type { Person } from '@/domain/types';

const MONTH = '2031-05';
const person = (id: string): Person => db.get('persons', id)!;
const PID = 'SPEC05';
const d = (n: number) => `${MONTH}-${String(n).padStart(2, '0')}`;
const sub = () => db.get('wishSubmissions', `sub_${PID}_${MONTH}`);
const notes = (kind: string) => db.list('notifications').filter((n) => n.kind === kind);

beforeEach(() => {
  db.reset();
  db.remove('wishes', ...db.list('wishes').filter((w) => w.personId === PID).map((w) => w.id));
});

describe('wish lock, unlock and resubmit', () => {
  it('first submit is audited and notifies nobody; unlock keeps a snapshot', () => {
    setWishes(PID, [d(3), d(4)], { type: 'X', priority: 'must' });
    submit(person(PID), MONTH);
    expect(sub()?.status).toBe('submitted');
    expect(notes('wish_changed')).toHaveLength(0);
    unlock(person(PID), MONTH);
    expect(sub()?.status).toBe('draft');
    expect(sub()?.unlockSnapshot).toHaveLength(2);
    expect(db.list('audit').some((a) => a.action === 'wishes.unlock')).toBe(true);
  });

  it('resubmit after changes notifies every superadmin with a summary; the snapshot is cleared', () => {
    setWishes(PID, [d(5), d(6)], { type: 'X', priority: 'must' });
    submit(person(PID), MONTH);
    unlock(person(PID), MONTH);
    setWishes(PID, [d(6)], { type: 'LD', priority: 'must' });
    setWishes(PID, [d(9)], { type: 'BS', priority: 'must' });
    submit(person(PID), MONTH);
    const admins = db.list('accounts').filter((a) => a.roles.includes('superadmin')).map((a) => a.personId);
    const sent = notes('wish_changed');
    expect(sent.map((n) => n.personId).sort()).toEqual([...admins].sort());
    expect(sent[0].link).toBe('plosca');
    expect(sent[0].text).toContain('spremenjeno 6. 5. Ne morem → Dopust');
    expect(sent[0].text).toContain('dodano 9. 5. Bolniška');
    expect(sub()?.unlockSnapshot).toBeUndefined();
    expect(db.list('audit').some((a) => a.action === 'wishes.resubmit')).toBe(true);
  });

  it('resubmit without changes sends no notification', () => {
    setWishes(PID, [d(3)], { type: 'X', priority: 'must' });
    submit(person(PID), MONTH);
    unlock(person(PID), MONTH);
    submit(person(PID), MONTH);
    expect(notes('wish_changed')).toHaveLength(0);
  });
});

describe('remove all and undo', () => {
  it('removes manual wishes of the month only and restores them', () => {
    setWishes(PID, [d(3), d(4)], { type: 'X', priority: 'must' });
    setWishes(PID, ['2031-06-02'], { type: 'X', priority: 'must' });
    const rows = removeAllWishes(PID, MONTH);
    expect(rows).toHaveLength(2);
    expect(db.list('wishes').filter((w) => w.personId === PID).map((w) => w.date)).toEqual(['2031-06-02']);
    restoreWishes(rows);
    expect(db.list('wishes').filter((w) => w.personId === PID && w.date.startsWith(MONTH))).toHaveLength(2);
  });
});

describe('admin edit', () => {
  it('notifies the person, audits, and leaves the submission status alone', () => {
    setWishes(PID, [d(3)], { type: 'X', priority: 'must' });
    submit(person(PID), MONTH);
    const before = db.list('wishes').filter((w) => w.personId === PID);
    setWishes(PID, [d(3)], { type: 'F', priority: 'nice' });
    expect(adminSaved(person(ADMIN_PERSON_ID), person(PID), MONTH, before)).toBe(true);
    const n = notes('wish_admin_changed');
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ personId: PID, link: 'moj-mesec' });
    expect(db.list('audit').some((a) => a.action === 'wishes.admin_edit')).toBe(true);
    expect(sub()?.status).toBe('submitted');
  });
  it('no changes: nothing is sent', () => {
    const before = db.list('wishes').filter((w) => w.personId === PID);
    expect(adminSaved(person(ADMIN_PERSON_ID), person(PID), MONTH, before)).toBe(false);
    expect(notes('wish_admin_changed')).toHaveLength(0);
  });
});

import { carryRecurring, setRecurring, setWishes as setW } from './actions';
describe('recurring wishes', () => {
  it('copies a recurring wish into the next month, same day, once', () => {
    db.reset();
    setW('P_REC', ['2027-02-10', '2027-01-31'], { type: 'X', priority: 'must' });
    setRecurring('P_REC', '2027-01-31', true);
    setRecurring('P_REC', '2027-02-10', true);
    carryRecurring('P_REC', '2027-02');
    const ws = db.list('wishes').filter((w) => w.personId === 'P_REC').map((w) => w.date).sort();
    // 31 Jan has no counterpart in February; 10 Feb is carried into March.
    expect(ws).toEqual(['2027-01-31', '2027-02-10', '2027-03-10']);
    expect(db.get('wishes', 'w_P_REC_2027-03-10')?.carried).toBe(true);
    setRecurring('P_REC', '2027-02-10', false);
    expect(db.get('wishes', 'w_P_REC_2027-02-10')?.recurring).toBeUndefined();
  });
});

describe('leave never lands on weekend or holiday', () => {
  it('setWishes drops LD on such days and reports them; other wishes are untouched', () => {
    // 2031-05-03 and 04 are the weekend, 05 is Monday (the seed holidays end in 2030, so no holiday here)
    const skipped = setWishes(PID, [d(3), d(4), d(5)], { type: 'LD', priority: 'must' });
    expect(skipped).toEqual([d(3), d(4)]);
    expect(db.list('wishes').filter((w) => w.personId === PID).map((w) => w.date)).toEqual([d(5)]);
    expect(setWishes(PID, [d(3)], { type: 'X', priority: 'must' })).toEqual([]);
  });
});

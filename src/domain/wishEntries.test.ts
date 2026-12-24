import { describe, expect, it } from 'vitest';
import { wishEntries } from './wishEntries';
import type { DayWish } from './scheduleWishes';

const w = (type: DayWish['type'], priority: DayWish['priority'] = 'must', standing = false): DayWish => ({ type, priority, standing });
const holidays = [{ date: '2027-02-08', name: 'Prešernov dan' }];

describe('wishEntries', () => {
  // February 2027: 6. and 7. are a weekend, 8. is a holiday.
  const wishes = new Map([
    ['a', new Map([['2027-02-04', [w('LD')]], ['2027-02-05', [w('LD')]], ['2027-02-06', [w('LD')]], ['2027-02-08', [w('LD')]], ['2027-02-09', [w('KU')]], ['2027-02-10', [w('X')]], ['2027-02-11', [w('SI', 'nice')]]])],
    ['b', new Map([['2027-02-04', [w('BS')]]])],
    ['c', new Map([['2027-02-04', [w('LD')]]])],
  ]);
  const submissions = [{ personId: 'a', month: '2027-02', status: 'submitted' as const }, { personId: 'b', month: '2027-02', status: 'submitted' as const }, { personId: 'c', month: '2027-02', status: 'draft' as const }];

  it('enters must absences of submitted wishes on working days into empty cells only', () => {
    const r = wishEntries({ month: '2027-02', wishes, submissions, existing: [{ personId: 'a', date: '2027-02-05', code: 'BD1' }, { personId: 'b', date: '2027-02-04', code: 'BS' }], holidays });
    expect(r.entries).toEqual([{ personId: 'a', date: '2027-02-04', code: 'LD' }, { personId: 'a', date: '2027-02-09', code: 'KU' }]);
    expect(r.occupied).toEqual([{ personId: 'a', date: '2027-02-05', code: 'LD', has: 'BD1' }]);
    expect(r.notSubmitted).toEqual(['c']);
  });
  it('running it twice adds nothing', () => {
    const first = wishEntries({ month: '2027-02', wishes, submissions, existing: [], holidays });
    expect(wishEntries({ month: '2027-02', wishes, submissions, existing: first.entries, holidays }).entries).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { Forbidden, guard, readable, type Me, type Tables } from './policy';

const me = (roles: string[]): Me => ({ personId: 'H', accountId: 'acc_H', roles, editorOf: [] });
const tables: Tables = {
  persons: [{ id: 'H' }, { id: 'P1' }],
  accounts: [],
  wishes: [{ id: 'w1', personId: 'P1', date: '2027-02-03', code: 'P', note: 'zasebno' }],
  wishSubmissions: [{ id: 's1', personId: 'P1', freeText: 'zasebno', note: 'zasebno' }],
  absences: [{ id: 'a1', personId: 'P1', note: 'zdravje' }],
  sickReports: [{ id: 'b1', personId: 'P1' }],
  versions: [{ id: 'v1', unit: 'EZB', status: 'draft' }, { id: 'v2', unit: 'EZB', status: 'published' }],
  assignments: [{ id: 'x1', versionId: 'v1' }],
  periods: [], openShifts: [],
};

describe('Vodja UC (head)', () => {
  const head = me(['head', 'employee']);
  it('reads wishes of everybody, without private notes, and drafts', () => {
    const out = readable(tables, head);
    expect(out.wishes.map((w) => w.id)).toEqual(['w1']);
    expect(out.wishSubmissions[0].freeText).toBeUndefined();
    expect(out.wishSubmissions[0].note).toBeUndefined();
    expect(out.versions).toHaveLength(2);
  });
  it('does not read absences or sick reports of others', () => {
    const out = readable(tables, head);
    expect(out.absences).toEqual([]);
    expect(out.sickReports).toEqual([]);
  });
  it('cannot edit the schedule, periods, settings or accounts', () => {
    for (const [table, row] of [['versions', { id: 'v9', unit: 'EZB', status: 'draft' }], ['periods', { id: 'p', month: '2027-02', status: 'published' }], ['shiftTypes', { id: 'X' }], ['accounts', { id: 'acc_N', personId: 'P1', roles: ['superadmin'] }], ['wishes', { id: 'w1', personId: 'P1' }]] as const) {
      expect(() => guard(table, undefined, { ...row }, head, tables)).toThrow(Forbidden);
    }
  });
  it('a plain employee does not read other people\'s wishes', () => {
    expect(readable(tables, me(['employee'])).wishes).toEqual([]);
  });
});

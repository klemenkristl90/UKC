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

describe('organigram placement', () => {
  const t: Tables = { ...tables, persons: [{ id: 'H', active: true }, { id: 'P1', active: true, orgParentId: 'H' }, { id: 'P2', active: true, orgParentId: 'P1' }, { id: 'P3', active: false }] };
  const admin = me(['superadmin']);
  const row = (id: string, extra: object) => ({ ...t.persons.find((p) => p.id === id)!, ...extra });
  it('the schedule head moves people; cycles, unknown and inactive parents are refused', () => {
    expect(guard('persons', t.persons[2], row('P2', { orgParentId: 'H', orgOrder: 0 }), admin, t)).toBeTruthy();
    expect(() => guard('persons', t.persons[1], row('P1', { orgParentId: 'P2' }), admin, t)).toThrow(Forbidden);
    expect(() => guard('persons', t.persons[0], row('H', { orgParentId: 'H' }), admin, t)).toThrow(Forbidden);
    expect(() => guard('persons', t.persons[2], row('P2', { orgParentId: 'nope' }), admin, t)).toThrow(Forbidden);
    expect(() => guard('persons', t.persons[2], row('P2', { orgParentId: 'P3' }), admin, t)).toThrow(Forbidden);
    expect(() => guard('persons', t.persons[2], row('P2', { orgOrder: -1 }), admin, t)).toThrow(Forbidden);
  });
  it('nobody else writes it: own-profile saves keep the stored placement, others are refused', () => {
    const emp = { personId: 'P2', accountId: 'a', roles: ['employee'], editorOf: [] } as Me;
    const kept = guard('persons', t.persons[2], row('P2', { orgParentId: 'H', phone: '1' }), emp, t)!;
    expect(kept.orgParentId).toBe('P1');
    expect(() => guard('persons', t.persons[1], row('P1', { orgParentId: 'P3' }), emp, t)).toThrow(Forbidden);
    expect(() => guard('persons', t.persons[1], row('P1', { orgParentId: 'H' }), me(['head']), t)).toThrow(Forbidden);
    expect(() => guard('persons', t.persons[1], row('P1', { orgParentId: 'H' }), { ...emp, roles: ['unit_editor'], editorOf: ['EZB'] }, t)).toThrow(Forbidden);
  });
});

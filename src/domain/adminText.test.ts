import { describe, expect, it } from 'vitest';
import { entryEdits, parseAdminText } from './adminText';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import type { Person } from './types';

const P = (id: string, firstName: string, lastName: string): Person => ({
  id, firstName, lastName, displayName: `${firstName} ${lastName}`, email: `${id}@ukc.invalid`, category: 'specialist',
  employmentPct: 100, units: ['EZB'], independent: true, active: true,
} as Person);
const people = [P('a', 'Gregor', 'Prosen'), P('b', 'Maja', 'Novak'), P('c', 'Maja', 'Kranjc'), P('d', 'Petra', 'Petek')];
const M = '2027-02';
const run = (t: string) => parseAdminText(t, M, people, [], DEFAULT_SHIFT_TYPES);

describe('parseAdminText', () => {
  it('knows the codes LD and BS as the scheduler writes them (sim finding)', () => {
    expect(run('Novak LD 9.-10.').entries[0]).toMatchObject({ code: 'LD' });
    expect(run('Prosen BS 9.').entries[0]).toMatchObject({ code: 'BS' });
  });
  it('finds a person with a typo and no capitals, and "do konca meseca"', () => {
    const r = run('gregor preson dopust od 24.2. do konca meseca');
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0].candidates.map((c) => c.id)).toEqual(['a']);
    expect(r.entries[0].code).toBe('LD');
    expect(r.entries[0].dates).toEqual(['2027-02-24', '2027-02-25', '2027-02-26']);
  });
  it('asks when the first name is not unique', () => {
    const r = run('Maja bolniška 3.-5.');
    expect(r.entries[0].candidates.map((c) => c.id).sort()).toEqual(['b', 'c']);
  });
  it('a surname decides', () => {
    expect(run('Kranjc bolniška 3.').entries[0].candidates.map((c) => c.id)).toEqual(['c']);
  });
  it('writes shift codes and clearing', () => {
    expect(run('Novak BN1 10.').entries[0].code).toBe('BN1');
    expect(run('Novak prosto 11.').entries[0].code).toBeNull();
  });
  it('a surname that looks like a weekday is still a name', () => {
    const r = run('Petra Petek dopust 8.-9.');
    expect(r.entries[0].candidates.map((c) => c.id)).toEqual(['d']);
    expect(r.entries[0].dates).toEqual(['2027-02-08', '2027-02-09']);
  });
  it('reports unknown people', () => {
    expect(run('Zorko dopust 3.').unknown).toEqual(['Zorko dopust 3.']);
  });
  it('absence ranges skip weekends, single days do not', () => {
    const e = run('Gregor Prosen bolniška 5.-8.').entries[0];
    expect(entryEdits(e, 'a', [], DEFAULT_SHIFT_TYPES, []).map((x) => x.date)).toEqual(['2027-02-05', '2027-02-08']);
    const s = run('Gregor Prosen bolniška 6.').entries[0];
    expect(entryEdits(s, 'a', [], DEFAULT_SHIFT_TYPES, [])).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import { buildDirectory, matchesQuery } from './directory';
import type { Person } from './types';

const mk = (id: string, first: string, last: string, extra: Partial<Person> = {}): Person =>
  ({ id, firstName: first, lastName: last, displayName: `${first} ${last}`, category: 'specialist', units: ['A'], active: true, email: `${id}@ukc.invalid`, ...extra }) as Person;

const people = [
  mk('h', 'Hana', 'Vodja', { orgRole: 'head' }),
  mk('s', 'Sara', 'Urnik', { orgRole: 'scheduler' }),
  mk('a', 'Žan', 'Čeh'),
  mk('b', 'Ana', 'Novak', { category: 'specializant' }),
  mk('c', 'Rok', 'Kos', { category: 'rotating_specializant' }),
  mk('d', 'Eva', 'Mali', { category: 'pripravnik' }),
];

describe('directory', () => {
  it('groups leadership first, then categories', () => {
    const v = buildDirectory(people, '');
    expect(v.top.map((t) => t.label)).toEqual(['Vodja UC', 'Vodja urnika']);
    expect(v.groups.map((g) => g.label)).toEqual(['Specialisti', 'Specializanti', 'Krožeči', 'Pripravniki']);
    expect(v.total).toBe(6);
  });
  it('search ignores case and diacritics', () => {
    expect(matchesQuery(people[2], 'zan')).toBe(true);
    expect(matchesQuery(people[2], 'ČEH')).toBe(true);
    expect(buildDirectory(people, 'zzz').total).toBe(0);
  });
  it('category filter narrows the list', () => {
    const v = buildDirectory(people, '', 'specializant');
    expect(v.total).toBe(1);
    expect(v.groups).toHaveLength(1);
  });
});

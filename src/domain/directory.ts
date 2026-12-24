// Directory (Imenik) grouping, search and filter: pure rules, used by DirectoryPage.
import { isRostered } from './persons';
import type { Person, PersonCategory } from './types';

export type OrgRole = NonNullable<Person['orgRole']>;
/** Leadership tiers, top to bottom. */
export const TOP_TIERS: [OrgRole, string][] = [['head', 'Vodja UC'], ['deputy', 'Pomočnik vodje UC'], ['scheduler', 'Vodja urnika']];
/** Groups of ordinary members. */
export const DIR_GROUPS: [string, PersonCategory[]][] = [
  ['Specialisti', ['specialist']],
  ['Specializanti', ['specializant', 'sekundarij']],
  ['Krožeči', ['rotating_specializant', 'guest']],
  ['Pripravniki', ['pripravnik']],
];

const collator = new Intl.Collator('sl');
const byName = (a: Person, b: Person) => collator.compare(a.displayName, b.displayName);
const byLast = (a: Person, b: Person) => collator.compare(`${a.lastName} ${a.firstName}`, `${b.lastName} ${b.firstName}`) || byName(a, b);

/** Everybody the directory may list: the rostered plus people with an org role outside the roster (e.g. the head). */
export const directoryPeople = (persons: Person[]): Person[] => persons.filter((p) => isRostered(p) || !!p.orgRole);

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Search by name or title, ignoring case and diacritics. */
export const matchesQuery = (p: Person, q: string): boolean => {
  const n = norm(q.trim());
  return !n || norm(`${p.displayName} ${p.title ?? ''}`).includes(n);
};

export interface DirectoryView {
  top: { role: OrgRole; label: string; people: Person[] }[];
  groups: { label: string; people: Person[] }[];
  flat: Person[];
  total: number;
}

export function buildDirectory(persons: Person[], q: string, category: PersonCategory | '' = ''): DirectoryView {
  const all = directoryPeople(persons).filter((p) => matchesQuery(p, q) && (!category || p.category === category));
  const top = TOP_TIERS.map(([role, label]) => ({ role, label, people: all.filter((p) => p.orgRole === role).sort(byName) })).filter((t) => t.people.length);
  const groups = DIR_GROUPS.map(([label, cats]) => ({ label, people: all.filter((p) => !p.orgRole && cats.includes(p.category)).sort(byName) })).filter((g) => g.people.length);
  return { top, groups, flat: [...all].sort(byLast), total: all.length };
}

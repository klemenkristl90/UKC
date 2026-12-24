// Organigram of the emergency centre: reporting tree over Person.orgParentId / orgOrder. Pure rules, used by the
// directory (read-only view) and by the settings page (the schedule head arranges it).
// Who is in the chart: everybody the directory lists (rostered people plus people with an org role outside the roster,
// e.g. the head of department). Decision: leadership outside the roster is IN, otherwise the top of the tree would be missing.
// A person without a (valid) parent is a root. A missing/inactive/cyclic parent is treated as "no parent", nothing is lost.
import { directoryPeople, matchesQuery } from './directory';
import type { Person } from './types';

export interface OrgNode { person: Person; children: OrgNode[] }
type Org = Pick<Person, 'id' | 'orgParentId' | 'orgOrder'>;

const collator = new Intl.Collator('sl');
const ord = (p: Person) => (typeof p.orgOrder === 'number' ? p.orgOrder : Number.MAX_SAFE_INTEGER);
const bySibling = (a: Person, b: Person) => ord(a) - ord(b) || collator.compare(a.displayName, b.displayName);

/** Does following parents from `id` come back to `id`? (used for stored data: the chain is bounded by the number of people) */
function chainHasCycle(byId: Map<string, Org>, id: string): boolean {
  let cur = byId.get(id)?.orgParentId;
  for (let i = 0; cur && i <= byId.size; i++) {
    if (cur === id) return true;
    cur = byId.get(cur)?.orgParentId;
  }
  return false;
}

/** Ids of everybody below `id` (children, grandchildren, …). */
export function orgDescendants(persons: Org[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const p of persons) if (p.orgParentId === cur && !out.has(p.id) && p.id !== id) { out.add(p.id); stack.push(p.id); }
  }
  return out;
}

/** Would placing `id` under `parentId` make a cycle (a person under themselves or under their own subordinate)? */
export function wouldCycle(persons: Org[], id: string, parentId: string | null): boolean {
  if (!parentId) return false;
  return parentId === id || orgDescendants(persons, id).has(parentId);
}

/** Plain Slovenian reason why the move is not allowed, or null. */
export function orgMoveProblem(persons: Pick<Person, 'id' | 'orgParentId' | 'orgOrder' | 'active'>[], id: string, parentId: string | null): string | null {
  if (!persons.some((p) => p.id === id)) return 'Osebe ni.';
  if (!parentId) return null;
  const parent = persons.find((p) => p.id === parentId);
  if (!parent) return 'Nadrejene osebe ni.';
  if (!parent.active) return 'Nadrejena oseba ni aktivna.';
  if (parentId === id) return 'Oseba ne more biti sama sebi nadrejena.';
  // `persons` may already hold the new parent on `id`: look at the chain above the parent instead.
  const seen = new Set<string>([id]);
  let cur: string | undefined = parentId;
  while (cur) {
    if (seen.has(cur)) return 'Oseba ne more biti pod svojim podrejenim.';
    seen.add(cur);
    cur = persons.find((p) => p.id === cur)?.orgParentId;
  }
  return null;
}

/** People who can take `id` as a parent: in the chart, active, not the person or anyone below them. */
export function possibleParents(persons: Person[], id: string): Person[] {
  const below = orgDescendants(persons, id);
  return directoryPeople(persons).filter((p) => p.id !== id && !below.has(p.id)).sort(bySibling);
}

/** True when anybody has a placement: until then the directory keeps its grouped view. */
export const hasOrgData = (persons: Pick<Person, 'orgParentId'>[]) => persons.some((p) => !!p.orgParentId);

/** The tree. With a query: people who match, plus the chain of their superiors (so the result stays readable). Optional extra filter. */
export function buildOrgTree(persons: Person[], q = '', filter?: (p: Person) => boolean): OrgNode[] {
  const people = directoryPeople(persons);
  const ids = new Set(people.map((p) => p.id));
  const byId = new Map<string, Org>(persons.map((p) => [p.id, p]));
  const parentOf = (p: Person) => (p.orgParentId && p.orgParentId !== p.id && ids.has(p.orgParentId) && !chainHasCycle(byId, p.id) ? p.orgParentId : undefined);
  const kids = new Map<string, Person[]>();
  const roots: Person[] = [];
  for (const p of people) {
    const par = parentOf(p);
    if (par) kids.set(par, [...(kids.get(par) ?? []), p]); else roots.push(p);
  }
  const hit = (p: Person) => matchesQuery(p, q) && (!filter || filter(p));
  const build = (p: Person): OrgNode | null => {
    const children = (kids.get(p.id) ?? []).sort(bySibling).map(build).filter((n): n is OrgNode => !!n);
    return hit(p) || children.length ? { person: p, children } : null;
  };
  // People on a cycle all have no valid parent, so they are roots and the recursion ends (each has no children via a cycle).
  return roots.sort(bySibling).map(build).filter((n): n is OrgNode => !!n);
}

/** Flat list in tree order with depth: handy for rendering and tests. */
export function flattenOrg(nodes: OrgNode[], depth = 0): { person: Person; depth: number; hasChildren: boolean }[] {
  return nodes.flatMap((n) => [{ person: n.person, depth, hasChildren: n.children.length > 0 }, ...flattenOrg(n.children, depth + 1)]);
}

/**
 * Moves `id` under `parentId` (null = to the top) at `index` among the siblings (default: last). Returns only the people
 * whose placement changed (to be written), or an error text. Siblings are renumbered 0..n-1.
 */
export function moveInOrg(persons: Person[], id: string, parentId: string | null, index?: number): { changes: Person[] } | { error: string } {
  const bad = orgMoveProblem(persons, id, parentId);
  if (bad) return { error: bad };
  const me = persons.find((p) => p.id === id)!;
  const ids = new Set(directoryPeople(persons).map((p) => p.id));
  const sameParent = (p: Person) => (parentId ? p.orgParentId === parentId : !p.orgParentId || !ids.has(p.orgParentId));
  const sibs = directoryPeople(persons).filter((p) => p.id !== id && sameParent(p)).sort(bySibling);
  const at = Math.max(0, Math.min(index ?? sibs.length, sibs.length));
  const order = [...sibs.slice(0, at), me, ...sibs.slice(at)];
  const changes: Person[] = [];
  order.forEach((p, i) => {
    const next: Person = { ...p, orgOrder: i };
    if (p.id === id) { if (parentId) next.orgParentId = parentId; else delete next.orgParentId; }
    if (p.orgOrder !== i || p.id === id && (p.orgParentId ?? null) !== parentId) changes.push(next);
  });
  return { changes };
}

import { describe, expect, it } from 'vitest';
import { buildOrgTree, flattenOrg, hasOrgData, moveInOrg, orgMoveProblem, possibleParents, wouldCycle } from './orgChart';
import type { Person } from './types';

const mk = (id: string, extra: Partial<Person> = {}): Person =>
  ({ id, firstName: id, lastName: 'X', displayName: id, category: 'specialist', units: ['A'], active: true, email: `${id}@ukc.invalid`, ...extra }) as Person;
const P = [
  mk('H', { orgRole: 'head', rostered: false }),
  mk('D', { orgParentId: 'H', orgOrder: 0 }),
  mk('A', { orgParentId: 'D', orgOrder: 1 }),
  mk('B', { orgParentId: 'D', orgOrder: 0 }),
  mk('Z', { rostered: false }), // outside the roster, no role: not in the chart
  mk('I', { active: false }),
];

describe('orgChart', () => {
  it('builds the tree, leadership outside the roster included, order by orgOrder', () => {
    const flat = flattenOrg(buildOrgTree(P)).map((r) => `${r.depth}${r.person.id}`);
    expect(flat).toEqual(['0H', '1D', '2B', '2A']);
  });
  it('a search keeps the chain of superiors', () => {
    expect(flattenOrg(buildOrgTree(P, 'A')).map((r) => r.person.id)).toEqual(['H', 'D', 'A']);
    expect(buildOrgTree(P, 'nobody')).toEqual([]);
  });
  it('without data everybody is a root and nothing is lost', () => {
    const plain = [mk('a'), mk('b')];
    expect(hasOrgData(plain)).toBe(false);
    expect(buildOrgTree(plain)).toHaveLength(2);
  });
  it('a missing, inactive or cyclic stored parent makes a root instead of dropping the person', () => {
    const odd = [mk('a', { orgParentId: 'gone' }), mk('b', { orgParentId: 'c' }), mk('c', { orgParentId: 'b' }), mk('d', { orgParentId: 'I' }), mk('I', { active: false })];
    expect(flattenOrg(buildOrgTree(odd)).map((r) => r.person.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });
  it('detects cycles', () => {
    expect(wouldCycle(P, 'H', 'A')).toBe(true);
    expect(wouldCycle(P, 'D', 'D')).toBe(true);
    expect(wouldCycle(P, 'A', 'B')).toBe(false);
    expect(wouldCycle(P, 'A', null)).toBe(false);
    expect(orgMoveProblem(P, 'H', 'B')).toMatch(/podrejen/);
    expect(orgMoveProblem(P, 'A', 'nope')).toMatch(/ni/);
    expect(orgMoveProblem(P, 'A', 'I')).toMatch(/aktivna/);
    expect(orgMoveProblem(P, 'A', 'H')).toBeNull();
  });
  it('possible parents exclude self and own subtree', () => {
    expect(possibleParents(P, 'D').map((p) => p.id).sort()).toEqual(['H']);
  });
  it('moves and renumbers siblings; only changed people are returned', () => {
    const r = moveInOrg(P, 'A', 'H', 0);
    if ('error' in r) throw new Error(r.error);
    const next = P.map((p) => r.changes.find((c) => c.id === p.id) ?? p);
    expect(flattenOrg(buildOrgTree(next)).map((x) => x.person.id)).toEqual(['H', 'A', 'D', 'B']);
    expect(moveInOrg(P, 'H', 'A')).toEqual({ error: expect.stringMatching(/podrejen/) });
    const top = moveInOrg(P, 'D', null);
    if ('error' in top) throw new Error(top.error);
    expect(top.changes.find((c) => c.id === 'D')!.orgParentId).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { ago, canDelete, chatScope, cleanComment, commentsOf, reactionId, reactionsFor } from './chat';
import type { ChatItem } from './types';

const c = (id: string, at: string, personId = 'A'): ChatItem => ({ id, kind: 'comment', scope: '2027-01|EZB', personId, createdAt: at, text: 'x' });
const r = (target: string, emoji: string, personId: string): ChatItem => ({ id: reactionId(target, emoji, personId), kind: 'reaction', scope: '2027-01|EZB', personId, createdAt: '2027-01-01T00:00:00Z', targetId: target, emoji });

describe('chat', () => {
  it('validates comment text', () => {
    expect(cleanComment('  živjo ')).toBe('živjo');
    expect(cleanComment('   ')).toBeNull();
    expect(cleanComment('a'.repeat(501))).toBeNull();
  });
  it('orders comments and filters by scope', () => {
    const items = [c('2', '2027-01-02T10:00:00Z'), c('1', '2027-01-01T10:00:00Z'), { ...c('3', '2027-01-03T10:00:00Z'), scope: chatScope('2027-02', 'EZB') }];
    expect(commentsOf(items, '2027-01|EZB').map((i) => i.id)).toEqual(['1', '2']);
  });
  it('counts reactions per emoji and marks mine', () => {
    const items = [r('1', '👍', 'A'), r('1', '👍', 'B'), r('1', '🎉', 'B'), r('2', '👍', 'A')];
    const out = reactionsFor(items, '1', 'A', (id) => id);
    expect(out).toEqual([{ emoji: '👍', count: 2, mine: true, names: ['A', 'B'] }, { emoji: '🎉', count: 1, mine: false, names: ['B'] }]);
  });
  it('lets only the author or an admin delete', () => {
    expect(canDelete(c('1', 'x', 'A'), 'A', false)).toBe(true);
    expect(canDelete(c('1', 'x', 'A'), 'B', false)).toBe(false);
    expect(canDelete(c('1', 'x', 'A'), 'B', true)).toBe(true);
  });
  it('writes relative time', () => {
    const now = '2027-01-10T12:00:00Z';
    expect(ago('2027-01-10T11:59:30Z', now)).toBe('pravkar');
    expect(ago('2027-01-10T11:55:00Z', now)).toBe('pred 5 min');
    expect(ago('2027-01-10T09:00:00Z', now)).toBe('pred 3 h');
    expect(ago('2027-01-01T09:00:00Z', now)).toBe('1. 1. 2027');
  });
});

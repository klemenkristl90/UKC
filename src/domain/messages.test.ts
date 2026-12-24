import { describe, expect, it } from 'vitest';
import { cleanMessage, conversationsOf, reactionChips, threadWith, toggleReaction, unreadCount } from './messages';
import type { DirectMessage } from './types';

const m = (id: string, fromId: string, toId: string, at: string, readAt?: string): DirectMessage => ({ id, fromId, toId, text: 'x', createdAt: at, ...(readAt ? { readAt } : {}) });
const items = [
  m('1', 'A', 'B', '2027-01-01T10:00:00Z', '2027-01-01T11:00:00Z'),
  m('2', 'B', 'A', '2027-01-01T12:00:00Z'),
  m('3', 'C', 'A', '2027-01-02T09:00:00Z'),
  m('4', 'C', 'B', '2027-01-03T09:00:00Z'),
];

describe('messages', () => {
  it('validates text', () => {
    expect(cleanMessage('  živjo ')).toBe('živjo');
    expect(cleanMessage('  ')).toBeNull();
    expect(cleanMessage('a'.repeat(1001))).toBeNull();
  });
  it('groups by the other person, newest first, with unread counts', () => {
    const c = conversationsOf(items, 'A');
    expect(c.map((x) => [x.with, x.unread, x.last.id])).toEqual([['C', 1, '3'], ['B', 1, '2']]);
  });
  it('never includes conversations of others', () => {
    expect(conversationsOf(items, 'A').some((x) => x.last.id === '4')).toBe(false);
    expect(unreadCount(items, 'A')).toBe(2);
  });
  it('orders a thread oldest first', () => {
    expect(threadWith(items, 'A', 'B').map((x) => x.id)).toEqual(['1', '2']);
  });
  it('toggles a reaction per person and groups chips', () => {
    let x = m('9', 'A', 'B', '2027-01-01T10:00:00Z');
    x = { ...x, reactions: toggleReaction(x, 'B', '👍') };
    x = { ...x, reactions: toggleReaction(x, 'A', '👍') };
    expect(reactionChips(x, 'A', ['👍', '❤️'])).toEqual([{ emoji: '👍', count: 2, mine: true, by: ['B', 'A'] }]);
    x = { ...x, reactions: toggleReaction(x, 'A', '❤️') };
    expect(x.reactions).toEqual({ B: '👍', A: '❤️' });
    expect(toggleReaction({ ...x, reactions: { A: '❤️' } }, 'A', '❤️')).toBeUndefined();
  });
});

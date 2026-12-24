// Private messages between two people: pure rules (no React, no storage). See DirectMessage in types.ts.
import type { DirectMessage, Id } from './types';

export const MAX_MESSAGE = 1000;

/** Trimmed text, or null when it is empty or too long. */
export function cleanMessage(text: string): string | null {
  const t = text.trim();
  return t && t.length <= MAX_MESSAGE ? t : null;
}

/** Messages the person sent or received, nothing else (the server sends only these as well). */
export const mineOf = (items: DirectMessage[], me: Id) => items.filter((m) => m.fromId === me || m.toId === me);

export const otherOf = (m: DirectMessage, me: Id): Id => (m.fromId === me ? m.toId : m.fromId);

export interface Conversation { with: Id; last: DirectMessage; unread: number }

/** One entry per other person, newest conversation first. */
export function conversationsOf(items: DirectMessage[], me: Id): Conversation[] {
  const map = new Map<Id, Conversation>();
  for (const m of mineOf(items, me)) {
    const w = otherOf(m, me);
    const c = map.get(w) ?? { with: w, last: m, unread: 0 };
    if (m.createdAt > c.last.createdAt || (m.createdAt === c.last.createdAt && m.id > c.last.id)) c.last = m;
    if (m.toId === me && !m.readAt) c.unread += 1;
    map.set(w, c);
  }
  return [...map.values()].sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt) || a.with.localeCompare(b.with));
}

/** The conversation with one person, oldest first. */
export function threadWith(items: DirectMessage[], me: Id, other: Id): DirectMessage[] {
  return items.filter((m) => (m.fromId === me && m.toId === other) || (m.fromId === other && m.toId === me))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** Reaction of one person: set it, change it, or take it back (same emoji again). Returns the new reactions map. */
export function toggleReaction(m: DirectMessage, me: Id, emoji: string): Record<Id, string> | undefined {
  const next = { ...(m.reactions ?? {}) };
  if (next[me] === emoji) delete next[me]; else next[me] = emoji;
  return Object.keys(next).length ? next : undefined;
}

/** Reactions grouped by emoji, in the fixed emoji order. */
export function reactionChips(m: DirectMessage, me: Id, order: readonly string[]) {
  const by = new Map<string, Id[]>();
  for (const [p, e] of Object.entries(m.reactions ?? {})) by.set(e, [...(by.get(e) ?? []), p]);
  return order.filter((e) => by.has(e)).map((e) => ({ emoji: e, count: by.get(e)!.length, mine: by.get(e)!.includes(me), by: by.get(e)! }));
}

export const unreadCount = (items: DirectMessage[], me: Id) => items.filter((m) => m.toId === me && !m.readAt).length;

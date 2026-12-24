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

export const unreadCount = (items: DirectMessage[], me: Id) => items.filter((m) => m.toId === me && !m.readAt).length;

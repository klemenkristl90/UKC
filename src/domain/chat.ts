// Chat under a published schedule: pure rules (no React, no storage). See ChatItem in types.ts.
import type { ChatItem } from './types';

export const CHAT_EMOJI = ['👍', '❤️', '😂', '🙏', '👏', '😮', '😢', '🎉'] as const;
export const MAX_COMMENT = 500;

export const chatScope = (month: string, board: string) => `${month}|${board}`;
export const reactionId = (targetId: string, emoji: string, personId: string) => `rx|${targetId}|${emoji}|${personId}`;

/** Trimmed text, or null when it is empty or too long. */
export function cleanComment(text: string): string | null {
  const t = text.trim();
  return t && t.length <= MAX_COMMENT ? t : null;
}

export interface ReactionCount { emoji: string; count: number; mine: boolean; names: string[] }

/** Reactions to one target, in the fixed emoji order; `names` are filled by the caller's lookup. */
export function reactionsFor(items: ChatItem[], targetId: string, me: string | undefined, nameOf: (id: string) => string): ReactionCount[] {
  const out: ReactionCount[] = [];
  for (const emoji of CHAT_EMOJI) {
    const rs = items.filter((i) => i.kind === 'reaction' && i.targetId === targetId && i.emoji === emoji);
    if (rs.length) out.push({ emoji, count: rs.length, mine: rs.some((r) => r.personId === me), names: rs.map((r) => nameOf(r.personId)) });
  }
  return out;
}

/** Comments of a scope, oldest first. */
export function commentsOf(items: ChatItem[], scope: string): ChatItem[] {
  return items.filter((i) => i.kind === 'comment' && i.scope === scope).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** Who may delete: the author, or an administrator (moderation). */
export const canDelete = (item: ChatItem, me: string | undefined, isAdmin: boolean) => !!me && (item.personId === me || isAdmin);

/** Slovenian relative time: "pravkar", "pred 5 min", "pred 3 h", else a date. */
export function ago(iso: string, nowIsoStr: string): string {
  const s = (Date.parse(nowIsoStr) - Date.parse(iso)) / 1000;
  if (!(s >= 0) || s < 60) return 'pravkar';
  if (s < 3600) return `pred ${Math.floor(s / 60)} min`;
  if (s < 86400) return `pred ${Math.floor(s / 3600)} h`;
  const d = new Date(iso);
  return `${d.getUTCDate()}. ${d.getUTCMonth() + 1}. ${d.getUTCFullYear()}`;
}

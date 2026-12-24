// Publishing helpers: planned publish time and the message an admin shares after publishing (Viber, SMS, copy).
import { formatMonth } from './dates';
import type { ScheduleVersion } from './types';

/** Drafts and versions in review whose planned time has come. Oldest plan first. */
export function dueVersions(versions: ScheduleVersion[], nowMs: number): ScheduleVersion[] {
  return versions
    .filter((v) => v.status !== 'published' && !!v.scheduledAt && Date.parse(v.scheduledAt) <= nowMs)
    .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!));
}

/** `datetime-local` value ('2027-01-05T08:30') to an ISO instant; null when empty, invalid or not in the future. */
export function parsePlannedTime(local: string, nowMs: number): string | null {
  if (!local) return null;
  const ms = new Date(local).getTime();
  return Number.isFinite(ms) && ms > nowMs ? new Date(ms).toISOString() : null;
}

/** Default text of the share message. The admin can edit it before sending. */
export function shareMessage(opts: { boardLabel: string; month: string; number: number; updated: boolean; link: string }): string {
  const what = opts.updated
    ? `Urnik ${opts.boardLabel} za ${formatMonth(opts.month)} je posodobljen (v${opts.number}).`
    : `Objavljen je urnik ${opts.boardLabel} za ${formatMonth(opts.month)}.`;
  return `${what} Poglej v aplikaciji Urnik UC:\n${opts.link}`;
}

/** Deep links that open the share sheet of a messenger with the text filled in. Nothing is sent by the app. */
export function shareLinks(text: string) {
  const t = encodeURIComponent(text);
  return { viber: `viber://forward?text=${t}`, sms: `sms:?&body=${t}`, whatsapp: `https://wa.me/?text=${t}` };
}

/** Text of the in-app notification every person gets when a version is published (client and server use the same). */
export function publishNotificationText(opts: { label: string; number: number; hadPrevious: boolean; touched: boolean }): string {
  if (!opts.hadPrevious) return `Objavljen je urnik: ${opts.label}.`;
  return opts.touched
    ? `Urnik ${opts.label} je spremenjen (v${opts.number}). Spremenjene so tudi tvoje izmene, preveri Moj urnik.`
    : `Urnik ${opts.label} je posodobljen (v${opts.number}). Tvoje izmene so ostale enake.`;
}

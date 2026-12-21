// All writes of the wishes module go through these functions (db + audit).
import { audit, db, newId } from '@/data/db';
import { formatDate, formatMonth } from '@/domain/dates';
import type { ISODate, MonthPeriod, Person, StandingWish, Wish, WishSubmission, YearMonth } from '@/domain/types';
import { deadlineText } from '@/domain/wishes';
import { nowIso, today } from './today';

/** One manual wish per person and day, so the id is derived from both. */
export const wishId = (personId: string, date: ISODate) => `w_${personId}_${date}`;
export const submissionId = (personId: string, month: YearMonth) => `sub_${personId}_${month}`;

export function findSubmission(list: WishSubmission[], personId: string, month: YearMonth) {
  return list.find((s) => s.personId === personId && s.month === month);
}

export function patchSubmission(personId: string, month: YearMonth, patch: Partial<WishSubmission>) {
  const cur = findSubmission(db.list('wishSubmissions'), personId, month);
  db.upsert('wishSubmissions', {
    ...(cur ?? { id: submissionId(personId, month), personId, month, status: 'draft' as const }),
    ...patch,
  });
}

export type WishTemplate = Pick<Wish, 'type' | 'priority' | 'altGroup' | 'from' | 'to' | 'label'>;

export function setWishes(personId: string, dates: ISODate[], t: WishTemplate) {
  if (!dates.length) return;
  db.upsert('wishes', ...dates.map((date): Wish => {
    const w: Wish = { id: wishId(personId, date), personId, date, type: t.type, priority: t.priority };
    if (t.altGroup) w.altGroup = t.altGroup;
    if (t.type === 'EXT') {
      if (t.from) w.from = t.from;
      if (t.to) w.to = t.to;
      if (t.label) w.label = t.label;
    }
    return w;
  }));
  if (!findSubmission(db.list('wishSubmissions'), personId, dates[0].slice(0, 7))) patchSubmission(personId, dates[0].slice(0, 7), {});
}

export function patchWish(id: string, patch: Partial<Wish>) {
  const cur = db.get('wishes', id);
  if (cur) db.upsert('wishes', { ...cur, ...patch });
}

export function removeWishes(personId: string, dates: ISODate[]) {
  db.remove('wishes', ...dates.map((d) => wishId(personId, d)));
}

/** Switch a standing wish off (or back on) for single days. */
export function setStandingException(standingId: string, dates: ISODate[], off: boolean) {
  const sw = db.get('standingWishes', standingId);
  if (!sw) return;
  const set = new Set(sw.exceptDates ?? []);
  for (const d of dates) { if (off) set.add(d); else set.delete(d); }
  db.upsert('standingWishes', { ...sw, exceptDates: [...set].sort() });
}

export function addStanding(personId: string, s: Pick<StandingWish, 'weekday' | 'weekendOnly' | 'type' | 'note'>) {
  const row: StandingWish = { id: newId('sw'), personId, weekday: s.weekday, type: s.type };
  if (s.weekendOnly) row.weekendOnly = true;
  if (s.note) row.note = s.note;
  db.upsert('standingWishes', row);
}

export function submit(person: Person, month: YearMonth) {
  patchSubmission(person.id, month, { status: 'submitted', submittedAt: nowIso() });
  audit(person.id, 'wishes.submit', `Oddane želje za ${formatMonth(month)}`);
}

export function reopen(person: Person, month: YearMonth) {
  patchSubmission(person.id, month, { status: 'draft' });
  audit(person.id, 'wishes.reopen', `Ponovno urejanje želja za ${formatMonth(month)}`);
}

function notify(personIds: string[], kind: string, text: string, link: string) {
  if (!personIds.length) return;
  const createdAt = nowIso();
  db.upsert('notifications', ...personIds.map((personId) => ({ id: newId('ntf'), personId, kind, text, read: false, createdAt, link })));
}

export function adminPersonIds(): string[] {
  return db.list('accounts').filter((a) => a.status === 'active' && a.roles.includes('superadmin')).map((a) => a.personId);
}

export const KIND_REMINDER = 'wish_reminder';
export const KIND_CHANGE_REQUEST = 'wish_change_request';
/** Reminders carry the month at the start of the text so the board can count them per month. */
export const reminderPrefix = (month: YearMonth) => `[${month}]`;

export function requestChange(person: Person, month: YearMonth, text: string) {
  notify(adminPersonIds(), KIND_CHANGE_REQUEST,
    `${person.displayName} prosi za spremembo želja za ${formatMonth(month)}: ${text.trim()}`, 'plosca');
  audit(person.id, 'wishes.change_request', `Prošnja za spremembo želja za ${formatMonth(month)}`);
}

export function remind(actorId: string, persons: Person[], period: MonthPeriod) {
  if (!persons.length) return;
  notify(persons.map((p) => p.id), KIND_REMINDER,
    `${reminderPrefix(period.month)} Opomnik: oddaj želje za ${formatMonth(period.month)} do ${formatDate(period.wishDeadline)} (${deadlineText(today(), period.wishDeadline)}).`, 'moj-mesec');
  audit(actorId, 'wishes.remind', persons.length === 1
    ? `Opomnik za želje ${formatMonth(period.month)}: ${persons[0].displayName}`
    : `Opomnik za želje ${formatMonth(period.month)}: ${persons.length} oseb`);
}

export function setCollecting(actorId: string, period: MonthPeriod & { id: string }, status: 'collecting' | 'locked') {
  db.upsert('periods', { ...period, status });
  audit(actorId, status === 'locked' ? 'wishes.lock' : 'wishes.unlock',
    `${status === 'locked' ? 'Zaklenjeno' : 'Odklenjeno'} zbiranje želja za ${formatMonth(period.month)}`);
}

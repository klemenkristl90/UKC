import { splitLeaveDays } from '@/domain/leaveDays';
// All writes of the wishes module go through these functions (db + audit).
import { audit, db, newId } from '@/data/db';
import { addMonths, formatDate, formatMonth, monthDates } from '@/domain/dates';
import type { ISODate, MonthPeriod, Person, StandingWish, Wish, WishSubmission, YearMonth } from '@/domain/types';
import { deadlineText, diffWishes, manualWishIds, snapshotWishes, summarizeWishDiff, wishDiffCount } from '@/domain/wishes';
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

export type WishTemplate = Pick<Wish, 'type' | 'priority' | 'altGroup' | 'from' | 'to' | 'label'> & Partial<Pick<Wish, 'pick' | 'noConsecutive'>>;


/** Leave (LD) is never entered on a weekend or holiday (decision 24. 12. 2026): those days are dropped; returns what was left out. */
export function setWishes(personId: string, allDates: ISODate[], t: WishTemplate): ISODate[] {
  let dates = allDates;
  let skipped: ISODate[] = [];
  if (t.type === 'LD') {
    const split = splitLeaveDays(allDates, db.list('holidays'));
    dates = split.allowed; skipped = split.skipped.map((s) => s.date);
  }
  if (!dates.length) return skipped;
  db.upsert('wishes', ...dates.map((date): Wish => {
    const w: Wish = { id: wishId(personId, date), personId, date, type: t.type, priority: t.priority };
    if (t.altGroup) { w.altGroup = t.altGroup; if (t.pick && t.pick > 1) w.pick = t.pick; if (t.noConsecutive) w.noConsecutive = true; }
    if (t.type === 'EXT') {
      if (t.from) w.from = t.from;
      if (t.to) w.to = t.to;
      if (t.label) w.label = t.label;
    }
    return w;
  }));
  if (!findSubmission(db.list('wishSubmissions'), personId, dates[0].slice(0, 7))) patchSubmission(personId, dates[0].slice(0, 7), {});
  return skipped;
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

/**
 * Recurring wishes: a wish marked "ponavljaj" is also taken into the next month (same day of the month, skipped when that day
 * does not exist or already has a wish). The copy is recurring itself, so the chain goes on until the person unticks it.
 */
export function carryRecurring(personId: string, month: YearMonth) {
  const next = addMonths(month, 1);
  const nextDays = new Set(monthDates(next));
  const have = new Set(db.list('wishes').filter((w) => w.personId === personId && w.date.startsWith(next)).map((w) => w.date));
  const copies: Wish[] = [];
  for (const w of db.list('wishes')) {
    if (w.personId !== personId || !w.recurring || !w.date.startsWith(month)) continue;
    const date = `${next}-${w.date.slice(8, 10)}`;
    if (!nextDays.has(date) || have.has(date)) continue;
    copies.push({ ...w, id: wishId(personId, date), date, recurring: true, carried: true, note: undefined, altGroup: undefined, pick: undefined, noConsecutive: undefined });
  }
  if (copies.length) {
    db.upsert('wishes', ...copies);
    if (!findSubmission(db.list('wishSubmissions'), personId, next)) patchSubmission(personId, next, {});
  }
}

export function setRecurring(personId: string, date: ISODate, on: boolean) {
  const cur = db.get('wishes', wishId(personId, date));
  if (!cur) return;
  db.upsert('wishes', { ...cur, recurring: on || undefined });
  if (on) carryRecurring(personId, date.slice(0, 7));
}

/** Submit (or resubmit). After an unlock the admins get a summary of what changed since the submitted state. */
export function submit(person: Person, month: YearMonth) {
  const cur = findSubmission(db.list('wishSubmissions'), person.id, month);
  const before = cur?.unlockSnapshot;
  patchSubmission(person.id, month, { status: 'submitted', submittedAt: nowIso(), unlockSnapshot: undefined, unlockedAt: undefined, seenAt: undefined, seenBy: undefined, confirmedAt: undefined });
  carryRecurring(person.id, month);
  if (!before) {
    audit(person.id, 'wishes.submit', `Oddane želje za ${formatMonth(month)}`);
    return;
  }
  const diff = diffWishes(before, snapshotWishes(db.list('wishes'), person.id, month));
  const summary = summarizeWishDiff(diff);
  audit(person.id, 'wishes.resubmit', `Ponovno oddane želje za ${formatMonth(month)}: ${summary || 'brez sprememb'}`);
  if (wishDiffCount(diff) > 0) {
    notify(adminPersonIds(), KIND_WISH_CHANGED,
      `${person.displayName} je spremenil/-a želje za ${formatMonth(month)}: ${summary}.`, 'plosca');
  }
}

/** The scheduler has seen the submission ("videno"); the person gets a notice. Confirming also marks it seen. */
export function markSeen(admin: Person, person: Person, month: YearMonth, confirmed = false) {
  const at = nowIso();
  const cur = findSubmission(db.list('wishSubmissions'), person.id, month);
  patchSubmission(person.id, month, { seenAt: cur?.seenAt ?? at, seenBy: admin.id, ...(confirmed ? { confirmedAt: at } : {}) });
  audit(admin.id, confirmed ? 'wishes.confirm' : 'wishes.seen', `${confirmed ? 'Potrjene' : 'Videne'} želje za ${formatMonth(month)}: ${person.displayName}`);
  notify([person.id], KIND_WISH_SEEN,
    confirmed ? `Admin urnika je potrdil tvoje želje za ${formatMonth(month)}.` : `Admin urnika je videl tvoje želje za ${formatMonth(month)}.`, 'moj-mesec');
}

/** "Odkleni in uredi": keeps a snapshot of the submitted wishes; not silent (audit + admin notice on resubmit). */
export function unlock(person: Person, month: YearMonth) {
  patchSubmission(person.id, month, {
    status: 'draft', unlockedAt: nowIso(), unlockSnapshot: snapshotWishes(db.list('wishes'), person.id, month),
  });
  audit(person.id, 'wishes.unlock', `Odklenjene oddane želje za ${formatMonth(month)}`);
}

/** Delete all manual wishes of the month (standing wishes stay). Returns the removed rows for "Razveljavi". */
export function removeAllWishes(personId: string, month: YearMonth): Wish[] {
  const all = db.list('wishes');
  const ids = new Set(manualWishIds(all, personId, month));
  const removed = all.filter((w) => ids.has(w.id));
  if (ids.size) db.remove('wishes', ...ids);
  return removed;
}

export function restoreWishes(rows: Wish[]) {
  if (rows.length) db.upsert('wishes', ...rows);
}

/** Admin saves the wishes of a person: audit + notice to the person; the submission status stays as it was. */
export function adminSaved(admin: Person, person: Person, month: YearMonth, before: Wish[]) {
  const toItems = (rows: Wish[]) => snapshotWishes(rows, person.id, month);
  const diff = diffWishes(toItems(before), toItems(db.list('wishes')));
  const summary = summarizeWishDiff(diff);
  if (wishDiffCount(diff) === 0) return false;
  audit(admin.id, 'wishes.admin_edit', `Admin je uredil želje za ${formatMonth(month)}: ${person.displayName}: ${summary}`);
  notify([person.id], KIND_WISH_ADMIN_CHANGED,
    `Admin urnika je spremenil tvoje želje za ${formatMonth(month)}: ${summary}.`, 'moj-mesec');
  return true;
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
export const KIND_WISH_SEEN = 'wish_seen';
export const KIND_WISH_CHANGED = 'wish_changed';
export const KIND_WISH_ADMIN_CHANGED = 'wish_admin_changed';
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

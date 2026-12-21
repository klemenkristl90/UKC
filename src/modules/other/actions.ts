// All writes of this module: swap flow, absences, sick leave and replacements, notifications, audit.
// Components call these; every function re-reads the tables, checks again and returns a message for the user.
import { db, newId } from '@/data/db';
import type { Absence, Assignment, ISODate, OpenShift, Role, SwapRequest } from '@/domain/types';
import { formatDate } from '@/domain/dates';
import { evaluateSwap, simulateSwap, type SwapContext, type SwapOp } from '@/domain/swaps';
import { ABSENCE_CODE, absenceImpact } from '@/domain/absences';
import { rankReplacements, type ReplacementCandidate } from '@/domain/replacements';
import { latestPublished, nowIso, publishedAssignments, today, versionForDate } from './published';

export interface Result { ok: boolean; message: string; id?: string }
const ok = (message: string, id?: string): Result => ({ ok: true, message, id });
const err = (message: string): Result => ({ ok: false, message });

export const ABSENCE_LABEL: Record<Absence['type'], string> = {
  LD: 'Letni dopust (LD)', SI: 'Strokovno izobraževanje (SI)', 'ŠD': 'Študijski dopust (ŠD)',
  KU: 'Koriščenje ur (KU)', BS: 'Bolniški stalež (BS)', OTHER: 'Drugo',
};

export function context(): SwapContext {
  return {
    assignments: publishedAssignments(db.list('versions'), db.list('assignments')),
    persons: db.list('persons'), types: db.list('shiftTypes'), rules: db.list('coverageRules'), holidays: db.list('holidays'),
  };
}
export const personName = (id: string | undefined) => (id ? db.get('persons', id)?.displayName ?? id : '–');
const shift = (date: ISODate, code: string) => `${code} ${formatDate(date)}`;

/** Person ids that hold one of the roles (active accounts). */
export function staff(...roles: Role[]): string[] {
  return [...new Set(db.list('accounts').filter((a) => a.status === 'active' && roles.some((r) => a.roles.includes(r))).map((a) => a.personId))];
}
/** Admin and secretary are told about every change of the published schedule. The head is deliberately not. */
const changeAudience = () => staff('superadmin', 'secretary');

export function notify(personIds: (string | undefined)[], kind: string, text: string, link: string, except?: string) {
  const ids = [...new Set(personIds.filter((p): p is string => !!p && p !== except))];
  if (!ids.length) return;
  const createdAt = nowIso();
  db.upsert('notifications', ...ids.map((personId) => ({ id: newId('ntf'), personId, kind, text, read: false, createdAt, link })));
}
export function log(actorId: string, action: string, detail: string) {
  db.upsert('audit', { id: newId('aud'), at: nowIso(), actorId, action, detail });
}
/** Audit action of entries that form the secretary's change log. */
export const SCHEDULE_CHANGE = 'schedule.change';

export function describeSwap(s: SwapRequest): string {
  const from = shift(s.fromDate, s.fromCode);
  if (s.type === 'swap') return `${personName(s.requesterId)} (${from}) ↔ ${personName(s.counterpartId)} (${shift(s.toDate ?? '', s.toCode ?? '')})`;
  if (s.type === 'takeover') return `${personName(s.counterpartId)} prevzame ${from} od: ${personName(s.requesterId)}`;
  return s.counterpartId
    ? `${personName(s.counterpartId)} prevzame z borze ${from} od: ${personName(s.requesterId)}`
    : `${personName(s.requesterId)} ponuja ${from} na borzi`;
}

const ACTIVE: SwapRequest['status'][] = ['waiting_counterpart', 'waiting_admin'];

/**
 * Write a change of the published schedule. The same change goes into newer drafts of that month and unit
 * (sub-versions the editor started from the published one), otherwise publishing the draft would silently undo
 * an approved swap, absence or replacement. A draft cell the editor already changed is left as it is.
 */
export function writePublishedChange(removed: Assignment[], added: Assignment[]) {
  const versions = db.list('versions');
  const all = db.list('assignments');
  const draftsAfter = (versionId: string) => {
    const v = versions.find((x) => x.id === versionId);
    return v ? versions.filter((d) => d.month === v.month && d.unit === v.unit && d.status !== 'published' && d.number > v.number) : [];
  };
  const same = (a: Assignment, b: Assignment) => a.personId === b.personId && a.date === b.date && a.code === b.code && (a.post ?? '') === (b.post ?? '');
  const drop = new Set(removed.map((a) => a.id));
  for (const r of removed) {
    for (const d of draftsAfter(r.versionId)) {
      const m = all.find((x) => x.versionId === d.id && same(x, r));
      if (m) drop.add(m.id);
    }
  }
  const put: Assignment[] = [...added];
  for (const a of added) {
    for (const d of draftsAfter(a.versionId)) {
      const taken = all.some((x) => x.versionId === d.id && !drop.has(x.id) && x.date === a.date && (a.post ? x.post === a.post : x.personId === a.personId));
      if (!taken) put.push({ ...a, id: `${a.id}@${d.id}`, versionId: d.id });
    }
  }
  const putIds = new Set(put.map((a) => a.id));
  db.replace('assignments', [...all.filter((x) => !drop.has(x.id) && !putIds.has(x.id)), ...put]);
}

// ---------- swaps ----------

export function createSwap(actorId: string, op: SwapOp, note: string): Result {
  const ctx = context();
  const mine = ctx.assignments.find((a) => a.personId === op.requesterId && a.date === op.fromDate && a.code === op.fromCode);
  if (!mine) return err('Izbrane izmene ni v objavljenem urniku.');
  if (op.fromDate < today()) return err('Izmena je že mimo.');
  const busy = (personId: string, date: ISODate, code: string) => db.list('swaps').some((s) => ACTIVE.includes(s.status) && (
    (s.requesterId === personId && s.fromDate === date && s.fromCode === code) ||
    (s.type === 'swap' && s.counterpartId === personId && s.toDate === date && s.toCode === code)));
  if (busy(op.requesterId, op.fromDate, op.fromCode)) return err('Za to izmeno že obstaja odprta prošnja.');
  if (op.type !== 'market') {
    if (!op.counterpartId) return err('Izberi osebo.');
    if (op.type === 'swap' && (!op.toDate || !op.toCode)) return err('Izberi izmeno nasprotne strani.');
    if (op.type === 'swap' && busy(op.counterpartId, op.toDate!, op.toCode!)) return err('Za izmeno nasprotne strani že obstaja odprta prošnja.');
    const e = evaluateSwap(op, ctx);
    if (e.decision === 'blocked') return err(`Menjava krši pravila: ${e.reasons.join('; ')}`);
  }
  const row: SwapRequest = {
    id: newId('swp'), type: op.type, requesterId: op.requesterId, fromDate: op.fromDate, fromCode: op.fromCode,
    counterpartId: op.type === 'market' ? undefined : op.counterpartId,
    toDate: op.type === 'swap' ? op.toDate : undefined, toCode: op.type === 'swap' ? op.toCode : undefined,
    status: 'waiting_counterpart', note: note.trim() || undefined, createdAt: nowIso(),
  };
  db.upsert('swaps', row);
  log(actorId, 'swap.created', describeSwap(row));
  if (row.type === 'market') return ok('Izmena je na borzi. Ko jo kdo prevzame, dobiš obvestilo.', row.id);
  notify([row.counterpartId], 'swap_request', `Prošnja čaka nate: ${describeSwap(row)}. Potrdi ali zavrni.`, 'menjave');
  return ok(`Prošnja je oddana. Čaka na potrditev: ${personName(row.counterpartId)}.`, row.id);
}

/** After the counterpart agreed: approve automatically or hand over to the admin. */
function settle(swap: SwapRequest, actorId: string): Result {
  const e = evaluateSwap(swap, context());
  if (e.decision === 'auto') return applySwap(swap, 'system');
  const waiting: SwapRequest = { ...swap, status: 'waiting_admin', checkNote: e.reasons.join('; ') };
  db.upsert('swaps', waiting);
  log(actorId, 'swap.waiting_admin', `${describeSwap(waiting)}. Razlog: ${waiting.checkNote}`);
  notify(staff('superadmin'), 'swap_admin', `Prošnja čaka na odobritev: ${describeSwap(waiting)}.`, 'menjave', actorId);
  notify([swap.requesterId, swap.counterpartId], 'swap_waiting', `Menjava čaka na odobritev admina: ${describeSwap(waiting)}.`, 'menjave', actorId);
  return ok('Potrjeno. Menjava čaka na odobritev admina, ker ni enakovredna.');
}

function applySwap(swap: SwapRequest, decidedBy: string, decisionNote?: string): Result {
  const published = context().assignments;
  const sim = simulateSwap(published, swap);
  if (!sim.ok) return err(sim.error ?? 'Menjave ni mogoče izvesti.');
  writePublishedChange(published.filter((a) => sim.removedIds.includes(a.id)), sim.added);
  const done: SwapRequest = { ...swap, status: 'approved', decidedBy, decidedAt: nowIso(), decisionNote: decisionNote || undefined };
  db.upsert('swaps', done);
  const lines = sim.added.map((a) => `${formatDate(a.date)} ${a.code}: ${personName(a.personId)} (namesto: ${personName(a.personId === swap.requesterId ? swap.counterpartId : swap.requesterId)})`);
  const how = decidedBy === 'system' ? 'samodejno odobreno' : `odobril(a) ${personName(decidedBy)}`;
  const kind = swap.type === 'swap' ? 'Menjava' : swap.type === 'takeover' ? 'Prevzem' : 'Prevzem z borze';
  log(decidedBy === 'system' ? swap.counterpartId ?? swap.requesterId : decidedBy, SCHEDULE_CHANGE, `${kind}: ${lines.join('; ')} (${how})`);
  notify([swap.requesterId, swap.counterpartId, ...changeAudience()], 'swap_approved',
    `Menjava je odobrena in vpisana v urnik: ${lines.join('; ')}.`, 'menjave', decidedBy);
  return ok(decidedBy === 'system' ? 'Menjava je samodejno odobrena in vpisana v urnik.' : 'Menjava je odobrena in vpisana v urnik.');
}

export function respondSwap(actorId: string, id: string, accept: boolean): Result {
  const s = db.get('swaps', id);
  if (!s || s.status !== 'waiting_counterpart' || s.counterpartId !== actorId) return err('Prošnja ni več odprta.');
  if (!accept) {
    db.upsert('swaps', { ...s, status: 'rejected', decidedBy: actorId, decidedAt: nowIso() });
    log(actorId, 'swap.declined', describeSwap(s));
    notify([s.requesterId], 'swap_rejected', `${personName(actorId)} je zavrnil(a) prošnjo: ${describeSwap(s)}.`, 'menjave');
    return ok('Prošnja je zavrnjena.');
  }
  log(actorId, 'swap.confirmed', describeSwap(s));
  return settle(s, actorId);
}

export function takeFromMarket(actorId: string, id: string): Result {
  const s = db.get('swaps', id);
  if (!s || s.type !== 'market' || s.status !== 'waiting_counterpart' || s.counterpartId) return err('Ponudba ni več na voljo.');
  if (s.requesterId === actorId) return err('To je tvoja ponudba.');
  const taken: SwapRequest = { ...s, counterpartId: actorId };
  const e = evaluateSwap(taken, context());
  if (e.decision === 'blocked') return err(`Izmene ne moreš prevzeti: ${e.reasons.join('; ')}`);
  db.upsert('swaps', taken);
  log(actorId, 'swap.market_taken', describeSwap(taken));
  return settle(taken, actorId);
}

export function cancelSwap(actorId: string, id: string): Result {
  const s = db.get('swaps', id);
  if (!s || !ACTIVE.includes(s.status) || s.requesterId !== actorId) return err('Prošnje ni mogoče preklicati.');
  db.upsert('swaps', { ...s, status: 'cancelled', decidedBy: actorId, decidedAt: nowIso() });
  log(actorId, 'swap.cancelled', describeSwap(s));
  notify([s.counterpartId], 'swap_cancelled', `Prošnja je preklicana: ${describeSwap(s)}.`, 'menjave');
  return ok('Prošnja je preklicana.');
}

export function adminDecideSwap(actorId: string, id: string, approve: boolean, reason: string): Result {
  const s = db.get('swaps', id);
  if (!s || s.status !== 'waiting_admin') return err('Prošnja ne čaka na odločitev.');
  if (approve) return applySwap(s, actorId, reason.trim());
  if (!reason.trim()) return err('Za zavrnitev vpiši razlog.');
  db.upsert('swaps', { ...s, status: 'rejected', decidedBy: actorId, decidedAt: nowIso(), decisionNote: reason.trim() });
  log(actorId, 'swap.rejected', `${describeSwap(s)}. Razlog: ${reason.trim()}`);
  notify([s.requesterId, s.counterpartId], 'swap_rejected', `Menjava je zavrnjena: ${describeSwap(s)}. Razlog: ${reason.trim()}`, 'menjave');
  return ok('Prošnja je zavrnjena.');
}

// ---------- absences ----------

export function impactOf(a: Pick<Absence, 'personId' | 'type' | 'from' | 'to'>) {
  const ctx = context();
  const versions = db.list('versions');
  return absenceImpact(a, ctx.assignments, ctx.types, ctx.rules, ctx.holidays, (d) => versionForDate(versions, d));
}

export function requestAbsence(actorId: string, draft: Pick<Absence, 'personId' | 'type' | 'from' | 'to' | 'note'>): Result {
  if (!draft.from || !draft.to) return err('Vpiši datum od in do.');
  if (draft.to < draft.from) return err('Datum "do" je pred datumom "od".');
  if (draft.from < today()) return err('Odsotnost se ne more začeti v preteklosti.');
  const clash = db.list('absences').some((a) => a.personId === draft.personId && a.status !== 'rejected' && a.from <= draft.to && a.to >= draft.from);
  if (clash) return err('Za te dni že obstaja prošnja ali odobrena odsotnost.');
  const row: Absence = {
    id: newId('abs'), ...draft, note: draft.note?.trim() || undefined, status: 'requested', createdAt: nowIso(),
    enteredBy: actorId !== draft.personId ? actorId : undefined,
  };
  db.upsert('absences', row);
  // The reason (note) is private: it never goes into the audit text or notifications.
  log(actorId, 'absence.requested', `${personName(row.personId)}: ${row.type} ${formatDate(row.from)}–${formatDate(row.to)}`);
  notify(staff('superadmin'), 'absence_request', `Nova prošnja za odsotnost: ${personName(row.personId)}, ${row.type} ${formatDate(row.from)}–${formatDate(row.to)}.`, 'odsotnosti', actorId);
  return ok('Prošnja je oddana in čaka na odobritev.', row.id);
}

function openShiftsFor(dropped: Assignment[], reason: OpenShift['reason'], absenceId: string): OpenShift[] {
  const createdAt = nowIso();
  return dropped.map((a) => ({
    id: newId('open'), versionId: a.versionId, date: a.date, code: a.code, post: a.post, fromPersonId: a.personId,
    reason, absenceId, status: 'open', offeredTo: [], createdAt,
  }));
}

function writeAbsence(absence: Absence): OpenShift[] {
  const impact = impactOf(absence);
  writePublishedChange(impact.dropped, impact.added);
  const open = openShiftsFor(impact.dropped, absence.type === 'BS' ? 'sick' : 'absence', absence.id);
  if (open.length) db.upsert('openShifts', ...open);
  return open;
}

export function decideAbsence(actorId: string, id: string, approve: boolean, reason: string): Result {
  const a = db.get('absences', id);
  if (!a || a.status !== 'requested') return err('Prošnja ne čaka na odločitev.');
  const period = `${ABSENCE_CODE[a.type]} ${formatDate(a.from)}–${formatDate(a.to)}`;
  if (!approve) {
    if (!reason.trim()) return err('Za zavrnitev vpiši razlog.');
    db.upsert('absences', { ...a, status: 'rejected', decidedBy: actorId, decidedAt: nowIso(), decisionNote: reason.trim() });
    log(actorId, 'absence.rejected', `${personName(a.personId)}: ${period}`);
    notify([a.personId], 'absence_rejected', `Odsotnost ${period} je zavrnjena. Razlog: ${reason.trim()}`, 'odsotnosti');
    return ok('Prošnja je zavrnjena.');
  }
  const open = writeAbsence(a);
  db.upsert('absences', { ...a, status: 'approved', decidedBy: actorId, decidedAt: nowIso(), decisionNote: reason.trim() || undefined });
  const gaps = open.length ? ` Odpadejo izmene: ${open.map((o) => shift(o.date, o.code)).join(', ')}.` : '';
  log(actorId, SCHEDULE_CHANGE, `Odsotnost: ${personName(a.personId)}, ${period}.${gaps}`);
  notify([a.personId], 'absence_approved', `Odsotnost ${period} je odobrena in vpisana v urnik.`, 'odsotnosti');
  notify(changeAudience(), 'schedule_change', `Odsotnost v urniku: ${personName(a.personId)}, ${period}.${gaps}`, 'odsotnosti', actorId);
  return ok(open.length ? `Odobreno. Odprtih izmen za zapolnitev: ${open.length}.` : 'Odobreno in vpisano v urnik.');
}

/** "Zbolel sem": the shift becomes BS at once and an open shift is created for the replacement. */
export function reportSick(actorId: string, personId: string, date: ISODate, code: string): Result {
  const ctx = context();
  if (!ctx.assignments.some((a) => a.personId === personId && a.date === date && a.code === code)) return err('Izbrane izmene ni v objavljenem urniku.');
  if (date < today()) return err('Izmena je že mimo.');
  const absence: Absence = {
    id: newId('abs'), personId, type: 'BS', from: date, to: date, status: 'approved', createdAt: nowIso(),
    enteredBy: actorId !== personId ? actorId : undefined, decidedBy: actorId, decidedAt: nowIso(),
  };
  db.upsert('absences', absence);
  const open = writeAbsence(absence);
  log(actorId, SCHEDULE_CHANGE, `Bolniška: ${personName(personId)}, ${shift(date, code)} → BS. Izmena je odprta za zamenjavo.`);
  notify(changeAudience(), 'sick', `Bolniška: ${personName(personId)}, ${shift(date, code)}. Potrebna je zamenjava.`, 'odsotnosti', actorId);
  if (actorId !== personId) notify([personId], 'sick', `Vpisana je bolniška za izmeno ${shift(date, code)}.`, 'odsotnosti');
  return ok('Bolniška je vpisana. Spodaj so kandidati za zamenjavo.', open[0]?.id);
}

export function candidatesFor(o: Pick<OpenShift, 'date' | 'code' | 'fromPersonId'>): ReplacementCandidate[] {
  const ctx = context();
  return rankReplacements({ date: o.date, code: o.code, absentPersonId: o.fromPersonId }, ctx.persons, ctx.assignments, ctx.types, ctx.holidays);
}

export function sendOffers(actorId: string, openId: string, personIds: string[]): Result {
  const o = db.get('openShifts', openId);
  if (!o || o.status !== 'open') return err('Izmena ni več odprta.');
  const fresh = personIds.filter((p) => !o.offeredTo.includes(p));
  if (!fresh.length) return err('Izberi vsaj eno osebo, ki ponudbe še ni dobila.');
  db.upsert('openShifts', { ...o, offeredTo: [...o.offeredTo, ...fresh] });
  log(actorId, 'replacement.offered', `${shift(o.date, o.code)}: ponudba poslana ${fresh.length} osebam (${fresh.map(personName).join(', ')})`);
  notify(fresh, 'replacement_offer', `Nujna zamenjava: lahko prevzameš ${shift(o.date, o.code)}? Prvi, ki sprejme, dobi izmeno.`, 'odsotnosti');
  return ok(`Ponudba je poslana: ${fresh.length}. Prvi, ki sprejme, dobi izmeno.`);
}

/** The open shift came from a version that may have been replaced by a newer published one since. */
function currentPublishedId(versionId: string): string {
  const versions = db.list('versions');
  const v = versions.find((x) => x.id === versionId);
  if (!v) return versionId;
  return latestPublished(versions).find((x) => x.month === v.month && x.unit === v.unit)?.id ?? versionId;
}

export function acceptOffer(actorId: string, openId: string): Result {
  const o = db.get('openShifts', openId);
  if (!o || o.status !== 'open') return err('Izmeno je že prevzel nekdo drug.');
  const me = candidatesFor(o).find((c) => c.personId === actorId);
  if (!me?.eligible) return err(`Izmene ne moreš prevzeti: ${me?.blockers.join('; ') ?? 'nisi med kandidati'}.`);
  writePublishedChange([], [{ id: newId('as'), versionId: currentPublishedId(o.versionId), personId: actorId, date: o.date, code: o.code, post: o.post, source: 'swap' }]);
  db.upsert('openShifts', { ...o, status: 'filled', filledBy: actorId, filledAt: nowIso() });
  const why = o.reason === 'sick' ? 'BS' : 'odsotnost';
  log(actorId, SCHEDULE_CHANGE, `Zamenjava: ${formatDate(o.date)} ${o.code}: ${personName(actorId)} (namesto: ${personName(o.fromPersonId)}, ${why})`);
  notify(o.offeredTo, 'replacement_filled', `Izmena ${shift(o.date, o.code)} je že zapolnjena. Hvala za pripravljenost.`, 'odsotnosti', actorId);
  notify([o.fromPersonId, ...changeAudience()], 'schedule_change', `Zamenjava: ${shift(o.date, o.code)} prevzame ${personName(actorId)} (namesto: ${personName(o.fromPersonId)}).`, 'odsotnosti', actorId);
  return ok(`Izmena ${shift(o.date, o.code)} je tvoja in vpisana v urnik.`);
}

export function declineOffer(actorId: string, openId: string): Result {
  const o = db.get('openShifts', openId);
  if (!o) return err('Ponudbe ni več.');
  db.upsert('openShifts', { ...o, offeredTo: o.offeredTo.filter((p) => p !== actorId) });
  log(actorId, 'replacement.declined', shift(o.date, o.code));
  return ok('Ponudba je zavrnjena.');
}

/** Admin assigns the open shift directly (e.g. agreed by phone). */
export function assignOpenShift(actorId: string, openId: string, personId: string): Result {
  const o = db.get('openShifts', openId);
  if (!o || o.status !== 'open') return err('Izmena ni več odprta.');
  const c = candidatesFor(o).find((x) => x.personId === personId);
  if (!c?.eligible) return err(`Oseba izmene ne more prevzeti: ${c?.blockers.join('; ') ?? 'ni med kandidati'}.`);
  writePublishedChange([], [{ id: newId('as'), versionId: currentPublishedId(o.versionId), personId, date: o.date, code: o.code, post: o.post, source: 'swap' }]);
  db.upsert('openShifts', { ...o, status: 'filled', filledBy: personId, filledAt: nowIso() });
  log(actorId, SCHEDULE_CHANGE, `Zamenjava: ${formatDate(o.date)} ${o.code}: ${personName(personId)} (namesto: ${personName(o.fromPersonId)}; vpisal(a) ${personName(actorId)})`);
  notify([personId, o.fromPersonId, ...changeAudience()], 'schedule_change', `Zamenjava: ${shift(o.date, o.code)} prevzame ${personName(personId)}.`, 'odsotnosti', actorId);
  return ok('Izmena je dodeljena in vpisana v urnik.');
}

export function closeOpenShift(actorId: string, openId: string): Result {
  const o = db.get('openShifts', openId);
  if (!o || o.status !== 'open') return err('Izmena ni več odprta.');
  db.upsert('openShifts', { ...o, status: 'cancelled' });
  log(actorId, SCHEDULE_CHANGE, `Izmena ${shift(o.date, o.code)} (prej: ${personName(o.fromPersonId)}) ostane nezasedena.`);
  return ok('Izmena je zaprta brez zamenjave.');
}

// ---------- notifications ----------

export function markRead(id: string) {
  const n = db.get('notifications', id);
  if (n && !n.read) db.upsert('notifications', { ...n, read: true });
}
export function markAllRead(personId: string) {
  db.replace('notifications', db.list('notifications').map((n) => (n.personId === personId && !n.read ? { ...n, read: true } : n)));
}

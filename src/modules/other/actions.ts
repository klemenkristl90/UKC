// All writes of this module: swap flow, sick leave reports and replacements, notifications, audit.
// Components call these; every function re-reads the tables, checks again and returns a message for the user.
import { db, newId } from '@/data/db';
import type { Absence, Assignment, ISODate, OpenShift, Role, SickReport, SwapRequest } from '@/domain/types';
import { formatDate } from '@/domain/dates';
import { evaluateSwap, simulateSwap, type SwapContext, type SwapOp } from '@/domain/swaps';
import { absenceImpact } from '@/domain/absences';
import { earliestSickDate, overlappingReport, shiftKey } from '@/domain/sick';
import { rankReplacements, type ReplacementCandidate } from '@/domain/replacements';
import { latestPublished, nowIso, publishedAssignments, today, versionForDate } from './published';

export interface Result { ok: boolean; message: string; id?: string }
const ok = (message: string, id?: string): Result => ({ ok: true, message, id });
const err = (message: string): Result => ({ ok: false, message });

/** Plain route of the sick leave page (the old route 'odsotnosti' is kept as an alias for the shells). */
export const SICK_LINK = 'bolniska';

export function context(): SwapContext {
  return {
    assignments: publishedAssignments(db.list('versions'), db.list('assignments')),
    persons: db.list('persons'), types: db.list('shiftTypes'), rules: db.list('coverageRules'), holidays: db.list('holidays'),
    openSick: db.list('sickReports').filter((r) => r.status === 'reported'),
  };
}
export const personName = (id: string | undefined) => (id ? db.get('persons', id)?.displayName ?? id : '–');
const shift = (date: ISODate, code: string) => `${code} ${formatDate(date)}`;

/** Person ids that hold one of the roles (active accounts). */
export function staff(...roles: Role[]): string[] {
  return [...new Set(db.list('accounts').filter((a) => a.status === 'active' && roles.some((r) => a.roles.includes(r))).map((a) => a.personId))];
}
/** Only the admin is told about every change of the published schedule. The head is deliberately not. */
const changeAudience = () => staff('superadmin');

export function notify(personIds: (string | undefined)[], kind: string, text: string, link: string, except?: string) {
  const ids = [...new Set(personIds.filter((p): p is string => !!p && p !== except))];
  if (!ids.length) return;
  const createdAt = nowIso();
  db.upsert('notifications', ...ids.map((personId) => ({ id: newId('ntf'), personId, kind, text, read: false, createdAt, link })));
}
export function log(actorId: string, action: string, detail: string) {
  db.upsert('audit', { id: newId('aud'), at: nowIso(), actorId, action, detail });
}
/** Audit action of entries that form the admin's change log. */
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

/**
 * After the counterpart agreed (or took a market shift): the request goes to the admin. Nothing is approved
 * automatically; the rule check is stored on the request so the admin sees warnings before confirming.
 */
function settle(swap: SwapRequest, actorId: string): Result {
  const e = evaluateSwap(swap, context());
  const checkNote = e.reasons.length ? e.reasons.join('; ') : 'Brez opozoril: pravila so upoštevana, pokritost je enaka.';
  const waiting: SwapRequest = { ...swap, status: 'waiting_admin', checkNote };
  db.upsert('swaps', waiting);
  log(actorId, 'swap.waiting_admin', `${describeSwap(waiting)}. Preverjanje: ${checkNote}`);
  notify(staff('superadmin'), 'swap_admin', `Menjava čaka na potrditev: ${describeSwap(waiting)}.`, 'menjave', actorId);
  notify([swap.requesterId, swap.counterpartId], 'swap_waiting', `Menjava čaka na potrditev admina: ${describeSwap(waiting)}. Urnik se spremeni šele po potrditvi.`, 'menjave', actorId);
  return ok('Potrjeno. Menjava čaka na potrditev admina, urnik se spremeni šele po njegovi potrditvi.');
}

function applySwap(swap: SwapRequest, decidedBy: string, decisionNote?: string): Result {
  const published = context().assignments;
  const sim = simulateSwap(published, swap);
  if (!sim.ok) return err(sim.error ?? 'Menjave ni mogoče izvesti.');
  writePublishedChange(published.filter((a) => sim.removedIds.includes(a.id)), sim.added);
  const done: SwapRequest = { ...swap, status: 'approved', decidedBy, decidedAt: nowIso(), decisionNote: decisionNote || undefined };
  db.upsert('swaps', done);
  const lines = sim.added.map((a) => `${formatDate(a.date)} ${a.code}: ${personName(a.personId)} (namesto: ${personName(a.personId === swap.requesterId ? swap.counterpartId : swap.requesterId)})`);
  const kind = swap.type === 'swap' ? 'Menjava' : swap.type === 'takeover' ? 'Prevzem' : 'Prevzem z borze';
  log(decidedBy, SCHEDULE_CHANGE, `${kind}: ${lines.join('; ')} (potrdil(a) ${personName(decidedBy)})`);
  notify([swap.requesterId, swap.counterpartId, ...changeAudience()], 'swap_approved',
    `Menjava je potrjena in vpisana v urnik: ${lines.join('; ')}.`, 'menjave', decidedBy);
  return ok('Menjava je potrjena in vpisana v urnik.');
}

const isAdminId = (id: string) => staff('superadmin').includes(id);

/**
 * Admin changes the schedule directly from the swap grid: a request that is admin-confirmed at once,
 * written to the schedule with audit and a notification to both people. A hard-rule violation needs `force`.
 */
export function adminSwapNow(actorId: string, op: SwapOp, note: string, force = false): Result {
  if (!isAdminId(actorId)) return err('Neposredno menjavo lahko izvede samo admin.');
  const ctx = context();
  if (op.type === 'market' || !op.counterpartId) return err('Izberi osebo.');
  if (op.fromDate < today()) return err('Izmena je že mimo.');
  const e = evaluateSwap(op, ctx);
  if (!e.sim.ok) return err(e.reasons.join('; '));
  if (e.decision === 'blocked' && !force) return err(`Menjava krši pravila: ${e.reasons.join('; ')}`);
  const clash = db.list('swaps').some((s) => ACTIVE.includes(s.status) && (
    (s.requesterId === op.requesterId && s.fromDate === op.fromDate && s.fromCode === op.fromCode) ||
    (s.requesterId === op.counterpartId && s.fromDate === op.toDate && s.fromCode === op.toCode)));
  if (clash) return err('Za eno od izmen že obstaja odprta prošnja. Najprej jo zavrni ali prekliči.');
  const row: SwapRequest = {
    id: newId('swp'), type: op.type, requesterId: op.requesterId, fromDate: op.fromDate, fromCode: op.fromCode,
    counterpartId: op.counterpartId, toDate: op.type === 'swap' ? op.toDate : undefined, toCode: op.type === 'swap' ? op.toCode : undefined,
    status: 'waiting_admin', note: note.trim() || undefined, createdAt: nowIso(),
    checkNote: e.reasons.length ? e.reasons.join('; ') : undefined,
  };
  db.upsert('swaps', row);
  log(actorId, 'swap.created', `${describeSwap(row)} (admin, neposredno)`);
  return applySwap(row, actorId, note.trim() ? `Admin: ${note.trim()}` : 'Admin je menjavo izvedel neposredno iz urnika.');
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
  if (!isAdminId(actorId)) return err('Menjave lahko potrdi samo admin.');
  const s = db.get('swaps', id);
  if (!s || s.status !== 'waiting_admin') return err('Prošnja ne čaka na odločitev.');
  if (approve) return applySwap(s, actorId, reason.trim());
  if (!reason.trim()) return err('Za zavrnitev vpiši razlog.');
  db.upsert('swaps', { ...s, status: 'rejected', decidedBy: actorId, decidedAt: nowIso(), decisionNote: reason.trim() });
  log(actorId, 'swap.rejected', `${describeSwap(s)}. Razlog: ${reason.trim()}`);
  notify([s.requesterId, s.counterpartId], 'swap_rejected', `Menjava je zavrnjena: ${describeSwap(s)}. Razlog: ${reason.trim()}`, 'menjave');
  return ok('Prošnja je zavrnjena.');
}

// ---------- sick leave ----------

export function impactOf(a: Pick<Absence, 'personId' | 'type' | 'from' | 'to'>) {
  const ctx = context();
  const versions = db.list('versions');
  return absenceImpact(a, ctx.assignments, ctx.types, ctx.rules, ctx.holidays, (d) => versionForDate(versions, d));
}

/** Shifts of a person in a period of the published schedule (what a sick report would take away). */
export function shiftsInPeriod(personId: string, from: ISODate, to: ISODate): SickReport['shifts'] {
  return impactOf({ personId, type: 'BS', from, to }).dropped.map((a) => ({ date: a.date, code: a.code, post: a.post }));
}

const periodLabel = (from: ISODate, to: ISODate) => (from === to ? formatDate(from) : `${formatDate(from)}–${formatDate(to)}`);

/**
 * Unannounced sick leave goes to the admin at once. The schedule of the person stays as it is until the admin
 * confirms. The reason is never asked for, and nothing about health goes into the audit or notifications.
 */
/** Today, or yesterday for a person on a night shift that started yesterday. */
export function sickEarliest(personId: string): ISODate {
  return earliestSickDate(personId, today(), publishedAssignments(db.list('versions'), db.list('assignments')), db.list('shiftTypes'));
}

export function reportSick(actorId: string, personId: string, from: ISODate, to: ISODate): Result {
  if (!from || !to) return err('Izberi dan ali obdobje.');
  if (to < from) return err('Datum "do" je pred datumom "od".');
  if (from < sickEarliest(personId)) return err('Bolniško lahko prijaviš od danes naprej (po nočni izmeni od včeraj). Za pretekle dni se obrni na admina.');
  if (to > addDaysIso(from, 60)) return err('Obdobje je predolgo (največ 60 dni).');
  if (overlappingReport(db.list('sickReports'), personId, from, to)) return err('Za te dni je prijava že oddana in čaka na admina.');
  const shifts = shiftsInPeriod(personId, from, to);
  const row: SickReport = {
    id: newId('sick'), personId, reportedBy: actorId, from, to, shifts, status: 'reported', createdAt: nowIso(),
  };
  db.upsert('sickReports', row);
  const what = shifts.length ? `Izmene: ${shifts.map((x) => shift(x.date, x.code)).join(', ')}.` : 'V obdobju nima izmen.';
  log(actorId, 'sick.reported', `${personName(personId)}: bolniška ${periodLabel(from, to)}`);
  notify(staff('superadmin'), 'sick_reported', `Prijava bolniške: ${personName(personId)}, ${periodLabel(from, to)}. ${what} Potrebna je potrditev in zamenjava.`, SICK_LINK, actorId);
  if (actorId !== personId) notify([personId], 'sick_reported', `Admin je vpisal prijavo bolniške ${periodLabel(from, to)}.`, SICK_LINK);
  return ok('Prijava je poslana adminu. Tvoj urnik se spremeni, ko admin potrdi bolniško.', row.id);
}

const addDaysIso = (d: ISODate, n: number): ISODate => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** What the admin decides for one shift of the sick person. */
export type SickChoice =
  | { kind: 'assign'; personId: string }
  | { kind: 'offer'; personIds: string[] }
  | { kind: 'open' }
  | { kind: 'close' };

function openShiftsFor(dropped: Assignment[], absenceId: string): Map<string, OpenShift> {
  const createdAt = nowIso();
  return new Map(dropped.map((a) => [shiftKey(a), {
    id: newId('open'), versionId: a.versionId, date: a.date, code: a.code, post: a.post, fromPersonId: a.personId,
    reason: 'sick' as const, absenceId, status: 'open' as const, offeredTo: [], createdAt,
  }]));
}

/**
 * Admin confirms a report: the days of the person become BS, every dropped shift is handled as chosen
 * (assigned, offered to several people, left open or closed without a replacement). The candidate gets the shift in the
 * same step, then the person's own schedule has changed too. Shifts without a choice stay open.
 */
export function confirmSick(actorId: string, id: string, choices: Record<string, SickChoice>, note = ''): Result {
  if (!isAdminId(actorId)) return err('Bolniško lahko potrdi samo admin.');
  const r = db.get('sickReports', id);
  if (!r || r.status !== 'reported') return err('Prijava ne čaka na odločitev.');
  const impact = impactOf({ personId: r.personId, type: 'BS', from: r.from, to: r.to });
  // Check all chosen candidates before anything is written.
  for (const a of impact.dropped) {
    const c = choices[shiftKey(a)];
    if (c?.kind === 'assign') {
      const cand = candidatesFor({ date: a.date, code: a.code, fromPersonId: r.personId }).find((x) => x.personId === c.personId);
      if (!cand?.eligible) return err(`${personName(c.personId)} izmene ${shift(a.date, a.code)} ne more prevzeti: ${cand?.blockers.join('; ') ?? 'ni med kandidati'}.`);
    }
  }
  const absence: Absence = {
    id: newId('abs'), personId: r.personId, type: 'BS', from: r.from, to: r.to, status: 'approved', createdAt: r.createdAt,
    enteredBy: r.reportedBy !== r.personId ? r.reportedBy : undefined, decidedBy: actorId, decidedAt: nowIso(),
  };
  db.upsert('absences', absence);
  writePublishedChange(impact.dropped, impact.added);
  const open = openShiftsFor(impact.dropped, absence.id);
  const resolution: NonNullable<SickReport['resolution']> = [];
  const taken: Assignment[] = [];
  const lines: string[] = [];
  const rows: OpenShift[] = [];
  for (const a of impact.dropped) {
    const key = shiftKey(a);
    const c = choices[key] ?? { kind: 'open' as const };
    const o = open.get(key)!;
    if (c.kind === 'assign') {
      taken.push({ id: newId('as'), versionId: currentPublishedId(a.versionId), personId: c.personId, date: a.date, code: a.code, post: a.post, source: 'swap' });
      rows.push({ ...o, status: 'filled', filledBy: c.personId, filledAt: nowIso() });
      resolution.push({ date: a.date, code: a.code, outcome: 'replaced', replacementId: c.personId });
      lines.push(`${shift(a.date, a.code)}: ${personName(c.personId)}`);
    } else if (c.kind === 'offer' && c.personIds.length) {
      rows.push({ ...o, offeredTo: c.personIds });
      resolution.push({ date: a.date, code: a.code, outcome: 'offered', offeredTo: c.personIds });
      lines.push(`${shift(a.date, a.code)}: ponudba ${c.personIds.length} osebam`);
      notify(c.personIds, 'replacement_offer', `Nujna zamenjava: lahko prevzameš ${shift(a.date, a.code)}? Prvi, ki sprejme, dobi izmeno.`, SICK_LINK, actorId);
    } else if (c.kind === 'close') {
      resolution.push({ date: a.date, code: a.code, outcome: 'closed' });
      lines.push(`${shift(a.date, a.code)}: ostane nezasedena`);
    } else {
      rows.push(o);
      resolution.push({ date: a.date, code: a.code, outcome: 'open' });
      lines.push(`${shift(a.date, a.code)}: odprta izmena`);
    }
  }
  if (taken.length) writePublishedChange([], taken);
  if (rows.length) db.upsert('openShifts', ...rows);
  db.upsert('sickReports', { ...r, status: 'confirmed', decidedBy: actorId, decidedAt: nowIso(), decisionNote: note.trim() || undefined, resolution });
  const detail = lines.length ? ` ${lines.join('; ')}.` : '';
  log(actorId, SCHEDULE_CHANGE, `Bolniška: ${personName(r.personId)}, ${periodLabel(r.from, r.to)} → BS.${detail}`);
  notify([r.personId], 'sick_confirmed', `Bolniška ${periodLabel(r.from, r.to)} je potrjena, tvoj urnik je spremenjen (BS).`, SICK_LINK, actorId);
  for (const t of taken) notify([t.personId], 'schedule_change', `Prevzel(a) si izmeno ${shift(t.date, t.code)} (namesto: ${personName(r.personId)}). Urnik je spremenjen.`, 'moj-urnik', actorId);
  notify(changeAudience(), 'schedule_change', `Bolniška v urniku: ${personName(r.personId)}, ${periodLabel(r.from, r.to)}.${detail}`, SICK_LINK, actorId);
  const openCount = rows.filter((x) => x.status === 'open').length;
  return ok(openCount ? `Bolniška je potrjena. Odprtih izmen za zapolnitev: ${openCount}.` : 'Bolniška je potrjena in vpisana v urnik.', r.id);
}

export function rejectSick(actorId: string, id: string, reason: string): Result {
  if (!isAdminId(actorId)) return err('Bolniško lahko zavrne samo admin.');
  const r = db.get('sickReports', id);
  if (!r || r.status !== 'reported') return err('Prijava ne čaka na odločitev.');
  if (!reason.trim()) return err('Za zavrnitev vpiši razlog.');
  db.upsert('sickReports', { ...r, status: 'rejected', decidedBy: actorId, decidedAt: nowIso(), decisionNote: reason.trim() });
  log(actorId, 'sick.rejected', `${personName(r.personId)}: bolniška ${periodLabel(r.from, r.to)}`);
  notify([r.personId], 'sick_rejected', `Prijava bolniške ${periodLabel(r.from, r.to)} je zavrnjena. Razlog: ${reason.trim()}`, SICK_LINK, actorId);
  return ok('Prijava je zavrnjena.');
}

/** The reporter withdraws a report the admin has not decided yet. */
export function withdrawSick(actorId: string, id: string): Result {
  const r = db.get('sickReports', id);
  if (!r || r.status !== 'reported' || (r.reportedBy !== actorId && r.personId !== actorId)) return err('Prijave ni mogoče umakniti.');
  db.remove('sickReports', id);
  log(actorId, 'sick.withdrawn', `${personName(r.personId)}: bolniška ${periodLabel(r.from, r.to)}`);
  notify(staff('superadmin'), 'sick_withdrawn', `Prijava bolniške je umaknjena: ${personName(r.personId)}, ${periodLabel(r.from, r.to)}.`, SICK_LINK, actorId);
  return ok('Prijava je umaknjena.');
}

export function candidatesFor(o: Pick<OpenShift, 'date' | 'code' | 'fromPersonId'>): ReplacementCandidate[] {
  const ctx = context();
  return rankReplacements({ date: o.date, code: o.code, absentPersonId: o.fromPersonId }, ctx.persons, ctx.assignments, ctx.types, ctx.holidays, db.list('wishes'));
}

export function sendOffers(actorId: string, openId: string, personIds: string[]): Result {
  const o = db.get('openShifts', openId);
  if (!o || o.status !== 'open') return err('Izmena ni več odprta.');
  const fresh = personIds.filter((p) => !o.offeredTo.includes(p));
  if (!fresh.length) return err('Izberi vsaj eno osebo, ki ponudbe še ni dobila.');
  db.upsert('openShifts', { ...o, offeredTo: [...o.offeredTo, ...fresh] });
  log(actorId, 'replacement.offered', `${shift(o.date, o.code)}: ponudba poslana ${fresh.length} osebam (${fresh.map(personName).join(', ')})`);
  notify(fresh, 'replacement_offer', `Nujna zamenjava: lahko prevzameš ${shift(o.date, o.code)}? Prvi, ki sprejme, dobi izmeno.`, SICK_LINK);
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
  notify(o.offeredTo, 'replacement_filled', `Izmena ${shift(o.date, o.code)} je že zapolnjena. Hvala za pripravljenost.`, SICK_LINK, actorId);
  notify([o.fromPersonId, ...changeAudience()], 'schedule_change', `Zamenjava: ${shift(o.date, o.code)} prevzame ${personName(actorId)} (namesto: ${personName(o.fromPersonId)}).`, SICK_LINK, actorId);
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
  notify([personId, o.fromPersonId, ...changeAudience()], 'schedule_change', `Zamenjava: ${shift(o.date, o.code)} prevzame ${personName(personId)}.`, SICK_LINK, actorId);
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

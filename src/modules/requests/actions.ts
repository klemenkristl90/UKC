// Requests: the whole flow. Employee creates and submits -> administrator takes it into review ->
// approves or rejects with a comment -> the requester is notified -> an approved request is written into the
// published schedule (absences), the wishes (wanted shift, unavailability) or the record of hours (correction).
import { db, newId } from '@/data/db';
import { absenceImpact, dateRange } from '@/domain/absences';
import { nowIso } from '@/domain/clock';
import { formatDate } from '@/domain/dates';
import { REQUEST_TYPE_LABEL, validateRequest, type RequestDraft } from '@/domain/requests';
import { shiftTypeMap } from '@/domain/shiftTypes';
import type { Absence, Assignment, OpenShift, StaffRequest, Wish, WishType } from '@/domain/types';
import { log, notify, personName, staff, writePublishedChange } from '@/modules/other/actions';
import { publishedAssignments, versionForDate } from '@/modules/other/published';
import { wishId } from '@/modules/wishes/actions';
import { today } from '@/modules/schedule/today';

export type Result = { ok: true; message: string } | { ok: false; message: string; errors?: Record<string, string> };
/** Where the administrator decides (Menjave in odsotnosti, view Odsotnosti). */
export const LINK = 'odsotnosti';
/** Where the requester follows the request. */
const ownLink = (r: Pick<StaffRequest, 'type'>) => (r.type === 'shift_wish' || r.type === 'unavailable' ? 'moj-mesec' : LINK);
const period = (r: Pick<StaffRequest, 'from' | 'to'>) => (r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)}–${formatDate(r.to)}`);
export const describe = (r: StaffRequest) => `${REQUEST_TYPE_LABEL[r.type]}, ${period(r)}`;

/** Create or change an own request. `submit` hands it to the administrator; otherwise it stays a draft. */
export function saveRequest(actorId: string, draft: RequestDraft, submit: boolean, id?: string): Result {
  const errors = validateRequest(draft);
  if (Object.keys(errors).length) return { ok: false, message: 'Popravi označena polja.', errors };
  if (draft.from < today()) return { ok: false, message: 'Popravi označena polja.', errors: { from: 'Datum je že mimo.' } };
  const prev = id ? db.get('requests', id) : undefined;
  if (submit) {
    const clash = db.list('requests').find((r) => r.personId === actorId && r.id !== id && (r.status === 'submitted' || r.status === 'in_review') && r.from <= draft.to && r.to >= draft.from);
    if (clash) return { ok: false, message: `Za ta čas že čaka prošnja: ${describe(clash)}.` };
  }
  if (prev && (prev.personId !== actorId || !['draft', 'submitted'].includes(prev.status))) return { ok: false, message: 'Te zahteve ni več mogoče spreminjati.' };
  const now = nowIso();
  const r: StaffRequest = {
    id: prev?.id ?? newId('req'), personId: actorId, type: draft.type, from: draft.from, to: draft.to, description: draft.description.trim(),
    status: submit ? 'submitted' : 'draft', createdAt: prev?.createdAt ?? now, updatedAt: now,
    ...(submit ? { submittedAt: prev?.submittedAt ?? now } : {}),
    ...(draft.type === 'shift_wish' ? { shiftCode: draft.shiftCode } : {}),
    ...(draft.type === 'hours' ? { hours: draft.hours } : {}),
    ...(draft.attachmentData ? { attachmentName: draft.attachmentName, attachmentData: draft.attachmentData } : {}),
  };
  db.upsert('requests', r);
  if (submit && prev?.status !== 'submitted') {
    notify(staff('superadmin'), 'request_new', `Nova zahteva: ${personName(actorId)}, ${describe(r)}.`, LINK, actorId);
    log(actorId, 'request.submitted', `${personName(actorId)}: ${describe(r)}`);
  }
  return { ok: true, message: submit ? 'Zahteva je oddana. Administrator jo bo obravnaval.' : 'Osnutek je shranjen.' };
}

export function cancelRequest(actorId: string, id: string): Result {
  const r = db.get('requests', id);
  if (!r || r.personId !== actorId) return { ok: false, message: 'Zahteve ni.' };
  if (!['draft', 'submitted'].includes(r.status)) return { ok: false, message: 'Zahteva je že v obravnavi ali zaključena.' };
  db.upsert('requests', { ...r, status: 'cancelled', updatedAt: nowIso() });
  if (r.status === 'submitted') notify(staff('superadmin'), 'request_cancelled', `${personName(actorId)} je preklical(a) zahtevo: ${describe(r)}.`, LINK, actorId);
  return { ok: true, message: 'Zahteva je preklicana.' };
}

export function takeIntoReview(adminId: string, id: string): Result {
  const r = db.get('requests', id);
  if (!r || r.status !== 'submitted') return { ok: false, message: 'Zahteva ni v stanju Oddano.' };
  db.upsert('requests', { ...r, status: 'in_review', updatedAt: nowIso() });
  notify([r.personId], 'request_in_review', `Tvoja prošnja je v obravnavi: ${describe(r)}.`, ownLink(r), adminId);
  return { ok: true, message: 'Zahteva je v obravnavi.' };
}

const ABSENCE_OF: Partial<Record<StaffRequest['type'], { type: Absence['type']; code: string; wish: WishType }>> = {
  leave: { type: 'LD', code: 'LD', wish: 'LD' },
  sick: { type: 'BS', code: 'BS', wish: 'BS' },
  education: { type: 'SI', code: 'SI', wish: 'SI' },
  childcare: { type: 'OTHER', code: 'NEGA', wish: 'X' },
};

/** The person's published shifts inside the period of the request. */
export function shiftsInPeriod(r: Pick<StaffRequest, 'personId' | 'from' | 'to'>): Assignment[] {
  const tmap = shiftTypeMap(db.list('shiftTypes'));
  return publishedAssignments(db.list('versions'), db.list('assignments')).filter((a) => a.personId === r.personId && a.date >= r.from && a.date <= r.to && tmap.get(a.code)?.kind === 'shift');
}

/** Writes an approved request where it belongs and says what it did. */
function apply(r: StaffRequest, adminId: string): string {
  const types = db.list('shiftTypes');
  const tmap = shiftTypeMap(types);
  const abs = ABSENCE_OF[r.type];
  if (abs) {
    const versions = db.list('versions');
    const published = publishedAssignments(versions, db.list('assignments'));
    const impact = absenceImpact({ personId: r.personId, type: abs.type, from: r.from, to: r.to }, published, types, db.list('coverageRules'), db.list('holidays'), (d) => versionForDate(versions, d));
    const added: Assignment[] = impact.added.map((a) => ({ ...a, code: abs.code, id: `req_${r.personId}_${a.date}_${abs.code}` }));
    if (impact.dropped.length || added.length) writePublishedChange(impact.dropped, added);
    const freed = impact.dropped.filter((a) => tmap.get(a.code)?.kind === 'shift');
    if (freed.length) {
      const createdAt = nowIso();
      db.upsert('openShifts', ...freed.map<OpenShift>((a) => ({ id: newId('open'), versionId: a.versionId, date: a.date, code: a.code, post: a.post, fromPersonId: r.personId, reason: r.type === 'sick' ? 'sick' : 'absence', status: 'open', offeredTo: [], createdAt })));
    }
    // Days of months that are not published yet are kept as wishes, so the editor sees them when building the schedule.
    if (impact.unpublishedDays.length) db.upsert('wishes', ...impact.unpublishedDays.map<Wish>((date) => ({ id: wishId(r.personId, date), personId: r.personId, date, type: abs.wish, priority: 'must', note: `Potrjena zahteva: ${REQUEST_TYPE_LABEL[r.type]}` })));
    const parts = [];
    if (added.length) parts.push(`v objavljeni urnik vpisano ${abs.code} za ${added.length} ${added.length === 1 ? 'dan' : 'dni'}`);
    if (freed.length) parts.push(`sproščene izmene, ki čakajo na zamenjavo: ${freed.map((a) => `${a.code} ${formatDate(a.date)}`).join(', ')}`);
    if (impact.unpublishedDays.length) parts.push(`${impact.unpublishedDays.length} ${impact.unpublishedDays.length === 1 ? 'dan' : 'dni'} v še neobjavljenih mesecih vpisano med želje`);
    if (freed.length) notify(staff('superadmin', 'unit_editor'), 'coverage_gap', `Kadrovska nepokritost po odobreni odsotnosti (${personName(r.personId)}): ${freed.map((a) => `${a.code} ${formatDate(a.date)}`).join(', ')}.`, 'menjave', adminId);
    return parts.length ? parts.join('; ') : 'v tem obdobju ni bilo dni za vpis';
  }
  if (r.type === 'shift_wish' || r.type === 'unavailable') {
    const night = r.type === 'shift_wish' && !!tmap.get(r.shiftCode ?? '')?.isNight;
    const type: WishType = r.type === 'unavailable' ? 'X' : night ? 'WN' : 'WD';
    const dates = dateRange(r.from, r.to);
    db.upsert('wishes', ...dates.map<Wish>((date) => ({ id: wishId(r.personId, date), personId: r.personId, date, type, priority: 'must', note: `Potrjena zahteva${r.shiftCode ? `: ${r.shiftCode}` : ''}` })));
    // "Ne morem" on a day that already has a published shift: the shift is released and waits for a replacement,
    // otherwise the person would read "Potrjeno" and still be on the schedule.
    if (r.type === 'unavailable') {
      const freed = shiftsInPeriod(r);
      if (freed.length) {
        writePublishedChange(freed, []);
        const createdAt = nowIso();
        db.upsert('openShifts', ...freed.map<OpenShift>((a) => ({ id: newId('open'), versionId: a.versionId, date: a.date, code: a.code, post: a.post, fromPersonId: r.personId, reason: 'absence', status: 'open', offeredTo: [], createdAt })));
        notify(staff('superadmin', 'unit_editor'), 'coverage_gap', `Kadrovska nepokritost po potrjeni prošnji (${personName(r.personId)}): ${freed.map((a) => `${a.code} ${formatDate(a.date)}`).join(', ')}.`, 'menjave', adminId);
        return `dan označen kot »ne morem«; sproščene izmene, ki čakajo na zamenjavo: ${freed.map((a) => `${a.code} ${formatDate(a.date)}`).join(', ')}`;
      }
    }
    return `med želje vpisano »${type === 'X' ? 'ne morem' : night ? 'želim noč' : 'želim dan'}« za ${dates.length} ${dates.length === 1 ? 'dan' : 'dni'}`;
  }
  if (r.type === 'hours') {
    db.upsert('timeAdjustments', { id: newId('adj'), personId: r.personId, month: r.from.slice(0, 7), hours: r.hours ?? 0, note: r.description, enteredBy: adminId, createdAt: nowIso(), requestId: r.id });
    return `v evidenco ur vpisan popravek ${r.hours! > 0 ? '+' : ''}${String(r.hours).replace('.', ',')} h`;
  }
  return '';
}

export function decideRequest(adminId: string, id: string, approve: boolean, comment: string): Result {
  const r = db.get('requests', id);
  if (!r || !['submitted', 'in_review'].includes(r.status)) return { ok: false, message: 'O tej zahtevi ni več mogoče odločati.' };
  // Vodja urnika (the only administrator) confirms their own requests too; the server lets only that role decide.
  if (!approve && comment.trim().length < 3) return { ok: false, message: 'Pri zavrnitvi napiši razlog.' };
  // A confirmed month is closed: a correction of hours waits until the administrator reopens it.
  if (approve && r.type === 'hours' && db.list('monthConfirmations').some((c) => c.month === r.from.slice(0, 7))) return { ok: false, message: 'Mesec je že potrjen. Popravka ni več mogoče vpisati.' };
  const now = nowIso();
  const applied = approve ? apply(r, adminId) : undefined;
  db.upsert('requests', { ...r, status: approve ? 'approved' : 'rejected', adminComment: comment.trim() || undefined, decidedBy: adminId, decidedAt: now, updatedAt: now, ...(applied ? { applied } : {}) });
  notify([r.personId], approve ? 'request_approved' : 'request_rejected', `Prošnja ${approve ? 'je potrjena' : 'je zavrnjena'}: ${describe(r)}.${comment.trim() ? ` Odgovor: ${comment.trim()}` : ''}`, ownLink(r), adminId);
  log(adminId, approve ? 'request.approved' : 'request.rejected', `${personName(r.personId)}: ${describe(r)}${applied ? ` (${applied})` : ''}`);
  return { ok: true, message: approve ? `Zahteva je potrjena${applied ? `: ${applied}` : ''}.` : 'Zahteva je zavrnjena.' };
}

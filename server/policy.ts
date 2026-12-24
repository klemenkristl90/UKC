// Who may read and write what. Enforced on the server for every request; the screens only mirror it.
// Roles: superadmin (Vodja urnika: everything), head (Vodja UC: read-only insight into wishes, schedules, statistics), employee.
// Legacy: unit_editor keeps working for accounts that already have it; rotating counts as employee.
import { checkLeaveDay, checkOrg, checkProfile, checkRowShape } from './validate';
type Row = Record<string, any>;
export interface Me { personId: string; accountId: string; roles: string[]; editorOf: string[] }
export type Tables = Record<string, Row[]>;

export class Forbidden extends Error {}

const admin = (me: Me) => me.roles.includes('superadmin');
const editor = (me: Me) => me.roles.includes('unit_editor');
const head = (me: Me) => me.roles.includes('head');

/** Tables every approved user reads in full: code lists and calendar. */
const SHARED = new Set(['units', 'shiftTypes', 'coverageRules', 'holidays', 'periods', 'posts', 'payRates', 'monthConfirmations', 'scheduleChat']);
/** Tables where a row belongs to `personId` and only the owner (and the admin) reads it. */
const OWNED = new Set(['wishes', 'standingWishes', 'wishSubmissions', 'absences', 'sickReports', 'notifications', 'requests', 'timeAdjustments']);
const PRIVATE_PERSON_FIELDS = ['openingBalance', 'openingProposal', 'scheduleNote', 'notificationPrefs', 'annualLeaveDays', 'leaveAllocated2027', 'leaveCarryOver2026'];
/** What a person may change in their own profile. */
/** Organigram placement (orgParentId, orgOrder) is NOT in this list: only the schedule head (superadmin) writes it. */
const OWN_PROFILE_FIELDS = ['firstName', 'lastName', 'displayName', 'phone', 'avatar', 'shareContact', 'title', 'preferredContact', 'notificationPrefs', 'openingProposal'];

function visibleVersionIds(t: Tables, me: Me): Set<string> {
  return new Set((t.versions ?? []).filter((v) => v.status === 'published' || admin(me) || head(me) || (editor(me) && me.editorOf.includes(v.unit))).map((v) => v.id));
}

/** The part of the data this user may see. */
export function readable(t: Tables, me: Me): Tables {
  const out: Tables = {};
  const vis = visibleVersionIds(t, me);
  for (const [name, rows] of Object.entries(t)) {
    if (SHARED.has(name)) out[name] = rows;
    else if (name === 'persons') {
      // People whose registration is not approved yet are the administrator's business only.
      const waiting = new Set((t.accounts ?? []).filter((a) => a.status === 'pending_approval').map((a) => a.personId));
      out[name] = admin(me) ? rows : rows.filter((p) => p.id === me.personId || !waiting.has(p.id)).map((p) => {
        if (p.id === me.personId) return p;
        const c = { ...p };
        for (const f of PRIVATE_PERSON_FIELDS) delete c[f];
        if (p.shareContact === false) { delete c.phone; c.email = ''; }
        return c;
      });
    } else if (name === 'accounts') {
      // Own account in full; of colleagues only who holds which role (needed to address notifications), no e-mail.
      out[name] = admin(me) ? rows : rows.filter((a) => a.personId === me.personId || a.status === 'active')
        .map((a) => (a.personId === me.personId ? a : { id: a.id, personId: a.personId, email: '', status: 'active', roles: a.roles ?? [], editorOf: a.editorOf ?? [], createdAt: '' }));
    } else if (name === 'openShifts') {
      // Why a shift is open (e.g. sick leave) is not everybody's business: only the people it is offered to see it.
      out[name] = admin(me) || editor(me) ? rows : rows
        .filter((o) => (o.offeredTo ?? []).includes(me.personId) || o.filledBy === me.personId || o.fromPersonId === me.personId)
        .map((o) => (o.fromPersonId === me.personId ? o : { ...o, reason: undefined, absenceId: undefined, sickReportId: undefined }));
    }
    else if (name === 'messages') out[name] = rows.filter((m) => m.fromId === me.personId || m.toId === me.personId); // private: the administrator reads only their own
    else if (name === 'versions') out[name] = rows.filter((v) => vis.has(v.id));
    else if (name === 'assignments') out[name] = rows.filter((a) => vis.has(a.versionId));
    else if (name === 'payslips') out[name] = rows.filter((p) => p.personId === me.personId); // owner only, not even the admin
    else if (name === 'audit') out[name] = admin(me) ? rows : rows.filter((a) => a.actorId === me.personId);
    else if (name === 'swaps') out[name] = admin(me) ? rows : rows.filter((s) => s.requesterId === me.personId || s.counterpartId === me.personId || (s.type === 'market' && s.status === 'waiting_counterpart'));
    else if (OWNED.has(name)) {
      // Vodja UC reads wishes (not absences, which can carry health reasons, and not the private notes: stripped below).
      const all = admin(me) || (editor(me) && ['wishes', 'standingWishes', 'wishSubmissions', 'absences'].includes(name))
        || (head(me) && ['wishes', 'standingWishes', 'wishSubmissions'].includes(name));
      let list = all ? rows : rows.filter((r) => r.personId === me.personId);
      // The private note of a wish submission is for its owner and the administrator only.
      if (!admin(me)) list = list.map((r) => (r.personId === me.personId ? r : { ...r, freeText: undefined, note: undefined, decisionNote: undefined }));
      out[name] = list;
    } else out[name] = admin(me) ? rows : [];
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Checks one row write. `prev` is the stored row (undefined = insert), `row` the incoming one (undefined = delete).
 * Returns the row to store (possibly narrowed to the fields the user may change) or throws Forbidden.
 */
/** Kinds of notification a person may send to others: the notices of their own actions (swaps, requests, sick leave, wishes). No free-form kinds. */
export const EMPLOYEE_KINDS = new Set(['swap_request', 'swap_admin', 'swap_waiting', 'swap_approved', 'swap_rejected', 'swap_cancelled', 'sick_reported', 'sick_withdrawn', 'replacement_filled', 'replacement_offer', 'schedule_change', 'wish_change_request', 'wish_changed', 'request_new', 'request_cancelled', 'opening_proposed', 'info']);
const FILE = /^data:(application\/pdf|image\/(png|jpeg));base64,[A-Za-z0-9+/=]+$/;
/** Size and shape limits of one row, the same for everybody: nothing can grow the data without bound. */
function checkSize(table: string, row: Row, no: (why: string) => never) {
  for (const [k, v] of Object.entries(row)) {
    if (k === 'attachmentData' || k === 'fileData') {
      if (v != null && (typeof v !== 'string' || v.length > 1_400_000 || !FILE.test(v))) no('Priloga mora biti PDF ali slika do 1 MB.');
    } else if (typeof v === 'string' && v.length > 4000) no('Besedilo je predolgo.');
  }
  if (JSON.stringify(row).length > (table === 'payslips' || table === 'requests' ? 1_500_000 : 60_000)) no('Zapis je prevelik.');
}

export function guard(table: string, prev: Row | undefined, row: Row | undefined, me: Me, t: Tables, planned?: Map<string, Row>, today?: string): Row | undefined {
  const no = (why: string): never => { throw new Forbidden(why); };
  const mine = (r: Row | undefined) => !r || r.personId === me.personId;

  if (row && prev && row.id !== prev.id) return no('Oznake zapisa ni mogoče spremeniti.');
  if (row) { checkSize(table, row, no); checkRowShape(table, row, no); checkLeaveDay(table, prev, row, no, table === 'assignments' ? (t.assignments ?? []) : undefined); if (table === 'persons') checkOrg(prev, row, t.persons ?? [], no); }
  if (table === 'payslips') return mine(prev) && mine(row) ? row : no('Plačilne liste ureja samo lastnik.');

  if (table === 'accounts' && row) {
    // An account never moves to another person: that would open that person's private data.
    if (prev && row.personId !== prev.personId) return no('Računa ni mogoče prenesti na drugo osebo.');
    if (!prev && (t.accounts ?? []).some((a) => a.personId === row.personId)) return no('Ta oseba že ima račun.');
  }

  if (table === 'scheduleChat') return guardChat(prev, row, me);
  if (table === 'messages') return guardMessage(prev, row, me, t);

  if (admin(me)) {
    // A person with a sign-in is never deleted from the people list: the account would be left without a person and nobody could sign in.
    if (table === 'persons' && prev && !row && ((t.accounts ?? []).some((a) => a.personId === prev.id) || prev.id === me.personId)) return no('Osebe z računom ni mogoče izbrisati. Najprej onemogoči račun.');
    if (table === 'accounts' && prev && (prev.roles ?? []).includes('superadmin') && prev.status === 'active'
      && (!row || !(row.roles ?? []).includes('superadmin') || row.status !== 'active')
      && !(t.accounts ?? []).some((a) => a.id !== prev.id && a.status === 'active' && (a.roles ?? []).includes('superadmin'))) return no('V sistemu mora ostati vsaj en aktiven vodja urnika.');
    if (table === 'accounts' && (prev ?? row)!.personId === me.personId) {
      // Nobody raises their own role or approves themselves, the administrator included.
      if (!prev || !row) return no('Svojega računa ne moreš ustvariti ali izbrisati.');
      if (!same(prev.roles, row.roles) || prev.status !== row.status || !same(prev.editorOf, row.editorOf)) return no('Svoje vloge in stanja računa ne moreš spreminjati.');
    }
    // Vodja urnika may confirm their own requests (decision 24. 12. 2026); Vodja UC and employees never reach this branch.
    return row;
  }

  switch (table) {
    case 'persons': {
      if (!prev || !row || prev.id !== me.personId) return no('Urejaš lahko samo svoj profil.');
      const next = { ...prev };
      for (const f of OWN_PROFILE_FIELDS) if (f in row) next[f] = row[f]; else delete next[f];
      // The proposed opening balance is two plain numbers; whether it was rejected is the administrator's word.
      const op = next.openingProposal;
      if (op !== undefined) {
        const okNum = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
        if (!op || !/^\d{4}-\d{2}$/.test(String(op.month)) || !okNum(op.leaveDays, 0, 120) || !okNum(op.hours, -2000, 2000)) return no('Začetno stanje ni veljavno.');
        next.openingProposal = { month: op.month, leaveDays: op.leaveDays, hours: op.hours, at: String(op.at ?? '').slice(0, 30) };
      }
      checkProfile(prev, next, t.persons ?? [], no);
      return next;
    }
    case 'wishes': case 'standingWishes': case 'wishSubmissions': {
      if (!mine(prev) || !mine(row)) return no('Urejaš lahko samo svoje želje.');
      const day = today ?? new Date().toISOString().slice(0, 10);
      const periodOf = (month: string) => (t.periods ?? []).find((p) => p.month === month);
      /** The deadline day still counts as open. After it, only a month the administrator unlocked (submission back to draft with `unlockedAt`) may be edited. */
      const pastDeadline = (month: string) => { const p = periodOf(month); return !!p && p.status === 'collecting' && typeof p.wishDeadline === 'string' && day > p.wishDeadline; };
      const unlocked = (r: Row | undefined) => !!r && r.status === 'draft' && !!r.unlockedAt;
      if (table === 'wishes') {
        // After the administrator closes the month, wishes change only through a request.
        const closed = (r: Row | undefined) => !!r && typeof r.date === 'string' && (t.periods ?? []).some((p) => p.month === r.date.slice(0, 7) && p.status !== 'collecting');
        if (closed(prev) || closed(row)) return no('Zbiranje želja za ta mesec je zaključeno. Oddaj prošnjo po roku.');
        for (const r of [prev, row]) {
          if (!r || typeof r.date !== 'string') continue;
          const month = r.date.slice(0, 7);
          const sub = (t.wishSubmissions ?? []).find((s) => s.personId === me.personId && s.month === month);
          if (sub?.status === 'submitted') return no('Želje za ta mesec so oddane. Najprej jih odkleni.');
          if (pastDeadline(month) && !unlocked(sub)) return no('Rok za oddajo želj je potekel. Oddaj prošnjo po roku.');
        }
      }
      if (table === 'wishSubmissions') {
        // Nobody unlocks or submits after the deadline on their own; the administrator's unlock (status draft + unlockedAt) is what reopens the month.
        for (const r of [prev, row]) if (r && typeof r.month === 'string' && pastDeadline(r.month) && !unlocked(prev)) return no('Rok za oddajo želj je potekel. Oddaj prošnjo po roku.');
        if (row && row.month !== prev?.month && prev) return no('Meseca oddaje ni mogoče spremeniti.');
      }
      return row;
    }
    case 'absences':
      if (!mine(prev) || !mine(row)) return no('Urejaš lahko samo svoje odsotnosti.');
      if (prev && prev.status !== 'requested') return no('O tej odsotnosti je že odločeno.');
      if (row && row.status !== 'requested') return no('Odsotnost potrdi administrator.');
      return row;
    case 'sickReports':
      if (!mine(prev) || !mine(row)) return no('Prijaviš lahko samo svojo bolniško.');
      if (prev && prev.status !== 'reported') return no('O tej bolniški je že odločeno.');
      if (row && row.status !== 'reported') return no('Bolniško potrdi administrator.');
      return row;
    case 'requests': {
      if (!mine(prev) || !mine(row)) return no('Urejaš lahko samo svoje zahteve.');
      if (prev && !['draft', 'submitted'].includes(prev.status)) return no('Zahteva je že v obravnavi ali zaključena.');
      if (row && !['draft', 'submitted', 'cancelled'].includes(row.status)) return no('O zahtevi odloča administrator.');
      if (row && (row.adminComment !== prev?.adminComment || row.decidedBy !== prev?.decidedBy || row.applied !== prev?.applied)) return no('Odgovor vpiše administrator.');
      return row;
    }
    case 'swaps': {
      const frozen = ['id', 'type', 'requesterId', 'fromDate', 'fromCode', 'toDate', 'toCode', 'createdAt'];
      if (!row) return prev && prev.requesterId === me.personId && prev.status !== 'approved' ? row : no('Menjavo lahko umakne samo predlagatelj.');
      if (!prev) {
        // A new proposal always starts by waiting for the other side; nobody can file one as already agreed.
        if (row.requesterId !== me.personId || row.status !== 'waiting_counterpart' || row.decidedBy || row.checkNote) return no('Menjavo predlagaš samo zase; najprej jo potrdi druga stran.');
        if (row.type === 'market' ? row.counterpartId : !row.counterpartId || row.counterpartId === me.personId) return no('Izberi sodelavca za menjavo.');
        return row;
      }
      if (prev.status !== 'waiting_counterpart' && prev.status !== 'waiting_admin') return no('Menjava je že zaključena.');
      if (frozen.some((f) => !same(prev[f], row[f]))) return no('Izmene v predlogu ni mogoče spremeniti.');
      const requester = prev.requesterId === me.personId;
      const counterpart = prev.counterpartId === me.personId;
      const takesMarket = prev.type === 'market' && !prev.counterpartId && prev.status === 'waiting_counterpart' && row.counterpartId === me.personId && !requester;
      if (!takesMarket && row.counterpartId !== prev.counterpartId) return no('Druge strani menjave ni mogoče zamenjati.');
      if (row.status === prev.status) return requester || counterpart || takesMarket ? row : no('Ta menjava ni tvoja.');
      if (row.status === 'cancelled' && requester) return row;
      if (prev.status === 'waiting_counterpart' && counterpart && (row.status === 'waiting_admin' || row.status === 'rejected')) return row;
      if (takesMarket && row.status === 'waiting_admin') return row;
      return no(row.status === 'approved' ? 'Menjavo potrdi administrator.' : 'Te spremembe menjave ne moreš narediti.');
    }
    case 'notifications':
      if (!prev) {
        // People notify each other about their own actions (a swap proposal, a request). Plain short text only,
        // marked with the sender, so it cannot pose as a message of the system or carry a link.
        if (!row || typeof row.text !== 'string' || row.text.length > 400 || /https?:|www\.|:\/\//i.test(row.text)) return no('Obvestilo ni veljavno.');
        if (typeof row.kind !== 'string' || !EMPLOYEE_KINDS.has(row.kind) || (row.link !== undefined && !/^[a-z-]{1,30}$/.test(String(row.link)))) return no('Obvestilo ni veljavno.');
        if (!(t.persons ?? []).some((p) => p.id === row.personId)) return no('Prejemnika ni.');
        return { id: row.id, personId: row.personId, kind: row.kind, text: row.text, link: row.link, read: false, createdAt: row.createdAt, fromId: me.personId };
      }
      if (prev.personId !== me.personId || !mine(row)) return no('Obvestila drugih niso tvoja.');
      return row ? { ...prev, read: !!row.read } : row;
    case 'audit':
      return !prev && row && row.actorId === me.personId ? row : no('Revizijske sledi ni mogoče spreminjati.');
    case 'openShifts': {
      if (editor(me)) return row;
      if (!prev || !row) return no('Odprte izmene ureja administrator.');
      if (!(prev.offeredTo ?? []).includes(me.personId) || prev.status !== 'open') return no('Ta izmena ti ni bila ponujena.');
      // Two things only: take the shift for myself, or decline (leave the list). The offer to others stays.
      if (row.status === 'filled' && row.filledBy === me.personId) return { ...prev, status: 'filled', filledBy: me.personId, filledAt: row.filledAt };
      if (row.status === 'open' && !row.filledBy && !(row.offeredTo ?? []).includes(me.personId)) return { ...prev, offeredTo: (prev.offeredTo as string[]).filter((id) => id !== me.personId) };
      return no('Izmeno lahko prevzameš zase ali ponudbo zavrneš.');
    }
    case 'versions': case 'assignments': {
      // `planned` holds versions written earlier in the same request (a new draft and its rows arrive together).
      const versionOf = (id: string) => planned?.get(id) ?? (t.versions ?? []).find((v) => v.id === id);
      const unitOf = (r: Row | undefined) => (r ? (table === 'versions' ? r.unit : versionOf(r.versionId)?.unit) : undefined);
      const units = [unitOf(prev), unitOf(row)].filter(Boolean) as string[];
      if (editor(me) && units.length && units.every((u) => me.editorOf.includes(u))) return row;
      // An employee may take a shift that was offered to them: one own row in a published schedule.
      if (table === 'assignments' && row && !prev && row.personId === me.personId && row.source === 'swap') {
        const offered = (t.openShifts ?? []).some((o) => o.status === 'open' && o.date === row.date && o.code === row.code && (o.offeredTo ?? []).includes(me.personId));
        const version = (t.versions ?? []).find((v) => v.id === row.versionId);
        const taken = (t.assignments ?? []).some((a) => a.versionId === row.versionId && a.personId === me.personId && a.date === row.date);
        if (offered && version?.status === 'published' && !taken) return { id: row.id, versionId: row.versionId, personId: me.personId, date: row.date, code: row.code, post: row.post, source: 'swap' };
      }
      return no('Urnik ureja administrator ali urednik enote.');
    }
    case 'periods': {
      // The schedule maker publishes: the month then counts as published. Opening and locking months stays with the administrator.
      // Only for a month where a version of a unit they edit is published (the request may carry that version too).
      const ownPublished = [...(t.versions ?? []), ...(planned?.values() ?? [])].some((v) => v.month === row?.month && v.status === 'published' && me.editorOf.includes(v.unit));
      if (editor(me) && row && prev && ownPublished && row.status === 'published' && same({ ...prev, status: 'published' }, row)) return row;
      return no('Obdobja ureja administrator.');
    }
    default:
      return no('Za to spremembo nimaš pravic.');
  }
}

/** Chat under the schedule: everybody reads it; each person writes and removes only their own items; the administrator may remove any (moderation). */
const CHAT_EMOJI = ['👍', '❤️', '😂', '🙏', '👏', '😮', '😢', '🎉'];
function guardChat(prev: Row | undefined, row: Row | undefined, me: Me): Row | undefined {
  const no = (why: string): never => { throw new Forbidden(why); };
  if (!row) return prev && (prev.personId === me.personId || admin(me)) ? row : no('Izbrišeš lahko samo svoje.');
  if (prev) {
    // Comments are immutable; a reaction never changes at all.
    return no('Objavljenega komentarja ni mogoče spreminjati.');
  }
  if (row.personId !== me.personId) return no('Pišeš lahko samo v svojem imenu.');
  if (typeof row.scope !== 'string' || !/^\d{4}-\d{2}\|[A-Z]{2,5}$/.test(row.scope)) return no('Neveljaven urnik.');
  if (row.kind === 'comment') {
    const text = typeof row.text === 'string' ? row.text.trim() : '';
    if (!text || text.length > 500) return no('Komentar naj ima od 1 do 500 znakov.');
    return { id: row.id, kind: 'comment', scope: row.scope, personId: me.personId, createdAt: row.createdAt, text, replyTo: row.replyTo };
  }
  if (row.kind === 'reaction') {
    if (!CHAT_EMOJI.includes(row.emoji) || typeof row.targetId !== 'string' || row.targetId.length > 80) return no('Neveljavna reakcija.');
    if (row.id !== `rx|${row.targetId}|${row.emoji}|${me.personId}`) return no('Neveljavna reakcija.');
    return { id: row.id, kind: 'reaction', scope: row.scope, personId: me.personId, createdAt: row.createdAt, targetId: row.targetId, emoji: row.emoji };
  }
  return no('Neveljaven vnos.');
}

/** Private messages: nobody writes in another's name, nobody edits or deletes (the administrator included); the recipient only marks as read. */
function guardMessage(prev: Row | undefined, row: Row | undefined, me: Me, t: Tables): Row | undefined {
  const no = (why: string): never => { throw new Forbidden(why); };
  if (!row) return no('Sporočil ni mogoče brisati.');
  if (prev) {
    // Only the two people take part: the recipient marks it read, both set their own reaction, nothing else changes.
    if (prev.toId !== me.personId && prev.fromId !== me.personId) return no('Sporočilo ni tvoje.');
    const { readAt: pr, reactions: px, ...a } = prev; const { readAt, reactions: rx, ...b } = row;
    if (!same(a, b)) return no('Sporočila ni mogoče spreminjati.');
    let next: Row = { ...prev };
    if (!same(pr, readAt)) {
      if (prev.toId !== me.personId || pr !== undefined) return no('Sporočilo lahko označi kot prebrano samo prejemnik.');
      if (typeof readAt !== 'string' || readAt.length > 40 || Number.isNaN(Date.parse(readAt))) return no('Neveljaven čas branja.');
      next.readAt = readAt;
    }
    if (!same(px, rx)) {
      const old: Record<string, string> = px && typeof px === 'object' ? px : {};
      const nw: Record<string, string> = rx && typeof rx === 'object' && !Array.isArray(rx) ? rx : {};
      for (const k of new Set([...Object.keys(old), ...Object.keys(nw)])) {
        if (k !== me.personId && old[k] !== nw[k]) return no('Reakcijo lahko spremeniš samo svojo.');
      }
      const mine = nw[me.personId];
      if (mine !== undefined && !CHAT_EMOJI.includes(mine)) return no('Neveljavna reakcija.');
      const out: Record<string, string> = { ...old };
      if (mine === undefined) delete out[me.personId]; else out[me.personId] = mine;
      if (Object.keys(out).length) next.reactions = out; else delete next.reactions;
    }
    return next;
  }
  if (row.fromId !== me.personId) return no('Pišeš lahko samo v svojem imenu.');
  if (row.readAt !== undefined || row.reactions !== undefined) return no('Novo sporočilo je brez branja in reakcij.');
  if (typeof row.toId !== 'string' || row.toId === me.personId) return no('Sporočila ne moreš poslati sebi.');
  if (!(t.persons ?? []).some((p) => p.id === row.toId && p.active !== false)) return no('Prejemnik ne obstaja.');
  const text = typeof row.text === 'string' ? row.text.trim() : '';
  if (!text || text.length > 1000) return no('Sporočilo naj ima od 1 do 1000 znakov.');
  if (typeof row.createdAt !== 'string' || Number.isNaN(Date.parse(row.createdAt))) return no('Neveljaven čas.');
  return { id: row.id, fromId: me.personId, toId: row.toId, text, createdAt: row.createdAt };
}

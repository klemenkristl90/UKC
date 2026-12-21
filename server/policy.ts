// Who may read and write what. Enforced on the server for every request; the screens only mirror it.
// Roles: superadmin (administrator), unit_editor (vodja / izdelovalec urnika), head, employee, rotating.
type Row = Record<string, any>;
export interface Me { personId: string; accountId: string; roles: string[]; editorOf: string[] }
export type Tables = Record<string, Row[]>;

export class Forbidden extends Error {}

const admin = (me: Me) => me.roles.includes('superadmin');
const editor = (me: Me) => me.roles.includes('unit_editor');
const head = (me: Me) => me.roles.includes('head');

/** Tables every approved user reads in full: code lists and calendar. */
const SHARED = new Set(['units', 'shiftTypes', 'coverageRules', 'holidays', 'periods', 'posts', 'openShifts', 'payRates', 'monthConfirmations']);
/** Tables where a row belongs to `personId` and only the owner (and the admin) reads it. */
const OWNED = new Set(['wishes', 'standingWishes', 'wishSubmissions', 'absences', 'sickReports', 'notifications', 'requests', 'timeAdjustments']);
const PRIVATE_PERSON_FIELDS = ['openingBalance', 'scheduleNote', 'notificationPrefs', 'annualLeaveDays'];
/** What a person may change in their own profile. */
const OWN_PROFILE_FIELDS = ['firstName', 'lastName', 'displayName', 'phone', 'avatar', 'shareContact', 'title', 'preferredContact', 'notificationPrefs'];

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
      out[name] = admin(me) ? rows : rows.map((p) => {
        if (p.id === me.personId) return p;
        const c = { ...p };
        for (const f of PRIVATE_PERSON_FIELDS) delete c[f];
        if (p.shareContact === false) { delete c.phone; c.email = ''; }
        return c;
      });
    } else if (name === 'accounts') out[name] = admin(me) ? rows : rows.filter((a) => a.personId === me.personId);
    else if (name === 'versions') out[name] = rows.filter((v) => vis.has(v.id));
    else if (name === 'assignments') out[name] = rows.filter((a) => vis.has(a.versionId));
    else if (name === 'payslips') out[name] = rows.filter((p) => p.personId === me.personId); // owner only, not even the admin
    else if (name === 'audit') out[name] = admin(me) ? rows : rows.filter((a) => a.actorId === me.personId);
    else if (name === 'swaps') out[name] = admin(me) ? rows : rows.filter((s) => s.requesterId === me.personId || s.counterpartId === me.personId || (s.type === 'market' && s.status === 'waiting_counterpart'));
    else if (OWNED.has(name)) {
      const all = admin(me) || (editor(me) && ['wishes', 'standingWishes', 'wishSubmissions', 'absences'].includes(name));
      let list = all ? rows : rows.filter((r) => r.personId === me.personId);
      // The private note of a wish submission is for its owner and the administrator only.
      if (name === 'wishSubmissions' && !admin(me)) list = list.map((r) => (r.personId === me.personId ? r : { ...r, freeText: undefined }));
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
export function guard(table: string, prev: Row | undefined, row: Row | undefined, me: Me, t: Tables): Row | undefined {
  const no = (why: string): never => { throw new Forbidden(why); };
  const mine = (r: Row | undefined) => !r || r.personId === me.personId;

  if (table === 'payslips') return mine(prev) && mine(row) ? row : no('Plačilne liste ureja samo lastnik.');

  if (admin(me)) {
    if (table === 'accounts' && (prev ?? row)!.personId === me.personId) {
      // Nobody raises their own role or approves themselves, the administrator included.
      if (!prev || !row) return no('Svojega računa ne moreš ustvariti ali izbrisati.');
      if (!same(prev.roles, row.roles) || prev.status !== row.status || !same(prev.editorOf, row.editorOf)) return no('Svoje vloge in stanja računa ne moreš spreminjati.');
    }
    // Nobody approves their own request.
    if (table === 'requests' && row && row.personId === me.personId && ['approved', 'rejected', 'in_review'].includes(row.status) && prev?.status !== row.status) return no('Svoje zahteve ne moreš potrditi sam(a).');
    return row;
  }

  switch (table) {
    case 'persons': {
      if (!prev || !row || prev.id !== me.personId) return no('Urejaš lahko samo svoj profil.');
      const next = { ...prev };
      for (const f of OWN_PROFILE_FIELDS) if (f in row) next[f] = row[f]; else delete next[f];
      return next;
    }
    case 'wishes': case 'standingWishes': case 'wishSubmissions':
      return mine(prev) && mine(row) ? row : no('Urejaš lahko samo svoje želje.');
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
      if (row && (row.adminComment !== prev?.adminComment || row.decidedBy !== prev?.decidedBy)) return no('Odgovor vpiše administrator.');
      return row;
    }
    case 'swaps': {
      const involved = (r: Row) => r.requesterId === me.personId || r.counterpartId === me.personId;
      if (!row) return prev && prev.requesterId === me.personId && prev.status !== 'approved' ? row : no('Menjavo lahko umakne samo predlagatelj.');
      if (!prev) return row.requesterId === me.personId && row.status !== 'approved' ? row : no('Menjavo predlagaš samo zase; potrdi jo administrator.');
      const open = prev.type !== 'swap' && prev.status === 'waiting_counterpart' && !prev.counterpartId;
      if (!(involved(prev) || open) || !involved(row)) return no('Ta menjava ni tvoja.');
      if (['approved', 'rejected', 'cancelled'].includes(prev.status)) return no('Menjava je že zaključena.');
      if (row.status === 'approved') return no('Menjavo potrdi administrator.');
      if (row.requesterId !== prev.requesterId || row.fromDate !== prev.fromDate || row.fromCode !== prev.fromCode) return no('Izmene v predlogu ni mogoče spremeniti.');
      return row;
    }
    case 'notifications':
      if (!prev) return row; // anyone may send a notification (e.g. to the administrators)
      return prev.personId === me.personId && mine(row) ? row : no('Obvestila drugih niso tvoja.');
    case 'audit':
      return !prev && row && row.actorId === me.personId ? row : no('Revizijske sledi ni mogoče spreminjati.');
    case 'openShifts': {
      if (editor(me)) return row;
      if (!prev || !row) return no('Odprte izmene ureja administrator.');
      if (!(prev.offeredTo ?? []).includes(me.personId) || prev.status !== 'open') return no('Ta izmena ti ni bila ponujena.');
      if (row.filledBy && row.filledBy !== me.personId) return no('Izmeno lahko prevzameš samo zase.');
      return { ...prev, status: row.status, filledBy: row.filledBy, filledAt: row.filledAt, offeredTo: (prev.offeredTo as string[]).filter((id) => (row.offeredTo ?? []).includes(id)) };
    }
    case 'versions': case 'assignments': {
      const unitOf = (r: Row | undefined) => (r ? (table === 'versions' ? r.unit : (t.versions ?? []).find((v) => v.id === r.versionId)?.unit) : undefined);
      const units = [unitOf(prev), unitOf(row)].filter(Boolean) as string[];
      if (editor(me) && units.length && units.every((u) => me.editorOf.includes(u))) return row;
      // An employee may take a shift that was offered to them: one own row in a published schedule.
      if (table === 'assignments' && row && !prev && row.personId === me.personId && row.source === 'swap') {
        const offered = (t.openShifts ?? []).some((o) => o.status === 'open' && o.date === row.date && o.code === row.code && (o.offeredTo ?? []).includes(me.personId));
        if (offered) return row;
      }
      return no('Urnik ureja administrator ali urednik enote.');
    }
    default:
      return no('Za to spremembo nimaš pravic.');
  }
}

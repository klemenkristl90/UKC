// All writes of the auth module. Every approval, role change and deactivation leaves an audit entry.
import { audit, db, newId } from '@/data/db';
import {
  buildPerson, CATEGORY_LABELS, defaultRole, isValidAvatar, normalizeEmail, ROLE_LABELS, type ImportRow, type PersonInput,
} from '@/domain/accounts';
import { nowIso } from '@/domain/clock';
import { normalizeRoles } from '@/domain/permissions';
import type { Person, PersonCategory, Role, UnitId, UserAccount } from '@/domain/types';

type NewPerson = PersonInput & { category: PersonCategory };

const now = nowIso;
const nameOf = (personId: string) => db.get('persons', personId)?.displayName ?? personId;
const rolesText = (roles: Role[], editorOf: UnitId[]) =>
  (roles.map((r) => ROLE_LABELS[r]).join(', ') || 'brez vlog') + (editorOf.length ? ` (enote: ${editorOf.join(', ')})` : '');

/** Self-registration: the account waits for the admin, the person is inactive until approved. */
export function registerSelf(input: NewPerson): UserAccount {
  const person = buildPerson(newId('p'), input, false);
  const account: UserAccount = {
    id: newId('acc'), personId: person.id, email: person.email, status: 'pending_approval',
    roles: [defaultRole(person.category)], editorOf: [], createdAt: now(),
  };
  db.upsert('persons', person);
  db.upsert('accounts', account);
  audit(person.id, 'user.registered', `${person.displayName} (${CATEGORY_LABELS[person.category]}, ${person.employmentPct} %) čaka na odobritev`);
  // Tell the admins in the bell; until now a new registration was only visible on the Users page.
  const admins = db.list('accounts').filter((a) => a.status === 'active' && a.roles.includes('superadmin')).map((a) => a.personId);
  if (admins.length) {
    const createdAt = now();
    db.upsert('notifications', ...admins.map((personId) => ({
      id: newId('ntf'), personId, kind: 'user_registered', read: false, createdAt, link: 'uporabniki',
      text: `Nova registracija čaka na odobritev: ${person.displayName} (${CATEGORY_LABELS[person.category]}).`,
    })));
  }
  return account;
}

export function invitePerson(actorId: string, input: NewPerson, roles: Role[], editorOf: UnitId[]): UserAccount {
  const person = buildPerson(newId('p'), input, true);
  const r = normalizeRoles(roles.length ? roles : [defaultRole(person.category)], editorOf);
  const account: UserAccount = {
    id: newId('acc'), personId: person.id, email: person.email, status: 'invited',
    roles: r.roles, editorOf: r.editorOf, createdAt: now(), invitedBy: actorId,
  };
  db.upsert('persons', person);
  db.upsert('accounts', account);
  audit(actorId, 'user.invited', `${person.displayName}: ${rolesText(r.roles, r.editorOf)}`);
  return account;
}

/** Valid rows of a pasted list become people with invited accounts. */
export function importPeople(actorId: string, rows: ImportRow[]): number {
  const persons: Person[] = [];
  const accounts: UserAccount[] = [];
  for (const row of rows) {
    if (!row.category || row.errors.length) continue;
    const person = buildPerson(newId('p'), { ...row, category: row.category }, true);
    persons.push(person);
    accounts.push({
      id: newId('acc'), personId: person.id, email: person.email, status: 'invited',
      roles: [defaultRole(person.category)], editorOf: [], createdAt: now(), invitedBy: actorId,
    });
  }
  if (!persons.length) return 0;
  db.upsert('persons', ...persons);
  db.upsert('accounts', ...accounts);
  audit(actorId, 'user.imported', `Uvoz seznama, število oseb: ${persons.length} (${persons.map((p) => p.displayName).join(', ')})`);
  return persons.length;
}

export function approveRegistration(actorId: string, account: UserAccount) {
  const person = db.get('persons', account.personId);
  if (person) db.upsert('persons', { ...person, active: true });
  db.upsert('accounts', { ...account, status: 'active', rejected: false, decidedBy: actorId, decidedAt: now() });
  audit(actorId, 'user.approved', `Registracija odobrena: ${nameOf(account.personId)}`);
}

export function rejectRegistration(actorId: string, account: UserAccount) {
  db.upsert('accounts', { ...account, status: 'disabled', rejected: true, decidedBy: actorId, decidedAt: now() });
  audit(actorId, 'user.rejected', `Registracija zavrnjena: ${nameOf(account.personId)}`);
}

/** The invited person opened the link from the invitation. */
export function acceptInvitation(account: UserAccount) {
  db.upsert('accounts', { ...account, status: 'active' });
  audit(account.personId, 'user.invitation_accepted', `${nameOf(account.personId)} je sprejel(a) povabilo`);
}

export function deactivate(actorId: string, account: UserAccount) {
  const person = db.get('persons', account.personId);
  const wasInvited = account.status === 'invited';
  if (person) db.upsert('persons', { ...person, active: false });
  db.upsert('accounts', { ...account, status: 'disabled', rejected: false });
  audit(actorId, wasInvited ? 'user.invitation_cancelled' : 'user.deactivated',
    `${wasInvited ? 'Povabilo preklicano' : 'Račun deaktiviran'}: ${nameOf(account.personId)}`);
}

export function reactivate(actorId: string, account: UserAccount) {
  const person = db.get('persons', account.personId);
  if (person) db.upsert('persons', { ...person, active: true });
  db.upsert('accounts', { ...account, status: 'active', rejected: false });
  audit(actorId, 'user.reactivated', `Račun ponovno aktiviran: ${nameOf(account.personId)}`);
}

/** Admin edit of a person and their account. Role and employment changes are audited separately. */
export function saveAdminEdit(actorId: string, before: { person: Person; account: UserAccount }, person: Person, roles: Role[], editorOf: UnitId[]) {
  const r = normalizeRoles(roles, editorOf);
  const next: Person = { ...person, displayName: `${person.firstName.trim()} ${person.lastName.trim()}`.trim(), email: normalizeEmail(person.email) };
  db.upsert('persons', next);
  db.upsert('accounts', { ...before.account, email: next.email, roles: r.roles, editorOf: r.editorOf });

  const oldRoles = rolesText(before.account.roles, before.account.editorOf), newRoles = rolesText(r.roles, r.editorOf);
  if (oldRoles !== newRoles) audit(actorId, 'user.roles_changed', `${next.displayName}: ${oldRoles} → ${newRoles}`);

  const b = before.person;
  const changes: string[] = [];
  if (b.category !== next.category) changes.push(`kategorija ${CATEGORY_LABELS[b.category]} → ${CATEGORY_LABELS[next.category]}`);
  if (b.employmentPct !== next.employmentPct) changes.push(`delež ${b.employmentPct} % → ${next.employmentPct} %`);
  if (b.units.join() !== next.units.join()) changes.push(`enote ${b.units.join(', ') || 'brez'} → ${next.units.join(', ') || 'brez'}`);
  if (b.independent !== next.independent) changes.push(next.independent ? 'dela samostojno' : 'dela nesamostojno');
  if ((b.mentorId ?? '') !== (next.mentorId ?? '')) changes.push(`mentor ${next.mentorId ? nameOf(next.mentorId) : 'brez'}`);
  if (changes.length) audit(actorId, 'user.employment_changed', `${next.displayName}: ${changes.join('; ')}`);
  if (b.email !== next.email || b.firstName !== next.firstName || b.lastName !== next.lastName) {
    audit(actorId, 'user.contact_changed', `${next.displayName}: admin je spremenil osebne podatke`);
  }
}

/** The person edits their own contact data; the account e-mail (sign-in address) follows. */
export function saveOwnProfile(person: Person) {
  const next: Person = { ...person, displayName: `${person.firstName.trim()} ${person.lastName.trim()}`.trim(), email: normalizeEmail(person.email) };
  if (!isValidAvatar(next.avatar)) delete next.avatar; // never store an oversized or foreign image
  const before = db.get('persons', person.id);
  db.upsert('persons', next);
  const account = db.list('accounts').find((a) => a.personId === person.id);
  if (account && account.email !== next.email) {
    db.upsert('accounts', { ...account, email: next.email });
    audit(person.id, 'user.contact_changed', `${next.displayName}: e-naslov za prijavo spremenjen`);
  } else if (before && (before.firstName !== next.firstName || before.lastName !== next.lastName)) {
    audit(person.id, 'user.contact_changed', `${next.displayName}: ime spremenjeno (prej ${before.displayName})`);
  }
}

export const AUDIT_LABELS: Record<string, string> = {
  'user.registered': 'Registracija',
  'user.invited': 'Povabilo',
  'user.imported': 'Uvoz',
  'user.approved': 'Odobritev',
  'user.rejected': 'Zavrnitev',
  'user.invitation_accepted': 'Sprejeto povabilo',
  'user.invitation_cancelled': 'Preklic povabila',
  'user.deactivated': 'Deaktivacija',
  'user.reactivated': 'Ponovna aktivacija',
  'user.roles_changed': 'Vloge',
  'user.employment_changed': 'Zaposlitev',
  'user.contact_changed': 'Osebni podatki',
};

/** Month from which the confirmed opening balance counts: the start of the current schedule year. */
export const OPENING_MONTH = '2027-01';

/** The person proposes their balance on 1 January; it counts only after the administrator confirms it. */
export function proposeOpening(person: Person, leaveDays: number, hours: number) {
  db.upsert('persons', { ...person, openingProposal: { month: OPENING_MONTH, leaveDays, hours, at: new Date().toISOString() } });
  const admins = db.list('accounts').filter((a) => a.status === 'active' && a.roles.includes('superadmin') && a.personId !== person.id).map((a) => a.personId);
  if (admins.length) db.upsert('notifications', ...admins.map((personId) => ({ id: newId('ntf'), personId, kind: 'opening_proposed', read: false, createdAt: new Date().toISOString(), link: 'uporabniki', text: `${person.displayName} je vpisal(a) začetno stanje dopusta in ur. Čaka na tvojo potrditev.` })));
  audit(person.id, 'user.opening_proposed', `${person.displayName}: dopust ${leaveDays} dni, ure ${hours}`);
}

/** The administrator sets their own opening balance directly: nobody else could confirm it. Audited. */
export function setOwnOpening(person: Person, leaveDays: number, hours: number, annualLeaveDays?: number, split?: { allocated?: number; carryOver?: number }) {
  const next: Person = { ...person, openingBalance: { month: OPENING_MONTH, leaveDays, hours } };
  delete next.openingProposal;
  if (annualLeaveDays !== undefined) next.annualLeaveDays = annualLeaveDays;
  if (split) {
    if (split.allocated === undefined) delete next.leaveAllocated2027; else next.leaveAllocated2027 = split.allocated;
    if (split.carryOver === undefined) delete next.leaveCarryOver2026; else next.leaveCarryOver2026 = split.carryOver;
  }
  db.upsert('persons', next);
  audit(person.id, 'user.opening_set_by_admin', `${person.displayName}: dopust ${leaveDays} dni, ure ${hours}${annualLeaveDays !== undefined ? `, kvota ${annualLeaveDays}` : ''} (admin sam sebi)`);
}

export function decideOpening(actorId: string, person: Person, confirm: boolean, reason = '') {
  const p = person.openingProposal;
  if (!p) return;
  const next: Person = { ...person };
  if (confirm) { next.openingBalance = { month: p.month, leaveDays: p.leaveDays, hours: p.hours }; delete next.openingProposal; }
  else next.openingProposal = { ...p, rejected: reason.trim() || 'Brez razloga.' };
  db.upsert('persons', next);
  db.upsert('notifications', { id: newId('ntf'), personId: person.id, kind: confirm ? 'opening_confirmed' : 'opening_rejected', read: false, createdAt: new Date().toISOString(), link: 'profil', text: confirm ? `Začetno stanje je potrjeno: ${p.leaveDays} dni dopusta, ${p.hours > 0 ? '+' : ''}${p.hours} h.` : `Začetno stanje ni potrjeno. Razlog: ${reason.trim() || 'ni naveden'}. Popravi ga v Profilu.` });
  audit(actorId, confirm ? 'user.opening_confirmed' : 'user.opening_rejected', `${person.displayName}: dopust ${p.leaveDays} dni, ure ${p.hours}`);
}

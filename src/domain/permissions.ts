// Role permission matrix (PROMPT.md, chapter 2). Pure: no data access, no React.
// Other modules guard their screens and queries with can() / the helpers below.
//
// Privacy rules encoded here:
// - wishes and absence reasons: owner + superadmin + unit editor for people of their unit
// - health reasons (confidential notes): owner + superadmin only
// - payslips: owner only (not even the superadmin)
import type { Id, Role, UnitId } from './types';

export type Permission =
  | 'users.manage' // accounts, roles, invitations, import
  | 'settings.manage' // shift codes, coverage rules, deadlines
  | 'audit.read' // full audit trail
  | 'schedule.read_published'
  | 'schedule.read_draft'
  | 'schedule.edit'
  | 'schedule.publish'
  | 'wishes.write'
  | 'wishes.read'
  | 'absences.request'
  | 'absences.approve'
  | 'absence_reason.read'
  | 'health_reason.read'
  | 'sick.enter' // enter sick leave for someone
  | 'swaps.request'
  | 'swaps.approve'
  | 'exceptions.approve' // e.g. overtime above the limit
  | 'changelog.read' // change log of published schedules (admin only)
  | 'stats.read'
  | 'payslip.read'
  | 'profile.edit_contact' // name, e-mail, phone, notification settings
  | 'profile.edit_employment' // category, employment share, units, roles
  | 'rotation_profile.edit'; // home institution, rotation period

/** 'all' = everyone's data, 'unit' = people/schedules of units the user edits, 'own' = only their own. */
export type Scope = 'all' | 'unit' | 'own';

type Grants = Partial<Record<Permission, Scope>>;

const EMPLOYEE: Grants = {
  'schedule.read_published': 'all',
  'wishes.write': 'own',
  'wishes.read': 'own',
  'absences.request': 'own',
  'absence_reason.read': 'own',
  'health_reason.read': 'own',
  'swaps.request': 'own',
  'stats.read': 'own',
  'payslip.read': 'own',
  'profile.edit_contact': 'own',
  'rotation_profile.edit': 'own', // rotating staff are ordinary employees now (decision 24. 12. 2026)
};

export const ROLE_GRANTS: Record<Role, Grants> = {
  superadmin: {
    'users.manage': 'all',
    'settings.manage': 'all',
    'audit.read': 'all',
    'schedule.read_published': 'all',
    'schedule.read_draft': 'all',
    'schedule.edit': 'all',
    'schedule.publish': 'all',
    'wishes.write': 'all',
    'wishes.read': 'all',
    'absences.request': 'all',
    'absences.approve': 'all',
    'absence_reason.read': 'all',
    'health_reason.read': 'all',
    'sick.enter': 'all',
    'swaps.request': 'all',
    'swaps.approve': 'all',
    'exceptions.approve': 'all',
    'changelog.read': 'all',
    'stats.read': 'all',
    'payslip.read': 'own', // owner only, also for the admin
    'profile.edit_contact': 'all',
    'profile.edit_employment': 'all',
    'rotation_profile.edit': 'all',
  },
  unit_editor: {
    'schedule.read_published': 'all',
    'schedule.read_draft': 'unit',
    'schedule.edit': 'unit',
    'schedule.publish': 'unit', // assumption: an editor publishes the schedule of their own unit
    'wishes.read': 'unit',
    'absence_reason.read': 'unit',
  },
  // Vodja UC: read-only insight into schedules, wishes and statistics; edits nothing (decision 24. 12. 2026).
  head: {
    'schedule.read_published': 'all',
    'schedule.read_draft': 'all',
    'wishes.read': 'all',
    'stats.read': 'all',
  },
  employee: EMPLOYEE,
  // Legacy role: no longer assignable, kept so existing accounts keep working. Same rights as employee.
  rotating: EMPLOYEE,
};

export interface Subject {
  personId: Id;
  roles: Role[];
  /** Units a unit_editor edits. */
  editorOf: UnitId[];
}

/** What the permission is checked against. */
export interface Target {
  /** Person the data belongs to (wish, absence, payslip, profile). */
  ownerId?: Id;
  /** Units that person may work in. */
  ownerUnits?: UnitId[];
  /** Unit of a schedule. */
  unit?: UnitId;
}

const RANK: Record<Scope, number> = { own: 1, unit: 2, all: 3 };

/** Widest scope the subject's roles give for a permission, or null. */
export function scopeOf(subject: Subject | null | undefined, permission: Permission): Scope | null {
  if (!subject) return null;
  let best: Scope | null = null;
  for (const role of subject.roles) {
    const s = ROLE_GRANTS[role]?.[permission];
    if (s && (!best || RANK[s] > RANK[best])) best = s;
  }
  return best;
}

function grantAllows(scope: Scope, subject: Subject, target: Target): boolean {
  if (scope === 'all') return true;
  if (scope === 'unit') {
    if (target.unit) return subject.editorOf.includes(target.unit);
    if (target.ownerUnits) return target.ownerUnits.some((u) => subject.editorOf.includes(u));
    return false;
  }
  return target.ownerId !== undefined && target.ownerId === subject.personId;
}

/**
 * May the subject do this?
 * - Without a target: "has this capability at all" (use for showing a tab or a button).
 * - With a target: strict check against the owner or the unit. Always pass a target before showing data.
 * Roles add up: a unit editor who is also an employee sees their own wishes and those of their unit.
 */
export function can(subject: Subject | null | undefined, permission: Permission, target?: Target): boolean {
  if (!subject) return false;
  for (const role of subject.roles) {
    const scope = ROLE_GRANTS[role]?.[permission];
    if (!scope) continue;
    if (!target) {
      if (scope !== 'unit' || subject.editorOf.length > 0) return true;
    } else if (grantAllows(scope, subject, target)) return true;
  }
  return false;
}

type Owner = { id: Id; units: UnitId[] };
const ownerTarget = (o: Owner): Target => ({ ownerId: o.id, ownerUnits: o.units });

/** Wishes of a person: owner, superadmin, unit editor of one of the person's units. */
export const canSeeWishes = (s: Subject | null | undefined, owner: Owner) => can(s, 'wishes.read', ownerTarget(owner));
/** Reason/note of an absence. The absence code on a published schedule is visible to everyone. */
export const canSeeAbsenceReason = (s: Subject | null | undefined, owner: Owner) => can(s, 'absence_reason.read', ownerTarget(owner));
/** Health reasons and confidential notes: owner and superadmin only. */
export const canSeeHealthReason = (s: Subject | null | undefined, owner: Owner) => can(s, 'health_reason.read', ownerTarget(owner));
/** Notes of a wish or a submission ("Opomba za admina"): owner and superadmin only, never the unit editor. */
export const canSeeWishNotes = (s: Subject | null | undefined, owner: Owner) => can(s, 'health_reason.read', ownerTarget(owner));
/** Payslips: owner only. */
/** Hours balance (ure, obveza, saldo) of a person: the owner and the superadmin only. Decision of 21. 12. 2026. */
export const canSeeBalance = (isSuperadmin: boolean, meId: string | null | undefined, personId: Id) =>
  isSuperadmin || (!!meId && meId === personId);
/**
 * Phone and e-mail of a person in the directory: the owner and the superadmin always, everyone else
 * only when the person shares them (`shareContact` missing = shared). Mirrors person_directory in the database.
 */
export const canSeeContact = (isSuperadmin: boolean, meId: string | null | undefined, person: { id: Id; shareContact?: boolean }) =>
  isSuperadmin || (!!meId && meId === person.id) || person.shareContact !== false;
export const canSeePayslip = (s: Subject | null | undefined, ownerId: Id) => can(s, 'payslip.read', { ownerId });
export const canEditSchedule = (s: Subject | null | undefined, unit: UnitId) => can(s, 'schedule.edit', { unit });

/** Every role the code still understands (stored accounts may carry the legacy ones). */
export const ALL_ROLES: Role[] = ['superadmin', 'unit_editor', 'head', 'employee', 'rotating'];
/** Roles that can be given to somebody now: Vodja urnika, Vodja UC, Zaposleni. */
export const ASSIGNABLE_ROLES: Role[] = ['superadmin', 'head', 'employee'];
/** Legacy roles an existing account may still hold until the admin changes it (unit_editor is undecided: nobody loses editing rights silently). */
export const LEGACY_ROLES: Role[] = ['unit_editor'];

/** Role sets must stay sane. 'rotating' becomes 'employee'; unit_editor survives only where it already exists and needs units. */
export function normalizeRoles(roles: Role[], editorOf: UnitId[]): { roles: Role[]; editorOf: UnitId[] } {
  const wanted = roles.map((r) => (r === 'rotating' ? 'employee' : r));
  const unique = ALL_ROLES.filter((r) => r !== 'rotating' && wanted.includes(r));
  return { roles: unique, editorOf: unique.includes('unit_editor') ? [...new Set(editorOf)] : [] };
}

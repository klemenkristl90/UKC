import { describe, expect, it } from 'vitest';
import { can, canEditSchedule, canSeeAbsenceReason, canSeeContact, canSeeHealthReason, canSeePayslip, canSeeWishes, normalizeRoles, scopeOf, type Subject } from './permissions';
import { AVATAR_MAX_DATA_URL, AVATAR_PRESETS, isValidAvatar, isValidPhone, detectDelimiter, isLastSuperadmin, parseCategory, parsePct, parsePeopleImport, splitLine, validatePerson } from './accounts';
import { channelEnabled, inQuietHours, shouldNotify, type NotificationPrefs } from './notificationPrefs';
import type { UnitId } from './types';

const admin: Subject = { personId: 'A', roles: ['superadmin', 'employee'], editorOf: [] };
const editor: Subject = { personId: 'E', roles: ['unit_editor', 'employee'], editorOf: ['EZP', 'MK'] };
const head: Subject = { personId: 'H', roles: ['head', 'employee'], editorOf: [] };
const employee: Subject = { personId: 'B', roles: ['employee'], editorOf: [] };
const rotating: Subject = { personId: 'R', roles: ['rotating'], editorOf: [] };
const everyone = [admin, editor, head, employee, rotating];

const ownerEzb = { id: 'X1', units: ['EZB'] as UnitId[] };
const ownerEzp = { id: 'X2', units: ['EZB', 'EZP'] as UnitId[] };

describe('permission matrix', () => {
  it('nobody signed in may do nothing', () => {
    expect(can(null, 'schedule.read_published')).toBe(false);
    expect(canSeeWishes(undefined, ownerEzb)).toBe(false);
  });
  it('superadmin manages users, settings and all schedules', () => {
    for (const p of ['users.manage', 'settings.manage', 'schedule.publish', 'profile.edit_employment', 'audit.read'] as const) {
      expect(can(admin, p)).toBe(true);
      for (const s of [editor, head, employee, rotating]) {
        if (p !== 'schedule.publish' || s !== editor) expect(can(s, p), `${s.personId} ${p}`).toBe(false);
      }
    }
    expect(canEditSchedule(admin, 'EZB')).toBe(true);
    expect(canEditSchedule(admin, 'PRIP')).toBe(true);
  });
  it('unit editor edits and publishes only their units', () => {
    expect(canEditSchedule(editor, 'EZP')).toBe(true);
    expect(canEditSchedule(editor, 'MK')).toBe(true);
    expect(canEditSchedule(editor, 'EZB')).toBe(false);
    expect(can(editor, 'schedule.publish', { unit: 'EZP' })).toBe(true);
    expect(can(editor, 'schedule.publish', { unit: 'EZB' })).toBe(false);
    expect(can(editor, 'schedule.read_draft', { unit: 'EZB' })).toBe(false);
    expect(can(editor, 'schedule.edit')).toBe(true); // capability check for showing the editor
    expect(can({ ...editor, editorOf: [] }, 'schedule.edit')).toBe(false);
  });
  it('Vodja UC reads schedules, wishes and statistics, but edits nothing', () => {
    expect(can(head, 'schedule.read_draft', { unit: 'EZB' })).toBe(true);
    expect(can(head, 'stats.read', { ownerId: 'X1' })).toBe(true);
    expect(can(head, 'wishes.read', { ownerId: 'X1' })).toBe(true);
    expect(can(head, 'wishes.write', { ownerId: 'X1' })).toBe(false);
    expect(can(head, 'schedule.edit', { unit: 'EZB' })).toBe(false);
    expect(can(head, 'schedule.publish', { unit: 'EZB' })).toBe(false);
    expect(can(head, 'exceptions.approve')).toBe(false);
    expect(can(head, 'users.manage')).toBe(false);
    expect(can(head, 'settings.manage')).toBe(false);
    expect(canEditSchedule(head, 'EZB')).toBe(false);
    expect(can(head, 'swaps.approve')).toBe(false);
  });
  it('only the admin reads the change log and enters sick leave', () => {
    expect(can(admin, 'changelog.read')).toBe(true);
    expect(can(admin, 'sick.enter', { ownerId: 'X1' })).toBe(true);
    expect(can(head, 'changelog.read')).toBe(false);
    expect(can(employee, 'changelog.read')).toBe(false);
    expect(can(employee, 'sick.enter', { ownerId: 'X1' })).toBe(false);
  });
  it('employee works with their own data only', () => {
    expect(can(employee, 'wishes.write', { ownerId: 'B' })).toBe(true);
    expect(can(employee, 'wishes.write', { ownerId: 'X1' })).toBe(false);
    expect(can(employee, 'stats.read', { ownerId: 'B' })).toBe(true);
    expect(can(employee, 'stats.read', { ownerId: 'X1' })).toBe(false);
    expect(can(employee, 'swaps.request', { ownerId: 'B' })).toBe(true);
    expect(can(employee, 'profile.edit_contact', { ownerId: 'B' })).toBe(true);
    expect(can(employee, 'profile.edit_contact', { ownerId: 'X1' })).toBe(false);
    expect(can(employee, 'profile.edit_employment', { ownerId: 'B' })).toBe(false);
    expect(can(employee, 'rotation_profile.edit', { ownerId: 'B' })).toBe(true);
    expect(can(employee, 'rotation_profile.edit', { ownerId: 'X1' })).toBe(false);
  });
  it('legacy rotating = employee', () => {
    expect(can(rotating, 'wishes.write', { ownerId: 'R' })).toBe(true);
    expect(can(rotating, 'rotation_profile.edit', { ownerId: 'R' })).toBe(true);
    expect(can(rotating, 'rotation_profile.edit', { ownerId: 'B' })).toBe(false);
    expect(scopeOf(rotating, 'wishes.read')).toBe(scopeOf(employee, 'wishes.read'));
  });
  it('roles add up to the widest scope', () => {
    expect(scopeOf(admin, 'wishes.read')).toBe('all');
    expect(scopeOf(editor, 'wishes.read')).toBe('unit');
    expect(scopeOf(employee, 'wishes.read')).toBe('own');
    expect(scopeOf({ personId: 'H', roles: ['head'], editorOf: [] }, 'wishes.read')).toBe('all');
    expect(canSeeWishes(editor, { id: 'E', units: ['EZB'] })).toBe(true); // own wishes through the employee role
  });
});

describe('privacy', () => {
  it('user B cannot read wishes of user A', () => {
    expect(canSeeWishes(employee, ownerEzb)).toBe(false);
    expect(canSeeWishes(rotating, ownerEzb)).toBe(false);
    expect(canSeeWishes(employee, { id: 'B', units: ['EZB'] })).toBe(true);
  });
  it('wishes and absence reasons: owner, admin, unit editor of the person\'s unit', () => {
    for (const check of [canSeeWishes, canSeeAbsenceReason]) {
      expect(check(admin, ownerEzb)).toBe(true);
      expect(check(editor, ownerEzp)).toBe(true);
      expect(check(editor, ownerEzb)).toBe(false);
      expect(check(head, ownerEzb)).toBe(check === canSeeWishes); // Vodja UC sees wishes, not absence reasons
    }
  });
  it('health reasons: owner and admin only', () => {
    expect(canSeeHealthReason(admin, ownerEzp)).toBe(true);
    expect(canSeeHealthReason({ ...employee, personId: 'X2' }, ownerEzp)).toBe(true);
    for (const s of [editor, head, employee, rotating]) expect(canSeeHealthReason(s, ownerEzp)).toBe(false);
  });
  it('payslips: owner only, not even the admin', () => {
    for (const s of everyone) expect(canSeePayslip(s, 'X1')).toBe(false);
    expect(canSeePayslip(employee, 'B')).toBe(true);
    expect(canSeePayslip(admin, 'B')).toBe(false);
    expect(canSeePayslip(admin, 'A')).toBe(true);
  });
});

describe('roles', () => {
  it('normalizes role sets', () => {
    expect(normalizeRoles(['employee', 'superadmin', 'employee'], ['EZP'])).toEqual({ roles: ['superadmin', 'employee'], editorOf: [] });
    expect(normalizeRoles(['rotating'], [])).toEqual({ roles: ['employee'], editorOf: [] });
    expect(normalizeRoles(['unit_editor'], ['EZP', 'EZP'])).toEqual({ roles: ['unit_editor'], editorOf: ['EZP'] });
  });
  it('detects the last active superadmin', () => {
    const accs = [
      { id: '1', status: 'active' as const, roles: ['superadmin' as const] },
      { id: '2', status: 'disabled' as const, roles: ['superadmin' as const] },
      { id: '3', status: 'active' as const, roles: ['employee' as const] },
    ];
    expect(isLastSuperadmin(accs, '1')).toBe(true);
    expect(isLastSuperadmin(accs, '3')).toBe(false);
    expect(isLastSuperadmin([...accs, { id: '4', status: 'active', roles: ['superadmin'] }], '1')).toBe(false);
  });
});

describe('person validation', () => {
  const ok = { firstName: 'Oseba', lastName: 'Ena', email: 'oseba1@demo.invalid', category: 'specialist' as const, employmentPct: 80, units: ['EZB'] as UnitId[] };
  it('accepts a complete entry', () => {
    expect(validatePerson(ok, ['x@demo.invalid'], { requireUnits: true })).toEqual({});
  });
  it('reports each bad field', () => {
    const e = validatePerson({ firstName: ' ', lastName: '', email: 'ni-mail', category: '', employmentPct: 0, units: [] }, [], { requireUnits: true });
    expect(Object.keys(e).sort()).toEqual(['category', 'email', 'employmentPct', 'firstName', 'lastName', 'units']);
  });
  it('rejects a taken e-mail regardless of case, except the person\'s own', () => {
    expect(validatePerson(ok, ['OSEBA1@demo.invalid']).email).toBeTruthy();
    expect(validatePerson(ok, ['oseba1@demo.invalid'], { ignoreEmail: 'Oseba1@demo.invalid' }).email).toBeUndefined();
  });
});

describe('people import', () => {
  it('parses categories and percents', () => {
    expect(parseCategory('Specialistka')).toBe('specialist');
    expect(parseCategory('specializant UM')).toBe('specializant');
    expect(parseCategory('Krožeči specializant')).toBe('rotating_specializant');
    expect(parseCategory('GOST')).toBe('guest');
    expect(parseCategory('vratar')).toBe(null);
    expect(parsePct('70 %')).toBe(70);
    expect(parsePct('0,5')).toBe(50);
    expect(parsePct('62,5')).toBe(62.5);
    expect(parsePct('120')).toBe(null);
    expect(parsePct('abc')).toBe(null);
  });
  it('detects the delimiter and splits quoted fields', () => {
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('a;b;c,d')).toBe(';');
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(splitLine('"Ena, Dva",b,"c ""d"""', ',')).toEqual(['Ena, Dva', 'b', 'c "d"']);
  });
  it('imports a TSV list without a header', () => {
    const r = parsePeopleImport('Oseba\tEna\tOSEBA1@demo.invalid\tspecialist\t100\nOseba\tDva\toseba2@demo.invalid\tsekundarij\t50 %');
    expect(r.hasHeader).toBe(false);
    expect(r.errorCount).toBe(0);
    expect(r.valid.map((x) => [x.email, x.category, x.employmentPct])).toEqual([
      ['oseba1@demo.invalid', 'specialist', 100], ['oseba2@demo.invalid', 'sekundarij', 50],
    ]);
  });
  it('uses a header row to map reordered columns', () => {
    const r = parsePeopleImport('E-naslov;Priimek;Ime;%;Kategorija\noseba3@demo.invalid;Tri;Oseba;80;gost');
    expect(r.hasHeader).toBe(true);
    expect(r.valid[0]).toMatchObject({ firstName: 'Oseba', lastName: 'Tri', email: 'oseba3@demo.invalid', category: 'guest', employmentPct: 80, line: 2 });
  });
  it('reports errors per row and never imports those rows', () => {
    const r = parsePeopleImport([
      'ime,priimek,e-naslov,kategorija,%',
      'Oseba,Ena,oseba1@demo.invalid,specialist,100',
      ',Dva,ni-mail,vratar,150',
      'Oseba,Tri,oseba1@demo.invalid,specialist,',
      'Oseba,Štiri,obstaja@demo.invalid,pripravnik,20',
      '',
      'Oseba,Pet,oseba5@demo.invalid,specializant,',
    ].join('\n'), ['Obstaja@demo.invalid']);
    expect(r.rows).toHaveLength(5);
    expect(r.valid.map((x) => x.line)).toEqual([2, 7]);
    expect(r.errorCount).toBe(3);
    expect(r.rows[1].errors).toHaveLength(4);
    expect(r.rows[2].errors[0]).toContain('vrstica 2');
    expect(r.rows[3].errors[0]).toContain('že obstaja');
    expect(r.rows[4].warnings[0]).toContain('100 %');
    expect(r.rows[4].employmentPct).toBe(100);
  });
  it('handles empty input', () => {
    expect(parsePeopleImport('  \n').rows).toEqual([]);
  });
});

describe('notification preferences', () => {
  const quiet: NotificationPrefs = { events: { swap_request: { email: false } }, smsUrgent: false, quietEnabled: true, quietFrom: '22:00', quietTo: '07:00' };
  it('channels are on unless switched off', () => {
    expect(channelEnabled(undefined, 'schedule_published', 'push')).toBe(true);
    expect(channelEnabled(quiet, 'swap_request', 'email')).toBe(false);
    expect(channelEnabled(quiet, 'swap_request', 'push')).toBe(true);
  });
  it('quiet hours may cross midnight', () => {
    expect(inQuietHours(quiet, '23:30')).toBe(true);
    expect(inQuietHours(quiet, '06:59')).toBe(true);
    expect(inQuietHours(quiet, '07:00')).toBe(false);
    expect(inQuietHours(quiet, '12:00')).toBe(false);
    expect(inQuietHours({ ...quiet, quietFrom: '13:00', quietTo: '15:00' }, '14:00')).toBe(true);
    expect(inQuietHours({ ...quiet, quietEnabled: false }, '23:30')).toBe(false);
    expect(inQuietHours(undefined, '23:30')).toBe(false);
  });
  it('urgent cover offers ignore quiet hours, others wait', () => {
    expect(shouldNotify(quiet, 'schedule_published', 'push', '23:00')).toBe(false);
    expect(shouldNotify(quiet, 'schedule_published', 'push', '09:00')).toBe(true);
    expect(shouldNotify(quiet, 'urgent_cover', 'push', '23:00')).toBe(true);
    expect(shouldNotify(quiet, 'swap_request', 'email', '09:00')).toBe(false);
  });
});

import { canSeeBalance } from './permissions';
describe('balance visibility', () => {
  it('shows the balance to the owner and the superadmin only', () => {
    expect(canSeeBalance(false, 'A', 'A')).toBe(true);
    expect(canSeeBalance(false, 'A', 'B')).toBe(false);
    expect(canSeeBalance(false, undefined, 'B')).toBe(false);
    expect(canSeeBalance(true, 'A', 'B')).toBe(true);
  });
});

describe('contact sharing and avatars', () => {
  const shared = { id: 'X', shareContact: undefined };
  const hidden = { id: 'X', shareContact: false };
  it('contact is shared by default and hidden from others when switched off', () => {
    expect(canSeeContact(false, 'B', shared)).toBe(true);
    expect(canSeeContact(false, 'B', { id: 'X', shareContact: true })).toBe(true);
    expect(canSeeContact(false, 'B', hidden)).toBe(false);
    expect(canSeeContact(false, null, hidden)).toBe(false);
  });
  it('owner and superadmin always see the contact', () => {
    expect(canSeeContact(false, 'X', hidden)).toBe(true);
    expect(canSeeContact(true, 'A', hidden)).toBe(true);
  });
  it('avatar: presets are unique and valid, uploads must be small image data URLs', () => {
    expect(new Set(AVATAR_PRESETS.map((a) => a.id)).size).toBe(AVATAR_PRESETS.length);
    expect(AVATAR_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(isValidAvatar(undefined)).toBe(true);
    expect(isValidAvatar({ kind: 'preset', id: AVATAR_PRESETS[0].id })).toBe(true);
    expect(isValidAvatar({ kind: 'preset', id: 'nope' })).toBe(false);
    expect(isValidAvatar({ kind: 'upload', dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' })).toBe(true);
    expect(isValidAvatar({ kind: 'upload', dataUrl: 'https://example.invalid/a.png' })).toBe(false);
    expect(isValidAvatar({ kind: 'upload', dataUrl: 'data:text/html;base64,PGI+' })).toBe(false);
    expect(isValidAvatar({ kind: 'upload', dataUrl: `data:image/webp;base64,${'A'.repeat(AVATAR_MAX_DATA_URL)}` })).toBe(false);
  });
  it('phone numbers: digits, spaces, dashes, optional plus', () => {
    expect(isValidPhone('+386 40 000 002')).toBe(true);
    expect(isValidPhone('040-000-002')).toBe(true);
    expect(isValidPhone('abc')).toBe(false);
    expect(isValidPhone('12')).toBe(false);
  });
});

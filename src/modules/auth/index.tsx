// Public surface of the module: routes, seed and header widgets. App.tsx only imports from here.
import type { ReactNode } from 'react';
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { ROLE_LABELS } from '@/domain/accounts';
import type { Person, Role, UserAccount } from '@/domain/types';
import { navigate, useRoute } from '@/ui/router';
import { LoginPage } from './LoginPage';
import { ProfilePage } from './ProfilePage';
import { RegisterPage } from './RegisterPage';
import { UsersPage } from './UsersPage';

export const routes: AppRoute[] = [
  { path: 'profil', label: 'Profil', element: <ProfilePage /> },
  { path: 'uporabniki', label: 'Uporabniki', admin: true, element: <UsersPage /> },
  { path: 'prijava', label: 'Prijava', hidden: true, element: <LoginPage /> },
  { path: 'registracija', label: 'Registracija', hidden: true, element: <RegisterPage /> },
];

/** Extra anonymised demo rows: one account per role and per account state. */
export function seed(): ModuleSeed {
  const person = (id: string, first: string, last: string, extra: Partial<Person>): Person => ({
    id, firstName: first, lastName: last, displayName: `${first} ${last}`, email: `${id.toLowerCase()}@demo.invalid`,
    category: 'specialist', employmentPct: 100, units: ['EZB'], independent: true, active: true, ...extra,
  });
  const account = (personId: string, status: UserAccount['status'], roles: Role[], extra: Partial<UserAccount> = {}): UserAccount => ({
    id: `acc_${personId}`, personId, email: `${personId.toLowerCase()}@demo.invalid`, status, roles, editorOf: [],
    createdAt: '2026-12-10T08:00:00Z', ...extra,
  });
  return {
    persons: [
      person('PRED01', 'Predstojnik', '01', { units: ['EZP', 'MK'], rostered: false }),
      person('UREJ01', 'Urejevalec EzP', '01', { units: ['EZP', 'MK'] }),
      person('TAJ01', 'Tajnica', '01', { category: 'guest', units: [], independent: false, rostered: false }),
      person('KROZ01', 'Krožeči', '01', {
        category: 'rotating_specializant', independent: false, mentorId: 'SPEC02',
        rotationFrom: '2027-01-01', rotationTo: '2027-03-31', homeInstitution: 'Splošna bolnišnica (demo)',
      }),
      person('CAKA01', 'Kandidat', '01', { category: 'specializant', employmentPct: 80, independent: false, active: false }),
      person('POV01', 'Povabljeni', '01', { category: 'sekundarij', independent: false }),
    ],
    accounts: [
      account('PRED01', 'active', ['head', 'employee']),
      account('UREJ01', 'active', ['unit_editor', 'employee'], { editorOf: ['EZP', 'MK'] }),
      account('TAJ01', 'active', ['secretary']),
      account('KROZ01', 'active', ['rotating']),
      account('CAKA01', 'pending_approval', ['employee'], { createdAt: '2026-12-18T19:42:00Z' }),
      account('POV01', 'invited', ['rotating'], { invitedBy: 'SPEC01', createdAt: '2026-12-19T09:15:00Z' }),
    ],
  };
}

const ROLE_ORDER: Role[] = ['superadmin', 'head', 'unit_editor', 'secretary', 'rotating', 'employee'];
const mainRole = (roles: Role[]) => ROLE_ORDER.find((r) => roles.includes(r));

/** Header widget: who is signed in, sign-out, and the demo person switcher. */
export function HeaderUser() {
  const { person, account, signInAs, signOut } = useSession();
  const persons = useTable('persons');
  const accounts = useTable('accounts');
  const active = accounts.filter((a) => a.status === 'active')
    .map((a) => ({ a, p: persons.find((x) => x.id === a.personId) }))
    .filter((x): x is { a: UserAccount; p: Person } => !!x.p);
  const role = account && mainRole(account.roles);
  const switcher = (
    <select
      id="auth-switch" className="small auth-switch" aria-label="Demo: preklopi osebo" title="Demo: preklopi osebo"
      value={person?.id ?? ''} onChange={(e) => {
        if (!e.target.value) return;
        signInAs(e.target.value);
        if (['#prijava', '#registracija'].includes(window.location.hash)) navigate('urnik');
      }}
    >
      {!person && <option value="">Demo: preklopi osebo</option>}
      {active.map(({ a, p }) => {
        const r = mainRole(a.roles);
        return <option key={a.id} value={p.id}>{p.displayName}{r && r !== 'employee' ? ` (${ROLE_LABELS[r]})` : ''}</option>;
      })}
    </select>
  );
  if (!person) {
    return (
      <div className="auth-header">
        <span className="note">Nisi prijavljen(a)</span>
        <button className="small pri" onClick={() => navigate('prijava')}>Prijava</button>
        {switcher}
      </div>
    );
  }
  return (
    <div className="auth-header">
      <a className="auth-me" href="#profil" title="Moj profil">
        <b>{person.displayName}</b>
        {role && <span className={`badge ${role === 'superadmin' ? 'red' : ''}`}>{role === 'superadmin' ? 'admin' : ROLE_LABELS[role]}</span>}
      </a>
      <label className="note auth-switch-label" htmlFor="auth-switch">Demo: preklopi osebo</label>
      {switcher}
      <button className="small" onClick={() => { signOut(); navigate('prijava'); }}>Odjava</button>
    </div>
  );
}

/**
 * Shows the sign-in (or registration on #registracija) instead of the content when nobody is signed in.
 * Wrap the app shell's <main> content (and hide the tabs) with it when merging.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { account } = useSession();
  const route = useRoute();
  if (account) return <>{children}</>;
  return route === 'registracija' ? <RegisterPage /> : <LoginPage embedded />;
}

export { LoginPage, RegisterPage };

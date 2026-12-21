// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { Placeholder } from '@/ui/Placeholder';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
export const routes: AppRoute[] = [
  { path: 'profil', label: 'Profil', element: <Placeholder title="Uporabniški profil" owner="modul Registracija" items={['Registracija in prijava', 'Podatki osebe', 'Vloge']} /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return {};
}

/** Header widget: who is signed in. */
export function HeaderUser() {
  const { person, isAdmin, signInAs } = useSession();
  const persons = useTable('persons');
  return (
    <>
      <label className="note" htmlFor="who">Prijavljen kot</label>
      <select id="who" className="small" value={person?.id ?? ''} onChange={(e) => signInAs(e.target.value)}>
        {persons.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
      </select>
      {isAdmin && <span className="badge">admin</span>}
    </>
  );
}

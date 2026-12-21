import { useRoute } from '@/ui/router';
import { SessionProvider, useSession } from '@/auth/session';
import { db, useTable } from '@/data/db';
import { SchedulePage } from '@/modules/schedule/SchedulePage';
import { Placeholder } from '@/ui/Placeholder';

/** Route table. Each module owns its pages under src/modules/<module>/ and registers them here. */
const ROUTES = [
  { path: 'moj-mesec', label: 'Moj mesec', element: <Placeholder title="Moj mesec" owner="modul Želje" items={['Koledar želja', 'Števec obveze', 'Trajne želje', 'Oddaja do roka']} /> },
  { path: 'urnik', label: 'Urnik', element: <SchedulePage /> },
  { path: 'menjave', label: 'Menjave', element: <Placeholder title="Menjave in odsotnosti" owner="modul Ostalo" items={['Menjava 1:1', 'Prevzem izmene', 'Bolniška in iskanje zamenjave']} /> },
  { path: 'statistika', label: 'Statistika', element: <Placeholder title="Moja statistika" owner="modul Ostalo" items={['Ure, saldo, nočne, vikendi, prazniki', 'Pregled pravičnosti']} /> },
  { path: 'plosca', label: 'Plošča', admin: true, element: <Placeholder title="Nadzorna plošča" owner="modul Želje" items={['Kdo je oddal želje', 'Opomniki', 'Odprte prošnje']} /> },
  { path: 'izvozi', label: 'Izvozi', element: <Placeholder title="PDF in izvozi" owner="modul PDF in izvozi" items={['PDF za oglasno desko', 'Excel v obstoječi obliki', 'iCal naročnina']} /> },
  { path: 'profil', label: 'Profil', element: <Placeholder title="Uporabniški profil" owner="modul Registracija" items={['Registracija in prijava', 'Podatki osebe', 'Vloge']} /> },
];

function Shell() {
  const { person, isAdmin, signInAs } = useSession();
  const persons = useTable('persons');
  const route = useRoute();
  const current = ROUTES.find((r) => r.path === route && (!r.admin || isAdmin)) ?? ROUTES.find((r) => r.path === 'urnik')!;
  return (
    <>
      <header className="app-header">
        <div className="app-title">
          <div>
            <h1>Urnik UC</h1>
            <div className="sub">Demo z anonimiziranimi podatki</div>
          </div>
          <div className="row">
            <label className="note" htmlFor="who">Prijavljen kot</label>
            <select id="who" className="small" value={person?.id ?? ''} onChange={(e) => signInAs(e.target.value)}>
              {persons.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
            </select>
            {isAdmin && <span className="badge">admin</span>}
            <button className="small" onClick={() => db.reset()} title="Povrni demo podatke">Ponastavi demo</button>
          </div>
        </div>
        <nav className="tabs">
          {ROUTES.filter((r) => !r.admin || isAdmin).map((r) => (
            <a key={r.path} href={`#${r.path}`} className={r === current ? 'active' : ''} aria-current={r === current ? 'page' : undefined}>{r.label}</a>
          ))}
        </nav>
      </header>
      <main>{current.element}</main>
    </>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  );
}

import { useState } from 'react';
import { SessionProvider, useSession } from '@/auth/session';
import { db } from '@/data/db';
import { ROUTES } from '@/modules';
import { AuthGate, HeaderUser } from '@/modules/auth';
import { HeaderExtras } from '@/modules/other';
import { useRoute } from '@/ui/router';

const START = 'urnik';

function Shell() {
  const { isAdmin, account } = useSession();
  const route = useRoute();
  // Bumped by "Ponastavi demo": remounts the pages so no view state (undo stacks, picked versions, open forms)
  // keeps pointing at rows that the reset removed.
  const [generation, setGeneration] = useState(0);
  const visible = ROUTES.filter((r) => !r.admin || isAdmin);
  const current = visible.find((r) => r.path === route) ?? visible.find((r) => r.path === START) ?? visible[0];
  return (
    <>
      <header className="app-header">
        <div className="app-title">
          <div>
            <h1>Urnik UC</h1>
            <div className="sub">Demo z anonimiziranimi podatki</div>
          </div>
          <div className="row">
            <HeaderExtras />
            <HeaderUser />
            <button className="small" onClick={() => { db.reset(); setGeneration((g) => g + 1); }} title="Povrni demo podatke">Ponastavi demo</button>
          </div>
        </div>
        {account && <nav className="tabs">
          {visible.filter((r) => !r.hidden).map((r) => (
            <a key={r.path} href={`#${r.path}`} className={r === current ? 'active' : ''} aria-current={r === current ? 'page' : undefined}>
              {r.label}
            </a>
          ))}
        </nav>}
      </header>
      <main key={generation}><AuthGate>{current.element}</AuthGate></main>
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

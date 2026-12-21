import { useEffect, useRef, useState } from 'react';
import { SessionProvider, useSession } from '@/auth/session';
import { db } from '@/data/db';
import { ADMIN_PERSON_ID } from '@/data/seed';
import { ROUTES } from '@/modules';
import { AuthGate, HeaderUser } from '@/modules/auth';
import { HeaderExtras } from '@/modules/other';
import { appMode } from '@/ui/mode';
import { useRoute } from '@/ui/router';
import { AdminShell } from '@/shells/AdminShell';
import { EmployeeShell } from '@/shells/EmployeeShell';

const START = 'urnik';
/** Demo employee of the employee app (an active specialist without the admin role). */
export const EMPLOYEE_PERSON_ID = 'SPEC02';

/** The full shell: one app for everything (dev server and `build:single`). */
function FullShell() {
  const { isAdmin, account } = useSession();
  const route = useRoute();
  // Bumped by "Ponastavi demo": remounts the pages so no view state (undo stacks, picked versions, open forms)
  // keeps pointing at rows that the reset removed.
  const [generation, setGeneration] = useState(0);
  const visible = ROUTES.filter((r) => !r.admin || isAdmin);
  const current = visible.find((r) => r.path === route) ?? visible.find((r) => r.path === START) ?? visible[0];
  const tabsRef = useRef<HTMLElement>(null);
  // Phones scroll the tab bar sideways: keep the active tab in view.
  useEffect(() => {
    const nav = tabsRef.current;
    const a = nav?.querySelector<HTMLElement>('a.active');
    if (nav && a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
  }, [current.path]);
  return (
    <>
      <header className="app-header">
        <div className="app-title">
          <div className="app-brand">
            <span className="app-mark" aria-hidden="true">UC</span>
            <div>
              <h1>Urnik UC<span className="app-demo-tag">demo</span></h1>
              <div className="sub">Urgentni center · anonimizirani podatki</div>
            </div>
          </div>
          <div className="app-actions">
            <HeaderExtras />
            {/* On phones the account and demo tools fold into one menu (popover); on wider screens they stay inline. */}
            <button className="app-menu-btn" popoverTarget="app-tools" aria-label="Račun in demo orodja" title="Račun in demo orodja">
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
            <div className="app-tools" id="app-tools" popover="auto">
              <HeaderUser />
              <span className="app-tools-sep" aria-hidden="true" />
              <button className="small" onClick={() => { db.reset(); setGeneration((g) => g + 1); }} title="Povrni demo podatke">Ponastavi demo</button>
            </div>
          </div>
        </div>
        {account && <nav className="tabs" aria-label="Glavna navigacija" ref={tabsRef}>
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
  const mode = appMode();
  if (mode === 'employee') return <SessionProvider fixedPersonId={EMPLOYEE_PERSON_ID} lock><EmployeeShell /></SessionProvider>;
  if (mode === 'admin') return <SessionProvider fixedPersonId={ADMIN_PERSON_ID}><AdminShell /></SessionProvider>;
  return <SessionProvider><FullShell /></SessionProvider>;
}

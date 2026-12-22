import { DeviceSwitch } from '@/ui/DeviceSwitch';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SessionProvider, useSession } from '@/auth/session';
import { db } from '@/data/db';
import { ADMIN_PERSON_ID, EMPLOYEE_PERSON_ID } from '@/data/seed';
import { ROUTES } from '@/modules';
import { AuthGate, HeaderUser, LoginPage, RegisterPage } from '@/modules/auth';
import { ForcedPasswordChange, RemoteAuth } from '@/modules/auth/RemoteAuth';
import { clearRemoteError, signOutRemote, startRemote, useRemote } from '@/data/remote';
import { Icon } from '@/shells/shared';
import { PrefsButtons } from '@/ui/PrefsControls';
import { HeaderExtras } from '@/modules/other';
import { appMode } from '@/ui/mode';
import { useRoute } from '@/ui/router';
import { AdminShell } from '@/shells/AdminShell';
import { EmployeeShell } from '@/shells/EmployeeShell';

const START = 'urnik';
/** Demo employee of the employee app (an active specialist without the admin role). */
export { EMPLOYEE_PERSON_ID };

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
              <h1>Urnik UC<span className="app-demo-tag">pravi podatki</span></h1>
              <div className="sub">Urgentni center · urniki 2026</div>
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

/** Preview with real sign-in screen: two demo accounts (Dragana = admin app, Mina = employee app), "remember me", register. */
function LoginDemoApp() {
  return <SessionProvider login><RoleShell /></SessionProvider>;
}
function RoleShell() {
  const { account, isAdmin } = useSession();
  const route = useRoute();
  if (!account) {
    return (
      <AuthFrame>{route === 'registracija' ? <RegisterPage /> : <LoginPage embedded />}</AuthFrame>
    );
  }
  return isAdmin ? <AdminShell /> : <EmployeeShell />;
}

const SLIDES: { title: string; text: string }[] = [
  { title: 'Urnik urgentnega centra na enem mestu', text: 'Mesečni urnik, menjave in odsotnosti, vedno ažurno.' },
  { title: 'Želje za naslednji mesec v nekaj klikih', text: 'Vpišeš jih enkrat, vodja jih vidi ob sestavi urnika.' },
  { title: 'Menjave brez klicev in sporočil', text: 'Predlagaj menjavo kolegu, ostalo uredi aplikacija.' },
  { title: 'Ure in obvestila na telefonu', text: 'Vedno veš, kdaj si na vrsti in koliko ur imaš.' },
];
/** Brand panel of the sign-in: the messages change every few seconds (still, for people who asked for less motion). */
function AuthAside() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % SLIDES.length), 5000);
    return () => clearInterval(t);
  }, []);
  const slide = SLIDES[i];
  return (
    <aside className="auth-aside" aria-hidden="true">
      <span className="auth-orb auth-orb-a" /><span className="auth-orb auth-orb-b" />
      <span className="emp-brand"><span className="app-mark"><Icon name="moj-urnik" size={22} /></span><span className="emp-brand-text"><b>Urnik UC</b><span className="emp-sub">Urgentni center</span></span></span>
      <div className="auth-aside-body">
        <div className="auth-slide" key={i}>
          <h1>{slide.title}</h1>
          <p>{slide.text}</p>
        </div>
        <div className="auth-dots">{SLIDES.map((_, n) => <button type="button" tabIndex={-1} key={n} className={n === i ? 'on' : ''} onClick={() => setI(n)} />)}</div>
      </div>
      <p className="auth-aside-foot">Interna aplikacija Urgentnega centra</p>
    </aside>
  );
}

/** Sign-in frame: on a wide screen a brand panel on the left and the form on the right, on a phone only the form. */
function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-screen auth-split">
      <AuthAside />
      <div className="auth-main">
        <div className="auth-screen-in">
          <div className="auth-screen-top">
            <span className="emp-brand auth-brand-mobile"><span className="app-mark" aria-hidden="true"><Icon name="moj-urnik" size={20} /></span><span className="emp-brand-text"><b>Urnik UC</b><span className="emp-sub">Urgentni center</span></span></span>
            <PrefsButtons />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Hosted app: real sign-in against the API; the data copy is synchronised by src/data/remote.ts. */
function RemoteApp() {
  const remote = useRemote();
  useEffect(() => { startRemote(); }, []);
  const session = useMemo(() => ({ personId: remote.personId, signOut: () => { void signOutRemote(); } }), [remote.personId]);
  if (remote.phase === 'loading') return <div className="app-splash" role="status"><span className="app-mark" aria-hidden="true"><Icon name="moj-urnik" size={20} /></span><p>Nalagam Urnik UC …</p></div>;
  if (remote.phase === 'must-change') return <AuthFrame><ForcedPasswordChange name={remote.name} askEmail={remote.askEmail} /></AuthFrame>;
  if (remote.phase === 'signed-out') return <AuthFrame>{remote.error && <p className="auth-error" role="alert">{remote.error}</p>}<RemoteAuth /></AuthFrame>;
  return (
    <SessionProvider remote={session}>
      {remote.error && (
        <div className="app-toast" role="alert">
          <span>{remote.error}</span>
          <button type="button" className="small" onClick={clearRemoteError}>V redu</button>
        </div>
      )}
      <RemoteShell />
    </SessionProvider>
  );
}
function RemoteShell() {
  const { account, hasRole } = useSession();
  if (!account) return <div className="app-splash" role="status"><p>Nalagam …</p></div>;
  return hasRole('superadmin', 'unit_editor') ? <AdminShell /> : <EmployeeShell />;
}

export default function App() {
  const mode = appMode();
  if (mode === 'server') return <DeviceSwitch><RemoteApp /></DeviceSwitch>;
  if (mode === 'perspective') return <LoginDemoApp />;
  if (mode === 'employee') return <SessionProvider fixedPersonId={EMPLOYEE_PERSON_ID} lock><EmployeeShell /></SessionProvider>;
  if (mode === 'admin') return <SessionProvider fixedPersonId={ADMIN_PERSON_ID}><AdminShell /></SessionProvider>;
  return <SessionProvider><FullShell /></SessionProvider>;
}

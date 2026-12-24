// Employee app: phone first. Bottom bar on phones, top tabs on wider screens. Only the employee's own data.
// The session is locked to one demo employee (see App.tsx); there is no person switcher and no link to admin pages.
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, REMOTE } from '@/data/db';
import { ROUTES } from '@/modules';
import { AuthGate } from '@/modules/auth';
import { Bell } from '@/modules/other/Notifications';
import { InboxButton, useUnreadMessages } from '@/modules/messages/InboxButton';
import { StatusChips } from '@/modules/other/StatusPanel';
import { NextShiftChip } from '@/modules/schedule/NextShiftChip';
import { useRoute } from '@/ui/router';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { Avatar } from '@/ui/Avatar';
import { PrefsButtons } from '@/ui/PrefsControls';
import { Icon, pickRoute, tabRoute, useDocumentTitle } from './shared';
import './shells.css';

const START = 'moj-urnik';
/** Bottom bar (phone): label shown under the icon. The last slot is "Več". */
const BAR: [path: string, label: string][] = [['moj-urnik', 'Moj urnik'], ['moj-mesec', 'Moje želje'], ['menjave', 'Menjave'], ['uradni-urnik', 'Urnik']];
/** Everything, in the order of the "Več" sheet and the desktop menu. */
const ALL = ['moj-urnik', 'moj-mesec', 'uradni-urnik', 'menjave', 'statistika', 'placa', 'profil'];
const MORE = ['statistika', 'placa', 'profil'];
const SHORT_TITLE: Record<string, string> = { 'moj-urnik': 'Moj urnik', profil: 'Moj račun' };

export function EmployeeShell() {
  const { person } = useSession();
  const unreadMsgs = useUnreadMessages();
  const route = useRoute();
  const [generation, setGeneration] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  // Routes of this build: nothing marked admin-only, nothing meant for the admin app.
  const routes = ROUTES.filter((r) => !r.admin && (!r.audience || r.audience.includes('employee')));
  // The old alias of the official schedule opens the new tab.
  const tab = tabRoute(route);
  const current = pickRoute(routes, tab === 'imenik' ? 'uradni-urnik' : tab, START);
  const byPath = (p: string) => routes.find((r) => r.path === p);
  const moreRoutes = MORE.map(byPath).filter((r): r is NonNullable<typeof r> => !!r);
  const inMore = moreRoutes.some((r) => r.path === current.path);
  useDocumentTitle('Urnik UC');
  // The sheet closes when the route changes.
  useEffect(() => {
    const el = sheetRef.current;
    if (el?.matches(':popover-open')) el.hidePopover();
  }, [current.path]);

  const wide = ALL.map(byPath).filter((r): r is NonNullable<typeof r> => !!r);
  // A new page opens at its top, not where the previous one was scrolled to.
  useEffect(() => { window.scrollTo(0, 0); }, [current.path]);

  return (
    <div className="emp-app">
      <header className="emp-top">
        <div className="emp-top-row">
          <a className="emp-brand" href={`#${START}`} aria-label="Urnik UC, domov">
            <span className="app-mark" aria-hidden="true"><Icon name="moj-urnik" size={20} /></span>
            <span className="emp-brand-text"><b>Urnik UC <span className="emp-brand-unit">/ Urgentni center</span></b><span className="emp-sub">Ekipa. Izmene. Ravnovesje.</span></span>
          </a>
          <div className="emp-top-actions">
            {person && current.path !== 'moj-urnik' && <NextShiftChip personId={person.id} />}
            {person && <StatusChips person={person} />}
            <InboxButton />
            <Bell />
            {person && <a className="emp-avatar" href="#profil" title={`Moj profil: ${person.displayName}`} aria-label={`Moj profil: ${person.displayName}`}><Avatar person={person} size={40} /></a>}
          </div>
        </div>
        <nav className="emp-tabs" aria-label="Glavna navigacija">
          {wide.map((r) => (
            <a key={r.path} href={`#${r.path}`} className={r === current ? 'active' : ''} aria-current={r === current ? 'page' : undefined}>
              <Icon name={r.path} size={18} />{SHORT_TITLE[r.path] ?? r.label}
            </a>
          ))}
        </nav>
      </header>
      <main key={generation} className="emp-main"><ErrorBoundary resetKey={route}><AuthGate>{current.element}</AuthGate></ErrorBoundary></main>
      <nav className="emp-bar" aria-label="Glavna navigacija (telefon)">
        {BAR.map(([path, label]) => {
          const r = byPath(path);
          if (!r) return null;
          const on = r === current;
          return (
            <a key={path} href={`#${path}`} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>
              <Icon name={path} /><span>{label}</span>
            </a>
          );
        })}
        <button type="button" className={inMore ? 'active' : ''} popoverTarget="emp-more" aria-label="Več" aria-haspopup="true">
          <Icon name="vec" /><span>Več</span>
        </button>
      </nav>
      <div className="emp-sheet" id="emp-more" popover="auto" ref={sheetRef} aria-label="Več">
        <div className="emp-sheet-head">
          <div><h2 className="emp-sheet-title">Vse strani</h2><p className="note">Urnik UC · Urgentni center</p></div>
          <button type="button" className="emp-sheet-close" aria-label="Zapri" onClick={() => sheetRef.current?.hidePopover()}>✕</button>
        </div>
        <ul>
          {wide.map((r) => (
            <li key={r.path}>
              <a href={`#${r.path}`} className={r === current ? 'active' : ''}><Icon name={r.path} /><span>{SHORT_TITLE[r.path] ?? r.label}</span><span className="emp-chev" aria-hidden="true">›</span></a>
            </li>
          ))}
          <li><a href="#imenik"><Icon name="imenik" /><span>Imenik</span><span className="emp-chev" aria-hidden="true">›</span></a></li>
          <li><a href="#sporocila"><Icon name="sporocila" /><span>Sporočila{unreadMsgs > 0 ? ` (${unreadMsgs})` : ''}</span><span className="emp-chev" aria-hidden="true">›</span></a></li>
          <li><a href="#obvestila"><Icon name="obvestila" /><span>Obvestila</span><span className="emp-chev" aria-hidden="true">›</span></a></li>
          <li className="emp-sheet-prefs"><span>Videz in jezik</span><PrefsButtons /></li>
        </ul>
        {!REMOTE && <details className="emp-demo">
          <summary><Icon name="demo" /><span>Demo</span></summary>
          <p className="note">Podatki so anonimizirani. Ponastavitev povrne začetno stanje demo podatkov.</p>
          <button type="button" className="small" onClick={() => { db.reset(); setGeneration((g) => g + 1); sheetRef.current?.hidePopover(); }}>Ponastavi demo</button>
        </details>}
      </div>
    </div>
  );
}

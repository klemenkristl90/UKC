// Admin app: desktop first, dense work shell. Vertical sidebar with counters, quick jump (Ctrl+K), bell on top.
// The demo person switcher sits in the sidebar footer; switching to someone without the admin role keeps this
// shell and shows a "Gledaš kot ..." strip with a way back.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, REMOTE, useTable } from '@/data/db';
import { ADMIN_PERSON_ID } from '@/data/seed';
import { ROLE_LABELS } from '@/domain/accounts';
import { isRostered } from '@/domain/persons';
import { ROUTES } from '@/modules';
import { AuthGate } from '@/modules/auth';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { Bell } from '@/modules/other/Notifications';
import { InboxButton, useUnreadMessages } from '@/modules/messages/InboxButton';
import { PrefsButtons } from '@/ui/PrefsControls';
import { navigate, useRoute } from '@/ui/router';
import type { AppRoute } from '@/ui/routes';
import { Avatar } from '@/ui/Avatar';
import { StatusChips } from '@/modules/other/StatusPanel';
import { NextShiftChip } from '@/modules/schedule/NextShiftChip';
import { useScheduledPublish } from '@/modules/schedule/useScheduledPublish';
import { Icon, pickRoute, tabRoute, useDocumentTitle } from './shared';
import './shells.css';

const START = 'plosca';
const START_AS_PERSON = 'moj-urnik';
/** Sidebar order and the label used there. */
const ADMIN_NAV: [path: string, label: string][] = [
  ['plosca', 'Plošča'], ['urnik', 'Urnik'], ['menjave', 'Menjave in odsotnosti'],
  ['statistika', 'Statistika'], ['izvozi', 'Izvozi'], ['uporabniki', 'Uporabniki'], ['nastavitve', 'Nastavitve'],
  // The administrator also works shifts: their own pages, named as in the employee app.
  ['moj-urnik', 'Moj urnik'], ['moj-mesec', 'Moje želje'], ['sporocila', 'Sporočila'], ['uradni-urnik', 'Uradni urnik'], ['placa', 'Plača'], ['imenik', 'Imenik'], ['profil', 'Profil'],
];
/** What the sidebar lists while the admin looks at the app as an ordinary person. */
const PERSON_NAV: [path: string, label: string][] = [
  ['moj-urnik', 'Moj urnik'], ['moj-mesec', 'Moje želje'], ['menjave', 'Menjave in odsotnosti'], ['sporocila', 'Sporočila'],
  ['uradni-urnik', 'Uradni urnik'], ['statistika', 'Statistika'], ['placa', 'Plača'], ['imenik', 'Imenik'], ['profil', 'Profil'],
];

const BAR_LABEL: Record<string, string> = { menjave: 'Menjave', urnik: 'Urnik', 'uradni-urnik': 'Urnik', 'moj-mesec': 'Moje želje' };

/** Schedule editor (vodja urnika): the editor plus their own personal pages. */
const EDITOR_NAV: [path: string, label: string][] = [['urnik', 'Urnik (urejanje)'], ...PERSON_NAV];
/** Vodja UC: read-only insight (schedules with wishes, statistics) plus their own personal pages. */
const HEAD_NAV: [path: string, label: string][] = [['urnik', 'Urnik (vpogled)'], ...PERSON_NAV];

function useCounters(): Record<string, number> {
  const unreadMsgs = useUnreadMessages();
  const swaps = useTable('swaps');
  const sick = useTable('sickReports');
  const accounts = useTable('accounts');
  const requests = useTable('requests');
  return {
    menjave: swaps.filter((s) => s.status === 'waiting_admin').length + sick.filter((a) => a.status === 'reported').length
      + requests.filter((r) => r.status === 'submitted' || r.status === 'in_review').length,
    sporocila: unreadMsgs,
    uporabniki: accounts.filter((a) => a.status === 'pending_approval').length,
  };
}

export function AdminShell() {
  const { person, isAdmin, signInAs, hasRole } = useSession();
  const isEditor = !isAdmin && hasRole('unit_editor');
  const isHead = !isAdmin && !isEditor && hasRole('head');
  useScheduledPublish(isAdmin || isEditor);
  const route = useRoute();
  const persons = useTable('persons');
  const accounts = useTable('accounts');
  const counters = useCounters();
  const [generation, setGeneration] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);

  // Every route is registered (the admin may open the employee pages through "Gledaš kot ...").
  const asPerson = !isAdmin;
  const nav = (isEditor ? EDITOR_NAV : isHead ? HEAD_NAV : asPerson ? PERSON_NAV : ADMIN_NAV)
    .map(([path, label]) => ({ route: ROUTES.find((r) => r.path === path), label }))
    .filter((n): n is { route: AppRoute; label: string } => !!n.route);
  // Phone: the same bottom bar as the employee app (three places and "Več", which opens the full menu).
  const bar = isEditor || isHead ? ['urnik', 'moj-urnik', 'menjave'] : asPerson ? ['moj-urnik', 'moj-mesec', 'menjave', 'uradni-urnik'] : ['plosca', 'urnik', 'menjave'];
  const allowed = ROUTES.filter((r) => (asPerson ? !r.admin : true));
  // The old alias of the official schedule opens the new page; "izvozi" is an admin tool.
  const current = pickRoute(allowed, tabRoute(route), isEditor || isHead ? 'urnik' : asPerson ? START_AS_PERSON : START);
  const currentNav = nav.find((n) => n.route === current);
  const title = currentNav?.label ?? current.label;
  useDocumentTitle(`${title} · Urnik UC admin`);

  // A new page opens at its top, not where the previous one was scrolled to.
  useEffect(() => { window.scrollTo(0, 0); }, [current.path]);
  useEffect(() => {
    const el = drawerRef.current;
    if (el?.matches(':popover-open')) el.hidePopover();
  }, [current.path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const active = accounts.filter((a) => a.status === 'active')
    .map((a) => ({ a, p: persons.find((x) => x.id === a.personId) }))
    .filter((x): x is { a: (typeof accounts)[number]; p: (typeof persons)[number] } => !!x.p);
  const viewAs = (id: string) => {
    signInAs(id);
    const target = accounts.find((a) => a.personId === id);
    navigate(target?.roles.includes('superadmin') ? START : START_AS_PERSON);
  };

  return (
    <div className="adm-app">
      <aside className="adm-side" id="adm-drawer" popover="auto" ref={drawerRef} aria-label="Navigacija">
        <a className="adm-brand" href={`#${asPerson ? START_AS_PERSON : START}`}>
          <span className="app-mark" aria-hidden="true"><Icon name="moj-urnik" size={20} /></span>
          <span><b>Urnik UC</b><span className="adm-brand-sub">Admin · urniki 2026</span></span>
        </a>
        <nav className="adm-nav" aria-label="Glavna navigacija">
          {nav.map(({ route: r, label }) => {
            const n = counters[r.path] ?? 0;
            const on = r === current;
            return (
              <a key={r.path} href={`#${r.path}`} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>
                <Icon name={r.path} size={20} />
                <span className="adm-nav-label">{label}</span>
                {(!asPerson || r.path === 'sporocila') && n > 0 && <span className="adm-count" aria-label={`${n} odprtih`}>{n}</span>}
              </a>
            );
          })}
        </nav>
        <div className="adm-side-prefs"><PrefsButtons /></div>
        {!REMOTE && <div className="adm-side-foot">
          <label htmlFor="adm-viewas" className="adm-viewas-label">Poglej kot …</label>
          <select id="adm-viewas" className="small" value={person?.id ?? ''} onChange={(e) => e.target.value && viewAs(e.target.value)}>
            {active.map(({ a, p }) => {
              const r = a.roles.includes('superadmin') ? 'superadmin' : a.roles.find((x) => x !== 'employee');
              return <option key={a.id} value={p.id}>{p.displayName}{r ? ` (${ROLE_LABELS[r]})` : ''}</option>;
            })}
          </select>
          <button type="button" className="small" onClick={() => { db.reset(); setGeneration((g) => g + 1); }} title="Povrni demo podatke">Ponastavi demo</button>
        </div>}
      </aside>

      <div className="adm-body">
        <header className="adm-top">
          <button type="button" className="adm-menu-btn" popoverTarget="adm-drawer" aria-label="Meni" title="Meni"><Icon name="meni" /></button>
          <h1 className="adm-title">{title}</h1>
          <button type="button" className="adm-search-btn" onClick={() => setSearchOpen(true)} aria-label="Išči po straneh in osebah (Ctrl+K)" title="Ctrl+K">
            <Icon name="iskanje" size={18} /><span>Išči …</span><kbd>Ctrl K</kbd>
          </button>
          {person && <NextShiftChip personId={person.id} />}
          {person && <StatusChips person={person} />}
          <InboxButton />
          <Bell />
          {person && <a className="adm-user" href="#profil" title="Moj profil"><Avatar person={person} size={36} /><span className="adm-user-name">{person.displayName}</span></a>}
        </header>
        {asPerson && person && !REMOTE && (
          <div className="adm-asbar" role="status">
            <span>Gledaš kot <b>{person.displayName}</b>. Spremembe so prave (v demo podatkih).</span>
            <button type="button" className="small" onClick={() => viewAs(ADMIN_PERSON_ID)}>Nazaj na admina</button>
          </div>
        )}
        <main key={generation} className="adm-main"><ErrorBoundary resetKey={route}><AuthGate>{current.element}</AuthGate></ErrorBoundary></main>
      </div>
      <nav className="emp-bar adm-bar" aria-label="Glavna navigacija (telefon)">
        {bar.map((path) => {
          const item = nav.find((x) => x.route.path === path);
          if (!item) return null;
          const on = item.route === current;
          const n = asPerson ? 0 : counters[path] ?? 0;
          return (
            <a key={path} href={`#${path}`} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>
              <Icon name={path} /><span>{BAR_LABEL[path] ?? item.label}</span>
              {n > 0 && <span className="adm-bar-count" aria-label={`${n} odprtih`}>{n}</span>}
            </a>
          );
        })}
        <button type="button" className={bar.includes(current.path) ? '' : 'active'} popoverTarget="adm-drawer" aria-label="Več" aria-haspopup="true">
          <Icon name="vec" /><span>Več</span>
        </button>
      </nav>
      {searchOpen && <QuickSearch nav={nav} asPerson={asPerson} onPickPerson={viewAs} onClose={() => setSearchOpen(false)} />}
    </div>
  );
}

interface Hit { key: string; label: string; hint: string; run: () => void }

/** Small jump list: pages first, then people ("poglej kot ..."). Arrow keys and Enter work. */
function QuickSearch({ nav, asPerson, onPickPerson, onClose }: {
  nav: { route: AppRoute; label: string }[]; asPerson: boolean; onPickPerson: (id: string) => void; onClose: () => void;
}) {
  const persons = useTable('persons');
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const hits = useMemo<Hit[]>(() => {
    const needle = q.trim().toLowerCase();
    const pages: Hit[] = nav.map(({ route, label }) => ({ key: `r-${route.path}`, label, hint: 'Stran', run: () => navigate(route.path) }));
    const people: Hit[] = persons.filter(isRostered).map((p) => ({ key: `p-${p.id}`, label: p.displayName, hint: asPerson ? 'Poglej kot' : 'Oseba: poglej kot', run: () => onPickPerson(p.id) }));
    const match = (h: Hit) => !needle || h.label.toLowerCase().includes(needle);
    return [...pages.filter(match), ...(needle && !REMOTE ? people.filter(match) : [])].slice(0, 9);
  }, [q, nav, persons, asPerson, onPickPerson]);
  const go = (h?: Hit) => { if (!h) return; h.run(); onClose(); };
  return (
    <dialog className="adm-search" ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label="Hiter skok">
      <input autoFocus type="search" placeholder="Stran ali oseba …" value={q} aria-label="Išči po straneh in osebah"
        onChange={(e) => { setQ(e.target.value); setIdx(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); go(hits[idx]); }
        }} />
      <ul role="listbox" aria-label="Zadetki">
        {hits.map((h, i) => (
          <li key={h.key} role="option" aria-selected={i === idx}>
            <button type="button" className={i === idx ? 'on' : ''} onClick={() => go(h)} onMouseEnter={() => setIdx(i)}>
              <span>{h.label}</span><span className="note">{h.hint}</span>
            </button>
          </li>
        ))}
        {hits.length === 0 && <li className="note adm-search-empty">Ni zadetkov.</li>}
      </ul>
    </dialog>
  );
}

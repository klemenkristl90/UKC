// Pieces both shells use: the route picker, small inline icons and the page title hook.
import { useEffect } from 'react';
import type { AppRoute } from '@/ui/routes';

/** The route to show: the hash route when registered, otherwise the start route (never a blank page). */
export function pickRoute(routes: AppRoute[], hash: string, start: string): AppRoute {
  return routes.find((r) => r.path === hash) ?? routes.find((r) => r.path === start) ?? routes[0];
}

/** Routes that are views of another tab: the tab stays highlighted. */
export const tabRoute = (hash: string) => (hash === 'urniki-enot' ? 'uradni-urnik' : hash === 'bolniska' || hash === 'odsotnosti' || hash === 'zahteve' ? 'menjave' : hash);

export function useDocumentTitle(title: string) {
  useEffect(() => { document.title = title; }, [title]);
}

const PATHS: Record<string, string> = {
  'moj-urnik': 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 13l2.5 2.5L16 11',
  'moj-mesec': 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 18.5l-3-2.8a2 2 0 1 1 3-2.4 2 2 0 1 1 3 2.4z',
  placa: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 10v4M18 10v4',
  menjave: 'M5 8h13m-3-3 3 3-3 3M19 16H6m3-3-3 3 3 3',
  zahteve: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h5',
  ure: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  bolniska: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  statistika: 'M5 20V11M12 20V5M19 20v-7M3 20h18',
  izvozi: 'M12 4v11m-4-4 4 4 4-4M5 19h14',
  profil: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  'uradni-urnik': 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',
  imenik: 'M6 3h12v18H6zM9 8.5a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM8.5 15.5a3.5 3.5 0 0 1 7 0M3 7h3M3 12h3M3 17h3',
  'urniki-enot': 'M4 5h16v14H4zM4 10h16M10 5v14',
  urnik: 'M4 5h16v14H4zM4 10h16M10 5v14M4 14.5h16',
  plosca: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  uporabniki: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  nastavitve: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 4v6M9 14v6',
  sporocila: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 2h6l1-2h5',
  vec: 'M5 12h.01M12 12h.01M19 12h.01',
  obvestila: 'M6 17V10a6 6 0 0 1 12 0v7M4 17h16M10 20.5h4',
  iskanje: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  meni: 'M4 7h16M4 12h16M4 17h16',
  demo: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3',
};

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg className="shell-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.vec} />
    </svg>
  );
}


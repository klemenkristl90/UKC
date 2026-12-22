// Public surface of the module: routes, seed and header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { SwapsPage } from './SwapsPage';
import { Bell, NotificationsPage } from './Notifications';
import { SettingsPage } from './SettingsPage';
import { StatsPage } from './StatsPage';
import { otherSeed } from './seedData';

export const routes: AppRoute[] = [
  { path: 'menjave', label: 'Menjave in odsotnosti', element: <SwapsPage /> },
  // Sick leave is a view inside the swaps tab; these routes (notification links, old links) open it directly.
  { path: 'bolniska', label: 'Bolniška', hidden: true, element: <SwapsPage /> },
  // Requests for leave, child care and education are a view of the same tab; `zahteve` is the old address of that list.
  { path: 'odsotnosti', label: 'Odsotnosti', hidden: true, element: <SwapsPage /> },
  { path: 'zahteve', label: 'Odsotnosti', hidden: true, element: <SwapsPage /> },
  { path: 'statistika', label: 'Statistika', element: <StatsPage /> },
  { path: 'nastavitve', label: 'Nastavitve', admin: true, audience: ['admin'], element: <SettingsPage /> },
  { path: 'obvestila', label: 'Obvestila', hidden: true, element: <NotificationsPage /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return otherSeed();
}

/** Header widgets of this module: the notification bell. */
export function HeaderExtras() {
  return <Bell />;
}

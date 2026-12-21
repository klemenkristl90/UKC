// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { MySchedulePage } from './MySchedulePage';
import { SchedulePage } from './SchedulePage';
import { scheduleSeed } from './seedData';

export const routes: AppRoute[] = [
  { path: 'urnik', label: 'Urnik', audience: ['admin'], element: <SchedulePage /> },
  // Read-only look at the published unit schedules, for the employee build (the grid itself is not in its menu).
  { path: 'urniki-enot', label: 'Urniki enot', audience: ['employee'], hidden: true, element: <SchedulePage /> },
  { path: 'moj-urnik', label: 'Moj urnik', audience: ['employee'], element: <MySchedulePage /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return scheduleSeed();
}

// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { MySchedulePage } from './MySchedulePage';
import { SchedulePage } from './SchedulePage';
import { scheduleSeed } from './seedData';

export const routes: AppRoute[] = [
  { path: 'urnik', label: 'Urnik', element: <SchedulePage /> },
  { path: 'moj-urnik', label: 'Moj urnik', element: <MySchedulePage /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return scheduleSeed();
}

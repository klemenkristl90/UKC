// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { MySchedulePage } from './MySchedulePage';
import { OfficialSchedule } from './OfficialSchedule';
import { SchedulePage } from './SchedulePage';
import { scheduleSeed } from './seedData';

export const routes: AppRoute[] = [
  { path: 'urnik', label: 'Urnik', audience: ['admin'], element: <SchedulePage /> },
  // The published schedule as on the notice board: read-only, no editor, no totals (employee build and the full shell).
  { path: 'uradni-urnik', label: 'Uradni urnik', audience: ['employee'], element: <OfficialSchedule /> },
  // Old name of the same page.
  { path: 'urniki-enot', label: 'Uradni urnik', audience: ['employee'], hidden: true, element: <OfficialSchedule /> },
  { path: 'moj-urnik', label: 'Moj urnik', audience: ['employee'], element: <MySchedulePage /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return scheduleSeed();
}

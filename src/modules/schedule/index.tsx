// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { SchedulePage } from './SchedulePage';
export const routes: AppRoute[] = [
  { path: 'urnik', label: 'Urnik', element: <SchedulePage /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return {};
}


// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { ExportsPage } from './ExportsPage';

export const routes: AppRoute[] = [
  { path: 'izvozi', label: 'Izvozi', element: <ExportsPage /> },
];

/** Extra anonymised demo rows for this module's tables. Exports only read what other modules publish. */
export function seed(): ModuleSeed {
  return {};
}

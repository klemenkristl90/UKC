// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { ExportsPage } from './ExportsPage';

export { PersonalDownloads } from './PersonalDownloads';

export const routes: AppRoute[] = [
  // Admin tool (whole-schedule PDF, Excel). Employees download their own schedule from "Moj urnik".
  { path: 'izvozi', label: 'Izvozi', admin: true, audience: ['admin'], element: <ExportsPage /> },
];

/** Extra anonymised demo rows for this module's tables. Exports only read what other modules publish. */
export function seed(): ModuleSeed {
  return {};
}

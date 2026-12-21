// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { Placeholder } from '@/ui/Placeholder';
export const routes: AppRoute[] = [
  { path: 'izvozi', label: 'Izvozi', element: <Placeholder title="PDF in izvozi" owner="modul PDF in izvozi" items={['PDF za oglasno desko', 'Excel v obstoječi obliki', 'iCal naročnina']} /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return {};
}


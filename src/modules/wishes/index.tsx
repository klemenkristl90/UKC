// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { Placeholder } from '@/ui/Placeholder';
export const routes: AppRoute[] = [
  { path: 'moj-mesec', label: 'Moj mesec', element: <Placeholder title="Moj mesec" owner="modul Želje" items={['Koledar želja', 'Števec obveze', 'Trajne želje', 'Oddaja do roka']} /> },
  { path: 'plosca', label: 'Plošča', admin: true, element: <Placeholder title="Nadzorna plošča" owner="modul Želje" items={['Kdo je oddal želje', 'Opomniki', 'Odprte prošnje']} /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return {};
}


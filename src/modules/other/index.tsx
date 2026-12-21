// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { Placeholder } from '@/ui/Placeholder';
export const routes: AppRoute[] = [
  { path: 'menjave', label: 'Menjave', element: <Placeholder title="Menjave in odsotnosti" owner="modul Ostalo" items={['Menjava 1:1', 'Prevzem izmene', 'Bolniška in iskanje zamenjave']} /> },
  { path: 'statistika', label: 'Statistika', element: <Placeholder title="Moja statistika" owner="modul Ostalo" items={['Ure, saldo, nočne, vikendi, prazniki', 'Pregled pravičnosti']} /> },
];

/** Extra anonymised demo rows for this module's tables. */
export function seed(): ModuleSeed {
  return {};
}

/** Header widgets of this module (e.g. notification bell). */
export function HeaderExtras() {
  return null;
}

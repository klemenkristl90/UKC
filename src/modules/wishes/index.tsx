// Public surface of the module: routes, seed and (optionally) header widgets. App.tsx only imports from here.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { BoardPage } from './BoardPage';
import { MyMonthPage } from './MyMonthPage';
import { wishesSeed } from './seedData';

export const routes: AppRoute[] = [
  { path: 'moj-mesec', label: 'Moje želje', audience: ['employee'], element: <MyMonthPage /> },
  { path: 'plosca', label: 'Plošča', admin: true, audience: ['admin'], element: <BoardPage /> },
];

/** Extra anonymised demo rows for this module's tables (wishes for February 2027). */
export function seed(): ModuleSeed {
  return wishesSeed();
}

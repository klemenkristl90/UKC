// Public surface of the module: one personal tab "Plača". App.tsx only imports from the module registry.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { PayrollPage } from './PayrollPage';

export const routes: AppRoute[] = [
  { path: 'placa', label: 'Plača', element: <PayrollPage /> },
];

/** No demo rows: payslips are personal and never seeded. */
export function seed(): ModuleSeed {
  return {};
}

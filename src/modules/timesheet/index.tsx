// Public surface of the module "Ure in obračun".
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import { DEFAULT_PAY_RATES } from '@/domain/timesheet';
import { TimesheetPage } from './TimesheetPage';

export const routes: AppRoute[] = [
  { path: 'ure', label: 'Ure in obračun', element: <TimesheetPage /> },
];

export function seed(): ModuleSeed {
  return { payRates: [DEFAULT_PAY_RATES] };
}

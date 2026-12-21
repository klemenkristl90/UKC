// Registry of modules. Order here = order of tabs.
import type { AppRoute, ModuleSeed } from '@/ui/routes';
import * as wishes from './wishes';
import * as schedule from './schedule';
import * as other from './other';
import * as exportsModule from './exports';
import * as auth from './auth';
import * as payroll from './payroll';
import * as requests from './requests';
import * as timesheet from './timesheet';

const modules = [wishes, schedule, other, requests, timesheet, exportsModule, auth, payroll];
export const ROUTES: AppRoute[] = modules.flatMap((m) => m.routes);
export const moduleSeeds = (): ModuleSeed[] => modules.map((m) => m.seed());

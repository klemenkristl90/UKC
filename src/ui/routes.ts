import type { ReactNode } from 'react';
import type { Tables, TableName } from '@/domain/types';

export interface AppRoute {
  /** Plain hash name, e.g. 'moj-mesec'. */
  path: string;
  label: string;
  /** Visible to superadmin only. */
  admin?: boolean;
  /** Reachable but not shown in the tab bar. */
  hidden?: boolean;
  element: ReactNode;
}
/** Extra demo rows a module adds to the seed. */
export type ModuleSeed = { [K in TableName]?: Tables[K][] };

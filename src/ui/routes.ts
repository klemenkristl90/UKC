import type { ReactNode } from 'react';
import type { Tables, TableName } from '@/domain/types';

export interface AppRoute {
  /** Plain hash name, e.g. 'moj-mesec'. */
  path: string;
  label: string;
  /** Visible to superadmin only. */
  admin?: boolean;
  /**
   * Which app (build) shows this route in its main navigation. Missing = both. The employee build registers
   * only routes that include 'employee'; the admin build registers all of them and lists the 'admin' ones.
   */
  audience?: ('admin' | 'employee')[];
  /** Reachable but not shown in the tab bar. */
  hidden?: boolean;
  element: ReactNode;
}
/** Extra demo rows a module adds to the seed. */
export type ModuleSeed = { [K in TableName]?: Tables[K][] };

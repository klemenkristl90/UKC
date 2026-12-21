import type { Person } from './types';

/**
 * Person who is placed on rosters and counted in schedule statistics: an active person not marked
 * `rostered: false` (secretary, head of department). Inactive people (pending registrations,
 * deactivated accounts) are left out too.
 */
export function isRostered(p: Pick<Person, 'active' | 'rostered'>): boolean {
  return p.active && p.rostered !== false;
}

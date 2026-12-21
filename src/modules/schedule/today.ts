import type { ISODate } from '@/domain/types';

/** "Today" for the whole module. Demo: a fixed day inside the seeded month. Replace with the real date in production. */
export function today(): ISODate {
  return '2027-01-08';
}

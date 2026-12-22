// Requests for absences and late wishes (data and demo rows).
import type { AppRoute, ModuleSeed } from '@/ui/routes';

// No page of its own: the panels are shown inside Menjave in odsotnosti and Moje želje.
export const routes: AppRoute[] = [];

/** Demo rows (anonymised seed only): one request in every interesting state. */
export function seed(): ModuleSeed {
  const at = (d: string) => `${d}T08:30:00Z`;
  return {
    requests: [
      { id: 'req_demo_1', personId: 'SPEC02', type: 'leave', from: '2027-02-15', to: '2027-02-19', description: 'Zimske počitnice.', status: 'submitted', createdAt: at('2026-12-18'), submittedAt: at('2026-12-18'), updatedAt: at('2026-12-18') },
      { id: 'req_demo_2', personId: 'SPEC04', type: 'education', from: '2027-01-21', to: '2027-01-22', description: 'Tečaj ALS, Ljubljana.', status: 'approved', createdAt: at('2026-12-10'), submittedAt: at('2026-12-10'), updatedAt: at('2026-12-12'), decidedBy: 'SPEC01', decidedAt: at('2026-12-12'), adminComment: 'Odobreno, kotizacijo uredi tajništvo.', applied: 'v objavljeni urnik vpisano SI za 2 dni' },
      { id: 'req_demo_3', personId: 'SPZ01', type: 'shift_wish', from: '2027-01-30', to: '2027-01-30', shiftCode: 'BD1', description: 'Rad bi delal dnevno z mentorjem.', status: 'rejected', createdAt: at('2026-12-11'), submittedAt: at('2026-12-11'), updatedAt: at('2026-12-13'), decidedBy: 'SPEC01', decidedAt: at('2026-12-13'), adminComment: 'Ta dan je dnevna že polno zasedena, predlagam 31. 1.' },
      { id: 'req_demo_5', personId: 'SPEC02', type: 'unavailable', from: '2027-02-06', to: '2027-02-06', description: 'Družinski dogodek.', status: 'draft', createdAt: at('2026-12-19'), updatedAt: at('2026-12-19') },
    ],
  };
}

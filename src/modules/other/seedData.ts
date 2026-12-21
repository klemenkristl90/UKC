// Deterministic demo rows of this module. They match the shifts of the anonymised December 2026 and January 2027
// seeds (src/data/seed-uc-*.json) and the real "today" of the app (21 Dec 2026).
import type { ModuleSeed } from '@/ui/routes';

const ADMIN = 'SPEC01';

export function otherSeed(): ModuleSeed {
  return {
    // Code for "other" absences. Assumption: the department has no confirmed code for it.
    shiftTypes: [{
      id: 'IZR', code: 'IZR', name: 'Druga odsotnost (izredni dopust)', unit: null, kind: 'absence',
      creditHours: 8, isNight: false, group: 'IZR', color: '#e9e9e9', assumption: true,
    }],
    swaps: [
      // Waits for the counterpart (the default demo user SPEC01 sees it under "Čaka name").
      { id: 'swp_demo_1', type: 'swap', requesterId: 'SPEC03', fromDate: '2027-01-22', fromCode: 'BD1',
        counterpartId: 'SPEC01', toDate: '2027-01-10', toCode: 'BD1', status: 'waiting_counterpart',
        note: 'V nedeljo imam družinsko obveznost.', createdAt: '2027-01-07T18:40:00.000Z' },
      // A specializant takes a specialist's shift: the team composition changes, so the admin decides.
      { id: 'swp_demo_2', type: 'takeover', requesterId: 'SPEC11', fromDate: '2027-01-23', fromCode: 'BD1',
        counterpartId: 'SPZ14', status: 'waiting_admin', checkNote: 'Sestava BD 23. 1. 2027: samostojnih 3 → 2',
        createdAt: '2027-01-07T09:15:00.000Z' },
      // Already applied: the seeded schedule is the state after this swap.
      { id: 'swp_demo_3', type: 'swap', requesterId: 'SPEC07', fromDate: '2027-01-04', fromCode: 'BD1',
        counterpartId: 'SPEC02', toDate: '2027-01-05', toCode: 'BD1', status: 'approved', decidedBy: ADMIN,
        decidedAt: '2027-01-02T11:05:00.000Z', createdAt: '2027-01-02T10:30:00.000Z' },
      // Both sides agreed, nothing to warn about: still waits for the admin's confirmation.
      { id: 'swp_demo_6', type: 'swap', requesterId: 'SPEC06', fromDate: '2027-01-22', fromCode: 'BD1',
        counterpartId: 'SPEC02', toDate: '2027-01-28', toCode: 'BD1', status: 'waiting_admin',
        checkNote: 'Brez opozoril: pravila so upoštevana, pokritost je enaka.', createdAt: '2026-12-20T16:30:00.000Z' },
      // Offers on the market.
      { id: 'swp_demo_4', type: 'market', requesterId: 'SPEC10', fromDate: '2027-01-16', fromCode: 'BD1',
        status: 'waiting_counterpart', note: 'Če kdo potrebuje ure.', createdAt: '2027-01-06T12:00:00.000Z' },
      { id: 'swp_demo_5', type: 'market', requesterId: 'SPZ11', fromDate: '2027-01-28', fromCode: 'BD1',
        status: 'waiting_counterpart', createdAt: '2027-01-07T20:10:00.000Z' },
    ],
    // Leave requests are not handled in the app any more; the table stays for sick leave confirmed by the admin.
    sickReports: [
      // Waits for the admin (SPEC03 has a night shift, so a replacement has to be found).
      { id: 'sick_demo_1', personId: 'SPEC03', reportedBy: 'SPEC03', from: '2026-12-22', to: '2026-12-22',
        shifts: [{ date: '2026-12-22', code: 'BN1' }], status: 'reported', createdAt: '2026-12-21T06:40:00.000Z' },
      { id: 'sick_demo_2', personId: 'SPEC11', reportedBy: 'SPEC11', from: '2026-12-24', to: '2026-12-24',
        shifts: [{ date: '2026-12-24', code: 'BD1' }], status: 'reported', createdAt: '2026-12-21T07:15:00.000Z' },
      // Confirmed with a replacement: the December schedule already holds BS for SPEC15 and the shift of SPEC20.
      { id: 'sick_demo_3', personId: 'SPEC15', reportedBy: 'SPEC15', from: '2026-12-12', to: '2026-12-12',
        shifts: [{ date: '2026-12-12', code: 'BD1' }], status: 'confirmed', createdAt: '2026-12-12T05:50:00.000Z',
        decidedBy: ADMIN, decidedAt: '2026-12-12T06:20:00.000Z',
        resolution: [{ date: '2026-12-12', code: 'BD1', outcome: 'replaced', replacementId: 'SPEC20' }] },
      // Rejected with a reason (the employee demo person sees it in the history).
      { id: 'sick_demo_4', personId: 'SPEC02', reportedBy: 'SPEC02', from: '2026-12-14', to: '2026-12-14',
        shifts: [{ date: '2026-12-14', code: 'BN1' }], status: 'rejected', createdAt: '2026-12-13T21:10:00.000Z',
        decidedBy: ADMIN, decidedAt: '2026-12-13T21:30:00.000Z', decisionNote: 'Prijava je bila podvojena, izmena je že urejena.' },
    ],
    notifications: [
      { id: 'ntf_demo_1', personId: ADMIN, kind: 'schedule_published', text: 'Urnik za januar 2027 je objavljen.', read: true, createdAt: '2026-12-22T10:00:00.000Z', link: 'urnik' },
      { id: 'ntf_demo_2', personId: ADMIN, kind: 'swap_approved', text: 'Menjava je potrjena in vpisana v urnik: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02).', read: true, createdAt: '2027-01-02T11:05:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_3', personId: ADMIN, kind: 'swap_admin', text: 'Menjava čaka na potrditev: Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11.', read: false, createdAt: '2027-01-07T09:20:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_4', personId: ADMIN, kind: 'sick_reported', text: 'Prijava bolniške: Specialist 03, 22. 12. 2026. Izmene: BN1 22. 12. 2026. Potrebna je potrditev in zamenjava.', read: false, createdAt: '2026-12-21T06:40:00.000Z', link: 'bolniska' },
      { id: 'ntf_demo_10', personId: ADMIN, kind: 'sick_reported', text: 'Prijava bolniške: Specialist 11, 24. 12. 2026. Izmene: BD1 24. 12. 2026. Potrebna je potrditev in zamenjava.', read: false, createdAt: '2026-12-21T07:15:00.000Z', link: 'bolniska' },
      { id: 'ntf_demo_11', personId: ADMIN, kind: 'swap_admin', text: 'Menjava čaka na potrditev: Specialist 06 (BD1 22. 1. 2027) ↔ Specialist 02 (BD1 28. 1. 2027).', read: false, createdAt: '2026-12-20T16:35:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_12', personId: 'SPEC02', kind: 'sick_rejected', text: 'Prijava bolniške 14. 12. 2026 je zavrnjena. Razlog: Prijava je bila podvojena, izmena je že urejena.', read: true, createdAt: '2026-12-13T21:30:00.000Z', link: 'bolniska' },
      { id: 'ntf_demo_5', personId: ADMIN, kind: 'swap_request', text: 'Prošnja čaka nate: Specialist 03 (BD1 22. 1. 2027) ↔ Specialist 01 (BD1 10. 1. 2027). Potrdi ali zavrni.', read: false, createdAt: '2027-01-07T18:40:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_6', personId: 'SPEC07', kind: 'swap_approved', text: 'Menjava je potrjena in vpisana v urnik: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02).', read: false, createdAt: '2027-01-02T11:05:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_7', personId: 'SPEC02', kind: 'swap_approved', text: 'Menjava je potrjena in vpisana v urnik: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02).', read: true, createdAt: '2027-01-02T11:05:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_8', personId: 'SPEC11', kind: 'swap_waiting', text: 'Menjava čaka na potrditev admina: Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11. Urnik se spremeni šele po potrditvi.', read: false, createdAt: '2027-01-07T09:20:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_9', personId: 'SPZ14', kind: 'swap_waiting', text: 'Menjava čaka na potrditev admina: Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11. Urnik se spremeni šele po potrditvi.', read: false, createdAt: '2027-01-07T09:20:00.000Z', link: 'menjave' },
    ],
    audit: [
      { id: 'aud_demo_1', at: '2027-01-02T10:30:00.000Z', actorId: 'SPEC07', action: 'swap.created', detail: 'Specialist 07 (BD1 4. 1. 2027) ↔ Specialist 02 (BD1 5. 1. 2027)' },
      { id: 'aud_demo_2', at: '2027-01-02T11:05:00.000Z', actorId: 'SPEC02', action: 'schedule.change', detail: 'Menjava: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02) (potrdil(a) Specialist 01)' },
      { id: 'aud_demo_3', at: '2027-01-06T12:00:00.000Z', actorId: 'SPEC10', action: 'swap.created', detail: 'Specialist 10 ponuja BD1 16. 1. 2027 na borzi' },
      { id: 'aud_demo_4', at: '2027-01-07T09:15:00.000Z', actorId: 'SPEC11', action: 'swap.created', detail: 'Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11' },
      { id: 'aud_demo_5', at: '2026-12-21T06:40:00.000Z', actorId: 'SPEC03', action: 'sick.reported', detail: 'Specialist 03: bolniška 22. 12. 2026' },
      { id: 'aud_demo_7', at: '2026-12-12T06:20:00.000Z', actorId: ADMIN, action: 'schedule.change', detail: 'Bolniška: Specialist 15, 12. 12. 2026 → BS. BD1 12. 12. 2026: Specialist 20.' },
      { id: 'aud_demo_8', at: '2026-12-20T16:30:00.000Z', actorId: 'SPEC02', action: 'swap.waiting_admin', detail: 'Specialist 06 (BD1 22. 1. 2027) ↔ Specialist 02 (BD1 28. 1. 2027). Preverjanje: Brez opozoril: pravila so upoštevana, pokritost je enaka.' },
      { id: 'aud_demo_6', at: '2027-01-07T18:40:00.000Z', actorId: 'SPEC03', action: 'swap.created', detail: 'Specialist 03 (BD1 22. 1. 2027) ↔ Specialist 01 (BD1 10. 1. 2027)' },
    ],
  };
}

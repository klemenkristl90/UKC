// Deterministic demo rows of this module. They match the shifts of the anonymised January 2027 seed
// (src/data/seed-uc-2027-01.json) and the demo "today" (8 Jan 2027).
import type { ModuleSeed } from '@/ui/routes';

const ADMIN = 'SPEC01';

export function otherSeed(): ModuleSeed {
  return {
    // Code for "other" absences. Assumption: the department has no confirmed code for it.
    shiftTypes: [{
      id: 'IZR', code: 'IZR', name: 'Druga odsotnost (izredni dopust)', unit: null, kind: 'absence',
      creditHours: 12, isNight: false, group: 'IZR', color: '#e9e9e9', assumption: true,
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
        counterpartId: 'SPEC02', toDate: '2027-01-05', toCode: 'BD1', status: 'approved', decidedBy: 'system',
        decidedAt: '2027-01-02T11:05:00.000Z', createdAt: '2027-01-02T10:30:00.000Z' },
      // Offers on the market.
      { id: 'swp_demo_4', type: 'market', requesterId: 'SPEC10', fromDate: '2027-01-16', fromCode: 'BD1',
        status: 'waiting_counterpart', note: 'Če kdo potrebuje ure.', createdAt: '2027-01-06T12:00:00.000Z' },
      { id: 'swp_demo_5', type: 'market', requesterId: 'SPZ11', fromDate: '2027-01-28', fromCode: 'BD1',
        status: 'waiting_counterpart', createdAt: '2027-01-07T20:10:00.000Z' },
    ],
    absences: [
      // Leave request over two shifts (PA1D on the 21st, BN1 on the 22nd): coverage would drop below the minimum.
      { id: 'abs_demo_1', personId: 'SPEC17', type: 'LD', from: '2027-01-21', to: '2027-01-22', status: 'requested',
        note: 'Selitev.', createdAt: '2027-01-07T14:20:00.000Z' },
    ],
    notifications: [
      { id: 'ntf_demo_1', personId: ADMIN, kind: 'schedule_published', text: 'Urnik za januar 2027 je objavljen.', read: true, createdAt: '2026-12-22T10:00:00.000Z', link: 'urnik' },
      { id: 'ntf_demo_2', personId: ADMIN, kind: 'swap_approved', text: 'Menjava je odobrena in vpisana v urnik: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02).', read: true, createdAt: '2027-01-02T11:05:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_3', personId: ADMIN, kind: 'swap_admin', text: 'Prošnja čaka na odobritev: Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11.', read: false, createdAt: '2027-01-07T09:20:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_4', personId: ADMIN, kind: 'absence_request', text: 'Nova prošnja za odsotnost: Specialist 17, LD 21. 1. 2027–22. 1. 2027.', read: false, createdAt: '2027-01-07T14:20:00.000Z', link: 'odsotnosti' },
      { id: 'ntf_demo_5', personId: ADMIN, kind: 'swap_request', text: 'Prošnja čaka nate: Specialist 03 (BD1 22. 1. 2027) ↔ Specialist 01 (BD1 10. 1. 2027). Potrdi ali zavrni.', read: false, createdAt: '2027-01-07T18:40:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_6', personId: 'SPEC07', kind: 'swap_approved', text: 'Menjava je odobrena in vpisana v urnik: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02).', read: false, createdAt: '2027-01-02T11:05:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_7', personId: 'SPEC02', kind: 'swap_approved', text: 'Menjava je odobrena in vpisana v urnik: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02).', read: true, createdAt: '2027-01-02T11:05:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_8', personId: 'SPEC11', kind: 'swap_waiting', text: 'Menjava čaka na odobritev admina: Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11.', read: false, createdAt: '2027-01-07T09:20:00.000Z', link: 'menjave' },
      { id: 'ntf_demo_9', personId: 'SPZ14', kind: 'swap_waiting', text: 'Menjava čaka na odobritev admina: Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11.', read: false, createdAt: '2027-01-07T09:20:00.000Z', link: 'menjave' },
    ],
    audit: [
      { id: 'aud_demo_1', at: '2027-01-02T10:30:00.000Z', actorId: 'SPEC07', action: 'swap.created', detail: 'Specialist 07 (BD1 4. 1. 2027) ↔ Specialist 02 (BD1 5. 1. 2027)' },
      { id: 'aud_demo_2', at: '2027-01-02T11:05:00.000Z', actorId: 'SPEC02', action: 'schedule.change', detail: 'Menjava: 4. 1. 2027 BD1: Specialist 02 (namesto: Specialist 07); 5. 1. 2027 BD1: Specialist 07 (namesto: Specialist 02) (samodejno odobreno)' },
      { id: 'aud_demo_3', at: '2027-01-06T12:00:00.000Z', actorId: 'SPEC10', action: 'swap.created', detail: 'Specialist 10 ponuja BD1 16. 1. 2027 na borzi' },
      { id: 'aud_demo_4', at: '2027-01-07T09:15:00.000Z', actorId: 'SPEC11', action: 'swap.created', detail: 'Specializant 14 prevzame BD1 23. 1. 2027 od: Specialist 11' },
      { id: 'aud_demo_5', at: '2027-01-07T14:20:00.000Z', actorId: 'SPEC17', action: 'absence.requested', detail: 'Specialist 17: LD 21. 1. 2027–22. 1. 2027' },
      { id: 'aud_demo_6', at: '2027-01-07T18:40:00.000Z', actorId: 'SPEC03', action: 'swap.created', detail: 'Specialist 03 (BD1 22. 1. 2027) ↔ Specialist 01 (BD1 10. 1. 2027)' },
    ],
  };
}

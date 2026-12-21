// Deterministic demo wishes for February 2027 (about 60 % of people submitted). Anonymised:
// the patterns follow typical requests (see primeri-mailov.md), the people are "Specialist 01" etc.
import raw from '@/data/seed-uc-2027-01.json';
import type { StandingWish, Wish, WishSubmission } from '@/domain/types';
import type { ModuleSeed } from '@/ui/routes';

const MONTH = '2027-02';
const people = (raw as unknown as { osebe: { id: string; vloga: string }[] }).osebe;

const pad = (n: number) => String(n).padStart(2, '0');
const date = (d: number) => `${MONTH}-${pad(d)}`;

/** Small seeded generator (mulberry32) so every start gives the same rows. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pickDays(r: () => number, count: number, from = 1, to = 28): number[] {
  const set = new Set<number>();
  while (set.size < count) set.add(from + Math.floor(r() * (to - from + 1)));
  return [...set].sort((a, b) => a - b);
}

const ROTATIONS = ['EzB', 'Anestezija', 'Interna klinika', 'Pediatrija', 'Travmatologija', 'ZD, nujna medicinska pomoč'];
const FREE_TEXTS = [
  'Polna delovna obveza, prosim brez dodatnega razpisa.',
  'Kot vedno: ne vikend nočnih, vikend dnevne lahko.',
  'V ostalem brez želja.',
  'Če gre, prosim nočno 10. 2.; dnevna naj bo eden od označenih dni.',
  'Vaje imam 18. 2., prosim da sem takrat razpisan na EzB.',
  '',
];

export function wishesSeed(): ModuleSeed {
  const wishes: Wish[] = [];
  const submissions: WishSubmission[] = [];
  const standing: StandingWish[] = [];
  const put = (personId: string, day: number, w: Omit<Wish, 'id' | 'personId' | 'date'>) => {
    const id = `w_${personId}_${date(day)}`;
    const at = wishes.findIndex((x) => x.id === id);
    const row = { id, personId, date: date(day), ...w };
    if (at >= 0) wishes[at] = row; else wishes.push(row);
  };

  people.forEach((p, i) => {
    const r = rng(i * 7919 + 17);
    const sub: WishSubmission = { id: `sub_${p.id}_${MONTH}`, personId: p.id, month: MONTH, status: 'draft' };
    const isTrainee = p.vloga !== 'specialist';
    if (i === 0) {
      // The demo user (admin, also an employee): a started draft.
      put(p.id, 3, { type: 'WD', priority: 'nice' });
      put(p.id, 12, { type: 'F', priority: 'nice' });
      put(p.id, 13, { type: 'F', priority: 'nice' });
      put(p.id, 18, { type: 'EXT', priority: 'must', from: '08:00', to: '13:00', label: 'FZV do 13.00' });
      submissions.push({ ...sub, wantedDayShifts: 6, wantedNightShifts: 4 });
      standing.push({ id: `sw_${p.id}_1`, personId: p.id, weekday: 1, type: 'XN', note: 'stalna obveznost ob torkih zvečer' });
      return;
    }
    if (![1, 2, 3].includes(i % 5)) return; // 60 % submit, the rest have nothing yet
    const submittedAt = `2027-01-${pad(2 + (i % 6))}T${pad(7 + (i % 12))}:${pad((i * 13) % 60)}:00Z`;
    Object.assign(sub, { status: 'submitted', submittedAt });
    if (isTrainee) sub.rotationPlace = ROTATIONS[i % ROTATIONS.length];
    sub.freeText = FREE_TEXTS[i % FREE_TEXTS.length] || undefined;

    switch (i % 7) {
      case 0: { // "ne me pisati dnevne … ne me pisati nočne …" plus leave
        pickDays(r, 5, 1, 12).forEach((d) => put(p.id, d, { type: 'XD', priority: 'must' }));
        pickDays(r, 4, 1, 12).forEach((d) => put(p.id, d, { type: 'XN', priority: 'must' }));
        [15, 16, 17, 18, 19].forEach((d) => put(p.id, d, { type: 'LD', priority: 'must' }));
        break;
      }
      case 1: { // works elsewhere too: external obligations with hours
        [3, 10, 17].forEach((d) => put(p.id, d, { type: 'EXT', priority: 'must', from: '08:00', to: '13:00', label: 'FZV do 13.00' }));
        put(p.id, 4, { type: 'EXT', priority: 'must', from: '07:00', to: '15:00', label: 'ZD ambulanta' });
        pickDays(r, 3, 20, 28).forEach((d) => put(p.id, d, { type: 'X', priority: 'must' }));
        put(p.id, 12, { type: 'F', priority: 'nice' });
        put(p.id, 6, { type: 'WD', priority: 'nice' });
        put(p.id, 7, { type: 'WN', priority: 'nice' });
        break;
      }
      case 2: { // one day + one night, with alternatives
        sub.wantedDayShifts = 1; sub.wantedNightShifts = 1;
        put(p.id, 10, { type: 'WN', priority: 'nice' });
        [23, 24, 25].forEach((d) => put(p.id, d, { type: 'WD', priority: 'nice', altGroup: `alt_${p.id}_1` }));
        break;
      }
      case 3: { // leave and a confidential reason
        [16, 17, 18, 19].forEach((d) => put(p.id, d, { type: 'LD', priority: 'must' }));
        pickDays(r, 3, 1, 12).forEach((d) => put(p.id, d, { type: 'XN', priority: 'nice' }));
        sub.confidentialNote = 'Prosim za čim manj nočnih zaradi terapije.';
        break;
      }
      case 4: { // full obligation, no overtime, a few free days
        sub.noOvertime = true;
        const d0 = 2 + Math.floor(r() * 20);
        [d0, d0 + 1].forEach((d) => put(p.id, d, { type: 'F', priority: 'nice' }));
        pickDays(r, 2).forEach((d) => put(p.id, d, { type: 'WD', priority: 'nice' }));
        put(p.id, 26, { type: 'SI', priority: 'must', note: 'seminar' });
        break;
      }
      case 5: { // standing wishes only
        standing.push({ id: `sw_${p.id}_1`, personId: p.id, weekday: null, weekendOnly: true, type: 'XN', note: 'ne vikend nočnih' });
        pickDays(r, 2).forEach((d) => put(p.id, d, { type: 'X', priority: 'must' }));
        break;
      }
      default: { // mixed
        pickDays(r, 3).forEach((d) => put(p.id, d, { type: 'WD', priority: 'nice' }));
        pickDays(r, 2).forEach((d) => put(p.id, d, { type: 'WN', priority: 'nice' }));
        pickDays(r, 3).forEach((d) => put(p.id, d, { type: 'X', priority: 'must' }));
        if (isTrainee) standing.push({ id: `sw_${p.id}_1`, personId: p.id, weekday: 2, type: 'MENTOR', note: 'mentorski dan' });
      }
    }
    submissions.push(sub);
  });

  // One person is away for the whole month ("ta mesec me ni").
  const away = submissions.find((s) => s.status === 'submitted' && wishes.filter((w) => w.personId === s.personId).length <= 3);
  if (away) {
    away.awayWholeMonth = true;
    away.freeText = 'Februarja ne bom mogel delati v UC, sem na daljšem dopustu.';
    for (let k = wishes.length - 1; k >= 0; k--) if (wishes[k].personId === away.personId) wishes.splice(k, 1);
  }
  return { wishes, wishSubmissions: submissions, standingWishes: standing };
}

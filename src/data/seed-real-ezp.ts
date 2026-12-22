// Days of rotation and absence of the EzB people that only the EzP/MK workbook knows (src/data/real-ezp.json, made by
// scripts/import-ezp-mk.py). They become "ure drugje" (time adjustments), so the balance stops showing a false minus.
// Counted: a day with a department or absence code on which the UC workbook has no entry, 8 h each, never above the
// month's obligation. NOT counted: X (not available, no hours known), shifts of the boards (the UC workbook is the
// final word for them) and codes whose meaning nobody confirmed yet (PD, MD, DM ...): those are only named in the note.
import ezp from './real-ezp.json';
import type { Holiday, TimeAdjustment, YearMonth } from '@/domain/types';
import { HOURS_PER_WORKDAY, obligationHours, round1 } from '@/domain/hours';

interface EzpRow { where: string; days: Record<string, string> }
const sheets = ezp as unknown as Record<YearMonth, Record<string, EzpRow>>;

/** Departments of a rotation and duty there. */
const ELSEWHERE = /^(OIIM|EIIT.*|SB|PHE|EHP|VUZ|CH|HNMP|TRB|ABD|AMB)$/;
/** Absences as the EzP/MK workbook writes them. */
const ABSENCE = /^(LD|RLD|SLD|ŠLD|ŠD|SI|SV|KU|BS)$/;
/** Seen in the workbook, meaning not confirmed: shown to the administrator, not counted. */
const UNCLEAR = /^(PD|MD|DM|MD\/DM|MD\+DM|X-MD|FZV.*|RSK|B\/U)$/;

const tally = (codes: string[]) => [...codes.reduce((m, c) => m.set(c, (m.get(c) ?? 0) + 1), new Map<string, number>())].map(([c, n]) => `${n}× ${c}`).join(', ');

export function ezpElsewhere(
  persons: { id: string; employmentPct: number }[],
  ucMonths: Record<YearMonth, Record<string, Record<string, string>>>,
  holidays: Holiday[],
  hoursOnBoards: (personId: string, month: YearMonth) => number,
  enteredBy: string,
): TimeAdjustment[] {
  const out: TimeAdjustment[] = [];
  for (const month of Object.keys(sheets).sort()) {
    for (const [pid, row] of Object.entries(sheets[month])) {
      const person = persons.find((p) => p.id === pid);
      if (!person) continue;
      const mine = ucMonths[month]?.[pid] ?? {};
      const free = Object.entries(row.days).filter(([d]) => !(d in mine)).map(([, c]) => c);
      const counted = free.filter((c) => ELSEWHERE.test(c) || ABSENCE.test(c));
      const unclear = free.filter((c) => UNCLEAR.test(c));
      if (!counted.length) continue;
      const room = Math.max(0, obligationHours(month, person.employmentPct, holidays) - hoursOnBoards(pid, month));
      const hours = round1(Math.min(counted.length * HOURS_PER_WORKDAY, room));
      if (hours <= 0) continue;
      const note = `Razpored EzP/MK${row.where ? ` (kroži: ${row.where})` : ''}: ${tally(counted)}, po 8 h`
        + (hours < counted.length * HOURS_PER_WORKDAY ? ', omejeno na obvezo' : '')
        + (unclear.length ? `. Ni šteto, pomen kode ni potrjen: ${tally(unclear)}` : '');
      out.push({ id: `adj_ezp_${pid}_${month}`, personId: pid, month, hours, note, enteredBy, createdAt: `${month}-01T08:00:00Z` });
    }
  }
  return out;
}

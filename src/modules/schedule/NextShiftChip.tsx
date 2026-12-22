import { useMemo } from 'react';
import { useTable } from '@/data/db';
import { today as getToday } from '@/domain/clock';
import { formatDate, weekday } from '@/domain/dates';
import { myShifts, nextShift, publishedVersions } from '@/domain/mySchedule';

const DAY = ['Pon', 'Tor', 'Sre', 'Čet', 'Pet', 'Sob', 'Ned'];

/** Short text for a date relative to today: "Danes", "Jutri", otherwise weekday and date. */
export function relativeDay(today: string, date: string): string {
  const n = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return n === 0 ? 'Danes' : n === 1 ? 'Jutri' : `${DAY[weekday(date)]} ${formatDate(date).replace(/\s?\d{4}$/, '')}`;
}

/** The person's next shift in the header, on every page: "Jutri BD1 7:00". Opens Moj urnik. */
export function NextShiftChip({ personId }: { personId: string }) {
  const versions = useTable('versions');
  const assignments = useTable('assignments');
  const types = useTable('shiftTypes');
  const posts = useTable('posts');
  const holidays = useTable('holidays');
  const today = getToday();
  const next = useMemo(
    () => nextShift(myShifts(personId, publishedVersions(versions), assignments, types, posts, holidays), today),
    [personId, versions, assignments, types, posts, holidays, today],
  );
  if (!next) return null;
  const when = relativeDay(today, next.date);
  return (
    <a className="next-chip" href="#moj-urnik" aria-label={`Naslednja izmena: ${when}, ${next.label}${next.times ? `, začetek ob ${next.times.start}` : ''}. Odpri Moj urnik.`}>
      <span className="next-chip-when">{when}</span>
      <b>{next.code}</b>
      {next.times && <span className="next-chip-time">{next.times.start}</span>}
    </a>
  );
}

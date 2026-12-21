// "Prenesi" block of the personal schedule page: personal PDF for the chosen month, iCal file and copy.
// Generators and previews are the ones of the admin export screen (./parts, ./lib); the PDF code loads only when opened.
import { useEffect, useMemo, useState } from 'react';
import { useTable } from '@/data/db';
import { formatMonth } from '@/domain/dates';
import type { Person, YearMonth } from '@/domain/types';
import { isEmbedded, prepareHostDownloads } from './lib/download';
import { allLatestPublished, type ScheduleTables } from './lib/scheduleData';
import { ICalPanel, PersonalPdfPanel } from './parts';

type Kind = 'pdf' | 'ical';

export function PersonalDownloads({ person, month }: { person: Person; month: YearMonth }) {
  const [open, setOpen] = useState<Kind | null>(null);
  // Ask the Claude preview for its save API ahead of the first click (no-op elsewhere).
  useEffect(() => { prepareHostDownloads(); }, []);
  const units = useTable('units');
  const persons = useTable('persons');
  const versions = useTable('versions');
  const assignments = useTable('assignments');
  const shiftTypes = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const tables = useMemo<ScheduleTables>(() => ({ units, persons, assignments, shiftTypes, holidays }), [units, persons, assignments, shiftTypes, holidays]);
  // Employees only ever get published schedules.
  const published = useMemo(() => allLatestPublished(versions), [versions]);
  return (
    <section className="panel sch-dl" aria-labelledby="sch-dl-h">
      <h3 id="sch-dl-h">Prenesi moj urnik</h3>
      <p className="note">
        Osebni PDF za {formatMonth(month)} in koledarska datoteka (.ics) za telefon ali računalnik.
        {isEmbedded() ? ' Če predogled prenos blokira, uporabi predogled in gumb Kopiraj.' : ''}
      </p>
      <div className="row sch-dl-btns" role="group" aria-label="Vrsta prenosa">
        <button type="button" className={open === 'pdf' ? 'pri' : ''} aria-expanded={open === 'pdf'} onClick={() => setOpen(open === 'pdf' ? null : 'pdf')}>PDF za {formatMonth(month)}</button>
        <button type="button" className={open === 'ical' ? 'pri' : ''} aria-expanded={open === 'ical'} onClick={() => setOpen(open === 'ical' ? null : 'ical')}>Moj urnik v koledar (.ics)</button>
      </div>
      {open === 'pdf' && <PersonalPdfPanel key={month} person={person} month={month} versions={published} tables={tables} />}
      {open === 'ical' && <ICalPanel person={person} versions={versions} tables={tables} compact />}
    </section>
  );
}

// Pieces of the export screens shared by the admin page (ExportsPage) and "Moj urnik" (PersonalDownloads).
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { formatDate, formatMonth, iso, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import { buildICalEvents, generateICal, type ICalEntry } from '@/domain/ical';
import type { Person, ScheduleVersion, YearMonth } from '@/domain/types';
import { DocPreview } from './DocPreview';
import { copyText, saveFile, type ActionResult } from './lib/download';
import { allLatestPublished, buildPersonalExport, UNIT_LABEL, type ScheduleTables } from './lib/scheduleData';

export type PdfLib = typeof import('./lib/pdfBundle');
export type XlsxLib = typeof import('./lib/xlsxBundle');

export function today(): string {
  const n = new Date();
  return formatDate(iso(n.getFullYear(), n.getMonth() + 1, n.getDate()));
}

/** Loads a lazily imported bundle once the panel that needs it is shown. */
export function useLazy<T>(load: () => Promise<T>): { lib: T | null; error: string | null } {
  const [lib, setLib] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    load().then((m) => { if (alive) setLib(() => m); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, []);
  return { lib, error };
}
export const loadPdf = () => import('./lib/pdfBundle');
export const loadXlsx = () => import('./lib/xlsxBundle');

export function Status({ result }: { result: ActionResult | null }) {
  return (
    <div className={`exports-status ${result ? (result.ok ? 'ok' : 'warn') : ''}`} role="status" aria-live="polite">
      {result?.message}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="exports-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="exports-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

/* ---------- Personal PDF ---------- */

export function PersonalPdfPanel({ person, month, versions, tables }: { person: Person; month: YearMonth; versions: ScheduleVersion[]; tables: ScheduleTables }) {
  const { lib, error } = useLazy<PdfLib>(loadPdf);
  const [result, setResult] = useState<ActionResult | null>(null);
  const data = useMemo(() => buildPersonalExport(person, month, versions, tables), [person, month, versions, tables]);
  const doc = useMemo(() => (lib ? lib.layoutPersonal(data, { generatedOn: today() }, lib.measureWith(lib.loadFonts())) : null), [lib, data]);
  const save = async () => {
    if (!lib || !doc) return;
    try {
      const bytes = lib.writePdf(doc, lib.loadFonts(), new Date());
      setResult(await saveFile(bytes, `Moj urnik ${person.displayName} ${month}${data.draft ? ' OSNUTEK' : ''}.pdf`, 'application/pdf'));
    } catch (e) {
      setResult({ ok: false, message: `PDF ni bilo mogoče pripraviti: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const hasShifts = data.days.some((d) => d.entries.length);
  return (
    <div>
      <div className="exports-controls">
        <button className="pri" onClick={save} disabled={!doc}>Prenesi osebni PDF</button>
      </div>
      <Status result={result} />
      {error && <p className="exports-status warn">Modula za PDF ni bilo mogoče naložiti: {error}</p>}
      {!hasShifts && <p className="note">Za {formatMonth(month)} ni objavljenih izmen za osebo {person.displayName}; koledar bo prazen.</p>}
      {doc && <DocPreview doc={doc} />}
    </div>
  );
}

/* ---------- iCal ---------- */

export function ICalPanel({ person, versions, tables, compact }: { person: Person; versions: ScheduleVersion[]; tables: ScheduleTables; compact?: boolean }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const input = useMemo(() => {
    const published = new Map(allLatestPublished(versions).map((v) => [v.id, v]));
    const entries: ICalEntry[] = tables.assignments
      .filter((a) => a.personId === person.id && published.has(a.versionId))
      .map((a) => {
        const v = published.get(a.versionId)!;
        return { date: a.date, code: a.code, versionNumber: v.number, unitLabel: UNIT_LABEL[v.unit], post: a.post };
      });
    return { personId: person.id, personName: person.displayName, entries, shiftTypes: tables.shiftTypes, holidays: tables.holidays };
  }, [person, versions, tables]);
  const events = useMemo(() => buildICalEvents({ ...input, now: new Date(0) }), [input]);
  const text = useMemo(() => generateICal({ ...input, now: new Date() }), [input]);
  const fileName = `urnik-uc-${person.id.toLowerCase()}.ics`;
  const time = (dt?: string) => (dt ? dt.slice(11).replace(':', '.') : '');

  return (
    <div>
      <div className="exports-controls">
        <button className="pri" onClick={async () => setResult(await saveFile(text, fileName, 'text/calendar;charset=utf-8'))} disabled={!events.length}>Prenesi .ics</button>
        <button onClick={async () => setResult(await copyText(text, 'besedilo koledarja (.ics)'))} disabled={!events.length}>Kopiraj besedilo .ics</button>
      </div>
      <Status result={result} />
      {!compact && <div className="exports-sub">
        <b>Naročnina na koledar (še ni na voljo)</b>
        <p className="note">
          Demo nima strežnika, zato se koledar zaenkrat prenese kot datoteka in uvozi ročno. Ko bo strežniški del, dobi vsak osebni naslov z žetonom;
          telefon ga doda enkrat (Google, Apple, Outlook) in spremembe urnika pridejo same. Izgledal bo tako:
        </p>
        <code className="exports-url" aria-label="Primer naročniškega naslova, še ni aktiven">webcal://urnik-uc.example/koledar/{person.id.toLowerCase()}/k3Jq…osebni-žeton.ics</code>
        <p className="note">
          Dogodki imajo stalne oznake (UID) in zaporedno številko različice, zato ponoven uvoz ali osvežitev naročnine dogodke posodobi in jih ne podvoji.
          Pri ročnem uvozu koledar ne izbriše izmene, ki je bila medtem odstranjena; to bo rešila naročnina.
        </p>
      </div>}
      {events.length === 0 ? (
        <p className="placeholder">Za osebo {person.displayName} ni objavljenih izmen, zato koledar nima dogodkov.</p>
      ) : (
        <>
          {compact ? <p className="note">{events.length} dogodkov v koledarski datoteki.</p> : <h3>Dogodki ({events.length})</h3>}
          {!compact && <div className="exports-events" tabIndex={0} role="group" aria-label="Seznam dogodkov">
            <table className="plain">
              <thead><tr><th>Datum</th><th>Dogodek</th><th>Začetek</th><th>Konec</th><th>Opis</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.uid}>
                    <td>{WEEKDAYS_SHORT[weekday(e.date)]} {formatDate(e.date)}</td>
                    <td><b>{e.code}</b></td>
                    <td>{e.allDay ? 'cel dan' : time(e.start)}</td>
                    <td>{e.allDay ? '' : `${time(e.end)}${e.end!.slice(0, 10) !== e.date ? ` (${formatDate(e.end!.slice(0, 10))})` : ''}`}</td>
                    <td>{e.description.split('\n')[0]}{e.durationHours !== undefined && e.durationHours !== 12 && !e.allDay ? `, ${String(e.durationHours).replace('.', ',')} h` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
          {!compact && <Field label="Surovo besedilo .ics (za ročno kopiranje)">
            {(id) => <textarea id={id} className="exports-raw" readOnly value={text} rows={12} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />}
          </Field>}
        </>
      )}
    </div>
  );
}


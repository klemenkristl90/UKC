// Izvozi: PDF for the notice board, personal PDF, Excel in the existing layout and iCal.
// Generators are pure functions in ./lib and src/domain/ical.ts; this file only wires them to the UI.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { appMode } from '@/ui/mode';
import { formatDate, formatMonth, iso, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import { buildICalEvents, generateICal, type ICalEntry } from '@/domain/ical';
import type { Person, ScheduleVersion, UnitId, YearMonth } from '@/domain/types';
import { isRostered } from '@/domain/persons';
import { DocPreview } from './DocPreview';
import { copyText, isEmbedded, prepareHostDownloads, saveFile, type ActionResult } from './lib/download';
import type { PageSize } from './lib/draw';
import {
  allLatestPublished, buildPersonalExport, buildScheduleExport, exportableVersions, UNIT_LABEL, versionLabel,
  type ScheduleExport, type ScheduleTables,
} from './lib/scheduleData';

type PdfLib = typeof import('./lib/pdfBundle');
type XlsxLib = typeof import('./lib/xlsxBundle');
type Tab = 'pdf' | 'personal' | 'xlsx' | 'ical';

function today(): string {
  const n = new Date();
  return formatDate(iso(n.getFullYear(), n.getMonth() + 1, n.getDate()));
}

/** Loads a lazily imported bundle once the panel that needs it is shown. */
function useLazy<T>(load: () => Promise<T>): { lib: T | null; error: string | null } {
  const [lib, setLib] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    load().then((m) => { if (alive) setLib(() => m); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, []);
  return { lib, error };
}
const loadPdf = () => import('./lib/pdfBundle');
const loadXlsx = () => import('./lib/xlsxBundle');

function Status({ result }: { result: ActionResult | null }) {
  return (
    <div className={`exports-status ${result ? (result.ok ? 'ok' : 'warn') : ''}`} role="status" aria-live="polite">
      {result?.message}
    </div>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="exports-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="exports-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

/* ---------- PDF of a unit schedule ---------- */

function UnitPdfPanel({ data, isAdmin }: { data: ScheduleExport; isAdmin: boolean }) {
  const { lib, error } = useLazy<PdfLib>(loadPdf);
  const [size, setSize] = useState<PageSize>('A3');
  const [totals, setTotals] = useState(false);
  const [balance, setBalance] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const doc = useMemo(() => {
    if (!lib) return null;
    const fonts = lib.loadFonts();
    return lib.layoutUnitSchedule(data, { size, showTotals: isAdmin && totals, showBalance: isAdmin && balance, generatedOn: today() }, lib.measureWith(fonts));
  }, [lib, data, size, totals, balance, isAdmin]);

  const save = async () => {
    if (!lib || !doc) return;
    try {
      const bytes = lib.writePdf(doc, lib.loadFonts(), new Date());
      setResult(await saveFile(bytes, `Urnik ${data.unitLabel} ${data.month} ${size}${data.draft ? ' OSNUTEK' : ''}.pdf`, 'application/pdf'));
    } catch (e) {
      setResult({ ok: false, message: `PDF ni bilo mogoče pripraviti: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  return (
    <div>
      <div className="exports-controls">
        <Field label="Format papirja">
          {(id) => (
            <select id={id} value={size} onChange={(e) => setSize(e.target.value as PageSize)}>
              <option value="A3">A3 ležeče (oglasna deska)</option>
              <option value="A4">A4 ležeče (pošiljanje)</option>
            </select>
          )}
        </Field>
        {isAdmin && data.unit.layout === 'people' && (
          <>
            <Check label="Stolpca izmene in ure" checked={totals} onChange={setTotals} />
            <Check label="Stolpec saldo" checked={balance} onChange={setBalance} />
          </>
        )}
        <button className="pri" onClick={save} disabled={!doc}>Prenesi PDF</button>
      </div>
      {isAdmin && balance && <p className="note">Saldo je oseben podatek: za oglasno desko ga pusti izklopljenega.</p>}
      <Status result={result} />
      {error && <p className="exports-status warn">Modula za PDF ni bilo mogoče naložiti: {error}</p>}
      {!doc && !error && <p className="note">Pripravljam predogled …</p>}
      {doc && (
        <>
          <p className="note">
            Predogled je enak datoteki ({doc.pages.length === 1 ? '1 stran' : `${doc.pages.length} strani`}, {size} ležeče).
            {size === 'A4' && doc.pages.length > 1 ? ' Na A4 je urnik razdeljen po skupinah, da pisava ostane berljiva; za eno stran izberi A3.' : ''}
          </p>
          <DocPreview doc={doc} wide />
        </>
      )}
    </div>
  );
}

/* ---------- Personal PDF ---------- */

function PersonalPdfPanel({ person, month, versions, tables }: { person: Person; month: YearMonth; versions: ScheduleVersion[]; tables: ScheduleTables }) {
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

/* ---------- Excel ---------- */

function XlsxPanel({ data, tables }: { data: ScheduleExport; tables: ScheduleTables }) {
  const { lib, error } = useLazy<XlsxLib>(loadXlsx);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [separator, setSeparator] = useState<',' | ';'>(';');
  const [result, setResult] = useState<ActionResult | null>(null);
  const built = useMemo(() => (lib ? lib.buildWorkbook(data, tables.shiftTypes) : null), [lib, data, tables.shiftTypes]);
  const sheet = built?.workbook.sheets[Math.min(sheetIndex, (built?.workbook.sheets.length ?? 1) - 1)];
  const grid = useMemo(() => (lib && sheet ? lib.sheetGrid(sheet) : null), [lib, sheet]);
  const colors = useMemo(() => new Map(tables.shiftTypes.map((t) => [t.code, t.color])), [tables.shiftTypes]);
  // Column widths (Excel character units -> px) and merged ranges, so the preview has the shape of the file.
  const widths = useMemo(() => (grid && sheet ? grid[0].map((_, ci) => Math.round((sheet.colWidths[colLetters(ci + 1)] ?? 8.5) * 7 + 5)) : []), [grid, sheet]);
  const spans = useMemo(() => {
    const out = new Map<string, { cols: number; rows: number } | 'covered'>();
    for (const range of sheet?.merges ?? []) {
      const [a, b] = range.split(':').map(refParts);
      for (let r = a.row; r <= b.row; r++) for (let c = a.col; c <= b.col; c++) out.set(`${colLetters(c)}${r}`, 'covered');
      out.set(`${colLetters(a.col)}${a.row}`, { cols: b.col - a.col + 1, rows: b.row - a.row + 1 });
    }
    return out;
  }, [sheet]);

  const save = async () => {
    if (!lib || !built) return;
    try {
      const bytes = lib.writeXlsx(built.workbook, new Date());
      setResult(await saveFile(bytes, lib.xlsxFileName(data), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
    } catch (e) {
      setResult({ ok: false, message: `Excela ni bilo mogoče pripraviti: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const copy = async (mode: 'values' | 'formulas') => {
    if (!lib || !sheet) return;
    setResult(await copyText(lib.sheetTsv(sheet, mode, separator), `list ${sheet.name} ${mode === 'formulas' ? 's formulami (prilepi v celico A1)' : '(vrednosti)'}`));
  };

  return (
    <div>
      <div className="exports-controls">
        <button className="pri" onClick={save} disabled={!built}>Prenesi Excel (.xlsx)</button>
        <button onClick={() => copy('values')} disabled={!sheet}>Kopiraj list (vrednosti)</button>
        <button onClick={() => copy('formulas')} disabled={!sheet}>Kopiraj list s formulami</button>
        <Field label="Ločilo v formulah">
          {(id) => (
            <select id={id} value={separator} onChange={(e) => setSeparator(e.target.value as ',' | ';')}>
              <option value=";">; (slovenski Excel)</option>
              <option value=",">, (angleški Excel)</option>
            </select>
          )}
        </Field>
      </div>
      <p className="note">
        Listi, vrstice in stolpci so kot v dosedanji datoteki (ime v B, dnevi C–AG, AH izmene, AI ure, desno tabela s COUNTIF po kodah, spodaj kontrolne vrstice).
        Formule so zapisane v datoteki; razponi se ustvarijo samodejno, zato ni zamaknjenih razponov ali #REF!. Barve so pogojno oblikovanje po kodi.
      </p>
      <Status result={result} />
      {error && <p className="exports-status warn">Modula za Excel ni bilo mogoče naložiti: {error}</p>}
      {built && sheet && grid && (
        <>
          <div className="exports-tabs" role="tablist" aria-label="Listi">
            {built.workbook.sheets.map((s, i) => (
              <button key={s.name} role="tab" aria-selected={s === sheet} className={`small ${s === sheet ? 'active' : ''}`} onClick={() => setSheetIndex(i)}>{s.name}</button>
            ))}
          </div>
          <div className="exports-xl-wrap" tabIndex={0} role="group" aria-label={`Predogled lista ${sheet.name}`}>
            <table className="exports-xl" style={{ width: 34 + widths.reduce((a, b) => a + b, 0) }}>
              <colgroup>
                <col style={{ width: 34 }} />
                {widths.map((w, ci) => <col key={ci} style={{ width: w }} />)}
              </colgroup>
              <thead>
                <tr><th />{grid[0].map((_, ci) => <th key={ci}>{colLetters(ci + 1)}</th>)}</tr>
              </thead>
              <tbody>
                {grid.map((row, ri) => (
                  <tr key={ri}>
                    <th>{ri + 1}</th>
                    {row.map((v, ci) => {
                      const ref = `${colLetters(ci + 1)}${ri + 1}`;
                      const span = spans.get(ref);
                      if (span === 'covered') return null;
                      const cell = sheet.cells[ref];
                      const fill = (ci >= 2 && ci <= 32 && colors.get(v)) || cell?.s?.fill;
                      return (
                        <td
                          key={ci} colSpan={span?.cols} rowSpan={span?.rows}
                          title={cell?.f !== undefined ? `${ref}: =${cell.f}` : undefined}
                          className={`${cell?.f !== undefined ? 'f' : ''} ${cell?.s?.bold ? 'b' : ''} ${cell?.s?.align === 'left' ? 'l' : ''}`}
                          style={fill ? { background: fill, color: cell?.s?.color ?? inkFor(fill) } : undefined}
                        >
                          {v}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">Celice s formulo so označene s pikčasto črto; formula se pokaže, ko se z miško ustaviš na celici.</p>
        </>
      )}
    </div>
  );
}

function colLetters(n: number): string {
  let s = '';
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
}
function refParts(ref: string): { col: number; row: number } {
  const letters = ref.replace(/\d+/g, '');
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col, row: Number(ref.slice(letters.length)) };
}
function inkFor(fill: string): string {
  const n = parseInt(fill.replace('#', ''), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 < 0.5 ? '#ffffff' : '#111111';
}

/* ---------- iCal ---------- */

function ICalPanel({ person, versions, tables }: { person: Person; versions: ScheduleVersion[]; tables: ScheduleTables }) {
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
      <div className="exports-sub">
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
      </div>
      {events.length === 0 ? (
        <p className="placeholder">Za osebo {person.displayName} ni objavljenih izmen, zato koledar nima dogodkov.</p>
      ) : (
        <>
          <h3>Dogodki ({events.length})</h3>
          <div className="exports-events" tabIndex={0} role="group" aria-label="Seznam dogodkov">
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
          </div>
          <Field label="Surovo besedilo .ics (za ročno kopiranje)">
            {(id) => <textarea id={id} className="exports-raw" readOnly value={text} rows={12} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />}
          </Field>
        </>
      )}
    </div>
  );
}

/* ---------- Page ---------- */

export function ExportsPage() {
  const { person, isAdmin } = useSession();
  // Ask the Claude preview for its save API ahead of the first click (no-op elsewhere).
  useEffect(() => { prepareHostDownloads(); }, []);
  const units = useTable('units');
  const persons = useTable('persons');
  const versions = useTable('versions');
  const assignments = useTable('assignments');
  const shiftTypes = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const tables = useMemo<ScheduleTables>(() => ({ units, persons, assignments, shiftTypes, holidays }), [units, persons, assignments, shiftTypes, holidays]);

  const [tab, setTab] = useState<Tab>('pdf');
  const [monthPick, setMonth] = useState<YearMonth | null>(null);
  const [unitPick, setUnit] = useState<UnitId | null>(null);
  const [versionPick, setVersion] = useState<string | null>(null);
  const [personPick, setPerson] = useState<string | null>(null);
  const [withDrafts, setWithDrafts] = useState(false);

  // What this user may see: employees only published schedules, admin everything.
  const visible = useMemo(() => versions.filter((v) => isAdmin || v.status === 'published'), [versions, isAdmin]);
  const months = useMemo(() => [...new Set(visible.map((v) => v.month))].sort().reverse(), [visible]);
  const month = monthPick && months.includes(monthPick) ? monthPick : months[0];
  const unitIds = useMemo(() => units.filter((u) => visible.some((v) => v.month === month && v.unit === u.id)), [units, visible, month]);
  const unit = unitPick && unitIds.some((u) => u.id === unitPick) ? unitPick : unitIds[0]?.id;
  const choices = useMemo(() => (month && unit ? exportableVersions(versions, month, unit, isAdmin) : []), [versions, month, unit, isAdmin]);
  const version = choices.find((v) => v.id === versionPick) ?? choices.find((v) => v.status === 'published') ?? choices[0];
  const data = useMemo(() => (version ? buildScheduleExport(version, tables) : null), [version, tables]);

  const people = useMemo(() => persons.filter((p) => isRostered(p) || p.id === person?.id).sort((a, b) => a.displayName.localeCompare(b.displayName, 'sl')), [persons, person?.id]);
  const subject = (isAdmin ? people.find((p) => p.id === personPick) : null) ?? person;
  // Personal exports use the latest published version of every unit; admin may look at the newest drafts instead.
  const personalVersions = useMemo(() => {
    if (!(isAdmin && withDrafts)) return allLatestPublished(versions);
    const newest = new Map<string, ScheduleVersion>();
    for (const v of versions) {
      const key = `${v.month}|${v.unit}`;
      if (!newest.has(key) || newest.get(key)!.number < v.number) newest.set(key, v);
    }
    return [...newest.values()];
  }, [versions, isAdmin, withDrafts]);

  if (!person) {
    return <section><h2>Izvozi</h2><p className="placeholder">Za izvoze se najprej prijavi.</p></section>;
  }

  // The employee build offers only the personal PDF and the calendar file.
  const employeeApp = appMode() === 'employee';
  const tabs: [Tab, string][] = employeeApp ? [['personal', 'Osebni PDF'], ['ical', 'Koledar (iCal)']]
    : [['pdf', 'PDF urnika'], ['personal', 'Osebni PDF'], ...(isAdmin ? [['xlsx', 'Excel'] as [Tab, string]] : []), ['ical', 'Koledar (iCal)']];
  const current = tabs.some(([t]) => t === tab) ? tab : tabs[0][0];
  const unitTab = current === 'pdf' || current === 'xlsx';

  return (
    <section className="exports">
      <h2>Izvozi</h2>
      <p className="note">
        {isAdmin
          ? 'Vidiš vse različice, tudi osnutke (ti dobijo žig OSNUTEK). Zaposleni vidijo samo zadnjo objavljeno različico.'
          : employeeApp ? 'Na voljo sta tvoj osebni urnik v PDF in koledarska datoteka.' : 'Na voljo so objavljeni urniki enot ter tvoj osebni urnik in koledar.'}
        {isEmbedded() ? ' Predogled v peskovniku lahko blokira prenose: vsak izvoz ima zato predogled na strani in gumb Kopiraj.' : ''}
      </p>

      <div className="exports-tabs" role="tablist" aria-label="Vrsta izvoza">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={t === current} className={t === current ? 'active' : ''} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>

      <div className="exports-controls exports-pick">
        {current !== 'ical' && (
          <Field label="Mesec">
            {(id) => (
              <select id={id} value={month ?? ''} onChange={(e) => setMonth(e.target.value)} disabled={!months.length}>
                {months.length === 0 && <option value="">ni objavljenih mesecev</option>}
                {months.map((mo) => <option key={mo} value={mo}>{formatMonth(mo)}</option>)}
              </select>
            )}
          </Field>
        )}
        {unitTab && (
          <>
            <Field label="Enota">
              {(id) => (
                <select id={id} value={unit ?? ''} onChange={(e) => setUnit(e.target.value as UnitId)} disabled={!unitIds.length}>
                  {unitIds.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              )}
            </Field>
            {isAdmin && choices.length > 0 && (
              <Field label="Različica">
                {(id) => (
                  <select id={id} value={version?.id ?? ''} onChange={(e) => setVersion(e.target.value)}>
                    {choices.map((v) => <option key={v.id} value={v.id}>{versionLabel(v)}</option>)}
                  </select>
                )}
              </Field>
            )}
          </>
        )}
        {!unitTab && isAdmin && (
          <>
            <Field label="Oseba">
              {(id) => (
                <select id={id} value={subject?.id ?? ''} onChange={(e) => setPerson(e.target.value)}>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                </select>
              )}
            </Field>
            {current === 'personal' && <Check label="Vključi osnutke (najnovejša različica vsake enote)" checked={withDrafts} onChange={setWithDrafts} />}
          </>
        )}
      </div>

      <div role="tabpanel" className="panel">
        {unitTab && !data && (
          <p className="placeholder">
            {months.length === 0 ? 'Noben urnik še ni objavljen.' : 'Za izbrani mesec in enoto še ni objavljenega urnika.'} Ko bo urnik objavljen, se izvozi pokažejo tukaj.
          </p>
        )}
        {unitTab && data && (
          <>
            <h3>{data.unit.name}, {formatMonth(data.month)} <span className={`badge ${data.draft ? 'red' : ''}`}>{data.versionLabel}</span></h3>
            {data.unit.layout === 'posts' && !data.posts?.posts.length && <p className="note">Za pripravnike ta mesec še ni vnosov po deloviščih; izvoz bo imel samo glavo.</p>}
            {current === 'pdf' && <UnitPdfPanel key={data.version.id} data={data} isAdmin={isAdmin} />}
            {current === 'xlsx' && <XlsxPanel key={data.version.id} data={data} tables={tables} />}
          </>
        )}
        {current === 'personal' && subject && month && <PersonalPdfPanel person={subject} month={month} versions={personalVersions} tables={tables} />}
        {current === 'personal' && !month && <p className="placeholder">Noben urnik še ni objavljen.</p>}
        {current === 'ical' && subject && <ICalPanel person={subject} versions={versions} tables={tables} />}
      </div>
    </section>
  );
}

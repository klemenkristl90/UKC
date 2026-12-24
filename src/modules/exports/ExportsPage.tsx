// Izvozi: PDF for the notice board, personal PDF, Excel in the existing layout and iCal.
// Generators are pure functions in ./lib and src/domain/ical.ts; this file only wires them to the UI.
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { api, ApiError } from '@/data/remote';
import { useTable } from '@/data/db';
import { formatMonth } from '@/domain/dates';
import type { ScheduleVersion, UnitId, YearMonth } from '@/domain/types';
import { isRostered } from '@/domain/persons';
import { DocPreview } from './DocPreview';
import { copyText, isEmbedded, prepareHostDownloads, saveFile, type ActionResult } from './lib/download';
import type { PageSize } from './lib/draw';
import {
  allLatestPublished, buildScheduleExport, exportableVersions, versionLabel,
  type ScheduleExport, type ScheduleTables,
} from './lib/scheduleData';
import { Check, Field, ICalPanel, loadPdf, loadXlsx, PersonalPdfPanel, Status, today, useLazy, type PdfLib, type XlsxLib } from './parts';

type Tab = 'pdf' | 'personal' | 'xlsx' | 'ical';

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
  // Google Sheet in the shared Drive folder: the server holds the Google key; the page only sends the finished workbook.
  const [google, setGoogle] = useState<{ ready: boolean; missing: string | null } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  useEffect(() => { api<{ ready: boolean; missing: string | null }>('/google-sheet').then(setGoogle, () => setGoogle(null)); }, []);
  const createSheet = async () => {
    if (!lib || !built) return;
    setBusy(true); setConfirming(false); setSheetUrl(null);
    try {
      const bytes = lib.writeXlsx(built.workbook, new Date());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const name = lib.xlsxFileName(data).replace(/\.xlsx$/, '');
      const res = await api<{ url: string }>('/google-sheet', { name, xlsx: btoa(bin) });
      setSheetUrl(res.url);
      setResult({ ok: true, message: `Google Sheet »${name}« je ustvarjen v skupni mapi.` });
    } catch (e) {
      setResult({ ok: false, message: e instanceof ApiError ? e.message : `Google Sheeta ni bilo mogoče ustvariti: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setBusy(false); }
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
        {google && (
          confirming ? (
            <>
              <span className="note">Ustvarim Google Sheet z imeni zaposlenih v skupni mapi?</span>
              <button className="pri" onClick={createSheet} disabled={busy}>Da, ustvari</button>
              <button onClick={() => setConfirming(false)}>Prekliči</button>
            </>
          ) : (
            <button onClick={() => setConfirming(true)} disabled={!built || busy || !google.ready} title={google.ready ? undefined : 'Povezava z Googlom še ni nastavljena (Netlify: GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_DRIVE_FOLDER_ID).'}>
              {busy ? 'Ustvarjam …' : 'Ustvari Google Sheet'}
            </button>
          )
        )}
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
      {sheetUrl && <p><a href={sheetUrl} target="_blank" rel="noopener noreferrer">Odpri Google Sheet</a></p>}
      {google && !google.ready && <p className="note">Google Sheet: povezava še ni nastavljena, manjka {google.missing}.</p>}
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

  // Admin tool. Employees download their own schedule from "Moj urnik" (PersonalDownloads).
  const tabs: [Tab, string][] = [['pdf', 'PDF urnika'], ['personal', 'Osebni PDF'], ...(isAdmin ? [['xlsx', 'Excel'] as [Tab, string]] : []), ['ical', 'Koledar (iCal)']];
  const current = tabs.some(([t]) => t === tab) ? tab : tabs[0][0];
  const unitTab = current === 'pdf' || current === 'xlsx';

  return (
    <section className="exports">
      <h2>Izvozi</h2>
      <p className="note">
        {isAdmin
          ? 'Vidiš vse različice, tudi osnutke (ti dobijo žig OSNUTEK). Zaposleni vidijo samo zadnjo objavljeno različico.'
          : 'Na voljo so objavljeni urniki enot ter tvoj osebni urnik in koledar.'}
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

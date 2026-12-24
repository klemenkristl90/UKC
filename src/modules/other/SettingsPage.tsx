// Nastavitve (admin): code lists edited in the page, every change audited; audit trail browser.
import { useMemo, useState, type ReactNode } from 'react';
import { useSession } from '@/auth/session';
import { db, useTable } from '@/data/db';
import type { CoverageRule, MonthPeriod, ShiftType, Tables, UnitId } from '@/domain/types';
import { addMonths, formatDate, formatMonth } from '@/domain/dates';
import { slovenianHolidays } from '@/domain/holidays';
import { normalizeCode } from '@/domain/shiftTypes';
import { OrgChartSettings } from './OrgChartSettings';
import { log, type Result } from './actions';
import { today } from './published';
import { dayLabel, Empty, Feedback, Field, Segments, timeLabel, usePersonNames } from './ui';

type View = 'codes' | 'coverage' | 'holidays' | 'periods' | 'rules' | 'org' | 'audit';
const VIEWS: [View, string][] = [['codes', 'Kode izmen'], ['coverage', 'Pokritost'], ['holidays', 'Prazniki'], ['periods', 'Obdobja in roki'], ['rules', 'Pravila počitka'], ['org', 'Organigram'], ['audit', 'Revizijska sled']];
const KIND: Record<ShiftType['kind'], string> = { shift: 'izmena', absence: 'odsotnost', other: 'drugo' };
const DAY_TYPE: Record<CoverageRule['dayType'], string> = { all: 'vsak dan', weekday: 'delovnik', weekend_holiday: 'vikend in praznik' };
const PERIOD_STATUS: Record<MonthPeriod['status'], string> = { collecting: 'zbiranje želja', locked: 'želje zaklenjene', draft: 'osnutek', published: 'objavljeno' };
const Assumed = () => <span className="badge">predpostavka</span>;

/** "field: old → new" for the audit text. */
function diff<T extends object>(before: T, after: T): string {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof T)[];
  return keys.filter((k) => (before[k] ?? '') !== (after[k] ?? '')).map((k) => `${String(k)}: ${String(before[k] ?? '–')} → ${String(after[k] ?? '–')}`).join(', ');
}

export function SettingsPage() {
  const { person, isAdmin } = useSession();
  const [view, setView] = useState<View>('codes');
  if (!person || !isAdmin) return <section><h2>Nastavitve</h2><Empty>Nastavitve ureja samo admin.</Empty></section>;
  return (
    <section className="ot">
      <div className="row ot-head">
        <h2>Šifranti in nastavitve</h2>
        <Segments label="Šifrant" value={view} onChange={setView} options={VIEWS} />
      </div>
      {view === 'codes' && <Codes actor={person.id} />}
      {view === 'coverage' && <Coverage actor={person.id} />}
      {view === 'holidays' && <Holidays actor={person.id} />}
      {view === 'periods' && <Periods actor={person.id} />}
      {view === 'rules' && <RestRules />}
      {view === 'org' && <OrgChartSettings actor={person.id} />}
      {view === 'audit' && <AuditTrail />}
    </section>
  );
}

function EditCard({ title, children, onSave, onCancel, errors }: { title: string; children: ReactNode; onSave: () => void; onCancel: () => void; errors: string[] }) {
  return (
    <form noValidate className="ot-card ot-edit" onSubmit={(e) => { e.preventDefault(); onSave(); }} aria-label={title}>
      <b>{title}</b>
      <div className="ot-edit-grid">{children}</div>
      {errors.length > 0 && <ul className="ot-errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="row">
        <button className="pri" type="submit">Shrani</button>
        <button type="button" onClick={onCancel}>Prekliči</button>
      </div>
    </form>
  );
}

// ---------- shift codes ----------

type CodeRow = Tables['shiftTypes'];
const emptyCode = (): CodeRow => ({ id: '', code: '', name: '', unit: null, kind: 'shift', start: '', end: '', creditHours: 12, isNight: false, group: '', color: '#fff4c2', assumption: true });
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function validateCode(d: CodeRow, isNew: boolean, all: CodeRow[]): string[] {
  const e: string[] = [];
  if (!/^[A-ZČŠŽ0-9][A-ZČŠŽ0-9+\-]{0,7}$/.test(d.code)) e.push('Koda: 1–8 znakov, velike črke, številke, + ali -.');
  if (isNew && all.some((t) => t.code === d.code)) e.push(`Koda ${d.code} že obstaja.`);
  if (!d.name.trim()) e.push('Ime je obvezno.');
  if (!Number.isFinite(d.creditHours) || d.creditHours < 0 || d.creditHours > 24) e.push('Ure za obračun: število med 0 in 24.');
  if (d.start && !TIME.test(d.start)) e.push('Začetek: oblika HH:MM.');
  if (d.end && !TIME.test(d.end)) e.push('Konec: oblika HH:MM.');
  if (!!d.start !== !!d.end) e.push('Vpiši začetek in konec ali nobenega.');
  if (!/^[A-ZČŠŽ0-9+\-]{1,8}$/.test(d.group)) e.push('Skupina pokritosti je obvezna (npr. BD za BD1–BD4).');
  if (d.kind !== 'shift' && d.isNight) e.push('Nočna je lahko samo izmena.');
  if (!/^#[0-9a-fA-F]{6}$/.test(d.color)) e.push('Barva: oblika #rrggbb.');
  return e;
}

function Codes({ actor }: { actor: string }) {
  const types = useTable('shiftTypes');
  const assignments = useTable('assignments');
  const swaps = useTable('swaps');
  const units = useTable('units');
  const [draft, setDraft] = useState<CodeRow | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of assignments) m.set(a.code, (m.get(a.code) ?? 0) + 1);
    for (const s of swaps) for (const c of [s.fromCode, s.toCode]) if (c) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  }, [assignments, swaps]);
  const set = (patch: Partial<CodeRow>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const edit = (t: CodeRow | null) => { setDraft(t ? { ...t, start: t.start ?? '', end: t.end ?? '' } : emptyCode()); setIsNew(!t); setErrors([]); setResult(null); };
  const save = () => {
    if (!draft) return;
    const code = normalizeCode(draft.code);
    const row: CodeRow = { ...draft, code, id: code, name: draft.name.trim(), group: normalizeCode(draft.group || code), start: draft.start || undefined, end: draft.end || undefined, assumption: draft.assumption || undefined };
    const errs = validateCode(row, isNew, types);
    setErrors(errs);
    if (errs.length) return;
    const before = types.find((t) => t.id === row.id);
    db.upsert('shiftTypes', row);
    log(actor, isNew ? 'settings.shiftType.create' : 'settings.shiftType.update', isNew ? `${row.code}: ${row.name}` : `${row.code}: ${before ? diff(before, row) || 'brez sprememb' : ''}`);
    setDraft(null);
    setResult({ ok: true, message: `Koda ${row.code} je shranjena.` });
  };
  const remove = (t: CodeRow) => {
    const n = usage.get(t.code) ?? 0;
    if (n > 0) { setResult({ ok: false, message: `Kode ${t.code} ni mogoče izbrisati: v uporabi je ${n}× (urniki, prošnje).` }); return; }
    db.remove('shiftTypes', t.id);
    log(actor, 'settings.shiftType.delete', `${t.code}: ${t.name}`);
    setResult({ ok: true, message: `Koda ${t.code} je izbrisana.` });
  };
  const sorted = [...types].sort((a, b) => a.kind.localeCompare(b.kind) * -1 || (a.unit ?? 'zz').localeCompare(b.unit ?? 'zz') || a.code.localeCompare(b.code));
  return (
    <div>
      <div className="row ot-between">
        <p className="note ot-grow">Kode izmen in odsotnosti. Ure za obračun štejejo v obvezo; skupina pokritosti združuje kode v kontrolne vrstice (BD1–BD4 → BD). Kode z oznako "predpostavka" niso potrjene z oddelkom.</p>
        <button className="pri" onClick={() => edit(null)}>Dodaj kodo</button>
      </div>
      <Feedback result={result} />
      {draft && (
        <EditCard title={isNew ? 'Nova koda' : `Uredi kodo ${draft.code}`} onSave={save} onCancel={() => setDraft(null)} errors={errors}>
          <Field label="Koda"><input value={draft.code} disabled={!isNew} onChange={(e) => set({ code: e.target.value.toUpperCase() })} maxLength={8} /></Field>
          <Field label="Ime"><input value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Enota">
            <select value={draft.unit ?? ''} onChange={(e) => set({ unit: (e.target.value || null) as UnitId | null })}>
              <option value="">brez enote</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
          <Field label="Vrsta">
            <select value={draft.kind} onChange={(e) => set({ kind: e.target.value as ShiftType['kind'] })}>
              {(Object.keys(KIND) as ShiftType['kind'][]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}
            </select>
          </Field>
          <Field label="Začetek"><input type="time" value={draft.start ?? ''} onChange={(e) => set({ start: e.target.value })} /></Field>
          <Field label="Konec"><input type="time" value={draft.end ?? ''} onChange={(e) => set({ end: e.target.value })} /></Field>
          <Field label="Ure za obračun"><input type="number" min={0} max={24} step={0.5} value={Number.isFinite(draft.creditHours) ? draft.creditHours : ''} onChange={(e) => set({ creditHours: e.target.value === '' ? NaN : Number(e.target.value) })} /></Field>
          <Field label="Skupina pokritosti"><input value={draft.group} onChange={(e) => set({ group: e.target.value.toUpperCase() })} maxLength={8} placeholder={draft.code} /></Field>
          <Field label="Barva"><input type="color" value={draft.color} onChange={(e) => set({ color: e.target.value })} /></Field>
          <label className="ot-check"><input type="checkbox" checked={draft.isNight} onChange={(e) => set({ isNight: e.target.checked })} /> Nočna izmena</label>
          <label className="ot-check"><input type="checkbox" checked={!!draft.assumption} onChange={(e) => set({ assumption: e.target.checked })} /> Predpostavka (ni potrjeno)</label>
        </EditCard>
      )}
      <div className="ot-scroll">
        <table className="plain ot-table">
          <thead><tr><th>Koda</th><th>Ime</th><th>Enota</th><th>Vrsta</th><th>Čas</th><th>Ure</th><th>Nočna</th><th>Skupina</th><th>V uporabi</th><th /></tr></thead>
          <tbody>
            {sorted.map((t) => (
              <tr key={t.id}>
                <td><span className="ot-swatch" style={{ background: t.color }} aria-hidden="true" /> <b>{t.code}</b></td>
                <td>{t.name} {t.assumption && <Assumed />}</td>
                <td>{t.unit ?? '–'}</td><td>{KIND[t.kind]}</td>
                <td className="ot-nowrap">{t.start && t.end ? `${t.start}–${t.end}` : '–'}</td>
                <td>{t.creditHours}</td><td>{t.isNight ? 'da' : '–'}</td><td>{t.group}</td><td>{usage.get(t.code) ?? 0}×</td>
                <td className="ot-nowrap">
                  <button className="small" onClick={() => edit(t)} aria-label={`Uredi ${t.code}`}>Uredi</button>{' '}
                  <button className="small" onClick={() => remove(t)} aria-label={`Izbriši ${t.code}`}>Izbriši</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- coverage rules ----------

function Coverage({ actor }: { actor: string }) {
  const rules = useTable('coverageRules');
  const types = useTable('shiftTypes');
  const units = useTable('units');
  const groups = useMemo(() => [...new Set(types.filter((t) => t.kind === 'shift').map((t) => t.group))].sort(), [types]);
  const [draft, setDraft] = useState<(Omit<CoverageRule, 'max'> & { max: string }) | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const edit = (r: CoverageRule | null) => {
    setDraft(r ? { ...r, max: r.max === null ? '' : String(r.max) } : { id: `cov_${Date.now().toString(36)}`, unit: 'EZB', group: groups[0] ?? '', dayType: 'all', min: 1, max: '', assumption: true });
    setIsNew(!r); setErrors([]); setResult(null);
  };
  const save = () => {
    if (!draft) return;
    const max = draft.max.trim() === '' ? null : Number(draft.max);
    const errs: string[] = [];
    if (!draft.group) errs.push('Izberi skupino.');
    if (!Number.isInteger(draft.min) || draft.min < 0) errs.push('Minimum: celo število, 0 ali več.');
    if (max !== null && (!Number.isInteger(max) || max < draft.min)) errs.push('Maksimum: celo število, ki ni manjše od minimuma, ali prazno (brez omejitve).');
    if (rules.some((r) => r.id !== draft.id && r.unit === draft.unit && r.group === draft.group && r.dayType === draft.dayType)) errs.push('Pravilo za to enoto, skupino in vrsto dneva že obstaja.');
    setErrors(errs);
    if (errs.length) return;
    const row: CoverageRule = { ...draft, max, assumption: draft.assumption || undefined };
    const before = rules.find((r) => r.id === row.id);
    db.upsert('coverageRules', row);
    log(actor, isNew ? 'settings.coverage.create' : 'settings.coverage.update', `${row.unit} ${row.group} (${DAY_TYPE[row.dayType]}): ${before ? diff(before, row) || 'brez sprememb' : `min ${row.min}, max ${row.max ?? '–'}`}`);
    setDraft(null);
    setResult({ ok: true, message: 'Pravilo pokritosti je shranjeno. Kontrolne vrstice v urniku ga upoštevajo takoj.' });
  };
  const remove = (r: CoverageRule) => {
    db.remove('coverageRules', r.id);
    log(actor, 'settings.coverage.delete', `${r.unit} ${r.group} (${DAY_TYPE[r.dayType]}): min ${r.min}, max ${r.max ?? '–'}`);
    setResult({ ok: true, message: 'Pravilo je izbrisano.' });
  };
  return (
    <div>
      <div className="row ot-between">
        <p className="note ot-grow">Koliko oseb mora biti na skupini izmen na dan in kako strogo: obvezno ali priporočeno. Izmene same (ure, skupina) urejaš pri kodah izmen. Pravilo za delovnik ali vikend/praznik ima prednost pred pravilom "vsak dan". Potrjeno je samo: BN točno 2.</p>
        <button className="pri" onClick={() => edit(null)}>Dodaj pravilo</button>
      </div>
      <Feedback result={result} />
      {draft && (
        <EditCard title={isNew ? 'Novo pravilo pokritosti' : 'Uredi pravilo pokritosti'} onSave={save} onCancel={() => setDraft(null)} errors={errors}>
          <Field label="Enota">
            <select value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value as UnitId })}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          </Field>
          <Field label="Skupina">
            <select value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value })}>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</select>
          </Field>
          <Field label="Vrsta dneva">
            <select value={draft.dayType} onChange={(e) => setDraft({ ...draft, dayType: e.target.value as CoverageRule['dayType'] })}>
              {(Object.keys(DAY_TYPE) as CoverageRule['dayType'][]).map((d) => <option key={d} value={d}>{DAY_TYPE[d]}</option>)}
            </select>
          </Field>
          <Field label="Minimum"><input type="number" min={0} step={1} value={Number.isFinite(draft.min) ? draft.min : ''} onChange={(e) => setDraft({ ...draft, min: e.target.value === '' ? NaN : Number(e.target.value) })} /></Field>
          <Field label="Maksimum" hint="Prazno = brez omejitve."><input type="number" min={0} step={1} value={draft.max} onChange={(e) => setDraft({ ...draft, max: e.target.value })} /></Field>
          <Field label="Stopnja" hint="Obvezno: vrzel je napaka, predlog jo zapolni najprej. Priporočeno: zapolni se, če so ljudje še prosti; vrzel je samo opozorilo.">
            <select value={draft.level ?? 'required'} onChange={(e) => setDraft({ ...draft, level: e.target.value as CoverageRule['level'] })}>
              <option value="required">Obvezno</option><option value="recommended">Priporočeno</option>
            </select>
          </Field>
          <label className="ot-check"><input type="checkbox" checked={!!draft.assumption} onChange={(e) => setDraft({ ...draft, assumption: e.target.checked })} /> Predpostavka (ni potrjeno)</label>
        </EditCard>
      )}
      <div className="ot-scroll">
        <table className="plain ot-table">
          <thead><tr><th>Enota</th><th>Skupina</th><th>Vrsta dneva</th><th>Min</th><th>Max</th><th>Stopnja</th><th /><th /></tr></thead>
          <tbody>
            {[...rules].sort((a, b) => a.unit.localeCompare(b.unit) || a.group.localeCompare(b.group)).map((r) => (
              <tr key={r.id}>
                <td>{r.unit}</td><td><b>{r.group}</b></td><td>{DAY_TYPE[r.dayType]}</td><td>{r.min}</td><td>{r.max ?? 'brez omejitve'}</td><td>{r.level === 'recommended' ? 'priporočeno' : <b>obvezno</b>}</td>
                <td>{r.assumption ? <Assumed /> : 'potrjeno'}</td>
                <td className="ot-nowrap">
                  <button className="small" onClick={() => edit(r)} aria-label={`Uredi pravilo ${r.group}`}>Uredi</button>{' '}
                  <button className="small" onClick={() => remove(r)} aria-label={`Izbriši pravilo ${r.group}`}>Izbriši</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- holidays ----------

function Holidays({ actor }: { actor: string }) {
  const holidays = useTable('holidays');
  const thisYear = Number(today().slice(0, 4));
  const years = useMemo(() => [...new Set([...holidays.map((h) => Number(h.date.slice(0, 4))), thisYear, thisYear + 1])].sort(), [holidays, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const rows = holidays.filter((h) => h.date.startsWith(`${year}-`)).sort((a, b) => a.date.localeCompare(b.date));
  const missing = slovenianHolidays(year).filter((h) => !holidays.some((x) => x.date === h.date));
  const add = () => {
    if (!date || !date.startsWith(`${year}-`)) return setResult({ ok: false, message: `Izberi datum v letu ${year}.` });
    if (!name.trim()) return setResult({ ok: false, message: 'Vpiši ime praznika.' });
    if (holidays.some((h) => h.date === date)) return setResult({ ok: false, message: `${formatDate(date)} je že na seznamu.` });
    db.upsert('holidays', { id: date, date, name: name.trim() });
    log(actor, 'settings.holiday.create', `${formatDate(date)} ${name.trim()}`);
    setDate(''); setName('');
    setResult({ ok: true, message: 'Praznik je dodan. Obveza ur za ta mesec se preračuna samodejno.' });
  };
  const remove = (h: Tables['holidays']) => {
    db.remove('holidays', h.id);
    log(actor, 'settings.holiday.delete', `${formatDate(h.date)} ${h.name}`);
    setResult({ ok: true, message: `Praznik ${formatDate(h.date)} je odstranjen.` });
  };
  const fill = () => {
    db.upsert('holidays', ...missing.map((h) => ({ ...h, id: h.date })));
    log(actor, 'settings.holiday.create', `Dodani prazniki RS za ${year}: ${missing.length}`);
    setResult({ ok: true, message: `Dodanih praznikov: ${missing.length}. Preveri seznam.` });
  };
  return (
    <div className="ot-narrow">
      <p className="note">Dela prosti dnevi zmanjšajo število delovnih dni in s tem mesečno obvezo ur. Seznam preveri vsako leto.</p>
      <div className="row ot-filters">
        <Field label="Leto">
          <select value={year} onChange={(e) => { setYear(Number(e.target.value)); setResult(null); }}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </Field>
        {missing.length > 0 && <button onClick={fill}>Dodaj praznike RS za {year} ({missing.length})</button>}
      </div>
      <Feedback result={result} />
      {rows.length === 0 ? <Empty>Za leto {year} ni vpisanih praznikov.</Empty> : (
        <table className="plain ot-table">
          <thead><tr><th>Datum</th><th>Praznik</th><th /></tr></thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}><td className="ot-nowrap">{dayLabel(h.date)}</td><td>{h.name}</td>
                <td><button className="small" onClick={() => remove(h)} aria-label={`Odstrani ${h.name} ${formatDate(h.date)}`}>Odstrani</button></td></tr>
            ))}
          </tbody>
        </table>
      )}
      <form noValidate className="ot-card ot-edit" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <b>Dodaj praznik</b>
        <div className="ot-edit-grid">
          <Field label="Datum"><input type="date" value={date} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Ime"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
        <div className="row"><button className="pri" type="submit">Dodaj</button></div>
      </form>
    </div>
  );
}

// ---------- periods ----------

function Periods({ actor }: { actor: string }) {
  const periods = useTable('periods');
  const [draft, setDraft] = useState<Tables['periods'] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const sorted = [...periods].sort((a, b) => a.month.localeCompare(b.month));
  const next = addMonths(sorted[sorted.length - 1]?.month ?? today().slice(0, 7), 1);
  const [bulk, setBulk] = useState(12);
  /** Opens the months after the last one in one go (wish deadline: the 15th of the month before), without touching existing months. */
  const openAhead = () => {
    let m = next; let added = 0;
    for (let i = 0; i < bulk; i++, m = addMonths(m, 1)) {
      if (periods.some((p) => p.month === m)) continue;
      db.upsert('periods', { id: m, month: m, wishDeadline: `${addMonths(m, -1)}-15`, status: 'collecting' });
      added++;
    }
    log(actor, 'settings.period.create', `Odprto zbiranje želja za naslednjih ${added} mesecev`);
    setResult({ ok: true, message: `Odprto zbiranje želja za ${added} mesecev naprej. Roke lahko uredite posamično.` });
  };
  const save = () => {
    if (!draft) return;
    const errs: string[] = [];
    if (!draft.wishDeadline) errs.push('Vpiši rok za želje.');
    else if (draft.wishDeadline >= `${draft.month}-01`) errs.push(`Rok za želje mora biti pred začetkom meseca (pred 1. ${formatMonth(draft.month)}).`);
    setErrors(errs);
    if (errs.length) return;
    const before = periods.find((p) => p.id === draft.id);
    db.upsert('periods', draft);
    log(actor, before ? 'settings.period.update' : 'settings.period.create', `${draft.month}: ${before ? diff(before, draft) || 'brez sprememb' : `rok ${formatDate(draft.wishDeadline)}, ${PERIOD_STATUS[draft.status]}`}`);
    setDraft(null);
    setResult({ ok: true, message: `Obdobje ${formatMonth(draft.month)} je shranjeno.` });
  };
  return (
    <div className="ot-narrow">
      <div className="row ot-between">
        <p className="note ot-grow">Mesečna obdobja: rok za oddajo želja in stanje priprave urnika. Običajno je rok okoli 15. v mesecu pred tem.</p>
        <select aria-label="Koliko mesecev odpreti" value={bulk} onChange={(e) => setBulk(Number(e.target.value))}>
          {[3, 6, 12].map((n) => <option key={n} value={n}>{n} mesecev</option>)}</select>
        <button onClick={openAhead}>Odpri naprej</button>
        <button className="pri" onClick={() => { setDraft({ id: next, month: next, wishDeadline: `${addMonths(next, -1)}-15`, status: 'collecting' }); setErrors([]); setResult(null); }}>Dodaj {formatMonth(next)}</button>
      </div>
      <Feedback result={result} />
      {draft && (
        <EditCard title={`Obdobje ${formatMonth(draft.month)}`} onSave={save} onCancel={() => setDraft(null)} errors={errors}>
          <Field label="Rok za želje"><input type="date" value={draft.wishDeadline} onChange={(e) => setDraft({ ...draft, wishDeadline: e.target.value })} /></Field>
          <Field label="Stanje">
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as MonthPeriod['status'] })}>
              {(Object.keys(PERIOD_STATUS) as MonthPeriod['status'][]).map((s) => <option key={s} value={s}>{PERIOD_STATUS[s]}</option>)}
            </select>
          </Field>
        </EditCard>
      )}
      <table className="plain ot-table">
        <thead><tr><th>Mesec</th><th>Rok za želje</th><th>Stanje</th><th /></tr></thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id}><td><b>{formatMonth(p.month)}</b></td><td>{dayLabel(p.wishDeadline)}</td><td>{PERIOD_STATUS[p.status]}</td>
              <td><button className="small" onClick={() => { setDraft(p); setErrors([]); setResult(null); }} aria-label={`Uredi ${formatMonth(p.month)}`}>Uredi</button></td></tr>
          ))}
        </tbody>
      </table>
      <p className="note">Stanje "objavljeno" tukaj je samo oznaka obdobja; urnik objaviš v zavihku Urnik.</p>
    </div>
  );
}

// ---------- rest rules (read-only) ----------

function RestRules() {
  const rows: [string, string, boolean][] = [
    ['Po nočni ni dnevne', 'Dan po nočni izmeni (BN, PAN, N, MK) oseba ne sme imeti dnevne izmene. Nočna za nočno in odsotnost sta dovoljeni.', true],
    ['Ena izmena na dan', 'Oseba ne more imeti dveh vpisov isti dan, tudi ne v različnih enotah ali izmene na dan odsotnosti.', true],
    ['BN: točno 2 na noč', 'Pokritost nočne na EzB; nastavljivo v zavihku Pokritost.', true],
    ['Samostojnost', 'Nesamostojen zdravnik (specializant) ne sme ostati brez samostojnega v isti skupini izmen tisti dan. Menjava, ki zmanjša število samostojnih, je za admina označena z opozorilom.', false],
    ['Enota', 'Oseba lahko prevzame samo izmeno v enoti, v katero je razporejena.', false],
    ['Potrditev menjav', 'Vsako menjavo, prevzem in prevzem z borze potrdi admin, tudi ko sta oba sprejela; urnik se spremeni šele po potrditvi. Kršitve in vpliv na pokritost vidi admin ob potrditvi (sme potrditi tudi z opozorilom). Predstojnik o menjavah ni obveščen.', true],
    ['Bolniška', 'Nenapovedana bolniška gre takoj adminu; urnik osebe se spremeni (BS) šele po potrditvi admina, ki hkrati določi zamenjavo.', true],
    ['Odsotnost v urniku', 'Koda odsotnosti se vpiše na delovne dni in na dni z razpisano izmeno; vsak tak dan šteje 12 ur kot v Excelu.', false],
  ];
  return (
    <div className="ot-narrow">
      <p className="note">Trda pravila, ki jih aplikacija preverja pri menjavah, prevzemih in zamenjavah. Tukaj so samo prikazana; spreminjajo se v kodi (src/domain/rules.ts, swaps.ts), ker vplivajo na vse module.</p>
      <table className="plain ot-table">
        <thead><tr><th>Pravilo</th><th>Opis</th><th>Status</th></tr></thead>
        <tbody>{rows.map(([n, d, confirmed]) => <tr key={n}><td><b>{n}</b></td><td>{d}</td><td>{confirmed ? 'potrjeno' : <Assumed />}</td></tr>)}</tbody>
      </table>
      <p className="note">Še ni preverjano: največ zaporednih izmen ali nočnih, 24-urni počitek, omejitev nadur. Ta pravila v gradivu niso določena.</p>
    </div>
  );
}

// ---------- audit trail ----------

function AuditTrail() {
  const audit = useTable('audit');
  const name = usePersonNames();
  const [area, setArea] = useState('all');
  const [actor, setActor] = useState('all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const areas = useMemo(() => [...new Set(audit.map((a) => a.action.split('.')[0]))].sort(), [audit]);
  const actors = useMemo(() => [...new Set(audit.map((a) => a.actorId))].sort(), [audit]);
  const needle = q.trim().toLowerCase();
  const rows = useMemo(() => audit
    .filter((a) => (area === 'all' || a.action.startsWith(`${area}.`)) && (actor === 'all' || a.actorId === actor)
      && (!needle || `${a.action} ${a.detail} ${name(a.actorId)}`.toLowerCase().includes(needle)))
    .sort((a, b) => b.at.localeCompare(a.at)), [audit, area, actor, needle, name]);
  return (
    <div>
      <div className="row ot-filters">
        <Field label="Področje">
          <select value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="all">vse</option>{areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </Field>
        <Field label="Kdo">
          <select value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="all">vsi</option>{actors.map((a) => <option key={a} value={a}>{name(a)}</option>)}
          </select>
        </Field>
        <Field label="Iskanje"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="npr. BD1 ali ime osebe" /></Field>
        <p className="note ot-grow">Zadetkov: {rows.length} od {audit.length}. Razlogi odsotnosti se v sled ne zapisujejo.</p>
      </div>
      {rows.length === 0 ? <Empty>Ni zapisov za izbrane filtre.</Empty> : (
        <div className="ot-scroll">
          <table className="plain ot-table">
            <thead><tr><th>Kdaj</th><th>Kdo</th><th>Dejanje</th><th>Podrobnosti</th></tr></thead>
            <tbody>
              {rows.slice(0, limit).map((a) => (
                <tr key={a.id}><td className="ot-nowrap">{timeLabel(a.at)}</td><td className="ot-nowrap">{name(a.actorId)}</td><td><code>{a.action}</code></td><td>{a.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > limit && <button onClick={() => setLimit(limit + 200)}>Pokaži več ({rows.length - limit})</button>}
    </div>
  );
}

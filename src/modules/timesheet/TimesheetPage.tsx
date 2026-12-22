// Ure in obračun: record of work per month and the informative pay calculation.
// Everyone sees their own; the administrator sees everybody, corrects hours, confirms the month and exports CSV.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, newId, useTable } from '@/data/db';
import { CATEGORY_LABELS } from '@/domain/accounts';
import { nowIso } from '@/domain/clock';
import { formatDate, formatMonth, WEEKDAYS_SHORT, weekday } from '@/domain/dates';
import { DEFAULT_PAY_RATES, payEstimate, timesheet, timesheetCsv } from '@/domain/timesheet';
import type { PayRates, Person, PersonCategory } from '@/domain/types';
import { saveFile } from '@/modules/exports/lib/download';
import { log } from '@/modules/other/actions';
import { publishedAssignments, publishedMonths } from '@/modules/other/published';
import { today as getToday } from '@/modules/schedule/today';

const h = (n: number) => `${String(n).replace('.', ',')} h`;
const eur = (n: number) => `${n.toLocaleString('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${String(n).replace('.', ',')} h`;

export function TimesheetPage() {
  const { person, isAdmin } = useSession();
  const versions = useTable('versions');
  const assignments = useTable('assignments');
  const types = useTable('shiftTypes');
  const holidays = useTable('holidays');
  const persons = useTable('persons');
  const adjustments = useTable('timeAdjustments');
  const ratesRows = useTable('payRates');
  const confirmations = useTable('monthConfirmations');
  const months = useMemo(() => publishedMonths(versions), [versions]);
  const current = getToday().slice(0, 7);
  const [month, setMonth] = useState(() => (months.includes(current) ? current : months[months.length - 1] ?? current));
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const published = useMemo(() => publishedAssignments(versions, assignments), [versions, assignments]);
  const rates: PayRates = ratesRows.find((r) => r.id === 'default') ?? DEFAULT_PAY_RATES;
  const confirmed = confirmations.find((c) => c.month === month);
  const staff = useMemo(() => persons.filter((p) => p.active && p.rostered !== false && published.some((a) => a.personId === p.id && a.date.startsWith(month))).sort((a, b) => a.displayName.localeCompare(b.displayName, 'sl')), [persons, published, month]);
  const all = useMemo(() => (isAdmin ? staff.map((p) => { const t = timesheet(p, month, published, types, holidays, adjustments); return { p, t, pay: payEstimate(t, p.category, rates) }; }) : []), [isAdmin, staff, month, published, types, holidays, adjustments, rates]);
  if (!person) return null;
  const shown: Person = (isAdmin && pickedId && persons.find((p) => p.id === pickedId)) || person;
  const t = timesheet(shown, month, published, types, holidays, adjustments);
  const pay = payEstimate(t, shown.category, rates);
  const myAdjustments = adjustments.filter((a) => a.personId === shown.id && a.month === month);

  const exportCsv = async () => {
    const csv = timesheetCsv(month, all.map(({ p, t: ts, pay: py }) => ({ name: p.displayName, category: CATEGORY_LABELS[p.category], pct: p.employmentPct, t: ts, gross: py.gross })));
    const r = await saveFile(csv, `ure-in-obracun-${month}.csv`, 'text/csv;charset=utf-8');
    setMsg(r.message);
  };
  const confirmMonth = () => {
    db.upsert('monthConfirmations', { id: month, month, confirmedBy: person.id, confirmedAt: nowIso() });
    log(person.id, 'hours.month_confirmed', `Potrjene ure za ${formatMonth(month)}`);
    setMsg(`Ure za ${formatMonth(month)} so potrjene. Popravki so zaprti.`);
  };
  const reopenMonth = () => {
    db.remove('monthConfirmations', month);
    log(person.id, 'hours.month_reopened', `Ponovno odprte ure za ${formatMonth(month)}`);
    setMsg(`Ure za ${formatMonth(month)} so znova odprte za popravke.`);
  };

  return (
    <section className="ts">
      <div className="row req-head">
        <h2>Ure in obračun</h2>
        <label>Mesec <select className="small" aria-label="Mesec" value={month} onChange={(e) => { setMonth(e.target.value); setMsg(''); }}>
          {(months.includes(month) ? months : [...months, month]).map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
        </select></label>
      </div>
      <p className="note"><span className="badge amber">informativni izračun</span> Ure izhajajo iz objavljenega urnika. Zneski so informativni MVP-izračun z nastavljivimi postavkami in niso povezani z uradnim plačnim sistemom.</p>
      {msg && <p className="req-ok" role="status">{msg}</p>}
      {!months.includes(month) && <p className="placeholder">Za {formatMonth(month)} še ni objavljenega urnika, zato ni evidentiranih ur.</p>}

      {isAdmin && (
        <div className="panel">
          <div className="row req-head">
            <h3>Vsi zaposleni, {formatMonth(month)}</h3>
            <div className="row">
              {confirmed
                ? <><span className="badge green">mesec potrjen {formatDate(confirmed.confirmedAt.slice(0, 10))}</span><button type="button" className="small" onClick={reopenMonth}>Odpri znova</button></>
                : <button type="button" className="small pri" onClick={confirmMonth} disabled={!all.length}>Potrdi mesec</button>}
              <button type="button" className="small" onClick={exportCsv} disabled={!all.length}>Izvozi CSV</button>
            </div>
          </div>
          {all.length === 0 ? <p className="note">Ni podatkov za ta mesec.</p> : (
            <div className="grid-scroll">
              <table className="ts-table">
                <thead><tr><th>Oseba</th><th>Norma</th><th>Opravljene</th><th>Odsotnosti</th><th>Nadure</th><th>Nočne</th><th>Nedelja</th><th>Praznik</th><th>Razlika</th><th>Inf. bruto</th></tr></thead>
                <tbody>
                  {all.map(({ p, t: ts, pay: py }) => (
                    <tr key={p.id} className={p.id === shown.id ? 'on' : ''}>
                      <th scope="row"><button type="button" className="ts-name" onClick={() => setPickedId(p.id)}>{p.displayName}</button></th>
                      <td>{h(ts.norm)}</td><td>{h(ts.worked)}</td><td>{h(ts.absenceHours)}</td><td>{h(ts.overtime)}</td><td>{h(ts.night)}</td><td>{h(ts.sunday)}</td><td>{h(ts.holiday)}</td>
                      <td className={ts.difference < 0 ? 'red' : ''}>{signed(ts.difference)}</td><td>{eur(py.gross)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="panel">
        <h3>{shown.id === person.id ? 'Moje ure' : shown.displayName}, {formatMonth(month)}</h3>
        <p className="note">{CATEGORY_LABELS[shown.category]}, {shown.employmentPct} % zaposlitve.{isAdmin && shown.id !== person.id && <> <button type="button" className="small" onClick={() => setPickedId(null)}>Nazaj na moje ure</button></>}</p>
        <dl className="ts-tiles">
          <div><dt>Normirane ure</dt><dd>{h(t.norm)}</dd></div>
          <div><dt>Dejansko opravljene</dt><dd>{h(t.worked)}</dd></div>
          <div><dt>Redne ure</dt><dd>{h(t.regular)}</dd></div>
          <div><dt>Nadure</dt><dd>{h(t.overtime)}</dd></div>
          <div><dt>Nočne ure</dt><dd>{h(t.night)}</dd></div>
          <div><dt>Nedeljsko delo</dt><dd>{h(t.sunday)}</dd></div>
          <div><dt>Praznično delo</dt><dd>{h(t.holiday)}</dd></div>
          <div><dt>Dežurstvo</dt><dd>{h(t.duty)}</dd></div>
          <div><dt>Pripravljenost</dt><dd>{h(t.standby)}</dd></div>
          <div><dt>Odsotnosti</dt><dd>{h(t.absenceHours)}</dd><span className="note">{t.absences.map((a) => `${a.code} ${a.days} d`).join(', ') || 'brez'}</span></div>
          <div className={t.difference < 0 ? 'neg' : 'pos'}><dt>Razlika do norme</dt><dd>{signed(t.difference)}</dd><span className="note">priznane {h(t.credited)} − norma</span></div>
        </dl>

        <h4>Informativni obračun (bruto)</h4>
        {pay.lines.length === 0 ? <p className="note">Ni ur za obračun.</p> : (
          <div className="grid-scroll">
            <table className="ts-table ts-pay">
              <thead><tr><th>Postavka</th><th>Ure</th><th>Postavka na uro</th><th>Znesek</th></tr></thead>
              <tbody>{pay.lines.map((l) => <tr key={l.label}><th scope="row">{l.label}</th><td>{h(l.hours)}</td><td>{eur(l.rate)}</td><td>{eur(l.amount)}</td></tr>)}</tbody>
              <tfoot><tr><th scope="row">Skupaj informativni bruto</th><td /><td /><td><b>{eur(pay.gross)}</b></td></tr></tfoot>
            </table>
          </div>
        )}

        <h4>Popravki ur</h4>
        {myAdjustments.length === 0 ? <p className="note">Ni popravkov.</p> : (
          <ul className="ts-adj">{myAdjustments.map((a) => (
            <li key={a.id}><b>{signed(a.hours)}</b> {a.note} <span className="note">({formatDate(a.createdAt.slice(0, 10))}{a.requestId ? ', iz potrjene zahteve' : ''})</span>
              {isAdmin && !confirmed && <button type="button" className="small" onClick={() => db.remove('timeAdjustments', a.id)} aria-label={`Odstrani popravek ${signed(a.hours)}`}>Odstrani</button>}</li>
          ))}</ul>
        )}
        {isAdmin && (confirmed ? <p className="note">Mesec je potrjen, popravki so zaprti.</p> : <AdjustForm personId={shown.id} month={month} adminId={person.id} />)}
        {!isAdmin && <p className="note">Popravek ur zaprosiš na strani <a href="#zahteve">Zahteve</a> (vrsta »Popravek evidentiranih ur«).</p>}

        <details className="ts-days">
          <summary>Dnevi v mesecu ({t.rows.length})</summary>
          <div className="grid-scroll">
            <table className="ts-table">
              <thead><tr><th>Datum</th><th>Koda</th><th>Opis</th><th>Ure</th><th>Nočne</th><th>Nedelja</th><th>Praznik</th></tr></thead>
              <tbody>{t.rows.map((r) => <tr key={r.date + r.code}><th scope="row">{WEEKDAYS_SHORT[weekday(r.date)]} {formatDate(r.date)}</th><td>{r.code}</td><td>{r.name}{r.kind === 'standby' ? ' (pripravljenost)' : ''}</td><td>{h(r.hours)}</td><td>{r.night ? h(r.night) : ''}</td><td>{r.sunday ? h(r.sunday) : ''}</td><td>{r.holiday ? h(r.holiday) : ''}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </div>

      {isAdmin ? <RatesEditor rates={rates} adminId={person.id} /> : (
        <p className="note">Postavke: {eur(rates.hourly[person.category])} na uro, nadure +{rates.overtimePct} %, nočno {rates.nightPct} %, nedelja {rates.sundayPct} %, praznik {rates.holidayPct} %. Nastavi jih administrator.</p>
      )}
    </section>
  );
}

function AdjustForm({ personId, month, adminId }: { personId: string; month: string; adminId: string }) {
  const [hours, setHours] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const add = () => {
    const n = Number(hours.replace(',', '.'));
    if (!Number.isFinite(n) || !n || Math.abs(n) > 100) { setError('Vpiši število ur, npr. 2 ali -1,5.'); return; }
    if (note.trim().length < 3) { setError('Napiši razlog popravka.'); return; }
    db.upsert('timeAdjustments', { id: newId('adj'), personId, month, hours: n, note: note.trim(), enteredBy: adminId, createdAt: nowIso() });
    log(adminId, 'hours.adjusted', `Popravek ur ${n > 0 ? '+' : ''}${n} h za ${db.get('persons', personId)?.displayName ?? personId}, ${formatMonth(month)}: ${note.trim()}`);
    setHours(''); setNote(''); setError('');
  };
  return (
    <div className="ts-adjform">
      <label>Popravek ur <input name="adj-hours" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="+2 ali -1,5" /></label>
      <label className="grow">Razlog <input name="adj-note" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" onClick={add}>Dodaj popravek</button>
      {error && <div className="auth-error" role="alert">{error}</div>}
    </div>
  );
}

const PCT: [keyof PayRates, string][] = [['overtimePct', 'Nadure (+ %)'], ['nightPct', 'Nočno delo (%)'], ['sundayPct', 'Nedelja (%)'], ['holidayPct', 'Praznik (%)'], ['dutyPct', 'Dežurstvo (%)'], ['standbyHourly', 'Pripravljenost (€ na uro)']];

function RatesEditor({ rates, adminId }: { rates: PayRates; adminId: string }) {
  // Raw text while typing (so "15,5" can be entered); parsed when saving.
  const text = (r: PayRates): Record<string, string> => ({
    ...Object.fromEntries(Object.entries(r.hourly).map(([c, v]) => [`h:${c}`, String(v).replace('.', ',')])),
    ...Object.fromEntries(PCT.map(([k]) => [k, String(r[k]).replace('.', ',')])),
  });
  const [raw, setRaw] = useState(() => text(rates));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const parse = (v: string) => { const n = Number(v.trim().replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 10000 ? n : null; };
  const draft = rates;
  const edit = (key: string, v: string) => { setSaved(false); setError(''); setRaw((r) => ({ ...r, [key]: v })); };
  const save = () => {
    const next: PayRates = { ...rates, hourly: { ...rates.hourly } };
    for (const c of Object.keys(rates.hourly) as PersonCategory[]) { const n = parse(raw[`h:${c}`] ?? ''); if (n === null) return setError(`Postavka »${CATEGORY_LABELS[c]}« ni veljavno število.`); next.hourly[c] = n; }
    for (const [k, label] of PCT) { const n = parse(raw[k] ?? ''); if (n === null) return setError(`»${label}« ni veljavno število.`); (next[k] as number) = n; }
    db.upsert('payRates', { ...next, id: 'default' });
    log(adminId, 'hours.rates_changed', 'Spremenjene urne postavke in dodatki');
    setSaved(true);
  };
  return (
    <details className="panel ts-rates">
      <summary><b>Urne postavke in dodatki</b> <span className="badge">predpostavka</span></summary>
      <p className="note">Vrednosti so izmišljene začetne postavke. Vpiši prave, izračun se takoj preračuna.</p>
      <div className="ts-rates-grid">
        {(Object.keys(draft.hourly) as PersonCategory[]).map((c) => (
          <label key={c}>{CATEGORY_LABELS[c]} (€ na uro)<input name={`rate-${c}`} inputMode="decimal" value={raw[`h:${c}`] ?? ''} onChange={(e) => edit(`h:${c}`, e.target.value)} /></label>
        ))}
        {PCT.map(([k, label]) => (
          <label key={k}>{label}<input name={`rate-${k}`} inputMode="decimal" value={raw[k] ?? ''} onChange={(e) => edit(k, e.target.value)} /></label>
        ))}
      </div>
      <div className="row">
        <button type="button" className="pri" onClick={save}>Shrani postavke</button>
        {error && <span className="auth-error" role="alert">{error}</span>}
        {saved && <span className="req-ok" role="status">Shranjeno.</span>}
      </div>
    </details>
  );
}

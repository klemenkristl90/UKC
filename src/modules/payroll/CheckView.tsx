// "Preveri": compares the hours and days on a payslip with the person's published schedule (fixed rules, on request),
// and an informative income tax estimate. Personal: only the signed-in person's rows.
import { useMemo, useState } from 'react';
import { db, useTable } from '@/data/db';
import { formatMonth } from '@/domain/dates';
import { checkSlipAgainstSchedule, estimateTax, scheduleFactsFor, type CheckResult } from '@/domain/payroll';
import { publishedAssignments } from '@/modules/other/published';
import type { Payslip, PayslipDetails, Person, YearMonth } from '@/domain/types';

const DETAIL_FIELDS: [keyof PayslipDetails, string][] = [
  ['hours', 'Plačane ure (fond)'], ['leaveHours', 'Ure dopusta'], ['holidayHours', 'Ure praznikov'], ['sickHours', 'Ure bolniške'],
  ['nightHours', 'Ure nočnega dela'], ['mealDays', 'Dnevi prehrane'], ['travelDays', 'Dnevi prevoza'],
];
const eur = (n: number) => `${n.toLocaleString('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const ICON: Record<CheckResult['status'], string> = { ok: '✓', warn: '⚠', info: 'ℹ' };

export function CheckView({ person, slips, month, setMonth }: { person: Person; slips: Payslip[]; month: YearMonth; setMonth: (m: YearMonth) => void }) {
  const versions = useTable('versions'), assignments = useTable('assignments'), types = useTable('shiftTypes'), holidays = useTable('holidays');
  const slip = slips.find((s) => s.month === month);
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const months = useMemo(() => [...new Set([...slips.map((s) => s.month), month])].sort().reverse(), [slips, month]);
  const mine = useMemo(() => publishedAssignments(versions, assignments).filter((a) => a.personId === person.id), [versions, assignments, person.id]);
  const hasSchedule = mine.some((a) => a.date.startsWith(`${month}-`));
  const setDetail = (k: keyof PayslipDetails, v: string) => {
    if (!slip) return;
    const details = { ...slip.details }; if (v === '') delete details[k]; else details[k] = Math.max(0, Number(v.replace(',', '.')) || 0);
    db.upsert('payslips', { ...slip, details }); setResults(null);
  };
  const run = () => slip && setResults(checkSlipAgainstSchedule(slip, scheduleFactsFor(month, person, mine, types, holidays)));
  const warns = results?.filter((r) => r.status === 'warn').length ?? 0;
  return (
    <div>
      <div className="panel">
        <h3>Preveri plačilno listo z objavljenim urnikom</h3>
        <p className="note">Pravila so določena v aplikaciji (ure, dopust, praznik, bolniška, nočno delo, prehrana, prevoz). Preverjanje se zažene na tvojo zahtevo in je informativno.</p>
        <label className="wi-field"><span>Mesec</span>
          <select value={month} onChange={(e) => { setMonth(e.target.value); setResults(null); }}>
            {months.map((m) => <option key={m} value={m}>{formatMonth(m)}{slips.some((s) => s.month === m) ? '' : ' (ni plačilne liste)'}</option>)}
          </select></label>
        {!slip ? <p className="placeholder">Za {formatMonth(month)} najprej vnesi plačilno listo v zavihku Mesec.</p> : (
          <>
            <p className="note">Podatki s plačilne liste (ure in dnevi):</p>
            <div className="pay-form">
              {DETAIL_FIELDS.map(([k, label]) => (
                <label key={k} className="wi-field"><span>{label}</span>
                  <input type="text" inputMode="decimal" value={slip.details?.[k] ?? ''} onChange={(e) => setDetail(k, e.target.value)} /></label>
              ))}
            </div>
            {!hasSchedule && <p className="note red">Za {formatMonth(month)} v objavljenem urniku ni tvojih vnosov, primerjava ni mogoča.</p>}
            <button type="button" className="pri" disabled={!hasSchedule} onClick={run}>Preveri z urnikom</button>
          </>
        )}
      </div>
      {results && (
        <div className="panel">
          <h3>Rezultat za {formatMonth(month)}: {warns === 0 ? 'ni neskladij' : `${warns} neskladij`}</h3>
          <table className="plain ot-table">
            <thead><tr><th /><th>Pravilo</th><th>Urnik</th><th>Plačilna lista</th></tr></thead>
            <tbody>{results.map((r) => (
              <tr key={r.rule} className={r.status === 'warn' ? 'red' : ''}>
                <td aria-label={r.status}>{ICON[r.status]}</td>
                <td>{r.rule}{r.hint && <div className="note">{r.hint}</div>}</td><td>{r.expected}</td><td>{r.actual}</td></tr>
            ))}</tbody>
          </table>
          <p className="note">⚠ = ne sklada se, ℹ = ni podatka ali samo ocena. Urnik šteje samo objavljene vnose; izmene s spremembami po objavi in dodatki po kolektivni pogodbi lahko dajo upravičene razlike.</p>
        </div>
      )}
    </div>
  );
}

/** Informative income tax estimate: payslips of the year + contract work payments (gross, one per line) + reliefs. */
export function EstimatePanel({ personId, slips, year }: { personId: string; slips: Payslip[]; year: number }) {
  const key = `ukc-est-${personId}-${year}`;
  const load = (k: string, d: string) => { try { return localStorage.getItem(`${key}-${k}`) ?? d; } catch { return d; } };
  const [pdpz, setPdpz] = useState(load('pdpz', '0'));
  const [dep, setDep] = useState(load('dep', '0'));
  const [contract, setContract] = useState(load('contract', ''));
  const keep = (k: string, v: string) => { try { localStorage.setItem(`${key}-${k}`, v); } catch { /* memory only */ } };
  const num = (s: string) => Math.max(0, Number(s.replace(',', '.')) || 0);
  const gross = contract.split(/\n/).map(num).filter((n) => n > 0);
  const e = estimateTax(slips, year, gross, num(pdpz), num(dep));
  return (
    <div className="panel">
      <h3>Ocena dohodnine {year} (informativno)</h3>
      <div className="pay-form">
        <label className="wi-field"><span>Prostovoljno pokojninsko zavarovanje (€ v letu)</span>
          <input type="text" inputMode="decimal" value={pdpz} onChange={(e2) => { setPdpz(e2.target.value); keep('pdpz', e2.target.value); }} /></label>
        <label className="wi-field"><span>Olajšave za vzdrževane (€ v letu)</span>
          <input type="text" inputMode="decimal" value={dep} onChange={(e2) => { setDep(e2.target.value); keep('dep', e2.target.value); }} /></label>
      </div>
      <label className="wi-field"><span>Drugi vir: podjemna pogodba, bruto zneski (vsak v svojo vrstico)</span>
        <textarea rows={3} value={contract} onChange={(e2) => { setContract(e2.target.value); keep('contract', e2.target.value); }} /></label>
      <div className="kv">
        <span>Davčna osnova (plačilne liste + drugi vir)</span><b>{eur(e.base)}</b>
        <span>Dohodnina po lestvici</span><b>{eur(e.tax)}</b>
        <span>Plačane akontacije</span><b>{eur(e.advancePaid)}</b>
        <span><b>{e.refund ? 'Ocena: vračilo' : 'Ocena: doplačilo'}</b></span><b className={e.refund ? '' : 'red'}>{eur(Math.abs(e.difference))}</b>
      </div>
      <p className="note">Splošna olajšava 5.551,93 € je všteta, lestvica 16–50 %. Nižja splošna olajšava, strop PDPZ in višje olajšave za vzdrževane niso preverjeni. Za mesece brez vnesene plačilne liste je akontacija nepopolna. To ni davčni nasvet.</p>
    </div>
  );
}

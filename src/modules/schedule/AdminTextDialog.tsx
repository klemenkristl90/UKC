// "Napiši v urnik": the editor describes what they want in words; the program reads it, shows what it understood
// (and asks when a name is not unique), then writes it as one undoable edit.
import { useMemo, useState } from 'react';
import { formatMonth } from '@/domain/dates';
import { skippedLeaveText } from '@/domain/wishText';
import { entryEdits, parseAdminText, type AdminParse } from '@/domain/adminText';
import type { Assignment, Holiday, Person, ShiftType, YearMonth } from '@/domain/types';
import type { CellEdit } from './editor';
import { Dialog } from './shared';

const EXAMPLES = ['Gregor Prosen dopust od 24.2. do konca meseca', 'Novak BN1 10. in 17.', 'Kranjc bolniška 3.-5.'];

export function AdminTextDialog({ month, persons, assignments, types, holidays, onApply, onClose }: {
  month: YearMonth; persons: Person[]; assignments: Assignment[]; types: ShiftType[]; holidays: Holiday[];
  /** Cells to write (value null clears) and the persons that have to get a row. */
  onApply: (edits: CellEdit[], personIds: string[]) => void; onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<AdminParse | null>(null);
  const [choice, setChoice] = useState<Record<number, string>>({});
  const nameOf = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);
  const label = (code: string | null) => (code === null ? 'izprazni celico' : `${types.find((t) => t.code === code)?.name ?? code} (${code})`);

  const read = () => {
    const r = parseAdminText(text, month, persons, holidays, types);
    setParsed(r);
    setChoice({});
  };
  const personOf = (clause: number, cands: { id: string }[]) => (cands.length === 1 ? cands[0].id : choice[clause] ?? null);
  const plan = (parsed?.entries ?? []).map((e) => {
    const pid = personOf(e.clause, e.candidates);
    const edits = pid ? entryEdits(e, pid, assignments, types, holidays) : [];
    const overwrite = edits.filter((x) => assignments.some((a) => a.personId === x.personId && a.date === x.date && a.code !== x.value)).length;
    return { e, pid, edits, overwrite };
  });
  const open = plan.filter((p) => !p.pid).length;
  const total = plan.reduce((n, p) => n + p.edits.length, 0);

  const apply = () => {
    const edits: CellEdit[] = plan.flatMap((p) => p.edits.map((x) => ({ rowId: x.personId, colId: x.date, value: x.value })));
    onApply(edits, [...new Set(plan.filter((p) => p.pid).map((p) => p.pid!))]);
  };

  return (
    <Dialog title="Napiši v urnik" onClose={onClose} wide>
      <p className="note">Opiši po domače, kaj naj se vpiše za {formatMonth(month)}, eno osebo na vrstico. Program najprej pokaže, kaj je razumel, vpiše šele, ko potrdiš. Razveljavi z Ctrl + Z.</p>
      <label className="wi-field"><span className="wi-vh">Besedilo</span>
        <textarea rows={4} maxLength={1500} value={text} placeholder={EXAMPLES[0]} onChange={(e) => { setText(e.target.value); setParsed(null); }} /></label>
      <div className="ai-examples">
        {EXAMPLES.map((ex) => <button key={ex} type="button" className="small" onClick={() => { setText((t) => (t.trim() ? `${t.trim()}\n${ex}` : ex)); setParsed(null); }}>{ex}</button>)}
      </div>
      <div className="row"><button type="button" className="pri" disabled={!text.trim()} onClick={read}>✦ Preberi besedilo</button></div>
      {parsed && (
        <div className="ai-log" aria-live="polite">
          {plan.length > 0 && (
            <ul className="ai-steps">
              {plan.map(({ e, pid, edits, overwrite }, i) => (
                <li key={i} className={`ai-step ${pid ? 'ai-ok' : 'ai-busy'}`}>
                  <span className="ai-mark" aria-hidden="true">{pid ? '✓' : '?'}</span>
                  <span>
                    {pid ? <b>{nameOf.get(pid)}</b> : (
                      <span>Katera oseba? {e.candidates.map((c) => (
                        <button key={c.id} type="button" className="small" onClick={() => setChoice((x) => ({ ...x, [e.clause]: c.id }))}>{c.name}</button>
                      ))}</span>
                    )}
                    {' · '}{label(e.code)}: {e.daysLabel}
                    <span className="note"> · {edits.length === 1 ? '1 dan' : `${edits.length} dni`}{overwrite ? ` · prepiše ${overwrite} vpisov` : ''}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {parsed.otherMonth.length > 0 && <p className="wi-banner">Ni vpisano (drug mesec): {parsed.otherMonth.join(', ')}.</p>}
          {parsed.skipped.length > 0 && <p className="wi-banner">{skippedLeaveText(parsed.skipped)}</p>}
          {parsed.unknown.length > 0 && <p className="wi-banner">Teh delov nisem razumel ali osebe ne najdem: {parsed.unknown.map((u) => `»${u}«`).join(', ')}.</p>}
          {plan.length === 0 && <p className="wi-banner">Nisem našel ničesar za vpis. Napiši ime osebe, kaj (dopust, bolniška, koda izmene) in kdaj (datum ali obdobje).</p>}
          {open > 0 && <p className="wi-banner">Pri {open === 1 ? 'eni vrstici' : `${open} vrsticah`} izberi osebo, da jo lahko vpišem.</p>}
        </div>
      )}
      <div className="row">
        <button type="button" className="pri" disabled={!parsed || open > 0 || total === 0} onClick={apply}>Vpiši v urnik{total ? ` (${total})` : ''}</button>
        <button type="button" onClick={onClose}>Prekliči</button>
      </div>
    </Dialog>
  );
}

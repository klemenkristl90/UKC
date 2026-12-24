// "Napiši želje": free text -> wishes. The text is read in the browser (src/domain/wishText.ts), then the items are
// entered one by one so the calendar visibly fills up and the person sees what was done. Everything can be undone.
import { useEffect, useRef, useState } from 'react';
import { db } from '@/data/db';
import { formatMonth } from '@/domain/dates';
import type { ISODate, Wish, YearMonth } from '@/domain/types';
import { wishInfo } from '@/domain/wishes';
import { parseWishText, planWishItems, skippedLeaveText, type ParsedWishItem, type SkippedLeaveDay } from '@/domain/wishText';
import { removeWishes, restoreWishes, setWishes, wishId } from './actions';

type Phase = 'idle' | 'reading' | 'applying' | 'done';
interface Step { item: ParsedWishItem; state: 'wait' | 'busy' | 'ok'; }

const EXAMPLES = ['Dopust od 10. do 14.', 'Ob sobotah ne morem', 'Brez noči 20. in 21.', 'Po možnosti prosto 8.'];
const STEP_MS = 650;
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function AiWishPanel({ personId, month, holidays, onTouched, disabled }: {
  personId: string; month: YearMonth; holidays: import('@/domain/types').Holiday[];
  /** Days that were just entered; the calendar pulses them. */
  onTouched: (days: Set<ISODate>) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [steps, setSteps] = useState<Step[]>([]);
  const [notes, setNotes] = useState<{ unknown: string[]; otherMonth: string[]; skipped: SkippedLeaveDay[] }>({ unknown: [], otherMonth: [], skipped: [] });
  const [undo, setUndo] = useState<{ added: string[]; before: Wish[] } | null>(null);
  const timers = useRef<number[]>([]);
  const clearTimers = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  useEffect(() => clearTimers, []);
  useEffect(() => { clearTimers(); setPhase('idle'); setSteps([]); setUndo(null); onTouched(new Set()); }, [personId, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const run = () => {
    if (!text.trim() || phase === 'reading' || phase === 'applying') return;
    clearTimers();
    setUndo(null);
    onTouched(new Set());
    const parsed = parseWishText(text, month, holidays);
    const plan = planWishItems(parsed.items);
    setNotes({ unknown: parsed.unknown, otherMonth: parsed.otherMonth, skipped: parsed.skipped });
    setSteps(plan.map((item) => ({ item, state: 'wait' })));
    setPhase('reading');
    const gap = reduced() ? 80 : STEP_MS;
    const touched = new Set<ISODate>();
    const allDates = plan.flatMap((p) => p.dates);
    const before = db.list('wishes').filter((w) => w.personId === personId && allDates.includes(w.date));
    later(() => {
      if (!plan.length) { setPhase('done'); return; }
      setPhase('applying');
      plan.forEach((item, i) => {
        later(() => setSteps((s) => s.map((x, j) => (j === i ? { ...x, state: 'busy' } : x))), i * gap);
        later(() => {
          setWishes(personId, item.dates, { type: item.type, priority: item.priority, ...(item.label ? { label: item.label } : {}), ...(item.to ? { to: item.to } : {}) });
          item.dates.forEach((d) => touched.add(d));
          onTouched(new Set(touched));
          setSteps((s) => s.map((x, j) => (j === i ? { ...x, state: 'ok' } : x)));
          if (i === plan.length - 1) {
            setUndo({ added: [...touched].map((d) => wishId(personId, d)), before });
            setPhase('done');
            later(() => onTouched(new Set()), 2500);
          }
        }, i * gap + gap * 0.7);
      });
    }, reduced() ? 100 : 700);
  };

  const undoAll = () => {
    if (!undo) return;
    const days = undo.added.map((id) => id.slice(-10)) as ISODate[];
    removeWishes(personId, days);
    restoreWishes(undo.before);
    setUndo(null); setSteps([]); setPhase('idle'); onTouched(new Set());
  };

  const busy = phase === 'reading' || phase === 'applying';
  const total = steps.reduce((n, s) => n + s.item.dates.length, 0);
  return (
    <div className="ai-panel panel">
      <h3 className="ai-title"><span className="ai-spark" aria-hidden="true">✦</span> Napiši želje</h3>
      <p className="note">Opiši, kaj želiš, po domače. Program prebere besedilo in vpiše želje v koledar za {formatMonth(month)}. Besedilo ostane v tvojem brskalniku.</p>
      <form onSubmit={(e) => { e.preventDefault(); run(); }}>
        <label className="wi-field"><span className="wi-vh">Besedilo želja</span>
          <textarea rows={3} maxLength={800} value={text} disabled={disabled || busy}
            placeholder="npr. Dopust od 10. do 14., ob sobotah ne morem, 20. in 21. brez noči."
            onChange={(e) => setText(e.target.value)} /></label>
        <div className="ai-examples" aria-label="Primeri">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="small" disabled={disabled || busy}
              onClick={() => setText((t) => (t.trim() ? `${t.trim()}\n${ex}` : ex))}>{ex}</button>
          ))}
        </div>
        <div className="row">
          <button type="submit" className={`pri ai-run ${busy ? 'ai-busy' : ''}`} disabled={disabled || busy || !text.trim()}>
            {busy ? 'Vpisujem …' : '✦ Zaženi'}
          </button>
          {undo && <button type="button" onClick={undoAll}>Razveljavi vse</button>}
        </div>
      </form>
      <div className="ai-log" aria-live="polite">
        {phase === 'reading' && <p className="ai-reading">Berem besedilo<span className="ai-dots" aria-hidden="true" /></p>}
        {steps.length > 0 && (
          <ul className="ai-steps">
            {steps.map((s, i) => (
              <li key={i} className={`ai-step ai-${s.state}`}>
                <span className="ai-mark" aria-hidden="true">{s.state === 'ok' ? '✓' : s.state === 'busy' ? '…' : '○'}</span>
                <span className={`wi-chip wi-t-${wishInfo(s.item.type).tone}`}>{wishInfo(s.item.type).code}</span>
                <span>{wishInfo(s.item.type).label}{s.item.label ? ` (${s.item.label}${s.item.to ? ` do ${s.item.to.replace(/^0/, '')}` : ''})` : ''}: {s.item.daysLabel}
                  <span className="note"> · {s.item.dates.length === 1 ? '1 dan' : `${s.item.dates.length} dni`}{s.item.priority === 'nice' ? ' · zaželeno' : ' · nujno'}</span></span>
              </li>
            ))}
          </ul>
        )}
        {phase === 'done' && steps.length > 0 && <p className="wi-flash">Vpisano: {total === 1 ? '1 dan' : `${total} dni`}. Preveri koledar in na koncu pritisni Oddaj želje.</p>}
        {phase === 'done' && steps.length === 0 && <p className="wi-banner">Nisem našel nobene želje, ki bi jo lahko vpisal. Poskusi z datumom ali dnevom v tednu, npr. »prosto 8.« ali »ob sobotah ne morem«.</p>}
        {notes.otherMonth.length > 0 && phase === 'done' && <p className="wi-banner">Ni vpisano (drug mesec): {notes.otherMonth.join(', ')}.</p>}
        {notes.skipped.length > 0 && phase !== 'idle' && phase !== 'reading' && <p className="wi-banner">{skippedLeaveText(notes.skipped)}</p>}
        {notes.unknown.length > 0 && phase === 'done' && (
          <div className="wi-banner">
            <p style={{ margin: 0 }}>Teh delov nisem razumel, zato jih nisem vpisal. Vpiši jih ročno v koledar ali v opombo za admina:</p>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{notes.unknown.slice(0, 8).map((u) => <li key={u}>»{u}«</li>)}</ul>
            {notes.unknown.length > 8 && <p className="note" style={{ margin: '4px 0 0' }}>… in še {notes.unknown.length - 8}.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

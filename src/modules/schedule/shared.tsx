// Small pieces shared by the grids of the schedule module.
import { useEffect, useRef } from 'react';
import type { Person, PersonCategory, ShiftType } from '@/domain/types';

/** Class of a shift code: the kind (c-day, c-night ...) plus its own colour class sg-<group> (see "shift code colours" in styles.css). */
export function cellClass(t: ShiftType | undefined): string {
  if (!t) return '';
  const g = ` sg-${t.group.replace(/[^\p{L}\p{N}]/gu, '_')}`;
  if (t.kind === 'other') return `sch-c-other${g}`;
  if (t.kind === 'absence') return `c-abs${g}`;
  if (t.isNight) return `c-night${g}`;
  if (t.unit === 'EZP' || t.unit === 'MK') return `c-ezp${g}`;
  if (t.unit === 'POD') return `c-pod${g}`;
  return `c-day${g}`;
}

/**
 * Keep the previous value of a map entry when its signature did not change, so memoised rows
 * re-render only when their own data changed.
 */
export function useStableMap<T>(next: Map<string, T>, sig: (v: T) => string): Map<string, T> {
  const cache = useRef(new Map<string, { sig: string; value: T }>());
  const out = new Map<string, T>();
  const fresh = new Map<string, { sig: string; value: T }>();
  for (const [k, v] of next) {
    const s = sig(v);
    const old = cache.current.get(k);
    const entry = old && old.sig === s ? old : { sig: s, value: v };
    fresh.set(k, entry);
    out.set(k, entry.value);
  }
  cache.current = fresh;
  return out;
}

export interface Problem {
  key: string;
  group: 'rule' | 'cover' | 'wish';
  text: string;
  r: number;
  c: number;
}

const GROUPS: [Problem['group'], string][] = [['rule', 'Trda pravila'], ['cover', 'Pokritost'], ['wish', 'Želje']];

export function ProblemList({ problems, onJump }: { problems: Problem[]; onJump: (p: Problem) => void }) {
  if (!problems.length) return <p className="ok sch-allok">Ni kršitev pravil, pokritosti ali želja.</p>;
  return (
    <div className="sch-problems">
      {GROUPS.map(([g, label]) => {
        const list = problems.filter((p) => p.group === g);
        if (!list.length) return null;
        return (
          <details key={g} open={g === 'rule' || list.length <= 12}>
            <summary><b>{label}</b> <span className={`badge ${g === 'wish' ? '' : 'red'}`}>{list.length}</span></summary>
            <ul>
              {list.map((p) => (
                <li key={p.key}><button type="button" className="sch-link" onClick={() => onJump(p)}>{p.text}</button></li>
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // Focus the dialog, and give focus back to the control that opened it when it closes.
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  /** Keep Tab inside the modal dialog (focus trap). */
  const trap = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === ref.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="sch-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sch-dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}
        onKeyDown={trap}>
        <div className="row sch-dialog-head">
          <h3>{title}</h3>
          <button type="button" className="small" onClick={onClose} aria-label="Zapri">Zapri</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The schedule is never shown whole: always one group of people (default = the viewer's own type). */
export type PersonGroup = 'specialist' | 'specializant' | 'guest';
export const PERSON_GROUPS: { id: PersonGroup; label: string; cats: PersonCategory[] }[] = [
  { id: 'specialist', label: 'Specialisti', cats: ['specialist'] },
  { id: 'specializant', label: 'Specializanti in pripravniki', cats: ['specializant', 'sekundarij', 'pripravnik'] },
  { id: 'guest', label: 'Gostujoči', cats: ['rotating_specializant', 'guest'] },
];
export const groupOfCategory = (c: PersonCategory | undefined): PersonGroup =>
  PERSON_GROUPS.find((g) => c && g.cats.includes(c))?.id ?? 'specialist';
export const inGroup = (p: Pick<Person, 'category'>, g: PersonGroup) => !!PERSON_GROUPS.find((x) => x.id === g)?.cats.includes(p.category);

export function GroupFilter({ value, onChange, counts }: { value: PersonGroup; onChange: (g: PersonGroup) => void; counts?: Partial<Record<PersonGroup, number>> }) {
  return (
    <div className="seg" role="group" aria-label="Filter oseb">
      {PERSON_GROUPS.map((g) => (
        <button key={g.id} type="button" className={g.id === value ? 'active' : ''} aria-pressed={g.id === value} onClick={() => onChange(g.id)}>
          {g.label}{counts?.[g.id] !== undefined ? ` (${counts[g.id]})` : ''}
        </button>
      ))}
    </div>
  );
}

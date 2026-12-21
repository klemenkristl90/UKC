// Small pieces shared by the grids of the schedule module.
import { useEffect, useRef } from 'react';
import type { ShiftType } from '@/domain/types';

export function cellClass(t: ShiftType | undefined): string {
  if (!t) return '';
  if (t.kind === 'other') return 'sch-c-other';
  if (t.kind === 'absence') return 'c-abs';
  if (t.isNight) return 'c-night';
  if (t.unit === 'EZP' || t.unit === 'MK') return 'c-ezp';
  if (t.unit === 'POD') return 'c-pod';
  return 'c-day';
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
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="sch-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sch-dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="row sch-dialog-head">
          <h3>{title}</h3>
          <button type="button" className="small" onClick={onClose} aria-label="Zapri">Zapri</button>
        </div>
        {children}
      </div>
    </div>
  );
}

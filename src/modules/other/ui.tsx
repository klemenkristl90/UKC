// Small shared pieces of this module.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTable } from '@/data/db';
import { formatDate, weekday, WEEKDAYS_SHORT } from '@/domain/dates';
import type { ISODate, Person, PersonCategory } from '@/domain/types';
import { latestPublished, publishedAssignments } from './published';
import type { Result } from './actions';

export const CATEGORY_LABEL: Record<PersonCategory, string> = {
  specialist: 'specialist', specializant: 'specializant', rotating_specializant: 'krožeči specializant',
  sekundarij: 'sekundarij', pripravnik: 'pripravnik', guest: 'gost',
};

/** "Pet, 8. 1. 2027" */
export const dayLabel = (d: ISODate) => `${WEEKDAYS_SHORT[weekday(d)]}, ${formatDate(d)}`;
/** "8. 1. 2027 14:05" from an ISO timestamp. */
export const timeLabel = (iso: string) => `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 16)}`;
export const signed = (n: number) => `${n > 0 ? '+' : ''}${String(n).replace('.', ',')}`;
export const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Published schedule (latest published version per month and unit) and helpers that depend on it. */
export function usePublished() {
  const versions = useTable('versions');
  const all = useTable('assignments');
  return useMemo(() => ({
    versions: latestPublished(versions),
    assignments: publishedAssignments(versions, all),
  }), [versions, all]);
}

export function usePersonNames(): (id: string | undefined) => string {
  const persons = useTable('persons');
  return useMemo(() => {
    const m = new Map(persons.map((p: Person) => [p.id, p.displayName]));
    return (id) => (id ? m.get(id) ?? id : '–');
  }, [persons]);
}

/** Inline feedback instead of alert(). */
export function Feedback({ result }: { result: Result | null }) {
  if (!result) return null;
  return <p className={`ot-msg ${result.ok ? 'ot-msg-ok' : 'ot-msg-err'}`} role={result.ok ? 'status' : 'alert'}>{result.message}</p>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="ot-field">
      <span className="ot-label">{label}</span>
      {children}
      {hint && <span className="note">{hint}</span>}
    </label>
  );
}

/** In-page sub navigation (view state lives in React state, not in the hash). */
export function Segments<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: [T, string][]; label: string;
}) {
  return (
    <div className="ot-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** Text preview with a Copy button. The clipboard can be blocked in previews: the text is then selected for Ctrl+C. */
export function CopyText({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [state, setState] = useState('');
  const copy = async () => {
    ref.current?.select();
    try {
      await navigator.clipboard.writeText(text);
      setState('Kopirano.');
    } catch {
      setState('Besedilo je označeno: pritisni Ctrl+C (⌘C).');
    }
  };
  return (
    <div className="ot-copy">
      <div className="row">
        <button type="button" onClick={copy}>Kopiraj kot besedilo</button>
        <span className="note" role="status">{state}</span>
      </div>
      <textarea ref={ref} readOnly value={text} rows={Math.min(14, Math.max(4, text.split('\n').length + 1))} aria-label={label} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="ot-empty">{children}</p>;
}

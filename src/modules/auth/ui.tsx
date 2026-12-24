// Small shared pieces of the auth module: fields, unit checkboxes, in-page dialog, toast.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTable } from '@/data/db';
import type { UnitId } from '@/domain/types';

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: (props: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  const describedBy = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(error ? { 'aria-invalid': true as const } : {}), 'aria-describedby': describedBy })}
      {error ? <div id={`${id}-e`} className="auth-error">{error}</div> : hint ? <div id={`${id}-h`} className="note">{hint}</div> : null}
    </div>
  );
}

/** Show/hide a password: `type` goes on the input, `toggle` is the button placed under it. */
export function usePasswordToggle() {
  const [shown, setShown] = useState(false);
  const toggle = (
    <button type="button" className="auth-ghost auth-showpw" aria-pressed={shown} onClick={() => setShown((s) => !s)}>{shown ? 'Skrij geslo' : 'Pokaži geslo'}</button>
  );
  return { type: shown ? 'text' : 'password', toggle };
}

export function Checks<T extends string>({ legend, options, value, onChange, error, disabled }: {
  legend: string; options: { id: T; label: string; disabled?: boolean; hint?: string }[]; value: T[]; onChange: (next: T[]) => void; error?: string; disabled?: boolean;
}) {
  return (
    <fieldset className="auth-checks">
      <legend>{legend}</legend>
      <div className="auth-checks-list">
        {options.map((o) => (
          <label key={o.id} className="auth-check" title={o.hint}>
            <input
              type="checkbox" checked={value.includes(o.id)} disabled={disabled || o.disabled}
              onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {error && <div className="auth-error">{error}</div>}
    </fieldset>
  );
}

export function UnitChecks(props: { legend?: string; value: UnitId[]; onChange: (next: UnitId[]) => void; error?: string; disabled?: boolean }) {
  const units = useTable('units');
  // Keep the order of the units table, whatever order the boxes were ticked in.
  const ordered = (next: UnitId[]) => props.onChange(units.map((u) => u.id).filter((id) => next.includes(id)));
  return <Checks legend={props.legend ?? 'Enote'} options={units.map((u) => ({ id: u.id, label: u.name }))} value={props.value} onChange={ordered} error={props.error} disabled={props.disabled} />;
}

/** Modal dialog built in the page (no alert/confirm). Esc and the close button call onClose. */
export function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  return (
    <dialog ref={ref} className={`auth-dialog ${wide ? 'auth-dialog-wide' : ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="auth-dialog-head">
        <h3 id={id}>{title}</h3>
        <button type="button" className="auth-close" onClick={onClose} aria-label="Zapri">✕</button>
      </div>
      {children}
    </dialog>
  );
}

export function useToast(): [ReactNode, (text: string) => void] {
  const [text, setText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((t: string) => {
    setText(t);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setText(''), 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [<div className={`auth-toast ${text ? 'on' : ''}`} role="status" aria-live="polite">{text}</div>, show];
}

export function DemoNote({ children }: { children: ReactNode }) {
  return <p className="auth-demo"><b>Demo.</b> {children}</p>;
}

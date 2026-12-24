// A text field that keeps what is typed in local state and writes it once: after a pause, on blur and on unmount.
// Without it every keystroke is one db write (= one /api/mutate), which uses up the server's rate limit.
import { useEffect, useRef, useState } from 'react';

export const COMMIT_DELAY_MS = 800;

/** Collects typing: `push` schedules one write after a pause, `flush` writes at once (blur, unmount). */
export function createCommitter(write: (v: string) => void, delay = COMMIT_DELAY_MS) {
  let pending: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    if (pending === undefined) return;
    const v = pending;
    pending = undefined;
    write(v);
  };
  return {
    push(v: string) { pending = v; clearTimeout(timer); timer = setTimeout(flush, delay); },
    flush,
    get dirty() { return pending !== undefined; },
  };
}

export function CommitField({ value, onCommit, multiline, rows, maxLength, disabled, placeholder, delay = COMMIT_DELAY_MS }: {
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
  placeholder?: string;
  delay?: number;
}) {
  const [text, setText] = useState(value);
  const write = useRef(onCommit);
  write.current = onCommit;
  const committer = useRef<ReturnType<typeof createCommitter> | undefined>(undefined);
  if (!committer.current) committer.current = createCommitter((v) => write.current(v), delay);
  const c = committer.current;
  // Outside changes (another month, undo) replace the text, unless the person is in the middle of typing.
  useEffect(() => { if (!c.dirty) setText(value); }, [value, c]);
  useEffect(() => c.flush, [c]);

  const change = (v: string) => { setText(v); c.push(v); };
  const common = { value: text, maxLength, disabled, placeholder, onBlur: c.flush };
  return multiline
    ? <textarea {...common} rows={rows} onChange={(e) => change(e.target.value)} />
    : <input {...common} onChange={(e) => change(e.target.value)} />;
}

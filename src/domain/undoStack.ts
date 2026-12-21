// Generic undo / redo stack (immutable). The schedule editor stores batches of cell changes in it.
export interface UndoStack<T> {
  past: T[];
  future: T[];
}

export function emptyStack<T>(): UndoStack<T> {
  return { past: [], future: [] };
}

/** Record a new change: it becomes the next thing to undo and clears redo. */
export function pushChange<T>(s: UndoStack<T>, change: T, limit = 200): UndoStack<T> {
  const past = [...s.past, change];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, future: [] };
}

export function undo<T>(s: UndoStack<T>): { stack: UndoStack<T>; change: T } | null {
  if (!s.past.length) return null;
  const change = s.past[s.past.length - 1];
  return { stack: { past: s.past.slice(0, -1), future: [...s.future, change] }, change };
}

export function redo<T>(s: UndoStack<T>): { stack: UndoStack<T>; change: T } | null {
  if (!s.future.length) return null;
  const change = s.future[s.future.length - 1];
  return { stack: { past: [...s.past, change], future: s.future.slice(0, -1) }, change };
}

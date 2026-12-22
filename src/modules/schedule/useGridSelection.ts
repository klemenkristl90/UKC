// Spreadsheet-like selection and keyboard handling shared by both grid layouts.
// The grid owner supplies values and writes; this hook only knows rows × columns.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

export interface Sel { r: number; c: number; r2: number; c2: number }
export interface GridEdit { r: number; c: number; value: string | null }

export interface GridOps {
  /** DOM id prefix of the cells (`${id}-${r}-${c}`) and clipboard kind. */
  id: string;
  rows: number;
  cols: number;
  editable: boolean;
  valueAt(r: number, c: number): string | null;
  /** Typed text -> stored value, or an error message shown to the user. */
  parse(text: string): { value: string | null } | { error: string };
  apply(edits: GridEdit[]): void;
  undo(): void;
  redo(): void;
  notify(message: string, tone?: 'err' | 'info'): void;
}

let clipboard: { kind: string; data: (string | null)[][] } | null = null;

export const bounds = (s: Sel) => ({
  r0: Math.min(s.r, s.r2), r1: Math.max(s.r, s.r2), c0: Math.min(s.c, s.c2), c1: Math.max(s.c, s.c2),
});
const clamp = (n: number, max: number) => Math.max(0, Math.min(max - 1, n));

export function useGridSelection(ops: GridOps) {
  const o = useRef(ops);
  o.current = ops;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [sel, setSelState] = useState<Sel | null>(null);
  const [buf, setBufState] = useState<string | null>(null);
  const selRef = useRef<Sel | null>(null);
  const bufRef = useRef<string | null>(null);
  const dragging = useRef(false);
  const scrollNext = useRef(false);

  const setSel = useCallback((s: Sel | null, scroll = true) => { selRef.current = s; scrollNext.current = scroll; setSelState(s); }, []);
  const setBuf = useCallback((b: string | null) => { bufRef.current = b; setBufState(b); }, []);

  // Keep the selection inside the grid when rows or columns disappear.
  useEffect(() => {
    const s = selRef.current;
    if (!s) return;
    if (!ops.rows || !ops.cols) { setSel(null); return; }
    const n = { r: clamp(s.r, ops.rows), c: clamp(s.c, ops.cols), r2: clamp(s.r2, ops.rows), c2: clamp(s.c2, ops.cols) };
    if (n.r !== s.r || n.c !== s.c || n.r2 !== s.r2 || n.c2 !== s.c2) setSel(n, false);
  }, [ops.rows, ops.cols, setSel]);

  useLayoutEffect(() => {
    if (!sel || !scrollNext.current) return;
    scrollNext.current = false;
    document.getElementById(`${o.current.id}-${sel.r2}-${sel.c2}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel]);

  useEffect(() => {
    const up = () => { dragging.current = false; };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);

  const cellsOf = (s: Sel) => {
    const b = bounds(s);
    const out: { r: number; c: number }[] = [];
    for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) out.push({ r, c });
    return out;
  };

  const guard = (): boolean => {
    if (o.current.editable) return true;
    o.current.notify('Ta pogled je samo za branje.', 'info');
    return false;
  };

  /** Write one value into every selected cell (palette click, typed code + Enter, Delete). */
  const fill = useCallback((value: string | null) => {
    const s = selRef.current;
    if (!s) { o.current.notify('Najprej izberi celico.', 'info'); return; }
    if (!guard()) return;
    o.current.apply(cellsOf(s).map((c) => ({ ...c, value })));
    // Palette buttons take the focus: give it back so the keyboard keeps working in the grid.
    wrapRef.current?.focus({ preventScroll: true });
  }, []);

  /** Commit the typed text. Returns false when it was rejected (the text stays for correction). */
  const commit = useCallback((): boolean => {
    const text = bufRef.current;
    if (text === null) return true;
    if (!text.trim()) { setBuf(null); return true; }
    const res = o.current.parse(text);
    if ('error' in res) { o.current.notify(res.error, 'err'); return false; }
    setBuf(null);
    fill(res.value);
    return true;
  }, [fill, setBuf]);

  const move = useCallback((dr: number, dc: number, extend: boolean) => {
    const s = selRef.current;
    const { rows, cols } = o.current;
    if (!rows || !cols) return;
    if (!s) { setSel({ r: 0, c: 0, r2: 0, c2: 0 }); return; }
    if (extend) setSel({ ...s, r2: clamp(s.r2 + dr, rows), c2: clamp(s.c2 + dc, cols) });
    else { const r = clamp(s.r + dr, rows), c = clamp(s.c + dc, cols); setSel({ r, c, r2: r, c2: c }); }
  }, [setSel]);

  const copy = useCallback(() => {
    const s = selRef.current;
    if (!s) return;
    const b = bounds(s);
    const data: (string | null)[][] = [];
    for (let r = b.r0; r <= b.r1; r++) {
      const row: (string | null)[] = [];
      for (let c = b.c0; c <= b.c1; c++) row.push(o.current.valueAt(r, c));
      data.push(row);
    }
    clipboard = { kind: o.current.id, data };
    try { void navigator.clipboard?.writeText(data.map((row) => row.map((v) => v ?? '').join('\t')).join('\n')).catch(() => undefined); } catch { /* blocked in the preview */ }
    o.current.notify(`Kopirano: ${data.length * data[0].length} celic.`, 'info');
  }, []);

  const paste = useCallback(() => {
    const s = selRef.current;
    if (!s || !guard()) return;
    if (!clipboard || clipboard.kind !== o.current.id) { o.current.notify('Ni kopiranih celic. Najprej kopiraj (Ctrl+C).', 'info'); return; }
    const { data } = clipboard;
    const b = bounds(s);
    const h = data.length, w = data[0].length;
    // A larger selection is tiled with the copied block; a single cell takes the whole block.
    const rows = Math.max(h, b.r1 - b.r0 + 1), cols = Math.max(w, b.c1 - b.c0 + 1);
    const edits: GridEdit[] = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const r = b.r0 + i, c = b.c0 + j;
      if (r < o.current.rows && c < o.current.cols) edits.push({ r, c, value: data[i % h][j % w] });
    }
    o.current.apply(edits);
    setSel({ r: b.r0, c: b.c0, r2: clamp(b.r0 + rows - 1, o.current.rows), c2: clamp(b.c0 + cols - 1, o.current.cols) });
  }, [setSel]);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    const key = e.key;
    const typing = bufRef.current !== null;
    if (e.ctrlKey || e.metaKey) {
      const k = key.toLowerCase();
      if (k === 'z') { e.preventDefault(); setBuf(null); if (guard()) { if (e.shiftKey) o.current.redo(); else o.current.undo(); } }
      else if (k === 'y') { e.preventDefault(); setBuf(null); if (guard()) o.current.redo(); }
      else if (k === 'c') { e.preventDefault(); copy(); }
      else if (k === 'x') { e.preventDefault(); copy(); fill(null); }
      else if (k === 'v') { e.preventDefault(); paste(); }
      else if (k === 'a') { e.preventDefault(); if (o.current.rows && o.current.cols) setSel({ r: 0, c: 0, r2: o.current.rows - 1, c2: o.current.cols - 1 }, false); }
      return;
    }
    if (e.altKey) return;
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (arrows[key]) {
      e.preventDefault();
      if (!commit()) return;
      move(arrows[key][0], arrows[key][1], e.shiftKey && !typing);
    } else if (key === 'Enter') {
      e.preventDefault();
      if (commit()) move(e.shiftKey ? -1 : 1, 0, false);
    } else if (key === 'Tab') {
      // Tab moves inside the grid only while typing, so keyboard users can still tab out of it.
      if (!typing) return;
      e.preventDefault();
      if (commit()) move(0, e.shiftKey ? -1 : 1, false);
    } else if (key === 'Escape') {
      if (typing) { e.preventDefault(); setBuf(null); }
      else if (selRef.current) { const s = selRef.current; setSel({ r: s.r, c: s.c, r2: s.r, c2: s.c }, false); }
    } else if (key === 'Delete') {
      e.preventDefault(); setBuf(null); fill(null);
    } else if (key === 'Backspace') {
      e.preventDefault();
      if (typing) setBuf(bufRef.current!.slice(0, -1) || null); else fill(null);
    } else if (key === 'Home' || key === 'End') {
      e.preventDefault();
      const s = selRef.current;
      if (s && commit()) { const c = key === 'Home' ? 0 : o.current.cols - 1; setSel({ r: s.r, c, r2: s.r, c2: c }); }
    } else if (key.length === 1) {
      if (!selRef.current) return;
      e.preventDefault();
      if (!guard()) return;
      setBuf((bufRef.current ?? '') + key);
    }
  }, [commit, copy, fill, move, paste, setBuf, setSel]);

  const cellAt = (target: EventTarget | null): { r: number; c: number } | null => {
    const td = (target as HTMLElement | null)?.closest?.('[data-c]') as HTMLElement | null;
    if (!td || !wrapRef.current?.contains(td)) return null;
    return { r: Number(td.dataset.r), c: Number(td.dataset.c) };
  };

  const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
    const cell = cellAt(e.target);
    if (!cell || e.button !== 0) return;
    if (bufRef.current !== null && !commit()) setBuf(null);
    const s = selRef.current;
    if (e.shiftKey && s) setSel({ ...s, r2: cell.r, c2: cell.c }, false);
    else setSel({ r: cell.r, c: cell.c, r2: cell.r, c2: cell.c }, false);
    // A filled editable cell is draggable (move / swap): dragging from it moves the shift; range selection starts on empty cells or with Shift.
    const movable = (e.target as HTMLElement).closest?.('[data-c]')?.getAttribute('draggable') === 'true';
    if (e.pointerType === 'mouse' && !movable) { dragging.current = true; e.preventDefault(); }
    wrapRef.current?.focus({ preventScroll: true });
  }, [commit, setBuf, setSel]);

  const onPointerOver = useCallback((e: PointerEvent<HTMLElement>) => {
    if (!dragging.current) return;
    const cell = cellAt(e.target);
    const s = selRef.current;
    if (cell && s && (s.r2 !== cell.r || s.c2 !== cell.c)) setSel({ ...s, r2: cell.r, c2: cell.c }, false);
  }, [setSel]);

  /** Select a cell from outside (jump from the violation list or the diff). */
  const jump = useCallback((r: number, c: number) => {
    if (r < 0 || c < 0 || r >= o.current.rows || c >= o.current.cols) return;
    setBuf(null);
    setSel({ r, c, r2: r, c2: c });
    wrapRef.current?.focus({ preventScroll: true });
  }, [setBuf, setSel]);

  const selectedCells = useCallback(() => (selRef.current ? cellsOf(selRef.current) : []), []);

  const wrapProps = useMemo(() => ({ ref: wrapRef, tabIndex: 0, onKeyDown, onPointerDown, onPointerOver }), [onKeyDown, onPointerDown, onPointerOver]);
  const activeId = sel ? `${ops.id}-${sel.r}-${sel.c}` : undefined;
  // The effect above runs after the render: a view with fewer columns (week, day, a shorter month) must not see a
  // selection outside the grid in the meantime.
  const safe = sel && ops.rows && ops.cols ? { r: clamp(sel.r, ops.rows), c: clamp(sel.c, ops.cols), r2: clamp(sel.r2, ops.rows), c2: clamp(sel.c2, ops.cols) } : null;
  return { sel: safe, buf, wrapProps, activeId, fill, copy, paste, jump, selectedCells };
}

// Data layer. All modules go through this API, never through localStorage directly.
// Today it is an in-browser store (demo); later the same API is backed by Postgres/Supabase.
import { useSyncExternalStore } from 'react';
import type { TableName, Tables } from '@/domain/types';
import { buildSeed, HAS_PRIVATE_OVERLAY } from './seed';
import { nowIso } from '@/domain/clock';

type State = { [K in TableName]: Tables[K][] };

const KEY = HAS_PRIVATE_OVERLAY ? 'ukc-urnik-db-v4-private-2' : 'ukc-urnik-db-v4';
/** Server build (`vite build --mode server`): data lives on the server, the browser keeps a synchronised copy in memory. */
export const REMOTE = import.meta.env?.MODE === 'server';
export interface RemoteOp { table: TableName; upsert?: unknown[]; remove?: string[] }
let sink: ((op: RemoteOp) => void) | null = null;
const listeners = new Set<() => void>();
let state: State = load();

function empty(): State {
  return Object.fromEntries(Object.keys(buildSeed()).map((k) => [k, []])) as unknown as State;
}
function load(): State {
  if (REMOTE) return empty();
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return { ...buildSeed(), ...(JSON.parse(raw) as State) };
  } catch { /* storage unavailable: keep everything in memory */ }
  return buildSeed();
}
function commit(next: State) {
  state = next;
  if (REMOTE) { listeners.forEach((l) => l()); return; }
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(state)); } catch { /* in-memory only */ }
  listeners.forEach((l) => l());
}

export function newId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export const db = {
  list<K extends TableName>(table: K): Tables[K][] {
    return state[table];
  },
  get<K extends TableName>(table: K, id: string): Tables[K] | undefined {
    return (state[table] as { id: string }[]).find((r) => r.id === id) as Tables[K] | undefined;
  },
  /** Insert or replace rows by id. */
  upsert<K extends TableName>(table: K, ...rows: Tables[K][]) {
    const ids = new Set(rows.map((r) => (r as { id: string }).id));
    if (sink) {
      const old = new Map((state[table] as { id: string }[]).map((r) => [r.id, r]));
      const changed = rows.filter((r) => JSON.stringify(old.get((r as { id: string }).id)) !== JSON.stringify(r));
      if (changed.length) sink({ table, upsert: changed });
    }
    const kept = (state[table] as { id: string }[]).filter((r) => !ids.has(r.id));
    commit({ ...state, [table]: [...kept, ...rows] });
  },
  remove<K extends TableName>(table: K, ...ids: string[]) {
    const set = new Set(ids);
    if (sink) {
      const gone = (state[table] as { id: string }[]).filter((r) => set.has(r.id)).map((r) => r.id);
      if (gone.length) sink({ table, remove: gone });
    }
    commit({ ...state, [table]: (state[table] as { id: string }[]).filter((r) => !set.has(r.id)) });
  },
  /** Replace a whole table (bulk edits, imports). */
  replace<K extends TableName>(table: K, rows: Tables[K][]) {
    if (sink) {
      const old = new Map((state[table] as { id: string }[]).map((r) => [r.id, r]));
      const ids = new Set(rows.map((r) => (r as { id: string }).id));
      const changed = rows.filter((r) => JSON.stringify(old.get((r as { id: string }).id)) !== JSON.stringify(r));
      const gone = [...old.keys()].filter((id) => !ids.has(id));
      if (changed.length || gone.length) sink({ table, upsert: changed, remove: gone });
    }
    commit({ ...state, [table]: rows });
  },
  /** Back to the anonymised seed. */
  reset() {
    if (REMOTE) return; // the server owns the data
    commit(buildSeed());
  },
  /** Server build: replace the local copy with what the server sent (not echoed back). */
  hydrate(tables: Partial<State>) {
    commit({ ...empty(), ...tables });
  },
  /** Server build: every local change is also handed to this function. */
  setSink(fn: ((op: RemoteOp) => void) | null) {
    sink = fn;
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/** React hook: re-renders when the table changes. */
export function useTable<K extends TableName>(table: K): Tables[K][] {
  return useSyncExternalStore(db.subscribe, () => state[table]);
}

/** Append an audit entry (who changed what). */
export function audit(actorId: string, action: string, detail: string) {
  db.upsert('audit', { id: newId('aud'), at: nowIso(), actorId, action, detail });
}

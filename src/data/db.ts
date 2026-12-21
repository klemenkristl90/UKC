// Data layer. All modules go through this API, never through localStorage directly.
// Today it is an in-browser store (demo); later the same API is backed by Postgres/Supabase.
import { useSyncExternalStore } from 'react';
import type { TableName, Tables } from '@/domain/types';
import { buildSeed } from './seed';
import { nowIso } from '@/domain/clock';

type State = { [K in TableName]: Tables[K][] };

const KEY = 'ukc-urnik-db-v4';
const listeners = new Set<() => void>();
let state: State = load();

function load(): State {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return { ...buildSeed(), ...(JSON.parse(raw) as State) };
  } catch { /* storage unavailable: keep everything in memory */ }
  return buildSeed();
}
function commit(next: State) {
  state = next;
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
    const kept = (state[table] as { id: string }[]).filter((r) => !ids.has(r.id));
    commit({ ...state, [table]: [...kept, ...rows] });
  },
  remove<K extends TableName>(table: K, ...ids: string[]) {
    const set = new Set(ids);
    commit({ ...state, [table]: (state[table] as { id: string }[]).filter((r) => !set.has(r.id)) });
  },
  /** Replace a whole table (bulk edits, imports). */
  replace<K extends TableName>(table: K, rows: Tables[K][]) {
    commit({ ...state, [table]: rows });
  },
  /** Back to the anonymised seed. */
  reset() {
    commit(buildSeed());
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

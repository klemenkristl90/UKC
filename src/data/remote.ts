// Server build only: sign-in state and synchronisation of the local data copy with the API.
// Local changes are applied at once and sent in order; when the server refuses one, the copy is reloaded
// (so the screen shows the truth again) and the message is shown.
import { useSyncExternalStore } from 'react';
import { db, type RemoteOp } from './db';

export interface RemoteState {
  phase: 'loading' | 'signed-out' | 'ready';
  personId: string | null;
  /** Last problem to show (refused change, lost connection). */
  error: string;
  saving: boolean;
}
let state: RemoteState = { phase: 'loading', personId: null, error: '', saving: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<RemoteState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useRemote = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
export const clearRemoteError = () => set({ error: '' });

export class ApiError extends Error {
  constructor(message: string, public status: number, public errors: Record<string, string> = {}, public code = '') { super(message); }
}
export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, body === undefined
      ? { credentials: 'same-origin' }
      : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('Ni povezave s strežnikom. Preveri internet in poskusi znova.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'Napaka na strežniku.', res.status, data.errors, data.status);
  return data as T;
}

let rev = '';
let queue: RemoteOp[] = [];
let flushing = false;
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  if (flushing) return;
  flushing = true; set({ saving: true });
  try {
    while (queue.length) {
      const ops = queue; queue = [];
      const r = await api<{ rev: string }>('/mutate', { ops });
      rev = r.rev;
    }
  } catch (e) {
    queue = [];
    const msg = e instanceof ApiError ? e.message : 'Shranjevanje ni uspelo.';
    if (e instanceof ApiError && e.status === 401) { signedOut(); }
    else { await refresh(true); set({ error: `Sprememba ni shranjena: ${msg}` }); }
  } finally {
    flushing = false; set({ saving: false });
  }
}
function push(op: RemoteOp) {
  queue.push(op);
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void flush(); }, 30);
}
function signedOut() {
  rev = ''; queue = [];
  db.setSink(null);
  db.hydrate({});
  set({ phase: 'signed-out', personId: null });
}

/** Loads the data this user may see. `force` ignores the revision check. */
export async function refresh(force = false): Promise<void> {
  if (!force && (queue.length || flushing)) return;
  try {
    const r = await api<{ unchanged?: boolean; rev: string; me: { personId: string }; tables: Record<string, unknown[]> }>(`/state${!force && rev ? `?rev=${encodeURIComponent(rev)}` : ''}`);
    if (r.unchanged) return;
    if (queue.length || flushing) return; // a local change started meanwhile: the next poll catches up
    rev = r.rev;
    db.setSink(null);
    db.hydrate(r.tables as never);
    db.setSink(push);
    set({ phase: 'ready', personId: r.me.personId });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) signedOut();
    else if (state.phase === 'loading') set({ phase: 'signed-out', error: e instanceof Error ? e.message : 'Napaka.' });
  }
}

export async function signIn(email: string, password: string, remember: boolean) {
  await api('/login', { email, password, remember });
  await refresh(true);
}
export async function signOutRemote() {
  try { await api('/logout', {}); } finally { signedOut(); }
}

let started = false;
export function startRemote() {
  if (started) return;
  started = true;
  void refresh(true);
  setInterval(() => { if (state.phase === 'ready' && document.visibilityState === 'visible') void refresh(); }, 12_000);
  document.addEventListener('visibilitychange', () => { if (state.phase === 'ready' && document.visibilityState === 'visible') void refresh(); });
}

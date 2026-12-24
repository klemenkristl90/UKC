// Server build only: sign-in state and synchronisation of the local data copy with the API.
// Local changes are applied at once and sent in order; when the server refuses one, the copy is reloaded
// (so the screen shows the truth again) and the message is shown.
import { useSyncExternalStore } from 'react';
import { db, type RemoteOp } from './db';

export interface RemoteState {
  phase: 'loading' | 'signed-out' | 'must-change' | 'ready';
  /** Name shown on the forced password change. */
  name?: string;
  /** The account still has a placeholder e-mail: the first-sign-in screen asks for the person's own. */
  askEmail?: boolean;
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

let after: ReturnType<typeof setTimeout> | null = null;
/** Schedule rows as the server last gave them (or accepted them): sent along with a change, so the server can refuse
 *  an edit made on a screen that somebody else's change has already overtaken. */
/** JSON with sorted keys: the same row gives the same text whatever order its fields were stored in. */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
let knownRows = new Map<string, string>();
let knownVersions = new Map<string, string>();
type Sent = RemoteOp & { base?: Record<string, string | null>; versionStatus?: Record<string, string> };
function withBase(ops: RemoteOp[]): Sent[] {
  const touched = new Set<string>();
  return ops.map((op) => {
    if (op.table !== 'assignments') return op;
    const base: Record<string, string | null> = {};
    const versionStatus: Record<string, string> = {};
    const rows = (op.upsert ?? []) as { id: string; versionId?: string }[];
    for (const id of [...rows.map((r) => r.id), ...(op.remove ?? [])]) {
      if (touched.has(id)) continue; // an earlier change in the same batch already carries the comparison
      touched.add(id);
      base[id] = knownRows.get(id) ?? null;
    }
    for (const r of rows) { const st = r.versionId && knownVersions.get(r.versionId); if (r.versionId && st) versionStatus[r.versionId] = st; }
    return { ...op, base, versionStatus };
  });
}
function remember(ops: RemoteOp[]) {
  for (const op of ops) {
    if (op.table === 'assignments') {
      for (const r of (op.upsert ?? []) as { id: string }[]) knownRows.set(r.id, canon(r));
      for (const id of op.remove ?? []) knownRows.delete(id);
    } else if (op.table === 'versions') {
      for (const v of (op.upsert ?? []) as { id: string; status: string }[]) knownVersions.set(v.id, v.status);
    }
  }
}
async function flush() {
  if (flushing) return;
  flushing = true; set({ saving: true });
  let failed: unknown = null;
  let ops: RemoteOp[] = [];
  try {
    while (queue.length) {
      ops = queue; queue = [];
      await api<{ rev: string }>('/mutate', { ops: withBase(ops) });
      remember(ops);
      ops = [];
    }
  } catch (e) {
    failed = e;
  } finally {
    flushing = false; set({ saving: false });
  }
  if (!failed) {
    // The revision is deliberately not taken from the answer: the next load also brings what others changed meanwhile.
    if (state.error.startsWith('Ni povezave')) set({ error: '' });
    if (after) clearTimeout(after);
    after = setTimeout(() => { after = null; void refresh(); }, 1500);
    return;
  }
  if (failed instanceof ApiError && failed.status === 401) { queue = []; signedOut(); return; }
  if (failed instanceof ApiError && failed.status === 0) {
    // No connection: keep the changes and try again, nothing is thrown away.
    queue = [...ops, ...queue];
    set({ error: 'Ni povezave s strežnikom. Spremembe se pošljejo, ko bo povezava. Strani ne zapiraj in je ne osveži.' });
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void flush(); }, 5000);
    return;
  }
  // Refused: show what is really stored, so nothing looks saved when it is not.
  queue = [];
  rev = '';
  await refresh(true);
  set({ error: `Sprememba ni shranjena: ${failed instanceof ApiError ? failed.message : 'Shranjevanje ni uspelo.'}` });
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
    const r = await api<{ unchanged?: boolean; mustChangePassword?: boolean; askEmail?: boolean; rev: string; me: { personId: string; name?: string }; tables: Record<string, unknown[]> }>(`/state${!force && rev ? `?rev=${encodeURIComponent(rev)}` : ''}`);
    if (r.unchanged) return;
    if (r.mustChangePassword) { db.setSink(null); db.hydrate({}); set({ phase: 'must-change', personId: null, name: r.me.name, askEmail: !!r.askEmail }); return; }
    if (!force && (queue.length || flushing)) return; // a local change started meanwhile: the next poll catches up
    rev = r.rev;
    knownRows = new Map(((r.tables.assignments ?? []) as { id: string }[]).map((a) => [a.id, canon(a)]));
    knownVersions = new Map(((r.tables.versions ?? []) as { id: string; status: string }[]).map((v) => [v.id, v.status]));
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
/** First sign-in with the password the administrator set: replace it, then load the data. */
export async function replaceTemporaryPassword(current: string, password: string, email?: string) {
  await api('/password', { current, password, email });
  await refresh(true);
}
export async function signOutRemote() {
  // This device stops receiving the person's push notifications.
  let pushEndpoint: string | undefined;
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/');
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) { pushEndpoint = sub.endpoint; await sub.unsubscribe(); }
  } catch { /* no push on this device */ }
  try { await api('/logout', { pushEndpoint }); } finally { signedOut(); }
}

let started = false;
export function startRemote() {
  if (started) return;
  started = true;
  void refresh(true);
  setInterval(() => { if (state.phase === 'ready' && document.visibilityState === 'visible') void refresh(); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (state.phase === 'ready' && document.visibilityState === 'visible') void refresh(); });
}

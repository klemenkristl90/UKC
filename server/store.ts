// Storage behind the API: a small versioned key-value store. Three back ends with the same behaviour:
// memory/file (local run and tests), Postgres (DATABASE_URL) and Netlify Blobs (hosted default).
// `set` with `ifEtag` is an optimistic write: it fails when someone else changed the key in between.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Entry<T = unknown> { value: T; etag: string }
export interface Store {
  get<T = unknown>(key: string): Promise<Entry<T> | null>;
  /** ifEtag: undefined = always write, null = only when the key does not exist, string = only when unchanged. */
  set(key: string, value: unknown, ifEtag?: string | null): Promise<boolean>;
  delete(key: string): Promise<void>;
}

const tag = (json: string) => createHash('sha1').update(json).digest('hex');

/** In memory, optionally mirrored to one JSON file so a local server keeps its data between runs. */
export class MemoryStore implements Store {
  private data = new Map<string, string>();
  constructor(private file?: string) {
    if (file && existsSync(file)) this.data = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>));
  }
  private flush() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(Object.fromEntries(this.data)));
    renameSync(`${this.file}.tmp`, this.file);
  }
  async get<T>(key: string): Promise<Entry<T> | null> {
    const json = this.data.get(key);
    return json === undefined ? null : { value: JSON.parse(json) as T, etag: tag(json) };
  }
  async set(key: string, value: unknown, ifEtag?: string | null) {
    const cur = this.data.get(key);
    if (ifEtag === null && cur !== undefined) return false;
    if (typeof ifEtag === 'string' && (cur === undefined || tag(cur) !== ifEtag)) return false;
    this.data.set(key, JSON.stringify(value));
    this.flush();
    return true;
  }
  async delete(key: string) { this.data.delete(key); this.flush(); }
}

/** Minimal shape of a Postgres client (pg.Pool and PGlite both fit). */
export interface SqlClient { query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }

/** Postgres: table app_kv(key, value jsonb, rev). The etag is the row revision. */
export class PgStore implements Store {
  private ready: Promise<unknown> | null = null;
  constructor(private db: SqlClient) {}
  private init() {
    this.ready ??= this.db.query('create table if not exists app_kv (key text primary key, value jsonb not null, rev bigint not null default 1, updated_at timestamptz not null default now())');
    return this.ready;
  }
  async get<T>(key: string): Promise<Entry<T> | null> {
    await this.init();
    const { rows } = await this.db.query('select value, rev from app_kv where key = $1', [key]);
    if (!rows.length) return null;
    // jsonb arrives already parsed (pg and PGlite), also when the stored value is a plain string.
    return { value: rows[0].value as T, etag: String(rows[0].rev) };
  }
  async set(key: string, value: unknown, ifEtag?: string | null) {
    await this.init();
    const json = JSON.stringify(value);
    if (ifEtag === undefined) {
      await this.db.query('insert into app_kv (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value, rev = app_kv.rev + 1, updated_at = now()', [key, json]);
      return true;
    }
    if (ifEtag === null) {
      const r = await this.db.query('insert into app_kv (key, value) values ($1, $2::jsonb) on conflict (key) do nothing returning key', [key, json]);
      return r.rows.length > 0;
    }
    const r = await this.db.query('update app_kv set value = $2::jsonb, rev = rev + 1, updated_at = now() where key = $1 and rev::text = $3 returning key', [key, json, ifEtag]);
    return r.rows.length > 0;
  }
  async delete(key: string) { await this.init(); await this.db.query('delete from app_kv where key = $1', [key]); }
}

/** Minimal shape of a Netlify Blobs store (getStore from @netlify/blobs). */
export interface BlobsLike {
  getWithMetadata(key: string, opts: { type: 'json'; consistency?: 'strong' }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean } | void>;
  delete(key: string): Promise<void>;
}
export class BlobsStore implements Store {
  constructor(private blobs: BlobsLike) {}
  async get<T>(key: string): Promise<Entry<T> | null> {
    const r = await this.blobs.getWithMetadata(key, { type: 'json', consistency: 'strong' });
    return r && r.data != null ? { value: r.data as T, etag: r.etag ?? '' } : null;
  }
  async set(key: string, value: unknown, ifEtag?: string | null) {
    const opts = ifEtag === undefined ? undefined : ifEtag === null ? { onlyIfNew: true } : { onlyIfMatch: ifEtag };
    const r = await this.blobs.setJSON(key, value, opts);
    return r ? r.modified !== false : true;
  }
  async delete(key: string) { await this.blobs.delete(key); }
}

/** Thrown when a key stayed contended through every retry: callers answer 503 + Retry-After. */
export class Busy extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Read-modify-write with retries on a concurrent change (random back-off so parallel writers do not collide in lockstep). */
export async function update<T>(store: Store, key: string, fallback: T, fn: (cur: T) => T): Promise<T> {
  for (let i = 0; i < 40; i++) {
    const cur = await store.get<T>(key);
    const next = fn(cur ? cur.value : fallback);
    if (await store.set(key, next, cur ? cur.etag : null)) return next;
    await sleep(Math.random() * Math.min(5 * 2 ** Math.min(i, 5), 120));
  }
  throw new Busy(`Zapis ${key} ni uspel zaradi sočasnih sprememb.`);
}

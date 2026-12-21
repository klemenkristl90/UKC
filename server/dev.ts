// Local server: the API plus the built app (dist-server) on one port. Run: npm run build:server && npm start
// Storage: Postgres when DATABASE_URL is set, otherwise a JSON file in .data/ (UC_MEMORY=1 keeps it in memory, for tests).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { handle, type SeedData } from './core';
import { makePush } from './push';
import { MemoryStore, PgStore, type Store } from './store';
import seed from './seed.generated.json';

const root = join(import.meta.dirname, '..', 'dist-server');
const port = Number(process.env.PORT ?? 8787);
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

async function makeStore(): Promise<Store> {
  if (process.env.DATABASE_URL) {
    const pg = await import('pg');
    return new PgStore(new pg.default.Pool({ connectionString: process.env.DATABASE_URL, max: 3 }) as never);
  }
  return new MemoryStore(process.env.UC_MEMORY ? undefined : join(import.meta.dirname, '..', '.data', 'store.json'));
}
const store = await makeStore();
const env = { seed: () => seed as unknown as SeedData, secure: false, push: makePush(process.env.PUSH_CONTACT ?? 'mailto:urnik-uc@example.org') };

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const r = await handle(new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? undefined : Buffer.concat(chunks) }), store, env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const rel = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(root, rel === '/' || !extname(rel) ? 'index.html' : rel);
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': extname(file) === '.html' || file.endsWith('sw.js') ? 'no-store' : 'public, max-age=3600' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
}).listen(port, () => console.log(`Urnik UC: http://localhost:${port}`));

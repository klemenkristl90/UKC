import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { handle, type SeedData } from './core';
import { makeSheets } from './googleDrive';
import { MemoryStore } from './store';
import seed from './seed.generated.json';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const KEY = JSON.stringify({ client_email: 'bot@example.iam.gserviceaccount.com', private_key: privateKey });

function fakeGoogle() {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
    return new Response(JSON.stringify({ id: 'SHEET1', webViewLink: 'https://docs.google.com/spreadsheets/d/SHEET1/edit' }));
  }) as unknown as typeof fetch;
  return { calls, f };
}

describe('Google Sheets gateway', () => {
  it('reports what is missing', () => {
    expect(makeSheets({}).missing()).toContain('GOOGLE_OAUTH_CLIENT_ID');
    expect(makeSheets({ keyJson: KEY }).missing()).toBe('GOOGLE_DRIVE_FOLDER_ID');
    expect(makeSheets({ keyJson: KEY, folderId: 'F' }).missing()).toBeNull();
  });
  it('signs in once and uploads the xlsx into the folder as a Google Sheet', async () => {
    const g = fakeGoogle();
    const s = makeSheets({ keyJson: KEY, folderId: 'FOLDER', fetch: g.f });
    const r = await s.create('Razpored', new Uint8Array([0x50, 0x4b, 1, 2]));
    await s.create('Drugi', new Uint8Array([0x50, 0x4b, 1, 2]));
    expect(r.id).toBe('SHEET1');
    expect(g.calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1);
    const up = g.calls.find((c) => c.url.includes('upload/drive'))!;
    expect(up.url).toContain('supportsAllDrives=true');
    expect(String(Buffer.from(up.init!.body as Buffer))).toContain('"parents":["FOLDER"]');
    expect(String(Buffer.from(up.init!.body as Buffer))).toContain('application/vnd.google-apps.spreadsheet');
    expect((up.init!.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });
});

describe('personal account (OAuth refresh token)', () => {
  it('exchanges the refresh token and uploads', async () => {
    const g = fakeGoogle();
    const s = makeSheets({ oauth: { clientId: 'c', clientSecret: 's', refreshToken: 'r' }, folderId: 'F', fetch: g.f });
    expect(s.missing()).toBeNull();
    await s.create('X', new Uint8Array([0x50, 0x4b]));
    expect(String(g.calls[0].init!.body)).toContain('grant_type=refresh_token');
    expect((g.calls[1].init!.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });
});

describe('/api/google-sheet', () => {
  const store = new MemoryStore();
  const g = fakeGoogle();
  const env = (sheets?: ReturnType<typeof makeSheets>) => ({ seed: () => structuredClone(seed) as unknown as SeedData, sheets });
  async function as(email: string, e: ReturnType<typeof env>) {
    const login = await handle(new Request('http://x/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-uc': '1' }, body: JSON.stringify({ email, password: 'Urnik-demo-2027' }) }), store, e);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    return (method: string, body?: unknown) => handle(new Request('http://x/api/google-sheet', { method, headers: { 'content-type': 'application/json', 'x-uc': '1', cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), store, e);
  }
  const body = { name: 'Razpored EzB 02 FEBRUAR 2027', xlsx: Buffer.from([0x50, 0x4b, 3, 4]).toString('base64') };
  it('admin sees status and creates; employee is refused; unconfigured says so', async () => {
    const ready = env(makeSheets({ keyJson: KEY, folderId: 'F', fetch: g.f }));
    const admin = await as('admin@urnik-uc.test', ready);
    expect(await (await admin('GET')).json()).toMatchObject({ ready: true });
    const ok = await admin('POST', body);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ id: 'SHEET1' });
    expect((await admin('POST', { ...body, name: '../x' })).status).toBe(400);
    expect((await admin('POST', { ...body, xlsx: 'AAAA' })).status).toBe(400);
    const emp = await as('specialist@urnik-uc.test', ready);
    expect((await emp('POST', body)).status).toBe(403);
    const none = await as('admin@urnik-uc.test', env());
    expect(await (await none('GET')).json()).toMatchObject({ ready: false });
    expect((await none('POST', body)).status).toBe(503);
  });
});

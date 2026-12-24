// Creates a Google Sheet from an .xlsx file in a Drive folder. Credentials come only from the host's environment
// variables (never from source code or the browser). GOOGLE_DRIVE_FOLDER_ID = id of the folder; plus ONE of:
//  a) personal Google account (works with a normal Gmail Drive; files belong to that account):
//     GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN
//  b) service account (Google Workspace shared drive only: service accounts have no storage quota of their own,
//     so in an ordinary folder the upload fails with storageQuotaExceeded):
//     GOOGLE_SERVICE_ACCOUNT_JSON, member of the shared drive with the "Content manager" role.
// Drive converts the uploaded .xlsx into a native Google Sheet (formulas and colours are kept).
import { createSign } from 'node:crypto';

export interface SheetsGateway {
  /** Null = ready; otherwise what is missing (shown to the administrator). */
  missing(): string | null;
  create(name: string, xlsx: Uint8Array): Promise<{ id: string; url: string }>;
}

interface Key { client_email: string; private_key: string; token_uri?: string }
type Fetch = typeof fetch;

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const SCOPE = 'https://www.googleapis.com/auth/drive';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function parseKey(text: string | undefined): Key | null {
  if (!text) return null;
  try {
    const k = JSON.parse(text) as Key;
    return typeof k.client_email === 'string' && typeof k.private_key === 'string' ? k : null;
  } catch { return null; }
}

export interface OAuthUser { clientId?: string; clientSecret?: string; refreshToken?: string }

export function makeSheets(opts: { keyJson?: string; oauth?: OAuthUser; folderId?: string; fetch?: Fetch; now?: () => number }): SheetsGateway {
  const key = parseKey(opts.keyJson);
  const o = opts.oauth;
  const user = o?.clientId && o.clientSecret && o.refreshToken ? { id: o.clientId, secret: o.clientSecret, refresh: o.refreshToken } : null;
  const folder = opts.folderId?.trim();
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  let token: { value: string; exp: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.exp > now() + 60_000) return token.value;
    if (user) {
      const res = await doFetch('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: user.id, client_secret: user.secret, refresh_token: user.refresh }),
      });
      const d = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
      if (!res.ok || !d.access_token) throw new Error(`Google prijava ni uspela (${res.status}). Dostop je morda potekel: ustvari nov refresh token.`);
      token = { value: d.access_token, exp: now() + (d.expires_in ?? 3600) * 1000 };
      return token.value;
    }
    const iat = Math.floor(now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64u(JSON.stringify({ iss: key!.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
    const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key!.private_key);
    const res = await doFetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64u(sig)}` }),
    });
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (!res.ok || !data.access_token) throw new Error(`Google prijava ni uspela (${res.status}).`);
    token = { value: data.access_token, exp: now() + (data.expires_in ?? 3600) * 1000 };
    return token.value;
  }

  return {
    missing() {
      if (!key && !user) return 'GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN';
      if (!folder) return 'GOOGLE_DRIVE_FOLDER_ID';
      return null;
    },
    async create(name, xlsx) {
      const bearer = await accessToken();
      const boundary = `uc${now().toString(36)}${Math.random().toString(36).slice(2)}`;
      const meta = JSON.stringify({ name, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folder] });
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${XLSX}\r\n\r\n`),
        Buffer.from(xlsx),
        Buffer.from(`\r\n--${boundary}--`),
      ]);
      const res = await doFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink', {
        method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': `multipart/related; boundary=${boundary}` }, body,
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; webViewLink?: string };
      if (!res.ok || !data.id) {
        if (JSON.stringify(data).includes('storageQuota')) throw new Error('Račun storitve nima prostora na Driveu: uporabi osebni Google račun (OAuth) ali skupni pogon.');
        if (res.status === 404 || res.status === 403) throw new Error('Google nima dostopa do mape. Preveri ID mape in da jo ima povezani Google račun.');
        throw new Error(`Google Drive je zavrnil ustvarjanje (${res.status}).`);
      }
      return { id: data.id, url: data.webViewLink ?? `https://docs.google.com/spreadsheets/d/${data.id}/edit` };
    },
  };
}

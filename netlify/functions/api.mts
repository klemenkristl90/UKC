// Netlify Function: the same API as the local server (server/core.ts).
// Storage: Postgres when DATABASE_URL is set in the site's environment variables, otherwise Netlify Blobs
// (needs no configuration). No secret lives in the source code.
import { getStore } from '@netlify/blobs';
import { handle, type Mail, type SeedData } from '../../server/core';
import { makeSheets } from '../../server/googleDrive';
import { makePush } from '../../server/push';
import { BlobsStore, PgStore, type Store } from '../../server/store';
import seed from '../../server/seed.generated.json';

let cached: Store | null = null;
async function store(): Promise<Store> {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (url) {
    const pg = await import('pg');
    cached = new PgStore(new pg.default.Pool({ connectionString: url, max: 2, ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: true } }) as never);
  } else {
    cached = new BlobsStore(getStore({ name: 'urnik-uc-4', consistency: 'strong' }) as never);
  }
  return cached;
}

/** E-mail through SMTP (e.g. a Gmail address with an app password), only when SMTP_USER and SMTP_PASS are set in the site's environment variables. */
function smtpMailer(): ((batch: Mail[]) => Promise<void>) | undefined {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass) return undefined;
  const from = process.env.MAIL_FROM ?? `Urnik UC <${user}>`;
  return async (batch) => {
    const { createTransport } = await import('nodemailer');
    const transport = createTransport({ host: process.env.SMTP_HOST ?? 'smtp.gmail.com', port: Number(process.env.SMTP_PORT ?? 465), secure: (process.env.SMTP_PORT ?? '465') === '465', auth: { user, pass } });
    for (const m of batch) await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text });
  };
}

/** E-mail through Resend, only when RESEND_API_KEY and MAIL_FROM are set in the site's environment variables. */
function mailer(): ((batch: Mail[]) => Promise<void>) | undefined {
  const smtp = smtpMailer();
  if (smtp) return smtp;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return undefined;
  return async (batch) => {
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(batch.map((m) => ({ from, to: [m.to], subject: m.subject, text: m.text }))),
    });
    if (!res.ok) throw new Error(`mail service answered ${res.status}`);
  };
}

const push = makePush(process.env.PUSH_CONTACT ?? process.env.URL ?? 'mailto:urnik-uc@example.org');

export default async (req: Request, context?: { ip?: string }): Promise<Response> => {
  try {
    return await handle(req, await store(), {
      seed: () => seed as unknown as SeedData, secure: true, mail: mailer(), origin: process.env.URL, push,
      // UC_DEMO=0 in the site's environment variables = real use: no demo people, first administrator from ADMIN_EMAIL / ADMIN_PASSWORD.
      demo: process.env.UC_DEMO !== '0',
      firstAdmin: process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD ? { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } : undefined,
      sheets: makeSheets({ keyJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON, oauth: { clientId: process.env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET, refreshToken: process.env.GOOGLE_OAUTH_REFRESH_TOKEN }, folderId: process.env.GOOGLE_DRIVE_FOLDER_ID }),
      clientIp: (r) => context?.ip ?? r.headers.get('x-nf-client-connection-ip'),
    });
  } catch (e) {
    console.error('api failure', e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ error: 'Strežnik trenutno ni dosegljiv. Poskusi znova čez minuto.' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
};

export const config = { path: '/api/*' };

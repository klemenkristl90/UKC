// Netlify runtime shared by the API function and the scheduled function: storage, e-mail, push.
// Storage: Postgres when DATABASE_URL is set, otherwise Netlify Blobs (no configuration). No secret lives in the source code.
import { getStore } from '@netlify/blobs';
import type { Env, Mail, SeedData } from '../../server/core';
import { makeSheets } from '../../server/googleDrive';
import { makePush } from '../../server/push';
import { BlobsStore, PgStore, type Store } from '../../server/store';
import seed from '../../server/seed.generated.json';

let pg: Store | null = null;
/**
 * Storage. Postgres connection is kept between calls; the Netlify Blobs store is opened on every call,
 * because its token expires inside a warm instance (BlobsInternalError 401 "Token expired").
 */
export async function store(): Promise<Store> {
  const url = process.env.DATABASE_URL;
  if (url) {
    if (!pg) {
      const pgm = await import('pg');
      pg = new PgStore(new pgm.default.Pool({ connectionString: url, max: 2, ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: true } }) as never);
    }
    return pg;
  }
  // The store name must never change: it is where all accounts and data live.
  return new BlobsStore(getStore({ name: 'urnik-uc-4', consistency: 'strong' }) as never);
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
export function mailer(): ((batch: Mail[]) => Promise<void>) | undefined {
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

export const push = makePush(process.env.PUSH_CONTACT ?? process.env.URL ?? 'mailto:urnik-uc@example.org');


/** Settings shared by the API and the scheduled function. */
export function makeEnv(extra: Partial<Env> = {}): Env {
  return {
    seed: () => seed as unknown as SeedData, secure: true, mail: mailer(), origin: process.env.URL, push,
    // UC_DEMO=0 in the site's environment variables = real use: no demo people, first administrator from ADMIN_EMAIL / ADMIN_PASSWORD.
    demo: process.env.UC_DEMO !== '0',
    sheets: makeSheets({ keyJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON, oauth: { clientId: process.env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET, refreshToken: process.env.GOOGLE_OAUTH_REFRESH_TOKEN }, folderId: process.env.GOOGLE_DRIVE_FOLDER_ID }),
    firstAdmin: process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD ? { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } : undefined,
    ...extra,
  };
}

// Netlify Function: the same API as the local server (server/core.ts). Storage and settings: netlify/lib/runtime.ts.
import { handle } from '../../server/core';
import { makeEnv, store } from '../lib/runtime';

export default async (req: Request, context?: { ip?: string }): Promise<Response> => {
  try {
    return await handle(req, await store(), makeEnv({ clientIp: (r) => context?.ip ?? r.headers.get('x-nf-client-connection-ip') }));
  } catch (e) {
    console.error('api failure', e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ error: 'Strežnik trenutno ni dosegljiv. Poskusi znova čez minuto.' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
};

export const config = { path: '/api/*' };

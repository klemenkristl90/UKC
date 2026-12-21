// Web Push delivery (free: the browsers' own push services). The VAPID key pair is created on first use
// and kept in the store, so the host needs no configuration and no secret lives in the source code.
import * as webpush from 'web-push';
import type { PushGateway, PushSubscriptionData } from './core';
import type { Store } from './store';

interface Keys { publicKey: string; privateKey: string }

export function makePush(contact: string): PushGateway {
  let cached: Keys | null = null;
  const keys = async (store: Store): Promise<Keys> => {
    if (cached) return cached;
    let k = await store.get<Keys>('vapid');
    if (!k) {
      await store.set('vapid', webpush.generateVAPIDKeys(), null); // only if nobody created it meanwhile
      k = await store.get<Keys>('vapid');
    }
    cached = k!.value;
    return cached;
  };
  return {
    publicKey: async (store) => (await keys(store)).publicKey,
    async send(store, subs: PushSubscriptionData[], payload: string) {
      const k = await keys(store);
      const gone: string[] = [];
      await Promise.allSettled(subs.map(async (s) => {
        try {
          await webpush.sendNotification(s, payload, { TTL: 24 * 3600, vapidDetails: { subject: contact, publicKey: k.publicKey, privateKey: k.privateKey } });
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) gone.push(s.endpoint); // the browser dropped this subscription
          else console.error('push failed', code ?? (e instanceof Error ? e.message : e));
        }
      }));
      return gone;
    },
  };
}

import { useEffect } from 'react';
import { useSession } from '@/auth/session';
import { publishDue } from './editor';

/** While an editor has the app open, publish versions whose planned time has passed (checked every 30 s). */
export function useScheduledPublish(enabled: boolean) {
  const { account } = useSession();
  const actor = account?.personId;
  useEffect(() => {
    if (!enabled || !actor) return;
    const run = () => { try { publishDue(actor); } catch (e) { console.error('scheduled publish failed', e); } };
    run();
    const t = setInterval(run, 30_000);
    return () => clearInterval(t);
  }, [enabled, actor]);
}

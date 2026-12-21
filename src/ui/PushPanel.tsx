import { useEffect, useState } from 'react';
import { api, ApiError } from '@/data/remote';

type Phase = 'checking' | 'unsupported' | 'needs-install' | 'off' | 'on' | 'blocked';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}
const registration = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready);

/** Push notifications for this device: on, off, test. The server keeps one entry per device. */
export function PushPanel() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      if (!supported) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
      if (Notification.permission === 'denied') return 'blocked';
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      return sub ? 'on' : 'off';
    })().then((p) => { if (alive) setPhase(p as Phase); }, () => { if (alive) setPhase('unsupported'); });
    return () => { alive = false; };
  }, []);

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : 'Ni uspelo. Poskusi znova.' });
  const enable = async () => {
    setBusy(true); setMsg(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { setPhase(permission === 'denied' ? 'blocked' : 'off'); setMsg({ ok: false, text: 'Obvestila niso dovoljena. Dovoli jih v nastavitvah brskalnika za to stran.' }); return; }
      const { key } = await api<{ key: string }>('/push-key');
      const reg = await registration();
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
      await api('/push-subscribe', { subscription: sub.toJSON() });
      setPhase('on');
      setMsg({ ok: true, text: 'Potisna obvestila so vklopljena na tej napravi.' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true); setMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await api('/push-unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setPhase('off');
      setMsg({ ok: true, text: 'Potisna obvestila so izklopljena na tej napravi.' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ sent: number }>('/push-test', {});
      setMsg(r.sent > 0 ? { ok: true, text: 'Testno obvestilo je poslano. Pojaviti se mora v nekaj sekundah.' } : { ok: false, text: 'Naprava obvestil ne sprejema več. Izklopi in znova vklopi.' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <section className="auth-section push-panel" aria-labelledby="push-h">
      <h3 id="push-h">Potisna obvestila na tej napravi</h3>
      <p className="note">Obvestilo dobiš tudi, ko aplikacija ni odprta: objava urnika, sprememba izmene, odgovor na zahtevo, prošnja za menjavo.</p>
      {phase === 'checking' && <p className="note" role="status">Preverjam napravo …</p>}
      {phase === 'needs-install' && (
        <div className="push-steps">
          <b>Na iPhonu najprej dodaj aplikacijo na začetni zaslon:</b>
          <ol>
            <li>V Safariju pritisni gumb Deli (kvadrat s puščico navzgor).</li>
            <li>Izberi »Dodaj na začetni zaslon« in potrdi.</li>
            <li>Odpri Urnik UC z nove ikone, pridi nazaj v Profil in pritisni Vklopi.</li>
          </ol>
        </div>
      )}
      {phase === 'unsupported' && <p className="note">Ta brskalnik potisnih obvestil ne podpira. Obvestila ostanejo v aplikaciji pod zvončkom.</p>}
      {phase === 'blocked' && <p className="note">Obvestila za to stran so v brskalniku blokirana. Dovoli jih v nastavitvah brskalnika (ključavnica ob naslovu), nato osveži stran.</p>}
      {phase === 'off' && <button type="button" className="pri" disabled={busy} onClick={() => { void enable(); }}>Vklopi potisna obvestila</button>}
      {phase === 'on' && (
        <div className="row">
          <span className="badge green">Vklopljeno</span>
          <button type="button" disabled={busy} onClick={() => { void test(); }}>Pošlji testno obvestilo</button>
          <button type="button" disabled={busy} onClick={() => { void disable(); }}>Izklopi</button>
        </div>
      )}
      {msg && <p className={msg.ok ? 'note' : 'auth-error'} role="status">{msg.text}</p>}
    </section>
  );
}

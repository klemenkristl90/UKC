import { useState } from 'react';

/** Link to a page of this app (people open it after signing in). */
export function appLink(route: string): string {
  return `${location.origin}${location.pathname}#${route}`;
}

/**
 * Share a request with colleagues: the system share sheet where the device has one, otherwise
 * Viber, SMS or copying the text with the link. Nothing is sent by the app itself.
 */
export function ShareButton({ text, route, title = 'Urnik UC' }: { text: string; route: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = appLink(route);
  const full = `${text}\n${url}`;
  const native = typeof navigator.share === 'function';
  const copy = async () => {
    try { await navigator.clipboard.writeText(full); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = full; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  const share = async () => {
    if (!native) { setOpen((o) => !o); return; }
    try { await navigator.share({ title, text, url }); } catch { setOpen(true); /* dismissed or blocked: offer the links */ }
  };
  return (
    <span className="share">
      <button type="button" className="small" aria-expanded={open} onClick={() => { void share(); }}>↗ Deli</button>
      {native && <button type="button" className="small share-more" aria-label="Več možnosti deljenja" aria-expanded={open} onClick={() => setOpen((o) => !o)}>⋯</button>}
      {open && (
        <span className="share-menu" role="group" aria-label="Deli prošnjo">
          <a className="btn small" href={`viber://forward?text=${encodeURIComponent(full)}`}>Viber</a>
          <a className="btn small" href={`sms:?&body=${encodeURIComponent(full)}`}>Sporočilo</a>
          <a className="btn small" href={`https://wa.me/?text=${encodeURIComponent(full)}`} target="_blank" rel="noreferrer">WhatsApp</a>
          <button type="button" className="small" onClick={() => { void copy(); }}>{copied ? 'Kopirano ✓' : 'Kopiraj besedilo s povezavo'}</button>
        </span>
      )}
      <span className="sch-vh" role="status">{copied ? 'Besedilo s povezavo je kopirano.' : ''}</span>
    </span>
  );
}

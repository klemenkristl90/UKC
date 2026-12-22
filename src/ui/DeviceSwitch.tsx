import { useEffect, useRef, useState } from 'react';
import { refresh } from '@/data/remote';

type View = 'desktop' | 'mobile';
const KEY = 'uc.device';
const FRAMED = new URLSearchParams(location.search).has('frame');
/** The Desktop / Mobile preview bar is a development aid: hidden unless the address has ?preview=1 (remembered on that device). */
if (new URLSearchParams(location.search).has('preview')) localStorage.setItem('uc.preview', '1');
const PREVIEW = localStorage.getItem('uc.preview') === '1';
const MIN_WIDTH = 760;

/**
 * Quick Desktop / Mobile switch on wide screens (only with ?preview=1). "Mobile" shows the same app, same session, in a
 * 390 px frame, so both layouts can be compared without resizing the window. Hidden on phones.
 */
export function DeviceSwitch({ children }: { children: React.ReactNode }) {
  const [view, setView] = useState<View>(() => (localStorage.getItem(KEY) === 'mobile' ? 'mobile' : 'desktop'));
  const [wide, setWide] = useState(() => window.innerWidth >= MIN_WIDTH);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= MIN_WIDTH);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  if (FRAMED || !wide || !PREVIEW) return <>{children}</>;

  const pick = (next: View) => {
    if (next === view) return;
    if (next === 'desktop') {
      // Carry the page over from the preview and reload the data the preview may have changed.
      try { const h = frame.current?.contentWindow?.location.hash; if (h) location.hash = h; } catch { /* same origin, never throws */ }
      void refresh(true);
    }
    localStorage.setItem(KEY, next);
    setView(next);
  };
  const mobile = view === 'mobile';
  return (
    <>
      <div className="dev-switch" role="group" aria-label="Predogled postavitve">
        <span className="dev-switch-label">Predogled</span>
        <button type="button" aria-pressed={!mobile} className={mobile ? '' : 'on'} onClick={() => pick('desktop')}>Desktop</button>
        <button type="button" aria-pressed={mobile} className={mobile ? 'on' : ''} onClick={() => pick('mobile')}>Mobile</button>
      </div>
      {mobile ? (
        <div className="dev-stage">
          <iframe ref={frame} className="dev-phone" title="Predogled na telefonu" src={`${location.pathname}?frame=1${location.hash}`} />
        </div>
      ) : children}
    </>
  );
}

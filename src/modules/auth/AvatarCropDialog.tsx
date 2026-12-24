// Picture editor for the profile photo: drag to move, wheel / pinch / slider to zoom, rotate, live round preview.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { clampCrop, initialCrop, panBy, sourceRect, zoomAt, ZOOM_MAX, ZOOM_MIN, type CropState } from '@/domain/avatarCrop';
import { encodeAvatar, rotateCanvas } from './avatarUpload';
import { Dialog } from './ui';

const PREVIEWS = [72, 40, 24];

function paint(canvas: HTMLCanvasElement | null, src: HTMLCanvasElement, crop: CropState, px: number) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const r = sourceRect(src.width, src.height, crop);
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, px, px);
  ctx.drawImage(src, r.x, r.y, r.side, r.side, 0, 0, px, px);
}

export function AvatarCropDialog({ picture, onCancel, onSave }: { picture: HTMLCanvasElement; onCancel: () => void; onSave: (dataUrl: string) => void }) {
  const [src, setSrc] = useState(picture);
  const [crop, setCrop] = useState<CropState>(() => initialCrop(picture.width, picture.height));
  const [error, setError] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const stageCanvas = useRef<HTMLCanvasElement>(null);
  const prevRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const [stagePx, setStagePx] = useState(300);
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStagePx(Math.round(el.clientWidth) || 300);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    paint(stageCanvas.current, src, crop, Math.round(stagePx * dpr));
    PREVIEWS.forEach((px, i) => paint(prevRefs.current[i], src, crop, px * 2));
  }, [src, crop, stagePx, dpr]);

  const update = useCallback((f: (c: CropState) => CropState) => setCrop((c) => f(c)), []);
  const w = src.width, h = src.height;
  const setZoom = (z: number, fx = 0.5, fy = 0.5) => update((c) => zoomAt(w, h, c, z, fx, fy));

  const onDown = (e: RPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = 0;
  };
  const onMove = (e: RPointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length >= 2) {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinch.current) {
        const rect = e.currentTarget.getBoundingClientRect();
        const fx = ((pts[0].x + pts[1].x) / 2 - rect.left) / rect.width, fy = ((pts[0].y + pts[1].y) / 2 - rect.top) / rect.height;
        const ratio = d / pinch.current;
        update((c) => zoomAt(w, h, c, c.zoom * ratio, fx, fy));
      }
      pinch.current = d;
    } else {
      update((c) => panBy(w, h, c, e.clientX - prev.x, e.clientY - prev.y, stagePx));
    }
  };
  const onUp = (e: RPointerEvent) => { pointers.current.delete(e.pointerId); pinch.current = 0; };

  // Wheel needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / rect.width, fy = (e.clientY - rect.top) / rect.height;
      update((c) => zoomAt(w, h, c, c.zoom * Math.exp(-e.deltaY * 0.0015), fx, fy));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [w, h, update]);

  const onKey = (e: KeyboardEvent) => {
    const step = stagePx * 0.06;
    if (e.key === 'ArrowLeft') update((c) => panBy(w, h, c, step, 0, stagePx));
    else if (e.key === 'ArrowRight') update((c) => panBy(w, h, c, -step, 0, stagePx));
    else if (e.key === 'ArrowUp') update((c) => panBy(w, h, c, 0, step, stagePx));
    else if (e.key === 'ArrowDown') update((c) => panBy(w, h, c, 0, -step, stagePx));
    else if (e.key === '+' || e.key === '=') setZoom(crop.zoom * 1.15);
    else if (e.key === '-') setZoom(crop.zoom / 1.15);
    else return;
    e.preventDefault();
  };

  const rotate = () => {
    const next = rotateCanvas(src, 1);
    setSrc(next);
    setCrop(initialCrop(next.width, next.height));
  };
  const reset = () => setCrop(initialCrop(w, h));
  const save = () => {
    const res = encodeAvatar(src, sourceRect(w, h, clampCrop(w, h, crop)));
    if (!res.ok) { setError(res.message); return; }
    onSave(res.dataUrl);
  };

  return (
    <Dialog title="Uredi sliko profila" onClose={onCancel}>
      <div className="crop">
        <div className="crop-main">
          <div ref={stageRef} className="crop-stage" tabIndex={0} role="application" aria-label="Okno slike. Povleci za premik, uporabi kolesce ali ščipanje za povečavo, puščice za fin premik."
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}>
            <canvas ref={stageCanvas} width={Math.round(stagePx * dpr)} height={Math.round(stagePx * dpr)} />
            <div className="crop-mask" aria-hidden="true" />
          </div>
          <p className="note crop-hint">Povleci sliko, da jo premakneš. Povečaš s kolescem, ščipanjem ali drsnikom.</p>
          <div className="crop-zoom">
            <button type="button" className="small" onClick={() => setZoom(crop.zoom / 1.25)} aria-label="Pomanjšaj" disabled={crop.zoom <= ZOOM_MIN}>−</button>
            <input type="range" min={ZOOM_MIN} max={ZOOM_MAX} step={0.01} value={crop.zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Povečava" />
            <button type="button" className="small" onClick={() => setZoom(crop.zoom * 1.25)} aria-label="Povečaj" disabled={crop.zoom >= ZOOM_MAX}>+</button>
            <output className="note crop-pct">{Math.round(crop.zoom * 100)} %</output>
          </div>
          <div className="row">
            <button type="button" className="small" onClick={rotate}>↻ Zavrti</button>
            <button type="button" className="small" onClick={reset}>Ponastavi</button>
          </div>
        </div>
        <aside className="crop-side" aria-label="Predogled">
          <b>Tako bo videti</b>
          <div className="crop-prev">
            {PREVIEWS.map((px, i) => (
              <canvas key={px} ref={(el) => { prevRefs.current[i] = el; }} width={px * 2} height={px * 2} style={{ width: px, height: px }} role="img" aria-label={`Predogled ${px} px`} />
            ))}
          </div>
          <span className="note">Prikazano na seznamih, v urniku in na profilu.</span>
        </aside>
      </div>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <div className="row crop-actions">
        <button type="button" className="pri" onClick={save}>Shrani sliko</button>
        <button type="button" onClick={onCancel}>Prekliči</button>
      </div>
    </Dialog>
  );
}

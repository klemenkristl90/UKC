// Geometry of the avatar cropper: a square window over the picture, zoom 1 = the largest square that fits.
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 5;

export interface CropState { zoom: number; cx: number; cy: number }

export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number.isFinite(z) ? z : ZOOM_MIN));

/** Side of the square window in source pixels. */
export const cropSide = (w: number, h: number, zoom: number) => Math.min(w, h) / clampZoom(zoom);

/** Keeps the window inside the picture; cx, cy are the window centre in source pixels. */
export function clampCrop(w: number, h: number, s: CropState): CropState {
  const zoom = clampZoom(s.zoom);
  const half = cropSide(w, h, zoom) / 2;
  const clamp = (v: number, size: number) => Math.min(size - half, Math.max(half, Number.isFinite(v) ? v : size / 2));
  return { zoom, cx: clamp(s.cx, w), cy: clamp(s.cy, h) };
}

export const initialCrop = (w: number, h: number): CropState => ({ zoom: 1, cx: w / 2, cy: h / 2 });

/** Source rectangle (x, y, side) to draw into the output square. */
export function sourceRect(w: number, h: number, s: CropState) {
  const c = clampCrop(w, h, s);
  const side = cropSide(w, h, c.zoom);
  return { x: c.cx - side / 2, y: c.cy - side / 2, side };
}

/** Zoom while keeping the picture point under (fx, fy) (0..1 inside the window) fixed. */
export function zoomAt(w: number, h: number, s: CropState, zoom: number, fx = 0.5, fy = 0.5): CropState {
  const before = sourceRect(w, h, s);
  const z = clampZoom(zoom);
  const side = cropSide(w, h, z);
  const px = before.x + fx * before.side;
  const py = before.y + fy * before.side;
  return clampCrop(w, h, { zoom: z, cx: px - fx * side + side / 2, cy: py - fy * side + side / 2 });
}

/** Drag by (dx, dy) stage pixels, where the stage is `stage` px wide. */
export function panBy(w: number, h: number, s: CropState, dx: number, dy: number, stage: number): CropState {
  const k = cropSide(w, h, s.zoom) / stage;
  return clampCrop(w, h, { ...s, cx: s.cx - dx * k, cy: s.cy - dy * k });
}

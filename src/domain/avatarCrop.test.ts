import { describe, expect, it } from 'vitest';
import { clampCrop, initialCrop, panBy, sourceRect, zoomAt, ZOOM_MAX } from './avatarCrop';

describe('avatar crop geometry', () => {
  it('starts with the largest centred square', () => {
    expect(sourceRect(400, 200, initialCrop(400, 200))).toEqual({ x: 100, y: 0, side: 200 });
  });
  it('keeps the window inside the picture', () => {
    const r = sourceRect(400, 200, { zoom: 2, cx: -50, cy: 999 });
    expect(r.x).toBe(0);
    expect(r.y + r.side).toBe(200);
    expect(clampCrop(100, 100, { zoom: 99, cx: 50, cy: 50 }).zoom).toBe(ZOOM_MAX);
  });
  it('panning moves the picture with the finger', () => {
    const s = panBy(400, 400, { zoom: 2, cx: 200, cy: 200 }, 50, 0, 200); // stage 200 px, window 200 source px
    expect(s.cx).toBe(150);
  });
  it('zoom keeps the point under the cursor', () => {
    const s0 = { zoom: 1, cx: 200, cy: 200 };
    const z = zoomAt(400, 400, s0, 2, 0.25, 0.25);
    const r0 = sourceRect(400, 400, s0), r1 = sourceRect(400, 400, z);
    expect(r1.x + 0.25 * r1.side).toBeCloseTo(r0.x + 0.25 * r0.side);
  });
});

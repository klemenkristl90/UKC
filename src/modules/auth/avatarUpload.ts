// Turns a picture chosen by the user into a small square data URL, entirely in the browser (no requests).
import { AVATAR_MAX_DATA_URL } from '@/domain/accounts';

export const AVATAR_SIZE = 256;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export type AvatarResult = { ok: true; dataUrl: string } | { ok: false; message: string };

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

export const ACCEPTED_IMAGES = ACCEPTED;

/** Decodes a chosen file into a canvas (so the cropper can rotate it). Errors come back as a Slovenian message. */
export async function readPicture(file: File, quarterTurns = 0): Promise<{ ok: true; canvas: HTMLCanvasElement } | { ok: false; message: string }> {
  if (!ACCEPTED.includes(file.type)) return { ok: false, message: 'Izberi sliko JPEG, PNG, WebP ali GIF.' };
  if (file.size > MAX_INPUT_BYTES) return { ok: false, message: 'Slika je prevelika (največ 8 MB). Izberi manjšo.' };
  let img: HTMLImageElement;
  try { img = await loadImage(file); } catch { return { ok: false, message: 'Slike ni bilo mogoče prebrati. Poskusi drugo datoteko.' }; }
  // Very large photos are scaled down once so panning and zooming stay smooth on phones.
  const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
  if (!w || !h) return { ok: false, message: 'Slika je prazna.' };
  return { ok: true, canvas: rotateCanvas(drawToCanvas(img, w, h), quarterTurns) };
}

function drawToCanvas(img: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')?.drawImage(img, 0, 0, w, h);
  return c;
}

/** Rotates by a number of quarter turns clockwise. */
export function rotateCanvas(src: HTMLCanvasElement, quarterTurns: number): HTMLCanvasElement {
  const t = ((quarterTurns % 4) + 4) % 4;
  if (!t) return src;
  const c = document.createElement('canvas');
  c.width = t % 2 ? src.height : src.width;
  c.height = t % 2 ? src.width : src.height;
  const ctx = c.getContext('2d');
  if (!ctx) return src;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((t * Math.PI) / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** Cuts the square (x, y, side) out of the picture, scales it to 256 px and compresses (WebP, else JPEG) until it fits. */
export function encodeAvatar(src: HTMLCanvasElement, rect: { x: number; y: number; side: number }): AvatarResult {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: false, message: 'Brskalnik ne omogoča obdelave slik.' };
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.drawImage(src, rect.x, rect.y, rect.side, rect.side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [0.85, 0.7, 0.55, 0.4]) {
      const url = canvas.toDataURL(type, q);
      if (!url.startsWith(`data:${type}`)) break; // type not supported by this browser
      if (url.length <= AVATAR_MAX_DATA_URL) return { ok: true, dataUrl: url };
    }
  }
  return { ok: false, message: 'Slike ni mogoče dovolj zmanjšati (omejitev 150 kB). Izberi enostavnejšo sliko.' };
}

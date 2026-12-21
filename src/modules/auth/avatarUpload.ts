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

/** Centre-crops to a square, scales to 256 px and compresses (WebP, else JPEG) until it fits the size limit. */
export async function prepareAvatar(file: File): Promise<AvatarResult> {
  if (!ACCEPTED.includes(file.type)) return { ok: false, message: 'Izberi sliko JPEG, PNG, WebP ali GIF.' };
  if (file.size > MAX_INPUT_BYTES) return { ok: false, message: 'Slika je prevelika (največ 8 MB). Izberi manjšo.' };
  let img: HTMLImageElement;
  try { img = await loadImage(file); } catch { return { ok: false, message: 'Slike ni bilo mogoče prebrati. Poskusi drugo datoteko.' }; }
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  if (!side) return { ok: false, message: 'Slika je prazna.' };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: false, message: 'Brskalnik ne omogoča obdelave slik.' };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [0.85, 0.7, 0.55, 0.4]) {
      const url = canvas.toDataURL(type, q);
      if (!url.startsWith(`data:${type}`)) break; // type not supported by this browser
      if (url.length <= AVATAR_MAX_DATA_URL) return { ok: true, dataUrl: url };
    }
  }
  return { ok: false, message: 'Slike ni mogoče dovolj zmanjšati (omejitev 150 kB). Izberi enostavnejšo sliko.' };
}

// The two font subsets, inlined as base64 so they also work in the single-file build.
// Import this module dynamically: it is only needed when somebody opens a PDF export.
// DejaVu Sans (see LICENSE-DejaVu.txt), subset to Basic Latin, Latin-1 and Latin Extended-A.
import regularUrl from './DejaVuSans-subset.ttf?inline';
import boldUrl from './DejaVuSans-Bold-subset.ttf?inline';
import { parseTtf } from '../lib/ttf';
import type { PdfFonts } from '../lib/pdfWriter';

function decode(dataUrl: string): Uint8Array {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cache: PdfFonts | null = null;
export function loadFonts(): PdfFonts {
  cache ??= { regular: parseTtf(decode(regularUrl), 'DejaVuSans'), bold: parseTtf(decode(boldUrl), 'DejaVuSans-Bold') };
  return cache;
}

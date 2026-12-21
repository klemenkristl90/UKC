// Minimal TrueType reader: just what is needed to embed a font in a PDF and to measure text.
export interface ParsedFont {
  bytes: Uint8Array;
  unitsPerEm: number;
  bbox: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
  numGlyphs: number;
  /** Advance width per glyph id, in font units. */
  advances: Uint16Array;
  /** Unicode code point -> glyph id. */
  cmap: Map<number, number>;
  postScriptName: string;
}

export function parseTtf(bytes: Uint8Array, postScriptName: string): ParsedFont {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  const n = dv.getUint16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    tables.set(String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]), dv.getUint32(o + 8));
  }
  const need = (tag: string) => {
    const o = tables.get(tag);
    if (o === undefined) throw new Error(`Font table ${tag} is missing`);
    return o;
  };
  const head = need('head'), hhea = need('hhea'), maxp = need('maxp'), hmtx = need('hmtx'), cmapT = need('cmap');
  const unitsPerEm = dv.getUint16(head + 18);
  const bbox: [number, number, number, number] = [dv.getInt16(head + 36), dv.getInt16(head + 38), dv.getInt16(head + 40), dv.getInt16(head + 42)];
  const ascent = dv.getInt16(hhea + 4), descent = dv.getInt16(hhea + 6);
  const numHMetrics = dv.getUint16(hhea + 34);
  const numGlyphs = dv.getUint16(maxp + 4);
  const advances = new Uint16Array(numGlyphs);
  for (let g = 0; g < numGlyphs; g++) advances[g] = dv.getUint16(hmtx + Math.min(g, numHMetrics - 1) * 4);
  const os2 = tables.get('OS/2');
  const capHeight = os2 !== undefined && dv.getUint16(os2) >= 2 ? dv.getInt16(os2 + 88) : ascent;
  const post = tables.get('post');
  const italicAngle = post !== undefined ? dv.getInt32(post + 4) / 65536 : 0;

  // cmap: Unicode BMP subtable, format 4.
  const cmap = new Map<number, number>();
  const nSub = dv.getUint16(cmapT + 2);
  let sub = -1;
  for (let i = 0; i < nSub; i++) {
    const pid = dv.getUint16(cmapT + 4 + i * 8), eid = dv.getUint16(cmapT + 6 + i * 8);
    const off = cmapT + dv.getUint32(cmapT + 8 + i * 8);
    if (dv.getUint16(off) === 4 && ((pid === 3 && eid === 1) || pid === 0)) { sub = off; if (pid === 3) break; }
  }
  if (sub < 0) throw new Error('Font has no format 4 Unicode cmap');
  const segCount = dv.getUint16(sub + 6) / 2;
  const endO = sub + 14, startO = endO + segCount * 2 + 2, deltaO = startO + segCount * 2, rangeO = deltaO + segCount * 2;
  for (let s = 0; s < segCount; s++) {
    const end = dv.getUint16(endO + s * 2), start = dv.getUint16(startO + s * 2);
    const delta = dv.getInt16(deltaO + s * 2), range = dv.getUint16(rangeO + s * 2);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let g: number;
      if (range === 0) g = (c + delta) & 0xffff;
      else {
        g = dv.getUint16(rangeO + s * 2 + range + (c - start) * 2);
        if (g !== 0) g = (g + delta) & 0xffff;
      }
      if (g !== 0) cmap.set(c, g);
    }
  }
  return { bytes, unitsPerEm, bbox, ascent, descent, capHeight, italicAngle, numGlyphs, advances, cmap, postScriptName };
}

/** Glyph ids for a string. Characters missing in the font fall back to their base letter, then to '?'. */
export function glyphsFor(font: ParsedFont, text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    let g = font.cmap.get(ch.codePointAt(0)!);
    if (g === undefined) g = font.cmap.get(ch.normalize('NFD').codePointAt(0)!);
    out.push(g ?? font.cmap.get(63) ?? 0);
  }
  return out;
}

export function textWidth(font: ParsedFont, text: string, size: number): number {
  let w = 0;
  for (const g of glyphsFor(font, text)) w += font.advances[g];
  return (w * size) / font.unitsPerEm;
}

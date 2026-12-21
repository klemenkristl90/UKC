// Small PDF 1.4 writer for DrawDoc pages: rectangles, lines and text in two embedded TrueType fonts
// (Identity-H, so č, š, ž and the rest of Latin Extended-A come out right and stay searchable).
// Pure: fonts and creation date are passed in; the result is the file's bytes.
import { zlibSync } from 'fflate';
import type { DrawDoc, DrawPage, Measure } from './draw';
import { glyphsFor, textWidth, type ParsedFont } from './ttf';

export interface PdfFonts { regular: ParsedFont; bold: ParsedFont }

export function measureWith(fonts: PdfFonts): Measure {
  return (text, size, bold) => textWidth(bold ? fonts.bold : fonts.regular, text, size);
}

const enc = new TextEncoder();
const num = (n: number) => (Math.round(n * 100) / 100).toString();

function rgb(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => num(c / 255)).join(' ');
}
function utf16Hex(s: string): string {
  let out = 'FEFF';
  for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${out}>`;
}
const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();

function pageContent(page: DrawPage, fonts: PdfFonts, opacities: Map<number, string>): string {
  const H = page.h;
  const out: string[] = [];
  for (const op of page.ops) {
    if (op.t === 'rect') {
      const lw = op.lw ?? 0.5;
      if (op.fill) out.push(`${rgb(op.fill)} rg`);
      if (op.stroke) out.push(`${rgb(op.stroke)} RG ${num(lw)} w`);
      out.push(`${num(op.x)} ${num(H - op.y - op.h)} ${num(op.w)} ${num(op.h)} re ${op.fill && op.stroke ? 'B' : op.fill ? 'f' : 'S'}`);
    } else if (op.t === 'line') {
      out.push(`${rgb(op.stroke)} RG ${num(op.lw)} w ${num(op.x1)} ${num(H - op.y1)} m ${num(op.x2)} ${num(H - op.y2)} l S`);
    } else {
      const font = op.bold ? fonts.bold : fonts.regular;
      const a = ((op.rotate ?? 0) * Math.PI) / 180;
      const cos = Math.cos(a), sin = Math.sin(a);
      const shift = op.align === 'c' ? -op.width / 2 : op.align === 'r' ? -op.width : 0;
      const x = op.x + shift * cos, y = H - op.y + shift * sin;
      const glyphs = glyphsFor(font, op.text).map(hex4).join('');
      const gs = op.opacity !== undefined && op.opacity < 1 ? opacities.get(op.opacity) : undefined;
      out.push(
        `${gs ? `q /${gs} gs ` : ''}BT /${op.bold ? 'F2' : 'F1'} ${num(op.size)} Tf ${rgb(op.color ?? '#111111')} rg ` +
        `${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(x)} ${num(y)} Tm <${glyphs}> Tj ET${gs ? ' Q' : ''}`,
      );
    }
  }
  return out.join('\n');
}

function toUnicodeCMap(font: ParsedFont): string {
  const byGlyph = new Map<number, number>();
  for (const [cp, g] of font.cmap) if (!byGlyph.has(g) && cp <= 0xffff) byGlyph.set(g, cp);
  const entries = [...byGlyph.entries()].sort((a, b) => a[0] - b[0]);
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const part = entries.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.map(([g, cp]) => `<${hex4(g)}> <${hex4(cp)}>`).join('\n')}\nendbfchar`);
  }
  return [
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
    '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
    ...blocks, 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
  ].join('\n');
}

/** Serialise the document. `created` goes into the metadata (pass a fixed date for reproducible output). */
export function writePdf(doc: DrawDoc, fonts: PdfFonts, created: Date): Uint8Array {
  const objects: (Uint8Array | string)[][] = []; // 1-based ids, each object = list of chunks
  const add = (...chunks: (Uint8Array | string)[]) => { objects.push(chunks); return objects.length; };
  const reserve = () => { objects.push([]); return objects.length; };
  const stream = (dict: string, data: Uint8Array) => {
    const z = zlibSync(data, { level: 9 });
    return add(`<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, z, '\nendstream');
  };

  const catalog = reserve(), pagesId = reserve();

  const fontIds = ([['F1', fonts.regular], ['F2', fonts.bold]] as const).map(([, f], i) => {
    const k = 1000 / f.unitsPerEm;
    const name = `${i === 0 ? 'UCREGA' : 'UCBOLD'}+${f.postScriptName}`;
    const file = stream(`/Length1 ${f.bytes.length}`, f.bytes);
    const descriptor = add(
      `<< /Type /FontDescriptor /FontName /${name} /Flags 32 ` +
      `/FontBBox [${f.bbox.map((v) => Math.round(v * k)).join(' ')}] /ItalicAngle ${num(f.italicAngle)} ` +
      `/Ascent ${Math.round(f.ascent * k)} /Descent ${Math.round(f.descent * k)} /CapHeight ${Math.round(f.capHeight * k)} ` +
      `/StemV ${i === 0 ? 80 : 140} /FontFile2 ${file} 0 R >>`,
    );
    const widths = Array.from(f.advances, (w) => Math.round(w * k)).join(' ');
    const cid = add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
      `/FontDescriptor ${descriptor} 0 R /DW 600 /W [0 [${widths}]] /CIDToGIDMap /Identity >>`,
    );
    const toUnicode = stream('', enc.encode(toUnicodeCMap(f)));
    return add(
      `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H ` +
      `/DescendantFonts [${cid} 0 R] /ToUnicode ${toUnicode} 0 R >>`,
    );
  });

  const opacities = new Map<number, string>();
  for (const p of doc.pages) for (const op of p.ops) {
    if (op.t === 'text' && op.opacity !== undefined && op.opacity < 1 && !opacities.has(op.opacity)) {
      opacities.set(op.opacity, `GS${opacities.size + 1}`);
    }
  }
  const gsDict = [...opacities.entries()].map(([o, n]) => `/${n} << /Type /ExtGState /ca ${num(o)} /CA ${num(o)} >>`).join(' ');
  const resources = `<< /Font << /F1 ${fontIds[0]} 0 R /F2 ${fontIds[1]} 0 R >>${gsDict ? ` /ExtGState << ${gsDict} >>` : ''} >>`;

  const pageIds = doc.pages.map((p) => {
    const content = stream('', enc.encode(pageContent(p, fonts, opacities)));
    return add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] ` +
      `/Resources ${resources} /Contents ${content} 0 R >>`,
    );
  });
  objects[pagesId - 1] = [`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`];
  objects[catalog - 1] = [`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (sl-SI) >>`];
  const stamp = created.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const info = add(
    `<< /Title ${utf16Hex(doc.title)}${doc.subject ? ` /Subject ${utf16Hex(doc.subject)}` : ''} ` +
    `/Creator ${utf16Hex('Urnik UC')} /Producer ${utf16Hex('Urnik UC')} /CreationDate (D:${stamp}Z) >>`,
  );

  // Assemble with a classic cross-reference table.
  const parts: Uint8Array[] = [];
  let length = 0;
  const push = (c: Uint8Array | string) => {
    const b = typeof c === 'string' ? enc.encode(c) : c;
    parts.push(b); length += b.length;
  };
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker comment
  const offsets: number[] = [];
  objects.forEach((chunks, i) => {
    offsets.push(length);
    push(`${i + 1} 0 obj\n`);
    chunks.forEach(push);
    push('\nendobj\n');
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const o of offsets) push(`${String(o).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// A tiny page description shared by the PDF writer and the on-page SVG preview,
// so the preview shows exactly the layout that ends up in the file.
// Units are PDF points (1/72 inch), origin top-left, y grows downwards.

export interface RectOp { t: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; lw?: number }
export interface LineOp { t: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; lw: number }
export interface TextOp {
  t: 'text';
  /** Anchor point: x by `align`, y = baseline. */
  x: number; y: number;
  text: string;
  size: number;
  bold?: boolean;
  color?: string;
  align?: 'l' | 'c' | 'r';
  /** Degrees, counter-clockwise, around the anchor. */
  rotate?: number;
  opacity?: number;
  /** Measured width in points (filled in by the layout; the preview uses it to match the PDF). */
  width: number;
}
export type DrawOp = RectOp | LineOp | TextOp;
export interface DrawPage { w: number; h: number; ops: DrawOp[] }
export interface DrawDoc { title: string; subject?: string; pages: DrawPage[] }

/** Text measuring, provided by the embedded fonts. */
export interface Measure {
  (text: string, size: number, bold?: boolean): number;
}

export const PAGE_SIZES = {
  A4: { w: 841.89, h: 595.28 },
  A3: { w: 1190.55, h: 841.89 },
} as const;
export type PageSize = keyof typeof PAGE_SIZES;

/** Helper used by the layouts: collects ops and measures text. */
export class Canvas {
  ops: DrawOp[] = [];
  constructor(public w: number, public h: number, private measure: Measure) {}
  rect(x: number, y: number, w: number, h: number, fill?: string, stroke?: string, lw = 0.5) {
    this.ops.push({ t: 'rect', x, y, w, h, fill, stroke, lw });
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke = '#111111', lw = 0.5) {
    this.ops.push({ t: 'line', x1, y1, x2, y2, stroke, lw });
  }
  width(text: string, size: number, bold?: boolean) {
    return this.measure(text, size, bold);
  }
  text(x: number, y: number, text: string, size: number, o: Partial<Omit<TextOp, 't' | 'x' | 'y' | 'text' | 'size' | 'width'>> = {}) {
    if (!text) return;
    this.ops.push({ t: 'text', x, y, text, size, ...o, width: this.measure(text, size, o.bold) });
  }
  /** Largest size <= `size` at which the text fits `maxWidth` (never below `min`). */
  fit(text: string, size: number, maxWidth: number, bold?: boolean, min = 4): number {
    const w = this.measure(text, size, bold);
    return w <= maxWidth ? size : Math.max(min, (size * maxWidth) / w);
  }
  /** Cut the text with an ellipsis when it does not fit even at the given size. */
  clip(text: string, size: number, maxWidth: number, bold?: boolean): string {
    if (this.measure(text, size, bold) <= maxWidth) return text;
    let s = text;
    while (s.length > 1 && this.measure(`${s}…`, size, bold) > maxWidth) s = s.slice(0, -1);
    return `${s}…`;
  }
  /** Greedy word wrap. */
  wrap(text: string, size: number, maxWidth: number, bold?: boolean): string[] {
    const lines: string[] = [];
    let cur = '';
    for (const word of text.split(/\s+/)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && this.measure(next, size, bold) > maxWidth) { lines.push(cur); cur = word; } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  page(): DrawPage {
    return { w: this.w, h: this.h, ops: this.ops };
  }
}

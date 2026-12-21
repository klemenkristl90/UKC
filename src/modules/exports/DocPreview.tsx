// On-page preview of a DrawDoc: the same drawing operations the PDF writer uses, as SVG.
import type { DrawDoc, DrawPage } from './lib/draw';

function PageSvg({ page, label }: { page: DrawPage; label: string }) {
  return (
    <svg className="exports-page" viewBox={`0 0 ${page.w} ${page.h}`} role="img" aria-label={label} style={{ aspectRatio: `${page.w} / ${page.h}` }}>
      <rect x={0} y={0} width={page.w} height={page.h} fill="#ffffff" />
      {page.ops.map((op, i) => {
        if (op.t === 'rect') {
          return <rect key={i} x={op.x} y={op.y} width={op.w} height={op.h} fill={op.fill ?? 'none'} stroke={op.stroke} strokeWidth={op.stroke ? op.lw ?? 0.5 : undefined} />;
        }
        if (op.t === 'line') return <line key={i} x1={op.x1} y1={op.y1} x2={op.x2} y2={op.y2} stroke={op.stroke} strokeWidth={op.lw} />;
        return (
          <text
            key={i} x={op.x} y={op.y} fontSize={op.size} fontWeight={op.bold ? 700 : 400} fill={op.color ?? '#111111'}
            textAnchor={op.align === 'c' ? 'middle' : op.align === 'r' ? 'end' : 'start'}
            // Same width as in the PDF even when the browser falls back to another font.
            textLength={op.width > 0.5 ? op.width : undefined} lengthAdjust="spacingAndGlyphs"
            opacity={op.opacity} transform={op.rotate ? `rotate(${-op.rotate} ${op.x} ${op.y})` : undefined}
          >
            {op.text}
          </text>
        );
      })}
    </svg>
  );
}

export function DocPreview({ doc, wide }: { doc: DrawDoc; wide?: boolean }) {
  return (
    <div className="exports-preview" tabIndex={0} role="group" aria-label={`Predogled: ${doc.title}`}>
      {doc.pages.map((p, i) => (
        <div key={i} className={`exports-sheet ${wide ? 'wide' : ''}`}>
          <PageSvg page={p} label={`${doc.title}, stran ${i + 1} od ${doc.pages.length}`} />
          <div className="note">Stran {i + 1}/{doc.pages.length}</div>
        </div>
      ))}
    </div>
  );
}

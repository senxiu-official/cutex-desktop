// Collection icons derived from the single-item icon (owner 2026-12-03: 成果库 must look like 成果, 所有服务 like 服务):
// where lucide has no plural of a glyph, the collection is the same glyph stacked (a second copy peeking out behind,
// like lucide's Files / Copy) or framed (the glyph in a rounded square, like lucide's Square* family). Both keep the
// shared stroke weight: the inner glyph is drawn smaller, so its stroke is scaled back up.
import { forwardRef, useId } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

const INNER_STACK = 17;
const INNER_FRAME = 13;

type Props = Omit<LucideProps, "ref">;

function outer({ size = 24, color = "currentColor", className, ...rest }: Props) {
  const { strokeWidth: _s, absoluteStrokeWidth: _a, ...svg } = rest;
  return { width: size, height: size, viewBox: "0 0 24 24", fill: "none", color, className: ["lucide", className].filter(Boolean).join(" "), ...svg };
}

const innerStroke = (p: Props, inner: number) => Number(p.strokeWidth ?? 2) * (24 / inner);

/** The glyph twice: a copy behind (top-left), cut away around the front one (bottom-right). */
export function stackOf(Glyph: LucideIcon, name: string): LucideIcon {
  const Stacked = forwardRef<SVGSVGElement, Props>(function Stacked(p, ref) {
    const mask = `stack-${useId().replace(/:/g, "")}`;
    const stroke = innerStroke(p, INNER_STACK);
    const off = 24 - INNER_STACK;
    return (
      <svg ref={ref} {...outer(p)} data-derived="stack">
        <mask id={mask}>
          <rect width="24" height="24" fill="white" />
          <rect x={off - 2} y={off - 2} width={INNER_STACK + 2} height={INNER_STACK + 2} rx="3" fill="black" />
        </mask>
        <g mask={`url(#${mask})`}><Glyph x={0} y={0} width={INNER_STACK} height={INNER_STACK} strokeWidth={stroke} /></g>
        <Glyph x={off} y={off} width={INNER_STACK} height={INNER_STACK} strokeWidth={stroke} />
      </svg>
    );
  });
  Stacked.displayName = `${name}Stack`;
  return Stacked as unknown as LucideIcon;
}

/** The glyph inside a rounded square. */
export function frameOf(Glyph: LucideIcon, name: string): LucideIcon {
  const Framed = forwardRef<SVGSVGElement, Props>(function Framed(p, ref) {
    const pos = (24 - INNER_FRAME) / 2;
    return (
      <svg ref={ref} {...outer(p)} data-derived="frame">
        <rect x="3" y="3" width="18" height="18" rx="3" stroke="currentColor" strokeWidth={p.strokeWidth ?? 2} strokeLinecap="round" strokeLinejoin="round" />
        <Glyph x={pos} y={pos} width={INNER_FRAME} height={INNER_FRAME} strokeWidth={innerStroke(p, INNER_FRAME)} />
      </svg>
    );
  });
  Framed.displayName = `${name}Frame`;
  return Framed as unknown as LucideIcon;
}

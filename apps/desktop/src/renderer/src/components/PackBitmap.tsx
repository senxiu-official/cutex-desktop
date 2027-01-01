import { type CSSProperties, type ReactNode } from "react";
import { useIconBindings, usePackBitmap, type PictureRef } from "../lib/iconPacks";

export function PackBitmap({ picture, size, children, className, style, preview }: {
  picture: PictureRef; size: number; children?: ReactNode; className?: string; style?: CSSProperties; preview?: "light" | "dark";
}) {
  const { src, mask } = usePackBitmap(picture, size, preview);
  if (!src) return <>{children}</>;
  const shape = `url("${src}") center / contain no-repeat`;
  return mask ? <span aria-hidden data-pack-glyph="mask" className={className}
    style={{ ...style, display: "inline-block", flexShrink: 0, width: size, height: size, backgroundColor: "currentColor", mask: shape, WebkitMask: shape }} />
    : <img alt="" data-pack-glyph="original" className={className} style={{ ...style, flexShrink: 0 }} width={size} height={size} src={src} />;
}

export function BoundIcon({ target, size, children, className, style }: {
  target: string; size: number; children: ReactNode; className?: string; style?: CSSProperties;
}) {
  const key = useIconBindings()[target];
  return key ? <PackBitmap picture={{ key }} size={size} className={className} style={style}>{children}</PackBitmap> : <>{children}</>;
}

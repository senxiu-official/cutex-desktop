import type { CSSProperties } from "react";

export function OverlayKey({ value, style }: { value: string; style?: CSSProperties }) {
  const tone = /^\d$/.test(value) ? "bg-accent text-on-accent" : "bg-foreground text-background";
  return (
    <kbd data-overlay-key={value} style={style}
      className={`${tone} inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-chip px-1 font-sans text-caption font-bold shadow-e1 ring-1 ring-background/80`}>
      {value}
    </kbd>
  );
}

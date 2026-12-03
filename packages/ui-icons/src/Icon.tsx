import type { CSSProperties } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { ICON_SIZE, ICON_STROKE, type IconSize } from "./sizes";
import { ICONS, type IconName } from "./table";

type Base = Omit<LucideProps, "size" | "strokeWidth" | "absoluteStrokeWidth" | "ref"> & {
  /** A tier (sizes.ts); default `sm` (14 px). */
  size?: IconSize;
  /** Read out by screen readers; without it the icon is decorative (aria-hidden). */
  label?: string;
  /** Inside running text: sits on the text baseline instead of the box centre. */
  inline?: boolean;
};

/** `name`: a meaning from the table. `icon`: a lucide icon the table does not have yet (prefer adding it). */
export type IconProps = Base & ({ name: IconName; icon?: never } | { icon: LucideIcon; name?: never });

const INLINE: CSSProperties = { display: "inline-block", verticalAlign: "-0.125em" };

/** One UI icon: a tier size, the shared stroke, never shrunk by a flex row. */
export function Icon({ name, icon, size = "sm", label, inline = false, style, ...rest }: IconProps) {
  const Glyph = name ? ICONS[name] : icon!;
  return (
    <Glyph
      {...rest}
      size={ICON_SIZE[size]}
      strokeWidth={ICON_STROKE}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      data-icon={name ?? ""}
      style={{ flexShrink: 0, ...(inline ? INLINE : null), ...style }}
    />
  );
}

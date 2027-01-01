// The three buttons of the visual language (docs/design/040 §2): primary (solid accent), secondary (`--surface-2` face)
// and ghost (a hover face only); 28 px high (`sm` 24), `rounded-ctl`; an icon button is the same height as a square.
// A destructive action is a secondary button with red text. `btn()` gives the class string for the places that need a
// plain <button> (menus, rows); `Button` / `IconButton` wrap it. The composer's send / stop pair keeps its own shape.
// Each face gives exactly one text colour per state (rest, hover, keyboard focus): two same-specificity colour classes
// on one element resolve by their order in the compiled CSS, not by the class string, and `text-danger` sorts before
// `text-foreground` / `text-muted` / `text-on-accent`, so an appended red never showed (test/buttonFace.test.ts).
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ICON_SIZE } from "@cutex-desktop/ui-icons/sizes";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "md" | "sm";
/** true = a destructive action (red); "hover" = the normal face, red only on hover and keyboard focus. */
export type ButtonDanger = boolean | "hover";

const BASE = "inline-flex shrink-0 items-center justify-center gap-1 rounded-ctl font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-default disabled:opacity-40 aria-disabled:opacity-40";
/** `wrap`: a label that can be long (a translation naming an account) wraps inside its row instead of leaving it
 *  (review adabe3fc2 P3: the English 「删除账号并保留已归档成员」 ran past the card's left edge). */
const WRAPPING = `${BASE.replace(" shrink-0", "").replace(" whitespace-nowrap", "")} min-w-0 max-w-full text-left`;
/** A face: the fill (background / brightness per state), the text colour at rest and on hover + keyboard focus. */
interface Face { fill: string; text: string; lit?: string }
const VARIANT: Record<ButtonVariant, Face> = {
  primary: { fill: "bg-accent hover:brightness-110 active:brightness-90", text: "text-on-accent" },
  secondary: { fill: "bg-surface-2 hover:bg-hover active:bg-pressed", text: "text-foreground" },
  ghost: { fill: "hover:bg-hover active:bg-pressed", text: "text-muted", lit: "text-foreground" },
};
/** Red text: --danger-text (light #b91c1c ≈ 5.5:1 on --surface-2, where --danger #dc2626 is ≈ 4.1:1). */
const DANGER_TEXT = "text-danger-text";
/** A destructive primary (the confirming step): solid red under white text (≥ 4.5:1 in both themes, dangerSolid.test). */
const DANGER_PRIMARY: Face = { fill: "bg-danger-solid hover:brightness-110 active:brightness-90", text: "text-white" };
const SIZE: Record<ButtonSize, { text: string; icon: string }> = {
  md: { text: "h-7 px-3 text-ui", icon: "size-7" },
  sm: { text: "h-6 px-2 text-meta", icon: "size-6" },
};
const WRAP_SIZE: Record<ButtonSize, string> = { md: "min-h-7 px-3 py-1 text-ui", sm: "min-h-6 px-2 py-0.5 text-meta" };

/**
 * Press feedback for a control that is not a Button (owner 2026-11-18; styles.css `@utility press*`): append to its
 * own classes — size, colours and selected / armed states stay. PRESS_ROW: rows, menu items, tabs, chips, links;
 * PRESS_ICON: icon buttons (pressed fill, press-in, accent focus ring, no hover face while disabled); PRESS_SOLID:
 * filled buttons and colour swatches; PRESS_AVATAR: avatars / tiles (press-in, focus ring); REVEAL_ON_FOCUS: an action
 * hidden until its row is hovered shows on keyboard focus too.
 */
export const PRESS_ROW = "press";
export const PRESS_ICON = "press-icon";
export const PRESS_SOLID = "press-solid";
export const PRESS_AVATAR = "press-avatar";
export const REVEAL_ON_FOCUS = "reveal-focus";

/**
 * Icon buttons come in two sizes (owner 2026-12-03: the window bar's groups and the pane headers each read as one row):
 * a bar's (window bar groups — the Shelf group and the window buttons alike —, Rails) is 28 px with a 16 px icon; a
 * pane header's (conversation header, Shelf card head) 24 px with a 14 px icon. Both are tiers of the shared icon sizes. Neighbours sit 2 px apart (`gap-0.5`).
 */
export const BAR_ICON = ICON_SIZE.md;
export const PANE_ICON = ICON_SIZE.sm;
/** A bar's ghost icon button (window bar, Rails): the shared shape (28 px square) with PRESS_ICON. */
export const ICON_GHOST = `${btnShape({ icon: true })} text-muted hover:bg-hover hover:text-foreground ${PRESS_ICON}`;
/** A pane header's ghost icon button: 24 px square, same face. */
export const PANE_ICON_GHOST = `${btnShape({ size: "sm", icon: true })} text-muted hover:bg-hover hover:text-foreground ${PRESS_ICON}`;
/** The composer's send row (发送区 A, owner 2026-12-24): 语音 / 停止 / 发送 are one shape — 28 px circles, 4 px apart in
 *  the input box's bottom row. Each adds its own face (ghost, solid foreground, accent). */
export const SEND_ROW_BUTTON = `${PRESS_SOLID} flex size-7 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`;
/** A tag-shaped button in a header (the conversation header's 花费 and 服务): 18 px, caption text on the tag face. */
export const TAG_BUTTON = "flex h-[18px] shrink-0 items-center gap-1 rounded-chip px-1.5 text-caption leading-none font-medium whitespace-nowrap hover:bg-hover hover:text-foreground";

export function btn({ variant = "secondary", size = "md", icon = false, danger = false, wrap = false }: { variant?: ButtonVariant; size?: ButtonSize; icon?: boolean; danger?: ButtonDanger; wrap?: boolean } = {}): string {
  return `${btnShape({ size, icon, wrap })} ${btnFace({ variant, danger })}`;
}

/** The size / shape half of `btn()` (a click-twice ArmedButton keeps it and swaps only the face). */
export function btnShape({ size = "md", icon = false, wrap = false }: { size?: ButtonSize; icon?: boolean; wrap?: boolean } = {}): string {
  if (wrap && !icon) return `${WRAPPING} ${WRAP_SIZE[size]}`;
  return `${BASE} ${icon ? SIZE[size].icon : SIZE[size].text}`;
}

/**
 * The colour half of `btn()`. `danger`: true = red text at rest (primary: the solid red face); "hover" = the normal face
 * turning red on hover and keyboard focus (a quiet remove icon in a list row).
 */
export function btnFace({ variant = "secondary", danger = false }: { variant?: ButtonVariant; danger?: ButtonDanger } = {}): string {
  const face = faceOf(variant, danger);
  return face.lit ? `${face.fill} ${face.text} hover:${face.lit} focus-visible:${face.lit}` : `${face.fill} ${face.text}`;
}

function faceOf(variant: ButtonVariant, danger: ButtonDanger): Face {
  const face = VARIANT[variant];
  if (!danger) return face;
  if (variant === "primary") return danger === true ? DANGER_PRIMARY : face; // "hover" means nothing on a filled face
  if (danger === "hover") return { ...face, lit: DANGER_TEXT };
  return { fill: face.fill, text: DANGER_TEXT };
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; danger?: ButtonDanger; children?: ReactNode };

export function Button({ variant, size, danger, className = "", type = "button", ...rest }: Props) {
  return <button type={type} {...rest} className={`${btn({ variant, size, danger })} ${className}`} />;
}

/** Square icon button; `label` is both the tooltip and the accessible name. */
export function IconBtn({ label, variant = "ghost", size, danger, className = "", type = "button", ...rest }: Props & { label: string }) {
  return <button type={type} title={label} aria-label={label} {...rest} className={`${btn({ variant, size, icon: true, danger })} ${className}`} />;
}

// Theme slots: one named place for every replaceable visual (theme interface, DESIGN.md §2). The registry is the single
// source of truth — id, kind, size / 9-slice, what it falls back to. cutex-mobile registers the app-wide and work
// slots (coreSlots.ts); a shell or a downloadable module registers its own under its namespace (Waveline:
// `companion.*` and its screens) through the same `registerSlots`. Pure TS: no React, no DOM.

/**
 * - `paint`: a surface (page / header / tab bar / list / row / search frame / bubble background). Drawn by the theme
 *   stylesheet on the element that carries `data-slot="<id>"` (react.tsx `slot()`); the default is the built-in CSS.
 * - `icon`: a glyph that replaces an SVG component (`<SlotIcon>`); square, tinted like text unless the theme says not.
 * - `image`: a picture with no built-in counterpart (an empty-state illustration, an ornament, a typing animation);
 *   nothing when unset.
 * - `text`: words with no surface of their own (a sender name, a time): only `textColor`.
 */
export type SlotKind = "paint" | "icon" | "image" | "text";

export interface SlotDef {
  /** Stable id: `<area>.<part>[.<variant>]`, lower-case, dots and dashes (`tabbar.icon.messages.selected`). */
  id: string;
  kind: SlotKind;
  /** Who registered it (`core`, `companion`, a module id); a module's slots go away with it. */
  owner: string;
  /** Design size in CSS px a picture is drawn at (icons: the box; paint: a hint for theme authors). */
  size?: { w: number; h: number };
  /** Paint drawn from a 9-slice picture: the default insets (px of the source) a theme may override. */
  nine?: { top: number; right: number; bottom: number; left: number };
  /** For theme authors (zh-CN): where it shows. */
  note: string;
  /** Another slot this one falls back to before the built-in look (`tabbar.icon.work.selected` → `.normal`). */
  fallback?: string;
  /** Layout options a theme may set on this slot besides paint (the tab bar: `iconSize`, `labels`). */
  options?: readonly SlotOption[];
}

/** Non-paint settings a slot can take: `iconSize` (px of its icons), `labels` (false = icons only). */
export type SlotOption = "iconSize" | "labels";

const SLOT_ID = /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)*$/;
const registry = new Map<string, SlotDef>();
const listeners = new Set<() => void>();
let version = 0;

/** Register `owner`'s slots. The same id from the same owner replaces it (hot reload); another owner's id throws. */
export function registerSlots(owner: string, defs: readonly Omit<SlotDef, "owner">[]): () => void {
  for (const def of defs) {
    if (!SLOT_ID.test(def.id)) throw new Error(`invalid_slot_id:${def.id}`);
    const had = registry.get(def.id);
    if (had && had.owner !== owner) throw new Error(`slot_taken:${def.id}:${had.owner}`);
  }
  for (const def of defs) registry.set(def.id, { ...def, owner });
  version++;
  for (const l of listeners) l();
  return () => unregisterSlots(owner);
}

/** Drop every slot `owner` registered (a module unloaded). A theme's values for them stay in the pack, unused. */
export function unregisterSlots(owner: string): void {
  let changed = false;
  for (const [id, def] of registry) if (def.owner === owner) { registry.delete(id); changed = true; }
  if (changed) { version++; for (const l of listeners) l(); }
}

export const slotDef = (id: string): SlotDef | undefined => registry.get(id);
export const listSlots = (): SlotDef[] => [...registry.values()].sort((a, b) => a.id.localeCompare(b.id));
export const slotsVersion = (): number => version;
export function subscribeSlots(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The ids to try for `id`: itself, then its declared fallbacks (no loops). */
export function slotChain(id: string): string[] {
  const chain: string[] = [];
  for (let cur: string | undefined = id; cur && !chain.includes(cur); cur = registry.get(cur)?.fallback) chain.push(cur);
  return chain;
}

/** Tests: start empty. */
export function resetSlotsForTest(): void {
  registry.clear();
  version++;
}

// One menu row (UI audit P0-3; design 040 §2.1 floats: menu / list padding 4, row corners 8; owner 2026-12-18 D6:
// menu text 13 px like the panels beside it). Context menus (components/Overlays), the ⋯ / picker menus
// (components/Menu, PickerMenu, SearchablePicker), the host menus (HostSwitcher, HostPicker) and their flyouts share
// it, so a menu row looks the same wherever it opens. The parts around rows (separator, section title, float head,
// key caps) are components/MenuParts. docs/ui/menu.md §6.

/** The row's box and text without its layout: 13 px, 8 px corners, 10 × 6 padding; a disabled row is dimmed. No focus
 *  look of its own: menuRow() adds one; components/Overlays draws its own (its armed row keeps the danger face). */
export const MENU_ROW_BOX = "w-full rounded-ctl px-2.5 py-1.5 text-left text-ui outline-none disabled:opacity-40";
/** The row: an icon slot then the label, in one line. */
export const MENU_ROW = `flex items-center gap-2.5 ${MENU_ROW_BOX}`;

/** A row with its highlight: `active` (keyboard cursor / hovered item, tracked by the menu) or, for menus that do
 *  not track the hovered row, the hover tint. `press` adds the press feedback. Keyboard focus is the row highlight
 *  (bg-surface-2, like the active row; popover style §3), so a Tab through a menu that does not track its cursor still
 *  shows which row Enter picks (review P0-3 P2). */
export function menuRow({ active = false, hover = false, press = true, block = false }: { active?: boolean; hover?: boolean; press?: boolean; /** The row lays out its own content (a block box). */ block?: boolean } = {}): string {
  return `${block ? `block ${MENU_ROW_BOX}` : MENU_ROW} ${press ? "press" : ""} focus-visible:bg-surface-2 ${active ? "bg-surface-2" : hover ? "hover:bg-surface-2 disabled:hover:bg-transparent" : ""}`.replace(/\s+/g, " ").trim();
}

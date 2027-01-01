// The settings page shell's section navigation (owner 2026-12-16: 「顶栏始终固定，顶栏下面给导航」): which declared
// section is current while the page scrolls, and where a click lands. Pure; components/settings/SettingsShell draws it.

/** How far below the scroller's top a section's top may sit and still count as reached (px). */
export const SECTION_REACHED = 12;

export interface SectionBox {
  id: string;
  /** The section's top relative to the scroller's content (scrollTop units). */
  top: number;
  height: number;
}

/**
 * The current section: the last one whose top the scroll has reached; at the very bottom, the last one (a short last
 * section may never reach the top). Sections with no height (a card that rendered nothing) never count.
 */
export function currentSection(boxes: readonly SectionBox[], scrollTop: number, atBottom: boolean): string | null {
  const shown = boxes.filter((b) => b.height > 0);
  if (!shown.length) return null;
  if (atBottom) return shown[shown.length - 1]!.id;
  let current = shown[0]!.id;
  for (const b of shown) if (b.top <= scrollTop + SECTION_REACHED) current = b.id;
  return current;
}

/** The scrollTop that puts a section's top at the scroller's top (a little room above it). */
export function scrollTopFor(box: SectionBox, room = 4): number {
  return Math.max(0, box.top - room);
}

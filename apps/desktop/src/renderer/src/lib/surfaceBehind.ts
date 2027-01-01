// The painted background behind an element (its nearest ancestor with an opaque one): for a bar that stays on screen over
// a scrolling list (ListSubPage's filter bar, ListPager), so it covers the rows in every surface and theme. Read in the
// element's own window (a desk window has its own; lib/ownerWindow).
import { useEffect, useState } from "react";
import { mutationObserverFor, ownerDocumentOf, ownerWindowOf } from "./ownerWindow";

export function surfaceBehind(el: Element | null): string {
  const win = ownerWindowOf(el);
  for (let at = el?.parentElement ?? null; at; at = at.parentElement) {
    const c = win.getComputedStyle(at).backgroundColor;
    if (c && c !== "transparent" && !/^rgba\([^)]*,\s*0\)$/.test(c)) return c;
  }
  return "var(--color-background)";
}

/** surfaceBehind, read again when the theme changes (the root's class / attributes). */
export function useSurfaceBehind(el: Element | null): string | undefined {
  const [bg, setBg] = useState<string>();
  useEffect(() => {
    if (!el) return;
    const read = () => setBg(surfaceBehind(el));
    read();
    const watch = mutationObserverFor(el, read);
    watch?.observe(ownerDocumentOf(el).documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => watch?.disconnect();
  }, [el]);
  return bg;
}

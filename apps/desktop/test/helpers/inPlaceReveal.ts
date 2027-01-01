// A list opened in place (「全部」 on a card) whose start is far above its scroller (review adabe3fc2 P2: y = −1928):
// jsdom has no layout, so the in-place list's box is stubbed above the view and scrollIntoView is recorded.
import { vi } from "vitest";

export function stubInPlaceAbove(): { reveal: ReturnType<typeof vi.fn>; restore(): void } {
  const reveal = vi.fn();
  const proto = Element.prototype as { scrollIntoView?: unknown };
  const had = proto.scrollIntoView;
  proto.scrollIntoView = function (this: Element, options?: unknown) { reveal(this, options); };
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.hasAttribute("data-in-place-list") ? -1928 : 0;
    const height = this.hasAttribute("data-in-place-list") ? 2227 : 400;
    return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  return { reveal, restore: () => { rect.mockRestore(); proto.scrollIntoView = had; } };
}

// The edit dialog's look helpers (IdentityEditDialog): the owner's own colour as typed, the look change a save sends, and
// the owner's words for main's picture refusals.
import type { MessageKey } from "../../i18n";
import type { BrowserIdentityColor, BrowserIdentityIcon, BrowserIdentityLook, BrowserIdentityLookChange } from "../../../../shared/browserIdentity";

/** A typed `#RRGGBB` (or `RRGGBB`) as main's lowercase custom colour; null while it is not one. */
export function customIdentityColor(text: string): BrowserIdentityColor | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(text.trim());
  return m ? (`#${m[1]!.toLowerCase()}` as BrowserIdentityColor) : null;
}

/** What 保存 sets as the mark: null while a picture is chosen but none is there yet, or it is the identity's own one. */
export function lookChange(mark: "initial" | "icon" | "image", icon: BrowserIdentityIcon, picture: { token?: string } | null): BrowserIdentityLookChange | null {
  if (mark === "initial") return { kind: "initial" };
  if (mark === "icon") return { kind: "icon", icon };
  return picture?.token ? { kind: "image", token: picture.token } : null;
}

/** The change leaves the identity's mark as it is (absent look = the initial). */
export function sameLook(change: BrowserIdentityLookChange, look: BrowserIdentityLook | undefined): boolean {
  const kind = look?.kind ?? "initial";
  if (change.kind !== kind) return false;
  return change.kind !== "icon" || (look?.kind === "icon" && look.icon === change.icon);
}

/** Main's picture refusal (`browser_identity_image_*`) in the owner's words. */
export function identityImageError(code: string): MessageKey {
  if (code.endsWith("too_large")) return "browser.identity.image.error.tooLarge";
  if (code.endsWith("unsupported")) return "browser.identity.image.error.unsupported";
  if (code.endsWith("expired")) return "browser.identity.image.error.expired";
  return "browser.identity.image.error.unreadable";
}

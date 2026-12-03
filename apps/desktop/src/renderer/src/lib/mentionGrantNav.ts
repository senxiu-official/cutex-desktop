// Where mention grants live in Settings (owner 2026-11-28): a card 「共享的访问」 in 协作's security area, and a detail
// page under 协作 (no nav row) with the list. The timeline's line opens that page on one record (`grant-<id>`).
// No imports: the module, the timeline and the settings helpers all read these names.

/** The card on 协作 (its anchor). */
export const GRANTS_ANCHOR = "mention-grants";
/** The detail page under 协作. */
export const GRANTS_PAGE = "mention-grants";
/** A record's anchor on the page. */
export const grantAnchor = (grantId: string): string => `grant-${grantId}`;

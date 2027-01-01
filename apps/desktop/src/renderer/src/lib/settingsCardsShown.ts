// Settings cards drawn only on what the host holds, not on its capabilities (Astra review of 1cf90b351 §4): the card and
// the search index share the test, so search never offers a card that is not on the page (the reveal would wait and
// then drop the anchor).
import type { MessageKey } from "../i18n"; // type only (erased)
import type { HostPa } from "./personalAssistantStore";

/** 协作 › 个人助理 (components/settings/SecuritySettings AssistantContactsEntry): one row per assistant of the host. */
export function hasAssistantContacts(byHost: Readonly<Record<string, HostPa>>, hostId: string): boolean {
  return !!byHost[hostId]?.assistants.length;
}

/** `page#anchor` of the cards not drawn now for the Settings host (left out of the search index). */
export function hiddenSettingsCards(byHost: Readonly<Record<string, HostPa>>, hostId: string): ReadonlySet<string> {
  const out = new Set<string>();
  if (!hasAssistantContacts(byHost, hostId)) out.add("collab#assistant-contacts");
  return out;
}

/** `page#anchor` of the cards this desktop app cannot draw, with why: greyed in the search index and 快捷导航. */
export function unsupportedSettingsCards(has: { browserEgress: boolean }): ReadonlyMap<string, MessageKey> {
  return new Map<string, MessageKey>(has.browserEgress ? [] : [["browser#browser-egress", "browser.egress.exits.unsupported"]]);
}

// Why a service's entry or row action cannot act now (UI audit P1-12, docs/ui/item-with-actions.md rule 4): said on
// the control (ReasonButton) instead of hiding it or greying it without a word.
import type { MessageKey } from "../../../i18n";

export function serviceBlock(t: (key: MessageKey) => string, stale: boolean, archived = false): string | null {
  if (stale) return t("services.reason.stale");
  if (archived) return t("services.reason.archived");
  return null;
}

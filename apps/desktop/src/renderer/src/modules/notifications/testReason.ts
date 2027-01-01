// Why a 本机提醒 test button cannot run (UI audit P1-12, docs/ui/button.md rule 2): said on the button, never a silent grey.
import type { MessageKey } from "../../i18n";

export function deviceTestReason(t: (key: MessageKey) => string, available: string, off: boolean): string | null {
  if (available === "needsPermission") return t("notifications.device.testReason.permission");
  if (available !== "ok") return t("notifications.device.testReason.unsupported");
  if (off) return t("notifications.device.testReason.off");
  return null;
}

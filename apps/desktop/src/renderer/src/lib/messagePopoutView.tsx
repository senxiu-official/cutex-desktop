// 在浮窗中打开 on a message (module message-popout, lib/messagePopout): the hover bar's action and the right-click row.
// Core draws them only while the module is on and this app can open popouts (Electron; the mock preview with ?desks).
import { Icon } from "@cutex-desktop/ui-icons";
import type { MenuAction } from "./contextMenu";
import { MESSAGE_POPOUT_MODULE, openMessagePopout, popoutsAvailable, type PopoutTarget } from "./messagePopout";
import { useModuleEnabled } from "../modules/react";
import type { useI18n } from "../i18n";

type T = ReturnType<typeof useI18n>["t"];

/** The bar's / menu's pin id of the action (lib/turnBarPins; on the bar by default until the owner changes its pins). */
export const POPOUT_ACTION = "popout";

export function useMessagePopoutOn(): boolean {
  return useModuleEnabled(MESSAGE_POPOUT_MODULE) && popoutsAvailable();
}

/** The right-click row. */
export function popoutMenuEntry(target: PopoutTarget, t: T): MenuAction {
  return { label: t("message-popout.open"), icon: <Icon name="openWindow" size="sm" />, info: t("message-popout.openInfo"), onSelect: () => void openMessagePopout(target) };
}

/** The bar's action (components/MessageActions BarAction shape). */
export function popoutBarAction(target: PopoutTarget, t: T): { id: string; label: string; icon: React.ReactNode; run(): void } {
  return { id: POPOUT_ACTION, label: t("message-popout.open"), icon: <Icon name="openWindow" size="sm" />, run: () => void openMessagePopout(target) };
}

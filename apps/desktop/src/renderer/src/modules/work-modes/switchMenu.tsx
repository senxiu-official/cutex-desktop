// The 切换 menu's rows, shared by 项目 › 构筑's head and the title-bar chip (a menu opens at once: its rows come from
// the head and loadouts already read; the effect of a pick is computed after, in place).
import { Icon } from "@cutex-desktop/ui-icons";
import type { useI18n } from "../../i18n";
import type { MenuEntry } from "../../lib/contextMenu";
import type { Head, Saved } from "../../../../shared/workModes";
import type { PendingSwitch } from "./switching";

/** Saved loadouts (the one in use checked), 更多 when the host has another page, off, new. */
export function switchEntries(t: ReturnType<typeof useI18n>["t"], head: Head, saved: readonly Saved[], pick: (p: PendingSwitch) => void, onNew?: () => void, onMore?: () => void): MenuEntry[] {
  const rows: MenuEntry[] = saved.map((s) => {
    const inUse = s.active && head.active === s.version;
    const older = s.active && head.active !== null && head.active !== s.version;
    return {
      label: s.name,
      hint: older ? t("work-modes.switch.savedNewer", { saved: s.version, active: head.active! }) : t("work-modes.head.version", { version: s.version }),
      checked: s.active,
      disabled: inUse,
      title: inUse ? t("work-modes.switch.inUse") : undefined,
      onSelect: () => pick({ kind: "enable", version: s.version, name: s.name }),
    };
  });
  return [
    ...rows,
    ...(onMore ? [{ label: t("work-modes.switch.more"), onSelect: onMore }] : []),
    ...(rows.length ? ["separator" as const] : []),
    { label: t("work-modes.switch.off"), info: t("work-modes.switch.offInfo"), checked: head.active === null, disabled: head.active === null, onSelect: () => pick({ kind: "disable" }) },
    ...(onNew ? ["separator" as const, { label: t("work-modes.switch.new"), icon: <Icon name="add" size="sm" />, onSelect: onNew }] : []),
  ];
}

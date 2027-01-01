// The 项目 page title bar's 构筑 control (owner-approved design §1): the loadout in use and its phase; a click opens the
// same 切换 menu as the page (rows from what is already read: the menu never waits), and a pick opens 项目 › 构筑 with
// the switch waiting for confirmation there. Only on a host with `workModesV1`; a failed read says 状态未知, never 关闭.
import { useRef } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { openMenuFrom } from "../../lib/contextMenu";
import type { ProjectHeadExtraProps } from "../../lib/projectHeadExtras";
import { featuresOf, useApp } from "../../store";
import { useModuleEnabled } from "../react";
import { WORK_MODES_MODULE } from "./ids";
import { WORK_MODES_FEATURE } from "../../../../shared/workModes";
import { withCode } from "../../lib/unknownCode";
import { phaseText } from "./labels";
import { phaseTone, writable } from "./model";
import { loadMoreModes, useWorkModes } from "./store";
import { switchEntries } from "./switchMenu";
import { pickFromChip } from "./switching";

export function WorkModesChip({ hostId, projectId }: ProjectHeadExtraProps) {
  const { t } = useI18n();
  // The host offers it and the owner has the module on (the title bar extra is registered apart from the module's slots).
  const enabled = useModuleEnabled(WORK_MODES_MODULE);
  const on = useApp((s) => featuresOf(s, hostId).has(WORK_MODES_FEATURE)) && enabled;
  const read = useWorkModes(hostId, projectId, on);
  const button = useRef<HTMLButtonElement>(null);
  if (!on || !read || (read.status === "loading" && !read.value)) return null;
  const value = read.value;
  // Nothing saved and nothing in use: the page's own empty state says it; the title bar stays quiet.
  if (value && value.head.revision === 0 && !value.modes.items.length) return null;
  // A failed read (first or later) is 状态未知: an earlier value is not the state now.
  const head = read.status === "error" ? null : value?.head ?? null;
  const label = !head ? t("work-modes.stateUnknown") : head.active === null ? t("work-modes.chip.off") : t("work-modes.chip", { name: head.activeName ?? t("work-modes.head.version", { version: head.active }) });
  const canSwitch = !!head && writable(head);
  // Why a click does nothing here: the state is unknown, or the record is another host's (read-only).
  const tip = !head ? withCode(t, t("work-modes.chip.unknownTip"), read.status === "error" ? read.code : "loading") : canSwitch ? t("work-modes.chip.tip") : t("work-modes.switch.readOnly");
  const open = () => {
    if (!head || !button.current) return;
    if (!canSwitch) return;
    openMenuFrom(button.current, switchEntries(t, head, value!.modes.items, (p) => pickFromChip(hostId, projectId, p), undefined, value!.modes.nextCursor ? () => void loadMoreModes(hostId, projectId) : undefined), { owner: "work-modes.chip", toggle: true });
  };
  return (
    <button
      ref={button}
      type="button"
      onClick={open}
      data-tip={tip}
      aria-haspopup={canSwitch ? "menu" : undefined}
      aria-disabled={canSwitch ? undefined : true}
      data-work-modes-chip={head?.phase ?? "unknown"}
      className="ml-1 inline-flex h-6 max-w-56 shrink-0 items-center gap-1.5 rounded-ctl px-2 text-meta text-muted hover:bg-hover"
    >
      <span className="truncate">{label}</span>
      {head && head.phase !== "disabled" && <Tag tone={phaseTone(head.phase)}>{phaseText(t, head.phase)}</Tag>}
      <Icon name="expand" size="xs" />
    </button>
  );
}

// What the two row looks (VariableList's Row for Settings and the project page, PopoverRow for the conversation's
// popover) share: a level's short name and the text action style. Kept out of the component files for Fast Refresh.
import type { OwnerVariableScope } from "@cutex-desktop/cutex-client/ownerVariables";
import type { useI18n } from "../../i18n";

type T = ReturnType<typeof useI18n>["t"];

/** A level's short name in the 改在 choice: 本智能体 / 项目 / 整台主机. */
export function levelLabel(t: T, scope: OwnerVariableScope): string {
  return t(scope.kind === "agent" ? "owner-variables.level.agent" : scope.kind === "project" ? "owner-variables.level.project" : "owner-variables.level.global");
}

/** A text action in a row (恢复继承 / 清除): accent text, greyed while it says why it cannot act (ReasonButton). */
export const ROW_LINK = "shrink-0 text-caption text-accent hover:underline aria-disabled:opacity-50 aria-disabled:no-underline disabled:opacity-50";

/** The popover's groups, in the order an agent reads them (its own, its project's, the whole host's). */
export const SOURCE_ORDER: readonly OwnerVariableScope["kind"][] = ["agent", "project", "global"];

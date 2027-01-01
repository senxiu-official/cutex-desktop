// What changed elsewhere between what was shown and what the host now says (design §5: 「其他地方已修改（修订 12 → 13）」):
// the revision, and whether the members or the Director's term changed too.
import type { useI18n } from "../../i18n";
import type { Fence } from "../../../../shared/workModes";

export function movedText(t: ReturnType<typeof useI18n>["t"], from: Fence, to: Fence): string {
  const parts = [t("work-modes.moved", { from: from.expectedRevision, to: to.expectedRevision })];
  if (from.expectedRoster !== to.expectedRoster) parts.push(t("work-modes.moved.roster"));
  if (from.expectedDirectorEpoch !== to.expectedDirectorEpoch) parts.push(t("work-modes.moved.director"));
  return `${parts.join(t("work-modes.moved.sep"))}${t("work-modes.moved.again")}`;
}

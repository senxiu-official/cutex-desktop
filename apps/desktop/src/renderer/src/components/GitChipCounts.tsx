// The branch chip's counts (conversation header): the tracked files' +/− (compact when big) and, apart, how many
// untracked files there are — 「+0 −0 · 14.8万 个未跟踪」 (owner 2026-12-03). Exact numbers are in the chip's hover.
import { useI18n } from "../i18n";
import { compactCount } from "../lib/compactCount";
import type { diffTotals } from "../lib/workspaceView";

export function GitChipCounts({ totals, className = "" }: { totals: ReturnType<typeof diffTotals>; className?: string }) {
  const { t, locale } = useI18n();
  return (
    <span data-branch-counts="" className={`min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap ${className}`}>
      <span data-branch-added="" className="shrink-0 text-ok-text">+{compactCount(totals.added, locale)}</span>
      <span data-branch-deleted="" className="shrink-0 text-danger">−{compactCount(totals.deleted, locale)}</span>
      {totals.untracked > 0 && <span data-branch-untracked="" className="min-w-0 truncate">· {t("workspace.untrackedCount", { n: compactCount(totals.untracked, locale) })}</span>}
    </span>
  );
}

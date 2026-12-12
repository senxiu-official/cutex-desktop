// The runtime compacted the conversation's context here (lib/timeline CompactionMark): a light divider 「已压缩上下文」,
// with the time when it was seen live. Not a card (gallery review 2026-12-05: the item was skipped, so the turn read
// as if nothing happened between the messages).
import { useI18n } from "../i18n";
import { shortTime } from "../lib/refs";

export function CompactionDivider({ at }: { at: number | null }) {
  const { t } = useI18n();
  return (
    <div role="separator" aria-label={t("timeline.compacted")} data-compaction-marker="" className="my-2 flex min-w-0 items-center gap-2 text-meta/[inherit] text-subtle">
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
      <span className="shrink-0">{t("timeline.compacted")}</span>
      {at !== null && <span className="shrink-0 tabular-nums">· {shortTime(at)}</span>}
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
    </div>
  );
}

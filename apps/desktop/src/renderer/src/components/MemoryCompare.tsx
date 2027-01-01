// Two texts of one project memory side by side as a unified diff (memory-revert-v1): a version's before and after (项目记忆
// › 改动记录), or what a revert would bring back against what is there now (回退面板 › 项目记忆). Texts are read on demand
// from `GET …/memory-versions/{id}`; a side that does not exist shows as an added or removed file. When the memory is
// forgotten anywhere on the page, the texts go at once and reads still on their way are dropped (the memory's read
// generation, lib/memoryRevertModel): 已永久忘记 only when cutex confirmed it; while a forget is not settled the texts
// stay hidden (not read again) and come back if it did not happen.
import { useEffect, useState } from "react";
import { memoryUnifiedDiff, type MemoryVersionDetail } from "../../../shared/memoryRevert";
import { hostApi } from "../store";
import { useI18n } from "../i18n";
import { errorCode } from "../lib/transientError";
import { memoryErrorText } from "../lib/memoryRevertText";
import { memoryReadEpoch, useForgotten, useMemoryHold } from "../lib/memoryRevertModel";
import { UnifiedDiff } from "./UnifiedDiff";

/** One side: a version's text before or after it. */
export type MemorySide = { versionId: string; side: "before" | "after" } | null;

export function MemoryCompare({ hostId, projectId, file, from, to }: { hostId: string; projectId: string; file: string; from: MemorySide; to: MemorySide }) {
  const { t } = useI18n();
  const [texts, setTexts] = useState<{ from: string | null; to: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forgotten, setForgotten] = useState(false);
  const hold = useMemoryHold(hostId, projectId, file);
  useForgotten(hostId, projectId, (f, change) => {
    // A new version (a settled undo) leaves the two compared versions as they were.
    if (f !== file || change === "changed") return;
    setTexts(null);
    setForgotten(change === "forgotten");
  });
  const key = `${from?.versionId ?? ""}:${from?.side ?? ""}|${to?.versionId ?? ""}:${to?.side ?? ""}`;
  useEffect(() => {
    if ((!from && !to) || hold.hidden || forgotten) return;
    let live = true;
    const m = { hostId, projectId, file };
    const started = memoryReadEpoch(m);
    const reads = new Map<string, Promise<MemoryVersionDetail>>();
    const read = (s: MemorySide) => {
      if (!s) return Promise.resolve(null);
      let p = reads.get(s.versionId);
      if (!p) reads.set(s.versionId, (p = hostApi(hostId).projectMemoryVersion(projectId, s.versionId)));
      return p.then((d) => d[s.side]);
    };
    setTexts(null);
    setError(null);
    // A forget changed while this was on its way: drop it (a reread follows when the text may be shown again).
    const current = () => live && started === memoryReadEpoch(m);
    Promise.all([read(from), read(to)]).then(
      ([a, b]) => { if (current()) setTexts({ from: a, to: b }); },
      (e: unknown) => { if (current()) setError(memoryErrorText(t, errorCode(e)) ?? (e instanceof Error ? e.message : String(e))); },
    );
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the two sides and the memory's read generation
  }, [hostId, projectId, file, key, hold.epoch, hold.hidden, forgotten]);
  if (forgotten) return <p className="text-xs text-subtle" data-memory-compare-forgotten="">{t("memoryRevert.forgottenHere")}</p>;
  if (hold.hidden) return <p className="text-xs text-warn-text" data-memory-compare-hidden="">{t("memoryRevert.hiddenPending")}</p>;
  if (!from && !to) return <p className="text-xs text-subtle">{t("memoryRevert.noCompare")}</p>;
  if (error) return <p role="alert" className="text-xs text-danger break-words" data-memory-compare-error="">{error}</p>;
  if (!texts) return <p className="text-xs text-subtle" role="status">…</p>;
  return <UnifiedDiff className="text-xs" text={memoryUnifiedDiff(file, texts.from, texts.to)} />;
}

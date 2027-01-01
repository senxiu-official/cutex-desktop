// 项目 › 记忆 › 结果未确认的操作 (memory-revert review fd1504157): an undo / forget whose result cutex has not settled
// (pending, an unknown status, no answer) stays here with 重试, which sends the same request with the same actionId
// (cutex replays it, never runs it twice). It lives at the page, not in the row or version list it came from, so it
// survives that row collapsing or the memory leaving the list; the toast's 撤销 lands here too. A retry that fails stays
// with its reason until dismissed. Owner only (shown where 改动记录 shows).
import { useState } from "react";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { useI18n } from "../../i18n";
import { dismissMemoryAction, keepMemoryAction, performMemoryAction, useMemoryActions, type MemoryActionEntry } from "../../lib/memoryRevertModel";
import { memoryErrorText } from "../../lib/memoryRevertText";
import { showShelfToast } from "../../lib/shelves";
import { errorCode } from "../../lib/transientError";
import { hostApi } from "../../store";

export function MemoryActions({ hostId, projectId, onChanged }: { hostId: string; projectId: string; onChanged?(): void }) {
  const { t } = useI18n();
  const entries = useMemoryActions(hostId, projectId);
  const [busy, setBusy] = useState<string | null>(null);
  if (!entries.length) return null;
  const errorText = (e: unknown) => memoryErrorText(t, errorCode(e)) ?? (e instanceof Error ? e.message : String(e));
  const retry = async (e: MemoryActionEntry) => {
    if (busy) return;
    setBusy(e.actionId);
    try {
      const r = await performMemoryAction(hostApi(hostId), e, t, errorText);
      // A failure keeps its reason here; a done one says so once.
      if (r.kind === "failed") keepMemoryAction(e, "failed", r.text);
      else if (r.kind === "done") showShelfToast(r.text);
    } finally {
      setBusy(null);
      onChanged?.();
    }
  };
  const unsettled = entries.filter((e) => e.state === "unsettled");
  return <section className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2" data-memory-actions={unsettled.length}>
    {!!unsettled.length && <div className="text-xs font-medium text-warn-text">{t("memoryRevert.unsettled.title")}</div>}
    <ul className="space-y-1">
      {entries.map((e) => <li key={e.actionId} className="flex flex-wrap items-start gap-2 pt-1 text-xs" data-memory-action={e.actionId} data-memory-action-state={e.state}>
        <p className={`min-w-0 flex-1 break-words ${e.state === "failed" ? "text-danger" : "text-warn-text"}`}>{e.text}</p>
        {e.state === "unsettled"
          ? <ReasonButton reason={busy ? t("memoryRevert.busy") : null} className={btn({ size: "sm" })} data-memory-action-retry="" onClick={() => void retry(e)}>{t("memoryRevert.retry")}</ReasonButton>
          : <button type="button" className={btn({ size: "sm", variant: "ghost" })} data-memory-action-dismiss="" onClick={() => dismissMemoryAction(e.actionId)}>{t("memoryRevert.unsettled.dismiss")}</button>}
      </li>)}
    </ul>
  </section>;
}

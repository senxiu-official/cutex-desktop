// A final message too big for its event, with no streamed text before it (lib/timeline fullTextPending): main reads the
// full text, or the history again. Until then the row says it is loading; if neither arrives (or the history read fails)
// it says so and offers 重新加载, instead of the reply silently missing (review empty-agent-message P3-1).
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useApp, viewOf } from "../store";
import type { FullTextPending } from "../lib/timeline";

/** How long the full text may take before the row says it did not load (two bounded blob reads, then a history read). */
const FULL_TEXT_WAIT_MS = 20_000;

export function FullTextPendingLine({ sessionId, hostId, pending }: { sessionId: string; hostId: string; pending: FullTextPending }) {
  const { t } = useI18n();
  const reload = useApp((s) => s.reloadSession);
  const loadError = useApp((s) => !!viewOf(s, hostId, sessionId)?.error);
  const [retriedAt, setRetriedAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const since = Math.max(pending.at ?? Date.now(), retriedAt);
  const [now, setNow] = useState(() => Date.now());
  const timedOut = now - since >= FULL_TEXT_WAIT_MS;
  useEffect(() => {
    if (timedOut) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, since + FULL_TEXT_WAIT_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [since, timedOut]);
  const failed = !busy && (timedOut || loadError);
  if (!failed) return <p className="text-xs text-subtle" role="status" data-full-text-pending="loading">{t("timeline.fullText.loading")}</p>;
  return (
    <div role="alert" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-danger-text" data-full-text-pending="failed">
      <span>{t("timeline.fullText.failed")}</span>
      <button type="button" data-full-text-reload=""
        onClick={() => {
          const at = Date.now();
          setBusy(true);
          setRetriedAt(at);
          setNow(at);
          void reload(sessionId, hostId).finally(() => { setBusy(false); setNow(Date.now()); });
        }}
        className="rounded-md px-2 py-0.5 text-muted hover:bg-surface-2 hover:text-foreground">
        {t("conversation.reload")}
      </button>
    </div>
  );
}

/** An empty reply the runtime withheld (agentMessage.moderation): one neutral line where its text would be. */
export function ModeratedReplyLine() {
  const { t } = useI18n();
  return <p className="text-xs text-subtle" data-moderated-reply="">{t("timeline.moderated")}</p>;
}

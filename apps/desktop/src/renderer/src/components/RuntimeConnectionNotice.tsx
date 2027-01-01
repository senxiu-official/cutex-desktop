import { useI18n } from "../i18n";
import type { AgentFeatures } from "../lib/agentFeatures";
import { connectionKeys, manualStartKey, runtimeWarning, type ConnectionProblem } from "../lib/runtimeConnection";
import { offlineAutoStartNote } from "../lib/runtimeWording";

export function RuntimeConnectionNotice({ reason, runtime, offlineSubmit, onStart, onRefresh }: {
  reason: ConnectionProblem;
  runtime: AgentFeatures["runtime"];
  offlineSubmit: boolean;
  onStart?: () => void;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const action = manualStartKey(reason);
  const button = action && onStart && (
    <button type="button" className="text-accent hover:underline" onClick={onStart}>{t(action)}</button>
  );
  if (!runtimeWarning(reason)) {
    const note = offlineAutoStartNote(runtime);
    const text = !offlineSubmit ? t("status.offline") : "vars" in note ? t(note.key, note.vars) : t(note.key);
    return (
      <p className="side-col px-6 pb-1 text-xs text-subtle" data-runtime-connection={reason}>
        {text}{button && <span className="ml-2">{button}</span>}
      </p>
    );
  }
  return (
    <div className="side-col flex flex-wrap items-center gap-x-2 gap-y-1 px-6 py-1 text-xs" data-runtime-connection={reason} role="status">
      <span className="font-medium text-warn-text">{t("runtime.connection.attention")}</span>
      <span className="text-muted">{t(connectionKeys[reason])}</span>
      <button type="button" className="text-accent hover:underline" onClick={onRefresh}>
        {t(reason === "runtime_binding_mismatch" ? "runtime.connection.reload" : "runtime.connection.refresh")}
      </button>
      {button}
    </div>
  );
}

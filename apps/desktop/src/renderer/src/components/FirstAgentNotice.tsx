import { useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { dismissRecovery, recoveryFor, useFirstAgentRecovery, type FirstAgentIssue } from "../lib/firstAgent";
import { setSettingsHost } from "../lib/settingsHost";
import { useApp } from "../store";

const stages = ["scratch_dir", "private_acl", "codex_home", "native_config", "runtime_copy", "runtime_spawn", "runtime_init", "native_thread_start", "sandbox_acl", "launch"] as const;
const hints = new Map<string, MessageKey>([
  ["agent_creation_access_denied", "firstAgent.access"], ["launch_access_denied", "firstAgent.access"],
  ["agent_creation_file_busy", "firstAgent.busy"], ["launch_file_missing", "firstAgent.missing"],
  ["cwd_not_found", "firstAgent.missing"], ["agent_creation_private_acl", "firstAgent.private"],
  ["agent_creation_sandbox_acl", "firstAgent.workspace"], ["profile_credential_acl", "firstAgent.account"],
  ["profile_model_unset", "firstAgent.model"], ["unsupported_profile", "firstAgent.model"],
]);

function headingFor({ step, saved, unknown, name }: FirstAgentIssue): MessageKey {
  if (saved) return "firstAgent.saved";
  if (unknown) {
    if (step === "message") return "firstAgent.messageUnknown";
    return step === "start" ? "firstAgent.startUnknown" : "firstAgent.createUnknown";
  }
  return name ? "firstAgent.name" : `firstAgent.${step}`;
}

const actionClass = "text-accent hover:underline disabled:text-muted";
export function FirstAgentNotice({ issue, host, id, task, busy, useName, rename, retry, online, draft, resume, abandon, heading, sendLabel }: {
  issue: FirstAgentIssue; host: string; id?: string; task?: boolean; busy?: boolean;
  heading?: MessageKey; sendLabel?: string; draft?: string; resume?: () => Promise<void>; abandon?: () => void;
  useName?: (name: string) => void; rename?: () => void; retry?: () => void; online?: boolean;
}) {
  const { t } = useI18n();
  const { d, step, saved, unknown, name } = issue;
  const code = d.startCode ?? d.originalCode ?? d.code;
  const title = heading ?? headingFor(issue);
  const [copied, setCopied] = useState<string>();
  const [refreshed, setRefreshed] = useState<"done" | "failed" | "busy">();
  const stage = stages.find(s => s === d.stage);
  const hint = hints.get(code ?? "") ?? (d.path || d.stage ? "firstAgent.inspect" : "firstAgent.check");
  const refresh = async () => {
    const app = useApp.getState();
    setRefreshed("busy");
    const results = await Promise.allSettled([app.refreshHostSidebar(host), ...(id ? [app.refreshInputs(id, host), app.refreshAdmission(id, host)] : [])]);
    setRefreshed(results.some(r => r.status === "rejected") ? "failed" : "done");
  };
  return <div role="alert" data-first-agent-error={step} className="max-h-44 min-w-0 overflow-y-auto text-meta [overflow-wrap:anywhere]">
    <p className="text-danger-text">{sendLabel && unknown && !saved && step === "create" ? t("firstAgent.createUnknownRetry", { button: sendLabel }) : t(title)} {task && step !== "message" && t("firstAgent.unsent")}</p>
    {step !== "ready" && !unknown && !saved && !name && <p>{t(hint)}</p>}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {name && d.suggestedName && useName
        ? <button type="button" disabled={busy} className={actionClass} onClick={() => useName(d.suggestedName!)}>{t("firstAgent.useName", { name: d.suggestedName })}</button>
        : name && rename && <button type="button" disabled={busy} className={actionClass} onClick={rename}>{t("firstAgent.rename")}</button>}
      {(saved || unknown || id) && <button type="button" disabled={busy || refreshed === "busy"} className={actionClass} onClick={() => void refresh()}>{t("firstAgent.refresh")}</button>}
      {abandon && <button type="button" disabled={busy || refreshed === "busy"} className={actionClass}
        onClick={abandon}>{t("firstAgent.abandon")}</button>}
      {d.path && <button type="button" disabled={busy} className={actionClass} onClick={() => {
        const path = d.path!;
        void navigator.clipboard.writeText(path).then(() => setCopied(path), () => setCopied(undefined));
      }}>{t(copied === d.path ? "markdown.copied" : "menu.copyPath")}</button>}
      {step !== "ready" && !saved && !unknown && !name && (!d.path || code === "profile_credential_acl") && <button type="button" disabled={busy} className={actionClass} onClick={() => {
        setSettingsHost(host);
        useApp.getState().openSettings("profiles");
      }}>{t("firstAgent.settings")}</button>}
      {resume && <button type="button" disabled={busy} className={actionClass} onClick={() => void resume()}>{t("firstAgent.recover")}</button>}
      {issue.retry && retry && <button type="button" disabled={busy} className={actionClass} onClick={retry}>{t(step === "create" ? "firstAgent.retry" : step === "message" || online ? "firstAgent.send" : task ? "firstAgent.resume" : "agent-config.newAgent.retryStart")}</button>}
      {id && <button type="button" disabled={busy} className={actionClass} onClick={() => dismissRecovery(host, id)}>{t("firstAgent.dismiss")}</button>}
    </div>
    {refreshed === "done" && unknown && <p role="status">{t("firstAgent.unconfirmed")}</p>}
    {refreshed === "failed" && <p role="status">{t("firstAgent.refreshFailed")}</p>}
    {(d.code || draft || d.stage) && <details className="select-text text-subtle">
      <summary className="cursor-pointer">{t("firstAgent.details")}</summary>
      {(d.stage || d.step) && <p>{t("firstAgent.stage")} · {t(stage ? `firstAgent.${stage}` : d.stage === "workspace" ? "firstAgent.workspace_dir" : "firstAgent.other")} ({d.stage ?? d.step})</p>}
      {d.path && <p>{t("firstAgent.path")} · <bdi>{d.path}</bdi></p>}
      {d.osCode !== undefined && <p>{t("firstAgent.os")} · {d.osCode}</p>}
      {d.source && <p>{t("firstAgent.source")} · {d.source}</p>}
      {d.thread && <p>{t("firstAgent.thread")} · {d.thread}</p>}
      {d.code && <p>{t("firstAgent.code")} · {[d.code, d.originalCode, d.startCode].filter(Boolean).join(" / ")}</p>}
      {draft && <p className="whitespace-pre-wrap">{t("firstAgent.draft")} · {draft}</p>}
    </details>}
  </div>;
}

export function FirstAgentRecovery({ host, id, online, starting }: { host: string; id: string; online: boolean; starting: boolean }) {
  const row = useFirstAgentRecovery(recoveryFor(host, id));
  if (!row) return null;
  return <div className="side-col px-6 pb-1"><FirstAgentNotice issue={row.issue} host={host} id={id} task={row.task} draft={row.draft}
    busy={row.busy || starting} online={online} retry={row.retry && (!online || row.task) ? () => void row.retry?.(online) : undefined} /></div>;
}

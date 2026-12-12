import { useEffect, useState } from "react";
import { shortError, withCode } from "../lib/unknownCode";
import { Button, InfoTip } from "./settings/Form";
import type { RuntimePruneClaudeProcesses, RuntimePruneKind, RuntimePrunePlan, RuntimePruneVersion } from "../../../shared/runtimes";
import type { SidebarSnapshot } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { captureHostAction } from "../lib/hostSwitch";
import { useHostData } from "../lib/useHostScope";
import { EMPTY_PRUNE, pruneRuntimeVersions, refreshRuntimePrune, runtimePruneEnabled, useRuntimePruneStore, watchRuntimePrune } from "../lib/runtimePruneStore";
import { CLAUDE_PROCESS_LIST_MAX, claudeProcessInspection, pruneOutcomeSummary, pruneTotalSize, pruneVersionLabel, pruneVersionSize, RUNTIME_PRUNE_RECHECK_TIMEOUT, RUNTIME_PRUNE_RECHECK_UNAVAILABLE, runtimeBytes, runtimePruneReasonWords, shownPruneReasons } from "../lib/runtimePruneView";

/** Keyed by host + kind by its parent, so a target change cannot carry a confirmation across. */
/** `archivedOnly`: releases only archived agents pin (RuntimeGroup); their 「pinned」 reads 已保留（被已归档 … 使用）. */
export function RuntimeCleanup({ hostId, kind, archivedOnly }: { hostId: string; kind: RuntimePruneKind; archivedOnly?: ReadonlySet<string> }) {
  const { t } = useI18n();
  const data = useHostData(hostId);
  const enabled = data?.daemon.kind === "connected" && runtimePruneEnabled(hostId);
  const state = useRuntimePruneStore(s => s.byHost[hostId]) ?? EMPTY_PRUNE;
  const [confirm, setConfirm] = useState<{ plan: RuntimePrunePlan; versions: RuntimePruneVersion[]; current: () => boolean } | null>(null);
  // Registered before the read starts, so leaving Settings drops a read still waiting.
  useEffect(() => watchRuntimePrune(hostId), [hostId]);
  useEffect(() => { if (enabled) void refreshRuntimePrune(hostId); }, [hostId, enabled, data?.features]);
  const { plan, loading, pending, outcome, error, timedOut } = state;
  const versions = plan?.versions.filter(v => v.kind === kind) ?? [];
  const candidates = versions.filter(v => v.canPrune).slice(0, 100);
  const inspectionBlocked = candidates.length === 0 && versions.some(v => !v.canPrune && v.blockedReasons.includes("inspection_failed"));
  // Host-wide (cutex copies it onto every blocked Claude item): once, in the Claude section only.
  const unresolved = kind === "claude" ? claudeProcessInspection(versions) : null;
  const valid = confirm && confirm.current() && confirm.plan === plan;
  const ask = (versions: RuntimePruneVersion[]) => { if (plan) setConfirm({ plan, versions, current: captureHostAction(hostId) }); };
  if (!enabled) return null;
  const rows = outcome?.result.results.filter(r => outcome.plan.versions.some(v => v.id === r.id && v.kind === kind)) ?? [];
  const versionOf = (id: string) => outcome?.plan.versions.find(v => v.id === id);
  const releaseOf = (id: string) => versionOf(id)?.release;
  const labelOf = (id: string) => { const v = versionOf(id); return v ? pruneVersionLabel(v) : undefined; };
  const reason = (release: string | undefined, r?: string) => r === "pinned" && release && archivedOnly?.has(release) ? t("runtimes.prune.archivedOnly") : runtimePruneReasonWords(t, r);
  const summary = pruneOutcomeSummary(rows);
  return <div className="flex flex-col gap-2 border-t border-border/60 pt-2 text-xs" data-runtime-cleanup={kind} aria-busy={pending || loading}>
    <div className="flex flex-wrap items-center gap-2">
      {/* Actions are buttons like everywhere else in Settings (they were bare blue / grey words). */}
      {/* Without a plan there is nothing to count: 正在检查… while it loads (it read 清理（0）), no button after a timeout. */}
      {(plan || loading || pending) && <Button disabled={pending || loading || !candidates.length} onClick={() => ask(candidates)}>{pending ? t("runtimes.prune.pending") : loading ? t("runtimes.prune.checking") : t("runtimes.prune.action", { n: candidates.length })}</Button>}
      {timedOut && !loading
        ? <><span role="status" data-prune-timeout="" className="text-muted">{t("runtimes.prune.timeout")}<InfoTip id={`runtime-prune-timeout-${kind}`}>{t("runtimes.prune.timeoutInfo")}</InfoTip></span><Button disabled={pending} onClick={() => void refreshRuntimePrune(hostId)}>{t("runtimes.prune.retry")}</Button></>
        : <Button disabled={pending || loading} onClick={() => void refreshRuntimePrune(hostId)}>{t("runtimes.prune.refresh")}</Button>}
      {inspectionBlocked && <span role="status" data-prune-inspection-blocked="" className="text-subtle">{t("runtimes.prune.inspection_failed")}</span>}
    </div>
    {unresolved && <ClaudeProcessHint inspection={unresolved} sidebar={data?.sidebar ?? null} />}
    {valid && <div className="flex flex-col gap-2 rounded border border-border p-2" data-prune-confirm="">
      <p>{t("runtimes.prune.confirm", { n: confirm.versions.length, size: pruneTotalSize(confirm.versions, t) })}</p>
      <ul className="max-h-40 overflow-auto">{confirm.versions.map(v => <li key={v.id} className="break-all">{pruneVersionLabel(v)} · {pruneVersionSize(v, t)}</li>)}</ul>
      <div className="flex gap-3"><button className="rounded px-2 py-1 text-danger enabled:hover:bg-hover disabled:opacity-50" disabled={pending || loading} onClick={() => { const c = confirm; setConfirm(null); void pruneRuntimeVersions(hostId, c.plan, c.versions.map(v => v.id), c.current); }}>{t("runtimes.prune.delete")}</button><button disabled={pending} onClick={() => setConfirm(null)}>{t("runtimes.prune.cancel")}</button></div>
    </div>}
    {error && <p role="alert" className="text-danger">{error.includes(RUNTIME_PRUNE_RECHECK_TIMEOUT) ? t("runtimes.prune.recheckTimeout") : error.includes(RUNTIME_PRUNE_RECHECK_UNAVAILABLE) ? t("runtimes.prune.recheckUnavailable") : withCode(t, t("runtimes.prune.error"), shortError(error))}</p>}
    {/* Owner 2026-12-01: a partial cleanup says what it did; a version the host kept is 已保留, not an error. */}
    {rows.length > 0 && <div role="status" data-prune-outcome="">
      <p>{[t("runtimes.prune.summary", { n: summary.deleted, size: runtimeBytes(summary.freedBytes) }), summary.kept > 0 && t("runtimes.prune.summaryKept", { n: summary.kept }), summary.failed > 0 && t("runtimes.prune.summaryFailed", { n: summary.failed })].filter(Boolean).join(t("runtimes.prune.summarySep"))}</p>
      {/* Kept and failed versions stay in view; the deleted ones (EVA: 18 at once) fold under the summary. */}
      <ul>{rows.filter(r => r.status !== "deleted").map(r => <li key={r.id} data-prune-result={r.status} className={r.status === "failed" ? "text-danger" : undefined}>{labelOf(r.id)} · {r.status === "refused" ? t("runtimes.prune.kept", { reason: reason(releaseOf(r.id), r.reason) }) : `${t("runtimes.prune.failed")} ${reason(releaseOf(r.id), r.reason)}`}</li>)}</ul>
      {summary.deleted > 0 && <details data-prune-deleted=""><summary className="cursor-pointer text-muted">{t("runtimes.prune.deletedList", { n: summary.deleted })}</summary><ul className="mt-1">{rows.filter(r => r.status === "deleted").map(r => <li key={r.id} data-prune-result="deleted">{labelOf(r.id)} · {t("runtimes.prune.deleted")}</li>)}</ul></details>}
    </div>}
    {versions.length > 0 && <details><summary className="cursor-pointer text-muted">{t("runtimes.prune.plan")}</summary><ul className="mt-2 flex flex-col gap-2">{versions.map(v => <li key={v.id} className="flex flex-wrap items-center gap-2"><span className="break-all font-mono">{pruneVersionLabel(v)}</span><span className="text-muted">{pruneVersionSize(v, t)}</span>{v.canPrune ? <button className="text-accent disabled:opacity-50" disabled={pending || loading} onClick={() => ask([v])}>{t("runtimes.prune.delete")}</button> : <span className="text-subtle">{v.blockedReasons.length ? shownPruneReasons(v.blockedReasons).map(r => reason(v.release, r)).join(" · ") : t("runtimes.prune.unknown")}</span>}</li>)}</ul></details>}
  </div>;
}

/** Claude processes whose runtime cutex could not resolve (e.g. started before an upgrade): old Claude versions wait
 *  until their agents restart. A quiet hint with the processes listed; `sessionId` is what the process reported, not
 *  authenticated, so it only names an agent (no restart action from it). */
function ClaudeProcessHint({ inspection, sidebar }: { inspection: RuntimePruneClaudeProcesses; sidebar: SidebarSnapshot | null }) {
  const { t } = useI18n();
  const rows = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])];
  const shown = inspection.processes.slice(0, CLAUDE_PROCESS_LIST_MAX);
  const more = Math.max(0, inspection.unresolvedProcessCount - shown.length);
  return <details className="text-subtle" data-claude-processes="">
    <summary className="cursor-pointer">{t("runtimes.prune.claudeProcesses", { n: inspection.unresolvedProcessCount })}</summary>
    <ul className="mt-1 flex flex-col gap-0.5">
      {shown.map((p, i) => {
        const name = p.sessionId ? rows.find(r => r.cutexSessionId === p.sessionId)?.displayName : undefined;
        return <li key={`${p.pid ?? ""}:${p.sessionId ?? ""}:${i}`} data-claude-process="" className="flex flex-wrap gap-2">
          <span className="font-mono">{p.pid != null ? `PID ${p.pid}` : t("runtimes.prune.claudeProcessNoPid")}</span>
          <span className={name ? "" : "break-all font-mono"}>{name ?? p.sessionId ?? t("runtimes.prune.claudeProcessNoAgent")}</span>
        </li>;
      })}
      {more > 0 && <li data-claude-processes-more="">{t("runtimes.prune.claudeProcessesMore", { n: more })}</li>}
    </ul>
  </details>;
}

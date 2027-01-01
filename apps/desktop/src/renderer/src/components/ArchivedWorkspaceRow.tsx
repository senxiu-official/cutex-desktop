// An archived project's workspace folder (cutex archived-workspace-stats, owner 2026-12-06): size, files, last change,
// what the size is made of and simple git warnings, so the owner can decide whether to delete it. Never a 「可以删」
// verdict and no delete action. The full row is on Storage → 已归档项目的工作区; `compact` is the line under an
// archived project in 全部项目.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { scanRunning, scanStalled, type ArchivedWorkspaceRepository, type ArchivedWorkspaceRow as Row, type ArchivedWorkspaceSnapshot } from "../../../shared/archivedWorkspaces";
import { apiFor } from "../bridge";
import { useI18n } from "../i18n";
import {
  cancelArchivedScan, formatArchivedBytes, openArchivedDetail, outcomeWords, phaseWords, scanArchivedWorkspace, scanStatusWords, stateWords, warningWords,
  type ArchivedWorkspacesState,
} from "../lib/archivedWorkspaces";
import { relativeTime } from "../lib/sidebarView";
import { MiddlePath } from "./MiddlePath";
import { Tag } from "./Tag";
import { EntityIcon } from "./EntityIcon";
import { sidebarOf, useApp } from "../store";

/** Outcomes with no folder to count. */
const NO_FIGURES: ReadonlySet<string> = new Set(["missingRoot", "unavailableRoot"]);
const BUTTON = "press rounded px-1.5 py-0.5 text-xs text-accent hover:bg-hover disabled:cursor-default disabled:text-subtle disabled:hover:bg-transparent";

function Warnings({ codes }: { codes: readonly string[] }) {
  const { t } = useI18n();
  if (!codes.length) return null;
  return <>{codes.map((code) => <Tag key={code} tone="attention" data-archived-warning={code}>{warningWords(t, code)}</Tag>)}</>;
}

/**
 * Scanning: the job's status and phase, entries, bytes, repositories (no percentage: cutex has no estimate). Running
 * with no progress for 30 s: a filesystem call may be blocked (an offline network drive), said beside it.
 */
function ScanProgress({ row }: { row: Row }) {
  const { t, locale } = useI18n();
  const scan = row.scan;
  if (!scan) return <span className="text-accent">{t("archivedWs.state.scanning")}</span>;
  const p = scan.progress;
  const now = Date.now();
  const stalled = scanStalled(scan, now);
  return (
    <>
      <span className="text-accent tabular-nums" role="status" data-archived-scan-status={scan.status} data-archived-scan-phase={p.phase}>
        {t("archivedWs.progress", { status: scanStatusWords(t, scan.status), phase: phaseWords(t, p.phase), entries: p.entries.toLocaleString(locale), size: formatArchivedBytes(p.bytes, locale), repos: p.repositoriesChecked })}
      </span>
      {stalled && <span className="text-warn-text" data-archived-stalled="">{t("archivedWs.stalled", { n: Math.round((now - Date.parse(scan.lastProgressAt)) / 1000) })}</span>}
    </>
  );
}

function Breakdown({ snapshot }: { snapshot: ArchivedWorkspaceSnapshot }) {
  const { t, locale } = useI18n();
  const parts = [["archivedWs.part.git", snapshot.breakdown.git], ["archivedWs.part.dependencies", snapshot.breakdown.dependencies], ["archivedWs.part.buildCaches", snapshot.breakdown.buildCaches], ["archivedWs.part.other", snapshot.breakdown.other]] as const;
  const total = Math.max(1, snapshot.total.bytes);
  return (
    <div className="flex flex-col gap-1" data-archived-breakdown="">
      <span aria-hidden className="flex h-1.5 w-full max-w-72 overflow-hidden rounded-full bg-surface-2">
        {parts.map(([key, c], i) => <span key={key} className={["bg-accent/70", "bg-warn/60", "bg-ok/60", "bg-subtle/40"][i]} style={{ width: `${(100 * c.bytes) / total}%` }} />)}
      </span>
      <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted tabular-nums">
        {parts.map(([key, c]) => <span key={key} title={t("archivedWs.files", { n: c.files.toLocaleString(locale) })}>{t(key, { size: formatArchivedBytes(c.bytes, locale) })}</span>)}
      </span>
    </div>
  );
}

function RepoLine({ repo }: { repo: ArchivedWorkspaceRepository }) {
  const { t } = useI18n();
  const n = (v: number | null) => (v === null ? "—" : String(v));
  return (
    <li className="py-1 text-xs" data-archived-repo={repo.path}>
      <MiddlePath path={repo.path} className="font-mono text-subtle" />
      <span className="mt-0.5 flex flex-wrap gap-x-3 text-muted tabular-nums">
        <span>{t("archivedWs.repo.uncommitted", { n: n(repo.uncommittedChanges) })}</span>
        <span>{t("archivedWs.repo.untracked", { n: n(repo.untrackedCount) })}</span>
        <span>{t("archivedWs.repo.unpushed", { n: n(repo.unpushedCommits) })}</span>
        <span>{t("archivedWs.repo.stash", { n: n(repo.stashCount) })}</span>
        {!!repo.branchesWithoutUpstream?.length && <span title={repo.branchesWithoutUpstream.join("\n")}>{t("archivedWs.repo.noUpstream", { n: repo.branchesWithoutUpstream.length })}</span>}
        {!!repo.externalWorktrees?.length && <span title={repo.externalWorktrees.join("\n")}>{t("archivedWs.repo.worktrees", { n: repo.externalWorktrees.length })}</span>}
        {repo.incomplete && <span className="text-warn-text">{t("archivedWs.repo.incomplete")}</span>}
      </span>
    </li>
  );
}

/** Links (listed, never followed) and repositories: on expand. */
function Details({ snapshot }: { snapshot: ArchivedWorkspaceSnapshot }) {
  const { t } = useI18n();
  return (
    <div className="mt-2 space-y-2 rounded border border-border bg-surface-2/30 px-3 py-2" data-archived-details="">
      {snapshot.repositories.length > 0 && (
        <div>
          <p className="text-xs font-medium">{t("archivedWs.repos", { n: snapshot.repositories.length })}</p>
          <ul>{snapshot.repositories.map((r) => <RepoLine key={r.path} repo={r} />)}</ul>
        </div>
      )}
      <div>
        <p className="text-xs font-medium">{t("archivedWs.links", { n: snapshot.linkCount })}</p>
        {snapshot.links.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-xs" data-archived-links="">
            {snapshot.links.map((l) => (
              <li key={l.path} className="flex min-w-0 items-center gap-1.5">
                <MiddlePath path={l.path} className="font-mono text-subtle" />
                <span className="shrink-0 text-subtle">→</span>
                {l.target === null ? <span className="shrink-0 text-warn-text">{t("archivedWs.linkUnreadable")}</span> : <MiddlePath path={l.target} className="font-mono text-muted" />}
              </li>
            ))}
          </ul>
        )}
        {snapshot.linkCount > snapshot.links.length && <p className="text-xs text-subtle">{t("archivedWs.linksMore", { n: snapshot.linkCount - snapshot.links.length })}</p>}
      </div>
      {(snapshot.limits.length > 0 || snapshot.statErrors > 0) && (
        <p className="text-xs text-warn-text" data-archived-limits="">{[...snapshot.limits, snapshot.statErrors ? t("archivedWs.statErrors", { n: snapshot.statErrors }) : null].filter(Boolean).join(" · ")}</p>
      )}
    </div>
  );
}

// Only the full Storage row draws this icon. Compact lines already sit under their project.
function ArchivedProjectIcon({ hostId, row }: { hostId: string; row: Row }) {
  const look = useApp((s) => sidebarOf(s, hostId)?.projects?.archived_projects?.find((p) => p.project_id === row.projectId)?.presentation ?? null);
  return <EntityIcon entity={{ kind: "project", id: row.projectId, hostId, badge: look?.badge_label || (look?.display_name || row.name || row.projectId).slice(0, 1), color: look?.color ?? "gray" }} />;
}

export function ArchivedWorkspaceRow({ hostId, row, state, owner, compact = false }: { hostId: string; row: Row; state: ArchivedWorkspacesState; owner: boolean; compact?: boolean }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const detail = state.details[row.projectId];
  const snapshot = detail?.snapshot ?? null;
  const running = scanRunning(row);
  const busy = state.busy[row.projectId];
  // A folder that is gone or unreadable has no figures to show: 「—」 and the outcome, not 「0 B · 0 个文件」.
  const summary = row.summary && !NO_FIGURES.has(row.summary.outcome) ? row.summary : null;
  const shownOutcome = row.summary?.outcome ?? row.lastScanOutcome;
  const outcome = outcomeWords(t, shownOutcome, row.summary?.reason);
  const lastOutcome = row.lastScanOutcome && row.lastScanOutcome !== shownOutcome ? outcomeWords(t, row.lastScanOutcome) : null;
  const status = running ? null : stateWords(t, row.state);
  const warnings = summary?.warnings ?? [];
  const size = summary ? formatArchivedBytes(summary.total.bytes, locale) : "—";
  const figures = summary && (
    <>
      <span>{t("archivedWs.files", { n: summary.total.files.toLocaleString(locale) })}</span>
      {summary.lastModifiedAt && <span title={summary.lastModifiedAt}>{t("archivedWs.modified", { date: new Date(summary.lastModifiedAt).toLocaleDateString(locale) })}</span>}
    </>
  );

  if (compact) {
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted [&>span]:whitespace-nowrap" data-archived-line={row.projectId} title={t("archivedWs.lineTip")}>
        <span className="font-medium tabular-nums text-foreground/80">{size}</span>
        {figures}
        {running ? <ScanProgress row={row} /> : null}
        {status && <span data-archived-state={row.state}>{status}</span>}
        {outcome && <span className="text-warn-text" data-archived-outcome={shownOutcome ?? ""}>{outcome}</span>}
        <Warnings codes={warnings} />
      </span>
    );
  }

  const toggle = () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (!snapshot) void openArchivedDetail(hostId, row.projectId);
  };
  const lastScan = row.summary?.finishedAt ? t("archivedWs.lastScan", { time: relativeTime(Date.parse(row.summary.finishedAt)) }) : t("archivedWs.neverScanned");
  return (
    <div className="border-t border-border py-3 first:border-0" data-archived-row={row.projectId}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium" data-tip={t("projects.idLine", { id: row.projectId })}>
            <ArchivedProjectIcon hostId={hostId} row={row} />
            <span className="min-w-0 truncate">{row.name || row.projectId}</span>
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs">
            <MiddlePath path={row.workspaceRoot} className="font-mono text-subtle" />
            {hostId === LOCAL_HOST_ID && (
              <button type="button" className="press-icon shrink-0 rounded p-0.5 text-subtle hover:bg-hover hover:text-foreground" data-tip={t("archivedWs.reveal")} aria-label={t("archivedWs.reveal")} onClick={() => void apiFor(hostId).revealPath(row.workspaceRoot)}>
                <Icon name="folderOpen" size="xs" />
              </button>
            )}
            {/* Windows: the scan may hold handles that block deleting the folder (cutex blocksWorkspaceDeletion). */}
            {row.scan?.blocksWorkspaceDeletion && <span className="shrink-0 text-warn-text" data-archived-no-delete="">{t("archivedWs.scanningNoDelete")}</span>}
          </div>
        </div>
        <span className="text-sm tabular-nums" data-archived-size="">{size}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        {figures}
        {status && <span data-archived-state={row.state}>{status}</span>}
        {outcome && <span className="text-warn-text" data-archived-outcome={shownOutcome ?? ""}>{outcome}</span>}
        {lastOutcome && <span className="text-warn-text" data-archived-last-outcome={row.lastScanOutcome ?? ""}>{lastOutcome}</span>}
      </div>
      {warnings.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{<Warnings codes={warnings} />}</div>}
      {(row.insideCutexHome || row.overlappingStorageBuckets.length > 0) && (
        <p className="mt-1 text-xs text-subtle" data-archived-overlap="">
          {[row.insideCutexHome ? t("archivedWs.insideHome") : null, row.overlappingStorageBuckets.length ? t("archivedWs.overlap", { buckets: row.overlappingStorageBuckets.join("、") }) : null].filter(Boolean).join(" · ")}
        </p>
      )}
      {snapshot && summary && <div className="mt-2">{<Breakdown snapshot={snapshot} />}</div>}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
        {running ? <ScanProgress row={row} /> : <span>{lastScan}</span>}
        {/* Cancel a queued or running scan; while cancelling it says so; publishing is past cancelling. */}
        {owner && row.scan && row.scan.status !== "publishing" && (
          <button type="button" className={BUTTON} disabled={!!busy || row.scan.cancelRequested || row.scan.status === "cancelling"} onClick={() => void cancelArchivedScan(hostId, row.projectId, row.scan!.id)} data-archived-cancel="">
            {row.scan.cancelRequested || row.scan.status === "cancelling" || busy === "cancel" ? t("archivedWs.cancelling") : t("archivedWs.cancel")}
          </button>
        )}
        {owner && !running && (
          <button type="button" className={BUTTON} disabled={!!busy} onClick={() => void scanArchivedWorkspace(hostId, row.projectId)} data-archived-rescan="">
            {row.summary ? t("archivedWs.rescan") : t("archivedWs.scan")}
          </button>
        )}
        <button type="button" className={BUTTON} aria-expanded={open} onClick={toggle} data-archived-expand="">{t(open ? "archivedWs.collapse" : "archivedWs.expand")}</button>
      </div>
      {state.actionError[row.projectId] && <p className="mt-1 text-xs text-danger" role="status">{state.actionError[row.projectId]}</p>}
      {open && detail?.error && <p className="mt-1 text-xs text-danger">{detail.error}</p>}
      {open && snapshot && <Details snapshot={snapshot} />}
      {open && !snapshot && !detail?.loading && !detail?.error && <p className="mt-1 text-xs text-subtle">{t("archivedWs.noSnapshot")}</p>}
    </div>
  );
}


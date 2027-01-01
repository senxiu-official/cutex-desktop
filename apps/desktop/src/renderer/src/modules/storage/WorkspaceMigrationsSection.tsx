// 迁移已有工作区 (owner 2026-12-10; cutex storage-workspace-migrations-v1): existing agents' and quick chats' private
// workspaces still under the old roots move to the current default directories. A preview lists which ones and how
// big; single or batch start with no confirm (the job waits for the current turn to end; the original directory is
// always kept); each item's stage shows until it finishes; items not started yet can be cancelled.
import { useMemo } from "react";
import { STORAGE_WORKSPACE_MIGRATIONS_FEATURE, type WorkspaceMigrationItem, type WorkspaceMigrationJob } from "../../../../shared/storageLocations";
import { Button, ErrorNote, Notice, Section, SettingsGroup } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { useSidebarModel } from "../../lib/sidebarView";
import { useTargetFeatures } from "../../lib/targetHost";
import { isOwnerLocalRefusal, refusalText } from "./locationModel";
import { isCancelled, LISTED_UNSUPPORTED, migrationReasonText, migrationStageText } from "./migrationModel";
import { isRetryingRestart, isUnstarted, useWorkspaceMigrations } from "./migrationHooks";
import { formatBytes } from "./model";

export function WorkspaceMigrationsSection({ hostId, connected }: { hostId: string; connected: boolean }) {
  const supported = useTargetFeatures().has(STORAGE_WORKSPACE_MIGRATIONS_FEATURE);
  const m = useWorkspaceMigrations(hostId, supported && connected);
  const { t, locale } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  const { groups, chats } = useSidebarModel();
  // Every live agent and quick chat of the host (archived ones are the archive's business).
  const rows = useMemo(() => {
    const all = [...groups.flatMap((g) => [...g.online, ...g.offline]), ...chats];
    return [...new Map(all.map((row) => [row.session.cutexSessionId, row.session.displayName || row.name || row.session.cutexSessionId])).entries()];
  }, [groups, chats]);
  const names = useMemo(() => new Map(rows), [rows]);
  if (!supported) return null;
  const name = (id: string) => names.get(id) ?? id;
  const eligible = m.preview?.filter((item) => item.eligible && item.confirmation) ?? [];
  // Not movable in this release (e.g. Claude agents): in the list, unticked and disabled, with the reason.
  const unsupported = m.preview?.filter((item) => !item.eligible && LISTED_UNSUPPORTED.has(item.reasonCode ?? "")) ?? [];
  const listed = m.preview?.filter((item) => (item.eligible && item.confirmation) || unsupported.includes(item)) ?? [];
  const other = m.preview?.filter((item) => !(item.eligible && item.confirmation) && !LISTED_UNSUPPORTED.has(item.reasonCode ?? "")) ?? [];
  const chosen = eligible.filter((item) => m.selected.has(item.sessionId));
  return (
    <Section title={t("storage.migrate.title")} hint={t("storage.migrate.hint")} info={t("storage.migrate.info")}>
      {m.error && (isOwnerLocalRefusal(m.error) ? <Notice tone="info">{refusalText(tr, m.error)}</Notice> : <ErrorNote>{migrationErrorText(tr, m.error.reasonCode ?? m.error.code, refusalText(tr, m.error))}</ErrorNote>)}
      <div className="flex flex-wrap items-center gap-2 py-3">
        <span className="min-w-0 flex-1 text-xs text-subtle">{t("storage.migrate.checkHint", { n: rows.length })}</span>
        <Button disabled={m.busy || !connected || !rows.length} onClick={() => void m.runPreview(rows.map(([id]) => id))}>{t(m.busy && !m.preview ? "storage.migrate.checking" : "storage.migrate.check")}</Button>
      </div>
      {m.preview && (
        <div className="-mx-4 border-t border-border px-4 py-3 text-xs" data-testid="migrate-preview">
          <p className="text-sm">{eligible.length ? t("storage.migrate.summary", { n: eligible.length, size: formatBytes(eligible.reduce((sum, item) => sum + (item.estimatedBytes ?? 0), 0), locale) }) : t("storage.migrate.none")}</p>
          {listed.length > 0 && (
            <SettingsGroup agents="none" source="host"><ul className="mt-2 max-h-80 divide-y divide-border/60 overflow-y-auto">
              {listed.map((item) => {
                const movable = item.eligible && !!item.confirmation;
                return (
                  <li key={item.sessionId} className="flex flex-wrap items-center gap-2 py-1.5" data-testid="migrate-item" data-movable={movable}>
                    <input type="checkbox" className="h-3.5 w-3.5 accent-[var(--accent)]" aria-label={name(item.sessionId)} checked={movable && m.selected.has(item.sessionId)} disabled={m.busy || !movable} title={movable ? undefined : migrationReasonText(tr, item.reasonCode ?? "unknown")} onChange={(e) => m.toggle(item.sessionId, e.target.checked)} />
                    <div className="min-w-0 flex-1">
                      <div className={`truncate text-sm ${movable ? "" : "text-muted"}`}>{name(item.sessionId)}</div>
                      {movable ? <div className="break-all font-mono text-subtle">{item.currentCwd} → {item.targetRoot}</div> : <div className="text-subtle" data-testid="migrate-item-reason">{migrationReasonText(tr, item.reasonCode ?? "unknown")}</div>}
                    </div>
                    {movable && <span className="shrink-0 tabular-nums text-muted">{item.copiesWorkspace === false ? t("storage.migrate.tempOnly") : formatBytes(item.estimatedBytes ?? 0, locale)}</span>}
                    {movable && <Button disabled={m.busy} onClick={() => void m.start([item.sessionId])}>{t("storage.migrate.one")}</Button>}
                  </li>
                );
              })}
            </ul></SettingsGroup>
          )}
          {other.length > 0 && (
            <details className="mt-2 text-subtle">
              <summary className="cursor-pointer">{t("storage.migrate.skipped", { n: other.length })}</summary>
              <ul className="mt-1 space-y-0.5">{other.map((item) => <li key={item.sessionId}>{name(item.sessionId)} · {migrationReasonText(tr, item.reasonCode ?? "unknown")}</li>)}</ul>
            </details>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {eligible.length > 0 && <Button primary disabled={m.busy || !chosen.length} onClick={() => void m.start(chosen.map((item) => item.sessionId))}>{t("storage.migrate.selected", { n: chosen.length })}</Button>}
            <Button disabled={m.busy} onClick={m.closePreview}>{t("storage.archive.close")}</Button>
          </div>
        </div>
      )}
      {m.jobs.map((job) => <JobCard key={job.jobId} job={job} name={name} onCancel={() => void m.cancel(job.jobId)} onClose={() => m.dismiss(job.jobId)} />)}
    </Section>
  );
}

function migrationErrorText(t: (key: string, vars?: Record<string, string | number>) => string, code: string, fallback: string): string {
  return code.startsWith("workspace_") || code.startsWith("migration_") ? migrationReasonText(t, code) : fallback;
}

function JobCard({ job, name, onCancel, onClose }: { job: WorkspaceMigrationJob; name(id: string): string; onCancel(): void; onClose(): void }) {
  const { t } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  const done = job.items.filter((item) => item.stage === "complete").length;
  const cancelled = job.items.filter(isCancelled).length;
  const unstarted = job.items.some(isUnstarted);
  const retrying = job.items.some(isRetryingRestart);
  return (
    <div className="-mx-4 border-t border-border px-4 py-3 text-xs" data-testid="migrate-job" data-complete={job.complete}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-sm">{t(job.complete ? "storage.migrate.jobDone" : "storage.migrate.jobRunning", { done, n: job.items.length })}{cancelled > 0 && ` · ${t("storage.migrate.cancelledCount", { n: cancelled })}`}</span>
        {!job.complete && (unstarted || retrying) && <Button onClick={onCancel}>{t(!retrying ? "storage.migrate.cancel" : unstarted ? "storage.migrate.cancelAndRetries" : "storage.migrate.cancelRetries")}</Button>}
        {job.complete && <Button onClick={onClose}>{t("storage.archive.close")}</Button>}
      </div>
      <ul className="mt-1.5 max-h-72 space-y-1 overflow-y-auto">
        {job.items.map((item: WorkspaceMigrationItem) => (
          <li key={item.sessionId} className="flex flex-wrap items-baseline gap-x-2" data-testid="migrate-job-item" data-stage={item.stage}>
            <span className="min-w-0 flex-1 truncate">{name(item.sessionId)}</span>
            <span className={isCancelled(item) ? "text-subtle" : item.stage === "failed" ? "text-danger" : item.stage === "complete" ? "text-ok-text" : "text-muted"}>{migrationStageText(tr, item)}</span>
            {item.stage === "complete" && item.targetCwd && <span className="basis-full break-all font-mono text-subtle">{item.targetCwd}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

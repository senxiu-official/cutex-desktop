// 归档到其他磁盘 (owner 2026-12-10; cutex r329 archive-location.md): archived agents' Native history moves to another
// disk every 3 days while the host is idle, or now after a preview and the owner's confirmation (the same two steps
// as 清理). Opt-in: nothing runs until the owner saves a location and turns automatic on (cutex 28dd0f00). Shown only when the host's /v2/storage has `archive` (older hosts show nothing). Settings apply at once
// with no confirm: nothing moves until a run, and earlier archives keep their recorded place.
import { useMemo, useState } from "react";
import { ARCHIVE_PREVIEW_LIMIT, type ColdArchiveStatus } from "../../../../shared/storageLocations";
import { Button, ErrorNote, Loading, Notice, ResetButton, Section, SettingRow, TextField, Toggle } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { folderPickBlockedOn, pickDirectory } from "../../lib/remoteMode";
import { useSidebarModel } from "../../lib/sidebarView";
import { useColdArchive } from "./locationHooks";
import { ARCHIVE_FULL, archiveStateText, isArchiveFull, isOwnerLocalRefusal, refusalText, unixTime } from "./locationModel";
import { formatBytes } from "./model";

export function ColdArchiveSection({ hostId, connected, status }: { hostId: string; connected: boolean; status: ColdArchiveStatus | undefined }) {
  const archive = useColdArchive(hostId, !!status && connected);
  const { t, locale } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  const { archived } = useSidebarModel();
  const names = useMemo(() => new Map(archived.map((row) => [row.session.cutexSessionId, row.session.displayName || row.session.cutexSessionId])), [archived]);
  // Oldest archived first: those are the ones least likely to be opened again.
  const ids = useMemo(() => [...archived].sort((a, b) => String(a.session.retiredAt ?? "").localeCompare(String(b.session.retiredAt ?? ""))).slice(0, ARCHIVE_PREVIEW_LIMIT).map((row) => row.session.cutexSessionId), [archived]);
  const [typing, setTyping] = useState(false);
  if (!status) return null;
  const location = archive.location;
  const path = location?.path ?? status.location ?? null;
  const automatic = location?.automatic ?? !!status.automatic;
  const pick = async () => {
    const picked = await pickDirectory(path, hostId);
    if (picked) await archive.setPlace({ path: picked, automatic });
  };
  // The saved path stays (cutex reuses it when `path` is omitted); turning on needs one.
  const setAutomatic = (next: boolean) => void archive.setPlace({ automatic: next });
  const canEnable = !!location?.configuredPath;
  const lastAuto = archive.jobs?.find((job) => job.automatic && job.state === "finished");
  const last = unixTime(status.lastBatchAt, locale);
  const next = unixTime(status.nextAt, locale);
  const preview = archive.preview;
  const job = archive.job;
  const blocked = preview?.items.filter((item) => item.status !== "candidate") ?? [];
  return (
    <Section title={t("storage.archive.title")} hint={t("storage.archive.hint")} info={t("storage.archive.info", { days: status.intervalDays ?? 3 })}>
      {archive.error && (isOwnerLocalRefusal(archive.error) ? <Notice tone="info">{refusalText(tr, archive.error)}</Notice> : (
        <ErrorNote>{refusalText(tr, archive.error)}<button type="button" className="ml-2 underline" onClick={() => void archive.load()}>{t("storage.retry")}</button></ErrorNote>
      ))}
      {!location && !archive.error && <Loading rows={2} />}
      {location && <>
        <SettingRow
          agents="none"
          source="host"
          label={t("storage.archive.location")}
          info={t("storage.archive.locationInfo")}
          hint={
            <span className="block space-y-0.5" data-testid="archive-location">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="break-all font-mono">{path ?? t("storage.archive.notSet")}</span>
              </span>
              {path && status.targetAvailable === false && <span className="block text-warn" data-testid="archive-target-unavailable">{t("storage.archive.targetUnavailable", { code: "locationUnavailable" })}</span>}
              {typing && <span className="block pt-1"><TextField mono width="w-80" label={t("storage.archive.location")} value={location.configuredPath ?? ""} placeholder={t("storage.dirs.pathPlaceholder")} disabled={archive.busy} onCommit={async (value) => { if (value.trim() && await archive.setPlace({ path: value.trim(), automatic })) setTyping(false); }} /></span>}
            </span>
          }
          reset={location.configuredPath ? <ResetButton title={t("storage.archive.clear")} disabled={archive.busy} onClick={() => void archive.setPlace({ path: null })} /> : undefined}
        >
          <div className="flex flex-wrap justify-end gap-2">
            {!folderPickBlockedOn(hostId) && <Button disabled={archive.busy} onClick={() => void pick()}>{t("storage.dirs.pick")}</Button>}
            <Button disabled={archive.busy} onClick={() => setTyping((v) => !v)}>{t(typing ? "storage.dirs.typeClose" : "storage.dirs.type")}</Button>
          </div>
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("storage.archive.automatic")} hint={canEnable || automatic ? <><span className="block">{t("storage.archive.automaticHint", { days: status.intervalDays ?? 3 })}</span><span className="block" data-testid="archive-first-batch">{t("storage.archive.firstBatch")}</span></> : t("storage.archive.automaticNeedsPath")} info={t("storage.archive.automaticInfo")}>
          <Toggle checked={automatic} disabled={archive.busy || (!canEnable && !automatic)} label={t("storage.archive.automatic")} onChange={setAutomatic} />
        </SettingRow>
        <SettingRow agents="none" source="host" readOnly label={t("storage.archive.status")} hint={
          <span className="block space-y-0.5" data-testid="archive-status">
            <span className="block" data-state={status.state}>{archiveStateText(tr, status.state)}</span>
            <span className="block">{t("storage.archive.last", { time: last ?? t("storage.archive.never") })}{last && lastAuto && ` · ${t(lastAuto.failedItems ? "storage.archive.lastResultFailed" : "storage.archive.lastResult", { n: lastAuto.totalItems, failed: lastAuto.failedItems })}`}</span>
            {next && <span className="block">{t("storage.archive.next", { time: next })}</span>}
          </span>
        } />
        <SettingRow agents="none" source="host" readOnly label={t("storage.archive.size")} hint={
          <span className="block space-y-0.5" data-testid="archive-size">
            <span className="block tabular-nums">{typeof status.archivedBytes === "number" ? formatBytes(status.archivedBytes, locale) : "—"}</span>
            {!!status.keeperReceipts && <span className="block">{t("storage.archive.keeperIncluded", { n: status.keeperReceipts })}</span>}
          </span>
        } />
        <SettingRow agents="none" source="host" label={t("storage.archive.now")} hint={t("storage.archive.nowHint")}>
          <Button disabled={archive.busy || !ids.length || !!preview || (!!job && job.state !== "finished")} onClick={() => void archive.startPreview(ids)}>{t("storage.archive.preview")}</Button>
        </SettingRow>
        {!ids.length && <Notice tone="info">{t("storage.archive.noneArchived")}</Notice>}
        {preview && (
          <div className="-mx-4 border-t border-border bg-surface-2/30 px-4 py-3 text-xs" data-testid="archive-preview">
            <p className="text-sm">{t("storage.archive.previewSummary", { n: preview.candidateCount, size: formatBytes(preview.totalBytes, locale), blocked: blocked.length })}</p>
            <p className="mt-1 text-subtle">{t("storage.archive.previewTo", { path: preview.location ?? "—" })}</p>
            {blocked.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-subtle">
                {blocked.map((item) => <li key={item.sessionId}>{names.get(item.sessionId) ?? item.sessionId} · {t("unknownCode.with", { words: item.reason || t("storage.archive.blocked"), code: item.code ?? item.status })}</li>)}
              </ul>
            )}
            {!preview.previewId && <p className="mt-2 text-warn">{t(preview.location ? "storage.archive.nothingToMove" : "storage.archive.noLocation")}</p>}
            <div className="mt-2 flex gap-2">
              {preview.previewId && <Button primary disabled={archive.busy} onClick={() => void archive.confirm()}>{t("storage.archive.confirm", { n: preview.candidateCount })}</Button>}
              <Button disabled={archive.busy} onClick={archive.cancelPreview}>{t("storage.archive.cancel")}</Button>
            </div>
          </div>
        )}
        {job && (
          <div className="-mx-4 border-t border-border px-4 py-3 text-xs" data-testid="archive-job" data-state={job.state}>
            <p className="text-sm">{job.state === "finished"
              ? t("storage.archive.jobDone", { moved: job.items.filter((i) => i.status === "moved").length, failed: job.items.filter((i) => i.status === "failed").length, size: formatBytes(job.completedBytes, locale) })
              : t("storage.archive.jobRunning", { done: formatBytes(job.completedBytes, locale), total: formatBytes(job.totalBytes, locale) })}</p>
            {job.items.filter((i) => i.status === "failed").map((i) => <p key={i.sessionId} className="mt-1 text-danger">{names.get(i.sessionId) ?? i.sessionId} · {isArchiveFull([i.reasonCode], i.error) ? t("unknownCode.with", { words: t("storage.archive.full"), code: i.reasonCode ?? ARCHIVE_FULL }) : i.reasonCode ? t("unknownCode.with", { words: i.error || i.reasonCode, code: i.reasonCode }) : i.error}</p>)}
            {job.state === "finished" && <div className="mt-2"><Button onClick={archive.closeJob}>{t("storage.archive.close")}</Button></div>}
          </div>
        )}
        {archive.actionError && <ErrorNote>{refusalText(tr, archive.actionError)}</ErrorNote>}
      </>}
    </Section>
  );
}

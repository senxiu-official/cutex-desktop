// Plain files in a composer draft (shared file transfer 1C): one chip per file with its name, size, progress and state;
// 重试 for a failed one, × removes it from the draft (an unfinished upload is canceled on the host).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../i18n";
import type { FileAttachmentUsage } from "@cutex-desktop/cutex-client";
import { discardUpload, retryUpload, uploadProgress } from "../lib/fileUploads";
import { InfoTip } from "./settings/Form";
import { fileTypeLabel, formatFileSize, type FileUploadView } from "../../../shared/fileUploads";

function stateText(u: FileUploadView, t: (key: MessageKey, params?: Record<string, string | number>) => string): string {
  switch (u.state) {
    case "queued": return t("fileUpload.queued");
    case "hashing": return t("fileUpload.hashing");
    case "uploading": return t("fileUpload.uploading", { percent: Math.floor(Math.min(1, u.confirmedBytes / Math.max(1, u.size)) * 100) });
    case "retrying": return t("fileUpload.retrying");
    case "verifying": return t("fileUpload.verifying");
    case "ready": return t("fileUpload.ready");
    case "failed": return u.errorCode === "sourceChanged" ? t("fileUpload.sourceChanged") : u.errorCode === "unreadable" ? t("fileUpload.unreadable") : t("fileUpload.failed");
  }
}

/** The (i) beside the files: logical usage (what the files count) apart from physical (what the host stores). */
function UsageTip({ usage }: { usage: FileAttachmentUsage | null }) {
  const { t } = useI18n();
  const lines = [t("fileUsage.limits")];
  if (usage?.session) lines.push(usage.session.limitBytes ? t("fileUsage.session", { used: formatFileSize(usage.session.logicalBytes), limit: formatFileSize(usage.session.limitBytes) }) : t("fileUsage.sessionNoLimit", { used: formatFileSize(usage.session.logicalBytes) }));
  if (usage?.host?.logicalBytes != null) lines.push(t("fileUsage.hostLogical", { used: formatFileSize(usage.host.logicalBytes), ...(usage.host.limitBytes ? { limit: formatFileSize(usage.host.limitBytes) } : { limit: "—" }) }));
  if (usage?.host?.physicalBytes != null) lines.push(t("fileUsage.hostPhysical", { used: formatFileSize(usage.host.physicalBytes) }));
  return <InfoTip id="draft-files-usage">{lines.map((line, i) => <span key={i} className="block">{line}</span>)}</InfoTip>;
}

export function DraftFiles({ files, usage = null }: { files: FileUploadView[]; usage?: FileAttachmentUsage | null }) {
  const { t } = useI18n();
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2 pt-1 pb-1.5" data-draft-files="">
      {files.map((u) => {
        const failed = u.state === "failed";
        const busy = !failed && u.state !== "ready";
        const type = fileTypeLabel(u.name, u.mime);
        return (
          <div key={u.id} data-draft-file={u.state} title={failed && u.error ? `${u.name}\n${u.error}` : u.name}
            className={`group relative flex w-64 max-w-full items-center gap-2 overflow-hidden rounded-lg border bg-surface-2 py-1.5 pr-1.5 pl-2 ${failed ? "border-danger/50" : "border-border"}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${failed ? "bg-danger/10 text-danger" : "bg-surface text-muted"}`}>
              <Icon name={failed ? "warning" : "file"} size="sm" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{u.name}</span>
              <span className={`block truncate text-caption ${failed ? "text-danger" : "text-subtle"}`}>
                {[type, formatFileSize(u.size), stateText(u, t)].filter(Boolean).join(" · ")}
              </span>
            </span>
            {failed && u.errorCode !== "unreadable" && (
              <button type="button" className="press rounded p-1 text-muted hover:bg-surface hover:text-foreground" data-tip={t("fileUpload.retry")} aria-label={t("fileUpload.retry")} onClick={() => void retryUpload(u.id)}>
                <Icon name="retry" size="sm" />
              </button>
            )}
            <button type="button" className="press rounded p-1 text-muted hover:bg-surface hover:text-foreground" data-tip={busy ? t("fileUpload.cancel") : t("fileUpload.removeFromDraft")} aria-label={busy ? t("fileUpload.cancel") : t("fileUpload.removeFromDraft")} onClick={() => void discardUpload(u.id)}>
              <Icon name="close" size="sm" />
            </button>
            {busy && (
              <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-border" aria-hidden>
                <span className="block h-full bg-accent transition-[width] duration-200" style={{ width: `${Math.round(uploadProgress(u) * 100)}%` }} />
              </span>
            )}
          </div>
        );
      })}
      <span className="flex items-center self-center" data-draft-files-usage=""><UsageTip usage={usage} /></span>
    </div>
  );
}

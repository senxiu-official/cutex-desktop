// Plain attachments under an owner message (shared file transfer 1C): one card per file with its name, size, type and
// state. 下载 saves the committed bytes to this computer (the 下载 page has 打开); 移除 removes the file from the agent's
// host after the owner confirms in main's native dialog — the card stays, marked 已移除 (the host keeps name / size / type).
import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageFile } from "@cutex-desktop/cutex-client";
import { useI18n } from "../i18n";
import { removeSessionFile, useRemovedFiles } from "../lib/fileUploads";
import { canSaveFile, saveFileAttachment } from "../lib/remoteCopies";
import { useApp } from "../store";
import { fileTypeLabel, formatFileSize } from "../../../shared/fileUploads";

export function MessageFiles({ files, hostId, sessionId, readOnly = false, pending = false }: { files: readonly MessageFile[]; hostId: string; sessionId: string; readOnly?: boolean; pending?: boolean }) {
  const { t } = useI18n();
  const removed = useRemovedFiles(hostId, sessionId);
  const canSave = canSaveFile(hostId);
  return (
    <div className="mt-1.5 flex flex-wrap justify-end gap-2" data-message-files="">
      {files.map((f, i) => {
        const state = f.fileId && removed.includes(f.fileId) ? "removed" : f.state;
        const gone = state !== "available";
        const type = fileTypeLabel(f.name, f.mime);
        const remove = async () => {
          if (!f.fileId) return;
          // Main asks in its own native dialog (named from the host's record of the file), then removes that version.
          try { await removeSessionFile(hostId, sessionId, f.fileId); }
          catch (e) { useApp.getState().notify(t("fileCard.removeFailed", { error: e instanceof Error ? e.message : String(e) }), "error", { hostId, sessionId }); }
        };
        return (
          <div key={f.fileId ?? `${f.name}-${i}`} data-file-card={state} title={f.name}
            className={`flex w-64 max-w-full items-center gap-2 rounded-lg border border-border bg-surface-2 py-1.5 pr-1.5 pl-2 ${gone ? "opacity-70" : ""}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface ${gone ? "text-subtle" : "text-muted"}`}>
              <Icon name="file" size="sm" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-sm ${gone ? "text-muted line-through decoration-border" : ""}`}>{f.name}</span>
              <span className="block truncate text-caption text-subtle">
                {[type, formatFileSize(f.bytes), state === "removed" ? t("fileCard.removed") : state === "unavailable" ? t("fileCard.unavailable") : pending ? t("fileUpload.ready") : null].filter(Boolean).join(" · ")}
              </span>
            </span>
            {!gone && !pending && f.fileId && (
              <>
                <button type="button" className="press rounded p-1 text-muted hover:bg-surface hover:text-foreground disabled:opacity-40" disabled={!canSave}
                  data-tip={canSave ? t("fileCard.download") : t("fileUpload.unsupportedHost")} aria-label={t("fileCard.download")}
                  onClick={() => void saveFileAttachment(hostId, sessionId, f.fileId!, f.name)}>
                  <Icon name="download" size="sm" />
                </button>
                {!readOnly && (
                  <button type="button" className="press rounded p-1 text-muted hover:bg-surface hover:text-danger" data-tip={t("fileCard.remove")} aria-label={t("fileCard.remove")} onClick={() => void remove()}>
                    <Icon name="delete" size="sm" />
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Plain file attachments of composer drafts (shared file transfer v1, 1C). Main owns the uploads (bytes, handles,
// credentials); this store mirrors main's list from `fileUploads` events and offers the actions. A draft's files are the
// uploads of its host + session until the outbox takes them over.
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { FILE_ATTACHMENT_MAX_BYTES, FILE_ATTACHMENTS_PER_MESSAGE, FILE_TRANSFER_BINARY, SESSION_FILE_ATTACHMENTS, type FileAttachmentUsage } from "@cutex-desktop/cutex-client";
import { bridge } from "../bridge";
import type { ExtraInput } from "../../../shared/ipc";
import type { FileUploadRequest, FileUploadView } from "../../../shared/fileUploads";

export { FILE_ATTACHMENT_MAX_BYTES, FILE_ATTACHMENTS_PER_MESSAGE };

export const useFileUploads = create<{ uploads: FileUploadView[]; sent: string[]; removed: string[] }>(() => ({ uploads: [], sent: [], removed: [] }));

const removedKey = (hostId: string, sessionId: string, fileId: string) => `${hostId}\u0000${sessionId}\u0000${fileId}`;
/** Files the owner removed in this run (the card shows 已移除 at once; history says so too once it is read again). */
export function useRemovedFiles(hostId: string, sessionId: string): string[] {
  const removed = useFileUploads((s) => s.removed);
  return useMemo(() => {
    const prefix = `${hostId}\u0000${sessionId}\u0000`;
    return removed.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  }, [removed, hostId, sessionId]);
}
/** 移除文件: main asks in a native dialog; once removed the host makes it unreadable and keeps name / size / type in history. */
export async function removeSessionFile(hostId: string, sessionId: string, fileId: string): Promise<boolean> {
  const removed = await call<boolean>({ kind: "removeAttachment", hostId, sessionId, fileId });
  if (removed) useFileUploads.setState((s) => ({ removed: [...s.removed, removedKey(hostId, sessionId, fileId)] }));
  return removed;
}

/** Files of a message that left the composer: hidden from the draft at once (main drops them when the host accepted it). */
export function markFilesSent(hostId: string, sessionId: string, ids: string[]): void {
  if (!ids.length) return;
  useFileUploads.setState((s) => ({ sent: [...s.sent, ...ids].slice(-200) }));
  void call<void>({ kind: "outbox", hostId, sessionId, ids }).catch(() => {
    // A disconnected bridge may not have handed the files off. The next snapshot reconciles accepted sends.
    useFileUploads.setState((s) => ({ sent: s.sent.filter(id => !ids.includes(id)) }));
  });
}

let subscribed = false;
function subscribe(): void {
  if (subscribed) return;
  subscribed = true;
  bridge.on("fileUploads", (uploads) => useFileUploads.setState({ uploads }));
  void call<FileUploadView[]>({ kind: "list" }).then((uploads) => useFileUploads.setState({ uploads })).catch(() => {});
}

function call<T>(request: FileUploadRequest): Promise<T> {
  if (!bridge.shell?.fileUploads) return Promise.reject(new Error("file uploads unavailable"));
  return bridge.shell.fileUploads<T>(request);
}

/** The host can take plain files (both the data plane and the attachment use of it). */
export function hostTakesFiles(features: ReadonlySet<string>): boolean {
  return features.has(FILE_TRANSFER_BINARY) && features.has(SESSION_FILE_ATTACHMENTS);
}

/** This draft's files, in the order they were added. */
export function useDraftFiles(hostId: string, sessionId: string): FileUploadView[] {
  subscribe();
  const uploads = useFileUploads((s) => s.uploads);
  const sent = useFileUploads((s) => s.sent);
  return useMemo(() => uploads.filter((u) => u.hostId === hostId && u.sessionId === sessionId && !sent.includes(u.id)), [uploads, sent, hostId, sessionId]);
}

/** 附加文件 (main's dialog). Returns what was added; over-limit files come back failed (tooLarge) and are not kept. */
export async function pickFiles(hostId: string, sessionId: string): Promise<FileUploadView[]> {
  subscribe();
  return call<FileUploadView[]>({ kind: "pick", hostId, sessionId });
}

/** Dropped / pasted files (only real files with a path on this computer). */
export async function addFiles(hostId: string, sessionId: string, files: File[]): Promise<FileUploadView[]> {
  subscribe();
  if (!bridge.shell?.addFiles) throw new Error("file uploads unavailable");
  return bridge.shell.addFiles(hostId, sessionId, files);
}

export const retryUpload = (id: string) => call<void>({ kind: "retry", id });
export const discardUpload = (id: string) => call<void>({ kind: "discard", id });

/** The message's file items (main resolves them to committed ids). */
export function fileInputItems(files: readonly FileUploadView[]): ExtraInput[] {
  return files.map((f) => ({ type: "cutexFileUpload", id: f.id, name: f.name, size: f.size, mime: f.mime }));
}

/** Progress of one upload, 0..1 (hashing counts as the first fifth). */
export function uploadProgress(u: FileUploadView): number {
  if (u.state === "ready") return 1;
  if (u.size === 0) return u.state === "hashing" ? 0.1 : 0.2;
  if (u.state === "hashing" || u.state === "queued") return 0.2 * (u.hashedBytes / u.size);
  return 0.2 + 0.8 * Math.min(1, u.confirmedBytes / u.size);
}

/** Whether the draft can be sent: every file ready (failed / uploading ones hold the send). */
export function draftFilesReady(files: readonly FileUploadView[]): boolean {
  return files.every((f) => f.state === "ready");
}

/** Usage for the composer's (i): read when the draft's ready files change (null: the host does not say). */
export function useFileUsage(hostId: string, sessionId: string, files: readonly FileUploadView[], enabled: boolean): FileAttachmentUsage | null {
  const [usage, setUsage] = useState<FileAttachmentUsage | null>(null);
  const ready = files.filter((f) => f.state === "ready").length;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    call<FileAttachmentUsage | null>({ kind: "usage", hostId, sessionId }).then((u) => { if (alive) setUsage(u); }, () => { if (alive) setUsage(null); });
    return () => { alive = false; };
  }, [hostId, sessionId, ready, enabled]);
  return enabled ? usage : null;
}

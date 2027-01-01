// The composer's plain file attachments (shared file transfer v1, 1C): one FileUploadManager for the app, bound to each
// host's connection; the renderer asks through the shell channel and hears `fileUploads` events. Paths come only from
// main's own file dialog or from preload (the path of a File the owner dropped / pasted, never renderer text).
import * as path from "node:path";
import { FILE_ATTACHMENTS_PER_MESSAGE } from "@cutex-desktop/cutex-client";
import type { HostManager } from "./hosts";
import { FileUploadManager } from "./fileUploads";
import { MAX_FILE_SELECTION, type FileUploadRequest, type FileUploadView } from "../shared/fileUploads";

/** The request as main receives it: preload adds `paths` for dropped / pasted files. */
export type FileUploadShellRequest = FileUploadRequest | { kind: "addPaths"; hostId: string; sessionId: string; paths: string[] };

let current: FileUploadManager | null = null;

/** daemon.submit: the committed files of a message (all ready, this host / session), in order. */
export function fileAttachmentsForSubmit(hostIdentity: string, sessionId: string, ids: string[]): { fileId: string }[] {
  if (!ids.length) return [];
  if (!current) throw new Error("file_attachment_not_ready");
  return current.forSubmit(hostIdentity, sessionId, ids, hostIdentityOf);
}
/** daemon.submit after the host accepted the message. */
export function fileAttachmentsSent(ids: string[]): void {
  current?.sent(ids);
}

let hostIdentityOf: (hostId: string) => string | null = () => null;

export function createFileUploads(getHosts: () => HostManager | null, emit: (views: FileUploadView[]) => void, pickFiles: () => Promise<string[]>, confirmRemove?: (file: { name: string; size: string }) => Promise<boolean>) {
  hostIdentityOf = (hostId) => {
    const state = getHosts()?.connection(hostId)?.daemon.currentState;
    return state?.kind === "connected" ? state.hostId : null;
  };
  const manager = new FileUploadManager({
    emit,
    ...(confirmRemove ? { confirmRemove } : {}),
    async connect(hostId) {
      const conn = getHosts()?.connection(hostId);
      const state = conn?.daemon.currentState;
      if (!conn || state?.kind !== "connected") throw new Error("host unavailable");
      const generation = conn.daemon.generation, identity = state.hostId;
      const check = () => {
        const now = getHosts()?.connection(hostId);
        if (now !== conn || conn.daemon.generation !== generation || conn.daemon.currentState.kind !== "connected") throw new Error("host connection changed");
      };
      const client = await conn.daemon.fileTransferClient(check);
      return { client, hostIdentity: identity, check };
    },
  });
  current = manager;
  const ids = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
  return {
    manager,
    async request(request: FileUploadShellRequest): Promise<unknown> {
      if (!request || typeof request !== "object") throw new Error("invalid file upload request");
      switch (request.kind) {
        case "list": return manager.list();
        case "pick": {
          if (!ids(request.hostId) || !ids(request.sessionId)) throw new Error("invalid file upload request");
          const paths = await pickFiles();
          if (paths.length > MAX_FILE_SELECTION) throw new Error("file_selection_too_many");
          return paths.length ? manager.add(request.hostId, request.sessionId, paths) : [];
        }
        case "addPaths": {
          if (!ids(request.hostId) || !ids(request.sessionId) || !Array.isArray(request.paths)) throw new Error("invalid file upload request");
          if (request.paths.length > MAX_FILE_SELECTION) throw new Error("file_selection_too_many");
          const paths = request.paths.filter((p): p is string => typeof p === "string" && path.isAbsolute(p));
          return manager.add(request.hostId, request.sessionId, paths);
        }
        case "outbox":
          if (!ids(request.hostId) || !ids(request.sessionId) || !Array.isArray(request.ids) || request.ids.length > FILE_ATTACHMENTS_PER_MESSAGE || !request.ids.every(ids)) throw new Error("invalid file upload request");
          manager.moveToOutbox(request.hostId, request.sessionId, request.ids);
          return;
        case "retry": manager.retry(request.id); return;
        case "discard": await manager.discard(request.id); return;
        case "removeAttachment":
          if (!ids(request.hostId) || !ids(request.sessionId) || !ids(request.fileId)) throw new Error("invalid file upload request");
          return manager.removeAttachment(request.hostId, request.sessionId, request.fileId);
        case "usage":
          if (!ids(request.hostId) || !ids(request.sessionId)) throw new Error("invalid file upload request");
          return manager.usage(request.hostId, request.sessionId);
        default: throw new Error("unknown file upload request");
      }
    },
  };
}

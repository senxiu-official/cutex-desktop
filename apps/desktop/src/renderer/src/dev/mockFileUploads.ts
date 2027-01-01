// Mock main for plain file attachments (shared file transfer 1C): uploads that hash, send and verify on timers, so the
// composer's chips move like the real ones. `?files` seeds Eva's draft with an uploading, a ready and a failed file and
// adds a message with two file cards (one removed) to her history; `?bigFile` makes 上传文件 pick a 1.5 GiB file too.
import { FILE_ATTACHMENT_MAX_BYTES, FILE_ATTACHMENTS_PER_MESSAGE, type FileAttachmentUsage } from "@cutex-desktop/cutex-client";
import { MAX_FILE_SELECTION, mimeOfName, safeFileName, type FileUploadRequest, type FileUploadView } from "../../../shared/fileUploads";

const QUERY = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
export const FILES_SCENE = QUERY.has("files");
const MiB = 1024 * 1024;

let uploads: FileUploadView[] = [];
let emit: (views: FileUploadView[]) => void = () => {};
let seq = 0;
const timers = new Map<string, ReturnType<typeof setInterval>>();
const set = (id: string, patch: Partial<FileUploadView>) => {
  uploads = uploads.map((u) => (u.id === id ? { ...u, ...patch } : u));
  emit(uploads.map((u) => ({ ...u })));
};

function run(id: string, frozenAt?: number) {
  const u = uploads.find((x) => x.id === id);
  if (!u) return;
  // A large file moves slowly enough to see; `frozenAt` holds a seeded one at that fraction (screenshots).
  const step = Math.max(256 * 1024, Math.round(u.size / 40));
  set(id, { state: "hashing", hashedBytes: 0 });
  const timer = setInterval(() => {
    const now = uploads.find((x) => x.id === id);
    if (!now) return void clearInterval(timer);
    if (frozenAt !== undefined && now.confirmedBytes >= frozenAt * now.size) { clearInterval(timer); return; }
    if (now.state === "hashing") {
      const hashed = Math.min(now.size, now.hashedBytes + step * 4);
      set(id, hashed >= now.size ? { hashedBytes: now.size, state: "uploading" } : { hashedBytes: hashed });
    } else if (now.state === "uploading") {
      const sent = Math.min(now.size, now.confirmedBytes + step);
      set(id, sent >= now.size ? { confirmedBytes: now.size, state: "verifying" } : { confirmedBytes: sent });
    } else if (now.state === "verifying") {
      clearInterval(timer);
      set(id, { state: "ready", fileId: `mock-file-${id}` });
    }
  }, 150);
  timers.set(id, timer);
}

function add(hostId: string, sessionId: string, files: { name: string; size: number }[]): FileUploadView[] {
  const out: FileUploadView[] = [];
  for (const f of files) {
    const name = safeFileName(f.name);
    const view: FileUploadView = { id: `mock-up-${++seq}`, hostId, sessionId, name, size: f.size, mime: mimeOfName(name), state: "queued", hashedBytes: 0, confirmedBytes: 0, fileId: null, error: null, errorCode: null };
    if (f.size > FILE_ATTACHMENT_MAX_BYTES) { out.push({ ...view, state: "failed", error: "tooLarge", errorCode: "tooLarge" }); continue; }
    if (uploads.filter(u => u.hostId === hostId && u.sessionId === sessionId).length >= FILE_ATTACHMENTS_PER_MESSAGE) {
      out.push({ ...view, state: "failed", error: "tooMany", errorCode: "tooMany" });
      continue;
    }
    uploads = [...uploads, view];
    out.push(view);
    queueMicrotask(() => run(view.id));
  }
  emit(uploads.map((u) => ({ ...u })));
  return out;
}

let seeded = false;
/** `?files`: Eva's draft as the screenshots show it. */
export function seedMockFiles(hostId: string, onEmit: (views: FileUploadView[]) => void) {
  emit = onEmit;
  if (!FILES_SCENE || seeded) return;
  seeded = true;
  const base: Omit<FileUploadView, "id" | "name" | "size" | "mime" | "state"> = { hostId, sessionId: "eva", hashedBytes: 0, confirmedBytes: 0, fileId: null, error: null, errorCode: null };
  uploads = [
    { ...base, id: "mock-up-seed-1", name: "rnaseq-counts-2026Q4.tar.gz", size: 612 * MiB, mime: "application/gzip", state: "uploading" as const, hashedBytes: 612 * MiB, confirmedBytes: Math.round(0.42 * 612 * MiB) },
    { ...base, id: "mock-up-seed-2", name: "thesis-draft-v3.pdf", size: 3.4 * MiB, mime: "application/pdf", state: "ready" as const, hashedBytes: 3.4 * MiB, confirmedBytes: 3.4 * MiB, fileId: "mock-file-thesis" },
    { ...base, id: "mock-up-seed-3", name: "lab-notes.docx", size: 820 * 1024, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", state: "failed" as const, error: "connection lost (mock)", errorCode: "file_transfer_expired" },
  ].map((u): FileUploadView => ({ ...u, size: Math.round(u.size), hashedBytes: Math.round(u.hashedBytes), confirmedBytes: Math.round(u.confirmedBytes) }));
  emit(uploads.map((u) => ({ ...u })));
}

/** Eva's history: a message with two plain attachments, the second removed by the owner. */
export function mockFilesMessage() {
  const line = (name: string, bytes: number, mime: string, ref: string) => `cutex_file_attachment_v1 ${JSON.stringify({ name, bytes, mime, path: `/home/sam/.cutex/sessions/eva/inbox/${ref}/${name}`, ref: `cutex:file/${ref}` })}`;
  return {
    type: "userMessage", id: "u-files",
    content: [{ type: "text", text: `这是上周的测序结果和审稿意见，帮我对一下哪些图要重画。\n${line("review-comments.pdf", 642819, "application/pdf", "f-review")}\n${line("figures-r5.zip", 48_211_456, "application/zip", "f-figures")}` }],
    fileAttachments: [
      { fileId: "f-review", name: "review-comments.pdf", bytes: 642819, mime: "application/pdf", state: "available" },
      { fileId: "f-figures", name: "figures-r5.zip", bytes: 48_211_456, mime: "application/zip", state: "removed" },
    ],
  };
}

const removedMock = new Set<string>();
export async function mockFileUploadRequest(request: FileUploadRequest): Promise<unknown> {
  switch (request.kind) {
    case "list": return uploads.map((u) => ({ ...u }));
    case "outbox":
      uploads = uploads.filter(u => u.hostId !== request.hostId || u.sessionId !== request.sessionId || !request.ids.includes(u.id));
      emit(uploads.map(u => ({ ...u })));
      return;
    case "pick": return add(request.hostId, request.sessionId, [{ name: "experiment-plan.pdf", size: 2.1 * MiB }, ...(QUERY.has("bigFile") ? [{ name: "raw-reads.fastq.gz", size: 1.5 * 1024 * MiB }] : [])].map((f) => ({ ...f, size: Math.round(f.size) })));
    case "retry": {
      const u = uploads.find((x) => x.id === request.id);
      if (u?.state === "failed") { set(u.id, { state: "queued", error: null, errorCode: null, confirmedBytes: 0 }); run(u.id); }
      return;
    }
    case "discard":
      clearInterval(timers.get(request.id));
      uploads = uploads.filter((u) => u.id !== request.id);
      emit(uploads.map((u) => ({ ...u })));
      return;
    case "removeAttachment":
      // Main's native dialog in the app; the preview uses the browser's.
      if (!window.confirm(`从主机上移除这个文件？（mock：桌面里是系统对话框）`)) return false;
      removedMock.add(request.fileId);
      return true;
    case "usage": {
      const draft = uploads.filter((u) => u.sessionId === request.sessionId && u.state === "ready").reduce((s, u) => s + u.size, 0);
      const usage: FileAttachmentUsage = {
        session: { logicalBytes: 48_854_275 + draft, limitBytes: 4 * 1024 * MiB },
        host: { logicalBytes: 1_830 * MiB + draft, physicalBytes: 1_214 * MiB, limitBytes: 20 * 1024 * MiB, stagingBytes: 257 * MiB, stagingLimitBytes: 4 * 1024 * MiB },
      };
      return usage;
    }
  }
}

/** Dropped / pasted File objects (the mock has no paths: their names and sizes). */
export async function mockAddFiles(hostId: string, sessionId: string, files: File[]): Promise<FileUploadView[]> {
  if (files.length > MAX_FILE_SELECTION) throw new Error("file_selection_too_many");
  return add(hostId, sessionId, files.map((f) => ({ name: f.name || "file", size: f.size })));
}

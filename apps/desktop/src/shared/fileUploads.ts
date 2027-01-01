// Plain file attachments in the composer (shared file transfer v1, 1C): what main tells the renderer about an upload,
// and the requests the renderer may make. No bytes, paths or credentials cross this boundary; a dropped / pasted file is
// named by the path preload resolves from the File object itself.

/** Per selection, separate from the combined limit for one message. */
export const MAX_FILE_SELECTION = 64;
export const MAX_IMAGE_SELECTION = 10;

export type FileUploadState = "queued" | "hashing" | "uploading" | "retrying" | "verifying" | "ready" | "failed";

export interface FileUploadView {
  id: string;
  hostId: string;
  sessionId: string;
  name: string;
  size: number;
  mime: string;
  state: FileUploadState;
  /** Bytes read for the whole-file SHA-256 (the first pass). */
  hashedBytes: number;
  /** Bytes the host confirmed. */
  confirmedBytes: number;
  /** The committed attachment (state ready). */
  fileId: string | null;
  /** tooLarge / unreadable / sourceChanged, or the host's error code; `error` is the text. */
  error: string | null;
  errorCode: string | null;
}

export type FileUploadRequest =
  | { kind: "list" }
  | { kind: "pick"; hostId: string; sessionId: string }
  | { kind: "outbox"; hostId: string; sessionId: string; ids: string[] }
  | { kind: "retry"; id: string }
  | { kind: "discard"; id: string }
  | { kind: "removeAttachment"; hostId: string; sessionId: string; fileId: string }
  /** Logical apart from physical usage (null: the host does not say). */
  | { kind: "usage"; hostId: string; sessionId: string };

const MIME: Record<string, string> = {
  pdf: "application/pdf", zip: "application/zip", gz: "application/gzip", tgz: "application/gzip", tar: "application/x-tar", "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar", txt: "text/plain", md: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values", json: "application/json",
  xml: "application/xml", html: "text/html", htm: "text/html", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", mp3: "audio/mpeg", wav: "audio/wav", mp4: "video/mp4", mov: "video/quicktime", py: "text/x-python",
  ts: "text/plain", js: "text/javascript", rs: "text/plain", log: "text/plain", yaml: "application/yaml", yml: "application/yaml", apk: "application/vnd.android.package-archive",
};

/** Type by extension; unknown → application/octet-stream (the host decides what it records). */
export function mimeOfName(name: string): string {
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();
  return (ext && MIME[ext]) || "application/octet-stream";
}

/** A display name without separators, control characters or Windows device names (the host cleans it again). */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  let out = name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").replace(/^[. ]+|[. ]+$/g, "").slice(0, 200);
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(out)) out = `_${out}`;
  return out || "file";
}

/** 1.2 MB / 340 KB / 12 B (decimal units; the composer and the file card). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1000, u = 0;
  while (v >= 1000 && u < units.length - 1) { v /= 1000; u++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

/** Short type label for a card (PDF, ZIP, …; else the extension, else 文件). */
export function fileTypeLabel(name: string, mime: string): string | null {
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1];
  if (ext) return ext.toUpperCase();
  const sub = /^[a-z]+\/([a-z0-9.+-]+)$/i.exec(mime)?.[1];
  return sub && sub !== "octet-stream" ? sub.toUpperCase() : null;
}

import type { FsFile } from "../../../../shared/ipc";

// A preview holds one text window. Keep byte boundaries for Back, never the previous file contents.
export const TEXT_WINDOW_BYTES = 256 * 1024;

export interface FileCursor {
  offsets: readonly number[];
  revision: string;
  modifiedAt: string;
  size: number;
}

export const byteOffset = (cursor: FileCursor | null) => cursor?.offsets.at(-1) ?? 0;

export function validWindow(file: FsFile, cursor: FileCursor | null): boolean {
  const offset = byteOffset(cursor);
  if (cursor && (file.offset !== offset || file.revision !== cursor.revision || file.modifiedAt !== cursor.modifiedAt || file.size !== cursor.size || file.encoding !== "utf8")) return false;
  if (file.offset === undefined) return true; // A host without windowed reads.
  if (file.offset !== offset) return false;
  if (file.encoding !== "utf8") return true;
  const bytes = new TextEncoder().encode(file.content).byteLength;
  return file.truncated ? bytes > 0 && offset + bytes < file.size : offset + bytes === file.size;
}

export function nextWindow(file: FsFile, cursor: FileCursor | null): FileCursor | null {
  if (!file.truncated || file.encoding !== "utf8" || file.offset === undefined || !file.revision) return null;
  const next = file.offset + new TextEncoder().encode(file.content).byteLength;
  if (next <= file.offset || next >= file.size) return null;
  return { offsets: [...(cursor?.offsets ?? [0]), next], revision: file.revision, modifiedAt: file.modifiedAt, size: file.size };
}

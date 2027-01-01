// 「读者」 on an artifact (owner-approved 2026-12-11; capability artifact-version-notices): who read which version and
// when (`GET /v2/artifact-store/{id}/readers`), per version whether the readers of older versions were told about it
// (the version's `notifiedAt`), and 「通知读过的人」 (`POST …/versions/{n}/notify-readers`) for a version whose
// older-version readers were not. A host without the capability shows nothing new. Pure, so tests and the view agree.
import type { ArtifactDetail, ArtifactRead } from "../../../../shared/artifactStore";

export const ARTIFACT_VERSION_NOTICES_FEATURE = "artifact-version-notices";

/** A reader's newest read of one version. */
export interface ArtifactReader {
  sessionId: string;
  version: number;
  readAt: string;
}

/** Each reader's newest read per version (cutex logs every read). */
export function readersFrom(reads: readonly ArtifactRead[]): ArtifactReader[] {
  const newest = new Map<string, ArtifactReader>();
  for (const r of reads) {
    if (!r.readerSessionId || typeof r.version !== "number" || typeof r.readAt !== "string") continue;
    const key = JSON.stringify([r.readerSessionId, r.version]);
    const prev = newest.get(key);
    if (!prev || r.readAt > prev.readAt) newest.set(key, { sessionId: r.readerSessionId, version: r.version, readAt: r.readAt });
  }
  return [...newest.values()];
}

/**
 * Readers whose newest read is older than `version`: the ones a notice for `version` would reach. Each reader counts
 * once, by the newest version they read.
 */
export function olderReaders(readers: readonly ArtifactReader[], version: number): ArtifactReader[] {
  const newest = new Map<string, ArtifactReader>();
  for (const r of readers) {
    const prev = newest.get(r.sessionId);
    if (!prev || r.version > prev.version) newest.set(r.sessionId, r);
  }
  return [...newest.values()].filter((r) => r.version < version);
}

export type NotifyState =
  | { kind: "ready"; count: number }
  /** Sent: cutex processed the notice at `at`. */
  | { kind: "sent"; at: string }
  /** Requested here, cutex has not processed it yet. */
  | { kind: "pending" }
  | { kind: "none" };

/** Whether 「通知读过的人」 can be sent for `version`, and why not. `requested`: this window asked already. */
export function notifyState(detail: ArtifactDetail, readers: readonly ArtifactReader[], version: number, requested = false): NotifyState {
  const at = detail.versions.find((v) => v.version === version)?.notifiedAt;
  if (typeof at === "string" && at) return { kind: "sent", at };
  if (requested) return { kind: "pending" };
  const count = olderReaders(readers, version).length;
  return count ? { kind: "ready", count } : { kind: "none" };
}

/** The readers of one version, newest first. */
export function readersOfVersion(readers: readonly ArtifactReader[], version: number): ArtifactReader[] {
  return readers.filter((r) => r.version === version).sort((a, b) => (a.readAt < b.readAt ? 1 : a.readAt > b.readAt ? -1 : 0));
}

/** A reader's name: the agent's display name, else the raw session id (the owner sees what cutex logged). */
export function readerName(sessionId: string, nameOf: (id: string) => string | null | undefined): { name: string; raw: boolean } {
  const name = nameOf(sessionId);
  return name ? { name, raw: false } : { name: sessionId, raw: true };
}

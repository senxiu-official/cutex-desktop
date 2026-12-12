// A link pinned to an older artifact version (owner-approved 2026-12-11): 「这是 v1，最新是 v3」 with 打开最新版; @latest
// shows nothing extra. The 读者 tab (capability artifact-version-notices, cutex 9433988b): each reader's newest read per
// version, per-version `notifiedAt`, and 「通知读过的人」 only while readers of older versions were not notified.
import { describe, expect, it } from "vitest";
import { artifactNotifyVersion, artifactReadersQuery, ARTIFACT_READERS_PAGE, type ArtifactDetail, type ArtifactRead } from "../src/shared/artifactStore";
import { notifyState, olderReaders, readerName, readersFrom, readersOfVersion } from "../src/renderer/src/modules/artifacts/readerLog";
import { isOldVersion } from "../src/renderer/src/modules/artifacts/model";
import { zhCN } from "../src/renderer/src/modules/artifacts/i18n";
import { en } from "../src/renderer/src/modules/artifacts/i18n.en";

const read = (sequence: number, readerSessionId: string, version: number, minutesAgo: number): ArtifactRead =>
  ({ sequence, readerSessionId, version, readAt: new Date(Date.UTC(2026, 11, 11, 12, 0) - minutesAgo * 60_000).toISOString() });
const detail = (notified: Record<number, string> = {}): ArtifactDetail => ({
  artifact: { latestVersion: 3 } as ArtifactDetail["artifact"],
  versions: [3, 2, 1].map((version) => ({ version, ...(notified[version] ? { notifiedAt: notified[version] } : {}) }) as ArtifactDetail["versions"][number]),
});
const READS = [read(6, "eva", 3, 6), read(5, "writer", 2, 30), read(4, "lead", 2, 38), read(3, "lead", 2, 39), read(2, "cutex.7c1e", 1, 150), read(1, "helper", 1, 170)];

describe("pinned older version", () => {
  it("is old only when pinned below the latest", () => {
    expect(isOldVersion(1, 3)).toBe(true);
    expect(isOldVersion(3, 3)).toBe(false);
    expect(isOldVersion("latest", 3)).toBe(false);
  });
  it("reads 「这是 v1，最新是 v3」 and 打开最新版", () => {
    expect(zhCN["artifacts.oldBanner"].replace("{n}", "1").replace("{latest}", "3")).toBe("这是 v1，最新是 v3");
    expect(zhCN["artifacts.showLatest"]).toBe("打开最新版");
    expect(en["artifacts.oldBanner"].replace("{n}", "1").replace("{latest}", "3")).toBe("This is v1; the latest is v3");
  });
});

describe("readers", () => {
  const readers = readersFrom(READS);
  it("keeps each reader's newest read per version", () => {
    expect(readers.filter((r) => r.sessionId === "lead")).toEqual([{ sessionId: "lead", version: 2, readAt: READS[2]!.readAt }]);
    expect(readersOfVersion(readers, 1).map((r) => r.sessionId)).toEqual(["cutex.7c1e", "helper"]);
  });

  it("older readers count each agent once, by the newest version they read", () => {
    expect(olderReaders(readers, 3).map((r) => r.sessionId).sort()).toEqual(["cutex.7c1e", "helper", "lead", "writer"]);
    expect(olderReaders([...readers, { sessionId: "helper", version: 3, readAt: READS[0]!.readAt }], 3).map((r) => r.sessionId)).not.toContain("helper");
    expect(olderReaders(readers, 1)).toEqual([]);
  });

  it("notify: ready with older readers; sent once cutex set notifiedAt; pending after a request; none without older readers", () => {
    expect(notifyState(detail(), readers, 3)).toEqual({ kind: "ready", count: 4 });
    expect(notifyState(detail({ 3: "2026-12-11T12:00:00Z" }), readers, 3)).toEqual({ kind: "sent", at: "2026-12-11T12:00:00Z" });
    expect(notifyState(detail(), readers, 3, true)).toEqual({ kind: "pending" });
    expect(notifyState(detail(), readers, 1)).toEqual({ kind: "none" });
    expect(notifyState(detail({ 1: "2026-12-11T12:00:00Z" }), readers, 1).kind).toBe("sent");
  });

  it("names agents; the raw session id only when the name is unknown", () => {
    const names = new Map([["eva", "Eva"]]);
    expect(readerName("eva", (id) => names.get(id))).toEqual({ name: "Eva", raw: false });
    expect(readerName("cutex.7c1e", (id) => names.get(id))).toEqual({ name: "cutex.7c1e", raw: true });
  });
});

describe("main-side request checks", () => {
  it("readers: 200 per page, a positive cursor only", () => {
    expect(artifactReadersQuery(undefined)).toEqual({ limit: ARTIFACT_READERS_PAGE });
    expect(artifactReadersQuery(null)).toEqual({ limit: 200 });
    expect(artifactReadersQuery(42)).toEqual({ limit: 200, cursor: 42 });
    for (const bad of [0, -1, 1.5, "3", Number.NaN]) expect(() => artifactReadersQuery(bad)).toThrow();
  });
  it("notify: a pinned version number, never latest", () => {
    expect(artifactNotifyVersion(3)).toBe(3);
    for (const bad of ["latest", 0, 2.5, "3"]) expect(() => artifactNotifyVersion(bad)).toThrow();
  });
});

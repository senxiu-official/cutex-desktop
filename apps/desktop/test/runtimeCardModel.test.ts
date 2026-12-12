import { describe, expect, it } from "vitest";
import { cleanupView, shortRound, versionUses } from "../src/renderer/src/modules/runtimes/runtimeCardModel";
import type { InstalledRuntime, RuntimePruneVersion } from "../src/shared/runtimes";

const rt = (release: string, o: Partial<InstalledRuntime> & { activeCount?: number; archivedCount?: number } = {}) => ({
  release, version: release, sha256Prefix: release, path: `/r/${release}`, selected: false, missing: false, verificationPending: false,
  cliVersion: null, sdkVersion: null, agentCount: (o.activeCount ?? 0) + (o.archivedCount ?? 0), agents: [], activeAgentCount: null, archivedAgentCount: null,
  activeCount: 0, archivedCount: 0, activeAgents: [], ...o,
}) as unknown as InstalledRuntime & { activeCount: number; archivedCount: number; activeAgents: [] };

const pv = (id: string, canPrune: boolean, bytes: number, bytesEstimated = false) =>
  ({ id, kind: "claude", release: id, version: id, displayVersion: id, bytes, bytesEstimated, canPrune, blockedReasons: canPrune ? [] : ["selected"] }) as unknown as RuntimePruneVersion;

describe("runtime card model", () => {
  it("shortens every runtime's version to its round", () => {
    expect(shortRound("0.172.0-r76")).toBe("r76");
    expect(shortRound("2.1.337-r70")).toBe("r70");
    expect(shortRound("claude-r64")).toBe("r64");
    expect(shortRound("dsh-r6")).toBe("r6");
    expect(shortRound("antigravity")).toBe("antigravity");
  });

  it("lists the current version first, then older versions active agents use, newest first", () => {
    const uses = versionUses([
      rt("0.1-r48", { activeCount: 1 }),
      rt("0.1-r50", { selected: true, activeCount: 8 }),
      rt("0.1-r49", { activeCount: 3, archivedCount: 2 }),
      rt("0.1-r40", { archivedCount: 4 }),
      rt("0.1-r47", { missing: true, archivedCount: 1 }),
      rt("0.1-r30"),
    ], (r) => r.release);
    expect(uses.map((u) => u.short)).toEqual(["r50", "r49", "r48", "r47"]);
    expect(uses[0]).toMatchObject({ current: true, active: 8 });
    expect(uses[1]).toMatchObject({ active: 3, archived: 2 });
    expect(uses[3]).toMatchObject({ missing: true, active: 0 });
  });

  it("keeps the current version even with no agents on it", () => {
    expect(versionUses([rt("x-r2", { selected: true })], (r) => r.release).map((u) => u.short)).toEqual(["r2"]);
  });

  it("splits the cleanup plan and marks an estimated total", () => {
    const c = cleanupView([pv("a", true, 100), pv("b", true, 0), pv("c", false, 50)]);
    expect(c.candidates.map((v) => v.id)).toEqual(["a", "b"]);
    expect(c.kept.map((v) => v.id)).toEqual(["c"]);
    expect(c.bytes).toBe(100);
    expect(c.estimated).toBe(true);
    expect(cleanupView([pv("a", true, 100)]).estimated).toBe(false);
  });
});

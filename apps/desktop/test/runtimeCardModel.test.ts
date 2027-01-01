import { describe, expect, it } from "vitest";
import type { HostSetup } from "../src/renderer/src/lib/runtimeSetupStore";
import { canUseRuntimeSetup, cleanupView, keptRefs, keptWho, roundOfBuild, runtimeSetupDecision, shortRound, upgradeFirstKey, upgradeHeld, versionUses, type VersionUse } from "../src/renderer/src/modules/runtimes/runtimeCardModel";
import { runtimePruneReasonWords, shownPruneReasons } from "../src/renderer/src/lib/runtimePruneView";
import { zhCN } from "../src/renderer/src/modules/runtimes/i18n";
import { readComponentsList } from "../src/shared/components";
import { readRuntimeSetup } from "../src/shared/runtimeSetup";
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
    expect(c.rest).toBe(0);
  });

  // audit3 review P3: one cleanup request names at most 100; the panel lists and deletes the first 100 and says the rest.
  it("lists the first 100 that can go and counts the rest", () => {
    const c = cleanupView([...Array.from({ length: 101 }, (_, i) => pv(`v${i}`, true, 1)), pv("kept", false, 1)]);
    expect([c.candidates.length, c.rest, c.kept.length]).toEqual([100, 1, 1]);
    expect(c.candidates[99]!.id).toBe("v99");
  });
});

describe("runtime card public setup fallback", () => {
  const name = "antigravity-runtime";
  const version = "antigravity-r10";
  const entry = (view: unknown): HostSetup => ({
    setup: readRuntimeSetup(view), byChoice: {}, detected: {}, error: null, pending: null, refusal: null, autoRefreshed: false,
  });

  it("keeps the normal route for a release manifest offer and avoids private kits", () => {
    const list = readComponentsList({
      managed: true, installFrom: "release", components: [{ name, state: "notInManifest", supported: true }],
    });
    const component = list.components[0]!;
    expect(canUseRuntimeSetup(list, component)).toBe(true);
    expect(canUseRuntimeSetup(list, { ...component, available: version })).toBe(false);
    expect(canUseRuntimeSetup({ ...list, installFrom: "source-only" }, component)).toBe(false);
    const kit = readComponentsList({ ...list, components: [{ ...component, index: { source: "privateKit" } }] });
    expect(canUseRuntimeSetup(kit, kit.components[0])).toBe(false);
  });

  it("uses only the explicit installable recommendation returned by setup", () => {
    const setup = (recommendedVersion: string | null, installable: boolean, status = "ready") => entry({
      managed: true, index: { status }, components: [{ name, installable, recommendedVersion, versions: [{ version, installable: true }] }],
    });
    expect(runtimeSetupDecision(setup(version, true), name).action).toEqual({ kind: "setupInstall", version });
    expect(runtimeSetupDecision(setup(null, true), name).action).toEqual({ kind: "setupRefresh" });
    expect(runtimeSetupDecision(setup(version, false), name).action).toEqual({ kind: "setupRefresh" });
    expect(runtimeSetupDecision(setup(version, true, "unavailable"), name).action).toEqual({ kind: "setupRefresh" });
  });

  it("keeps the refresh error code and only routes to backend updates when explicitly required", () => {
    const failed = entry({
      managed: true, index: { status: "unavailable" },
      indexOperation: { id: "refresh", action: "indexCheck", state: "failed", errorCode: "component_index_failed", error: "Signature check failed" },
      components: [{ name, reasonCode: "component_index_unavailable" }],
    });
    expect(runtimeSetupDecision(failed, name)).toEqual({
      action: { kind: "setupRefresh" }, reason: { code: "component_index_failed", message: "Signature check failed" },
    });
    const setup = (reasonCode: string) => entry({ managed: true, index: { status: "ready" }, components: [{ name, reasonCode }] });
    expect(runtimeSetupDecision(setup("component_not_offered"), name).action.kind).toBe("setupRefresh");
    expect(runtimeSetupDecision(setup("component_requires_cutex_update"), name).action.kind).toBe("backend");
  });

  it("keeps the original view action if setup is unavailable or the setup host is unmanaged", () => {
    expect(runtimeSetupDecision({ ...entry({}), setup: null }, name)).toEqual({
      action: { kind: "view" }, reason: { code: "runtime_setup_unavailable" },
    });
    expect(runtimeSetupDecision(entry({ managed: false }), name)).toEqual({
      action: { kind: "view" }, reason: { code: "unmanaged_install" },
    });
  });
});

// Owner 2026-12-26: no 升级这些 Maid（0）; agents the batch cannot move are said behind an (i).
describe("upgradeHeld: agents left on older versions the batch cannot move", () => {
  const use = (full: string, current: boolean, active: number): VersionUse => ({ key: full, short: shortRound(full), full, current, missing: false, active, archived: 0, agents: [] });
  it("nothing to say when every agent is current, when there are none, or when the batch can act", () => {
    expect(upgradeHeld(0, [use("antigravity-r10-source-ac32c847bd87", true, 2)])).toBe(0);
    expect(upgradeHeld(0, [use("kimi-r15-source-78bff3909402", true, 0)])).toBe(0);
    expect(upgradeHeld(0, [])).toBe(0);
    expect(upgradeHeld(3, [use("r50", true, 1), use("r49", false, 3)])).toBe(0);
  });
  it("counts the agents on older versions it cannot move", () => {
    expect(upgradeHeld(0, [use("r50", true, 1), use("r49", false, 3)])).toBe(3);
    expect(roundOfBuild("dsh-r11-source-e1d6f050d7e3")).toBe("dsh-r11");
  });
});

describe("versionUses: source builds read by their round", () => {
  it("antigravity-r10-source-… → r10 (full label stays the tooltip); a round another chip has keeps its full label", () => {
    const one = versionUses([rt("antigravity-r10-source-ac32c847bd87", { selected: true, activeCount: 1 })], (r) => r.release);
    expect(one[0]).toMatchObject({ short: "r10", full: "antigravity-r10-source-ac32c847bd87" });
    const two = versionUses([rt("kimi-r15", { selected: true, activeCount: 1 }), rt("kimi-r15-source-78bff3909402", { activeCount: 2 })], (r) => r.release);
    expect(two.map((u) => u.short)).toEqual(["r15", "kimi-r15-source-78bff3909402"]);
  });
});

describe("upgradeFirstKey: archived agents on older versions are not 在用 (review C P3-2)", () => {
  const vu = (current: boolean, active: number, archived: number) => ({ full: "x", short: "x", current, active, archived, agents: [] }) as unknown as VersionUse;
  it("says 在用 only for active agents; names archived ones apart when the batch moves them", () => {
    expect(upgradeFirstKey([vu(true, 1, 0), vu(false, 2, 0)], true)).toBe("runtimes.card.keptUpgradeFirst");
    expect(upgradeFirstKey([vu(true, 1, 0), vu(false, 2, 3)], true)).toBe("runtimes.card.keptUpgradeFirstWithArchived");
    expect(upgradeFirstKey([vu(true, 1, 0), vu(false, 0, 3)], true)).toBe("runtimes.card.keptUpgradeFirstArchived");
    // A host whose batch leaves archived agents alone: they do not count.
    expect(upgradeFirstKey([vu(true, 1, 0), vu(false, 2, 3)], false)).toBe("runtimes.card.keptUpgradeFirst");
    expect(upgradeFirstKey([vu(true, 0, 4), vu(false, 1, 0)], true)).toBe("runtimes.card.keptUpgradeFirst");
  });
});

describe("keptWho: who keeps a protected version", () => {
  const a = (id: string) => ({ id, name: id });
  const pins = (active: number, archived: number, agents = [] as ReturnType<typeof a>[], archivedAgents = [] as ReturnType<typeof a>[]) => ({ active, archived, agents, archivedAgents });
  it("names the agents, else counts them", () => {
    expect(keptWho(["pinned"], pins(2, 0, [a("Beta"), a("Mari")]))).toEqual({ kind: "agents", agents: [a("Beta"), a("Mari")], total: 2 });
    expect(keptWho(["pinned"], pins(3, 0))).toEqual({ kind: "count", n: 3 });
    expect(keptWho(["pinned_archived_only", "pinned"], pins(0, 1, [], [a("Old")]))).toEqual({ kind: "archived", agents: [a("Old")], total: 1 });
    expect(keptWho(["pinned"], pins(0, 2))).toEqual({ kind: "archivedCount", n: 2 });
  });
  it("pinned with no agent at all (EVA Gemini r1 / r3: repin undo records) reads as a host reference; other reasons say nothing more", () => {
    expect(keptWho(["pinned"], undefined)).toEqual({ kind: "reference" });
    expect(keptWho(["selected"], pins(2, 0, [a("x")]))).toBeNull();
    expect(keptWho(["rollback"], undefined)).toBeNull();
  });
  it("no pinning agent: the reason word is 主机保留引用, never 有智能体固定使用 (review A P2-1)", () => {
    const words = (reasons: string[], who: ReturnType<typeof keptWho>) =>
      shownPruneReasons(reasons, { noPinningAgent: who?.kind === "reference" }).map((r) => runtimePruneReasonWords((k) => (zhCN as Record<string, string>)[k] ?? k, r)).join(" · ");
    const none = words(["pinned"], keptWho(["pinned"], pins(0, 0)));
    expect(none).toBe("主机保留引用");
    expect(none).not.toContain("固定使用");
    expect(words(["pinned", "rollback"], keptWho(["pinned", "rollback"], undefined))).not.toContain("固定使用");
    expect(zhCN["runtimes.card.keptPinnedNone"]).not.toContain("没有{{agent}}在用");
    // With an agent pinning it, the cutex word stays.
    expect(words(["pinned"], keptWho(["pinned"], pins(1, 0, [a("Beta")])))).toBe(zhCN["runtimes.prune.pinned"]);
    expect(words(["pinned"], keptWho(["pinned"], pins(0, 2)))).toBe(zhCN["runtimes.prune.pinned"]);
  });
});

describe("runtime-upgrade-archived-v1 and runtime-prune-undo-v1", () => {
  const use = (full: string, current: boolean, active: number, archived: number): VersionUse => ({ key: full, short: shortRound(full), full, current, missing: false, active, archived, agents: [] });
  it("archived agents on old versions count as movable only where cutex moves them", () => {
    const versions = [use("r50", true, 1, 0), use("r49", false, 0, 2)];
    expect(upgradeHeld(0, versions)).toBe(0);
    expect(upgradeHeld(0, versions, true)).toBe(2);
  });
  it("keptRefs groups cutex's references by pin, archived pin and undo record", () => {
    const v = { references: [
      { cutexSessionId: "a", name: "Amber", archived: false, via: "pin" as const },
      { cutexSessionId: "b", archived: true, via: "pin" as const },
      { cutexSessionId: "c", name: "Rei", archived: false, via: "undo" as const },
    ], referenceCount: 25 };
    expect(keptRefs(v)).toEqual({ pins: [{ id: "a", name: "Amber" }], archived: [{ id: "b", name: "b" }], undo: [{ id: "c", name: "Rei" }], more: 22 });
    expect(keptRefs({})).toBeNull();
  });
  it("undo_only stands alone; the two undo reasons read once", () => {
    expect(shownPruneReasons(["pinned", "repin_undo", "undo_only"])).toEqual(["undo_only"]);
    expect(shownPruneReasons(["rollback", "upgrade_undo", "undo_only"])).toEqual(["undo_only"]);
    expect(shownPruneReasons(["pinned", "repin_undo", "rollback", "upgrade_undo"])).toEqual(["pinned", "repin_undo", "rollback"]);
    expect(shownPruneReasons(["pinned", "pinned_archived_only"])).toEqual(["pinned_archived_only"]);
    // No agent pins it: an undo record beside `pinned` says who keeps it; alone it reads as kept by the host.
    expect(shownPruneReasons(["pinned", "repin_undo"], { noPinningAgent: true })).toEqual(["repin_undo"]);
    expect(shownPruneReasons(["pinned", "rollback"], { noPinningAgent: true })).toEqual(["host_kept", "rollback"]);
  });
});

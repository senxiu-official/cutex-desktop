import { describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { agentsNeedingCatalogRestart, catalogRestartRequired, restartBlockedBusy, restartChangesProfile, restartForCatalog } from "../src/renderer/src/lib/modelCatalogRestart";
import { agentModelNow, agentsByModelRow, effectiveModelOf } from "../src/renderer/src/lib/modelModalities";

const catalog = (restartRequired: boolean | null, profileId = "p-birch") => ({ profileId, launchedSha256: "a", currentSha256: "b", restartRequired });
const session = (over: Record<string, unknown> = {}, runtime: Record<string, unknown> = {}): SessionResource =>
  ({ cutexSessionId: "s1", displayName: "DS-owner-test", profile: "Birch", launchedProfile: "Birch", effectiveNextLaunch: { profile: "Birch", source: "profile" }, runtimeDefaults: { model: "deepseek-flash" }, ...over, runtime: { status: "online", runtimeGeneration: 3, activeTurnId: null, threadSettings: { model: "deepseek-flash" }, ...runtime } }) as unknown as SessionResource;

describe("r331 effective model", () => {
  it("prefers what the Native reported over thread settings and the binding", () => {
    const s = session({}, { effectiveModel: "deepseek-v4-flash" });
    expect(effectiveModelOf(s)).toBe("deepseek-v4-flash");
    expect(agentModelNow(s)).toBe("deepseek-v4-flash");
  });
  it("falls back as before on older cutex (field absent) or when not observed (null)", () => {
    expect(agentModelNow(session())).toBe("deepseek-flash");
    expect(agentModelNow(session({}, { effectiveModel: null }))).toBe("deepseek-flash");
  });
  it("files the agent under its effective row and the catalog's launched Profile id", () => {
    const s = session({ profile: "Other" }, { effectiveModel: "deepseek-v4-flash", modelCatalog: catalog(false) });
    const users = agentsByModelRow([s], { id: "p-birch", name: "Birch" }, ["deepseek-flash", "deepseek-v4-flash"]);
    expect([...users.keys()]).toEqual(["deepseek-v4-flash"]);
  });
});

describe("r331 catalog restart", () => {
  it("shows only for an online agent with restartRequired true; null / absent / false show nothing", () => {
    expect(catalogRestartRequired(session({}, { modelCatalog: catalog(true) }))).toBe(true);
    expect(catalogRestartRequired(session({}, { modelCatalog: catalog(null) }))).toBe(false);
    expect(catalogRestartRequired(session({}, { modelCatalog: catalog(false) }))).toBe(false);
    expect(catalogRestartRequired(session())).toBe(false);
    expect(catalogRestartRequired(session({}, { status: "offline", modelCatalog: catalog(true) }))).toBe(false);
  });
  it("shows nothing when cutex cannot tell (null: row in neither catalog, effective model unknown)", () => {
    const s = session({}, { effectiveModel: null, modelCatalog: catalog(null) });
    expect(catalogRestartRequired(s)).toBe(false);
    expect(agentsNeedingCatalogRestart([s], "p-birch")).toEqual([]);
  });
  it("Native only: Claude and ACP agents get no restart entry", () => {
    const claude = session({ launchBinding: { runtime: "claude" } }, { modelCatalog: catalog(true) });
    const dsh = session({ launchBinding: { runtime: "dsh" } }, { modelCatalog: catalog(true) });
    expect(catalogRestartRequired(claude)).toBe(false);
    expect(catalogRestartRequired(dsh)).toBe(false);
    expect(agentsNeedingCatalogRestart([claude, dsh], "p-birch")).toEqual([]);
    expect(catalogRestartRequired(session({ launchBinding: { runtime: "codex" } }, { modelCatalog: catalog(true) }))).toBe(true);
  });
  it("lists the Profile's running agents that need it", () => {
    const a = session({ cutexSessionId: "a" }, { modelCatalog: catalog(true) });
    const b = session({ cutexSessionId: "b" }, { modelCatalog: catalog(true, "p-other") });
    const c = session({ cutexSessionId: "c" }, { modelCatalog: catalog(false) });
    expect(agentsNeedingCatalogRestart([a, b, c], "p-birch").map((s) => s.cutexSessionId)).toEqual(["a"]);
  });
  it("is blocked while a turn or background work runs", () => {
    expect(restartBlockedBusy(session({}, { activeTurnId: "t1" }))).toBe(true);
    expect(restartBlockedBusy(session({}, { backgroundWork: { running: true } }))).toBe(true);
    expect(restartBlockedBusy(session())).toBe(false);
  });
  it("names the next-launch Profile when it differs from the launched one", () => {
    expect(restartChangesProfile(session({}, { modelCatalog: catalog(true) }))).toBeNull();
    expect(restartChangesProfile(session({ effectiveNextLaunch: { profile: "Kestrel", source: "profile" } }, { modelCatalog: catalog(true) }))).toBe("Kestrel");
  });
  it("goes offline idle-only fenced by the shown generation, then online fenced by the offline answer", async () => {
    const act = vi.fn().mockResolvedValueOnce({ status: "offline", runtimeGeneration: 3, runtimeUpdatedAt: "2026-12-11T08:00:00Z" }).mockResolvedValueOnce({ status: "online" });
    expect(await restartForCatalog(act, "s1", 3, "host-a")).toEqual({ kind: "restarted" });
    expect(act.mock.calls[0]).toEqual(["s1", "cutex/runtime/offline", { expectedRuntimeGeneration: 3, requireIdle: true }, "host-a"]);
    expect(act.mock.calls[1]).toEqual(["s1", "cutex/runtime/online", { expectedRuntimeGeneration: 3, expectedRuntimeUpdatedAt: "2026-12-11T08:00:00Z", openVisibleTerminal: false }, "host-a"]);
  });
  it("an agent already offline goes straight online with the fields offline returned", async () => {
    const act = vi.fn().mockResolvedValueOnce({ status: "offline", runtimeGeneration: 7, runtimeUpdatedAt: "2026-12-11T09:00:00Z" }).mockResolvedValueOnce({ status: "online" });
    expect(await restartForCatalog(act, "s1", 7)).toEqual({ kind: "restarted" });
    expect(act).toHaveBeenCalledTimes(2);
    expect(act.mock.calls[1]![2]).toEqual({ expectedRuntimeGeneration: 7, expectedRuntimeUpdatedAt: "2026-12-11T09:00:00Z", openVisibleTerminal: false });
  });
  it("does not start after runtime_not_idle, closing, or an answer without runtimeUpdatedAt", async () => {
    const refused = vi.fn().mockRejectedValue(new Error("runtime_not_idle: busy"));
    expect(await restartForCatalog(refused, "s1", 3)).toEqual({ kind: "notIdle" });
    const closing = vi.fn().mockResolvedValue({ status: "closing", runtimeGeneration: 3 });
    expect(await restartForCatalog(closing, "s1", 3)).toEqual({ kind: "closing" });
    expect(closing).toHaveBeenCalledTimes(1);
    const odd = vi.fn().mockResolvedValue({ status: "offline", runtimeGeneration: 3 });
    expect(await restartForCatalog(odd, "s1", 3)).toEqual({ kind: "unexpected", status: "offline" });
    expect(odd).toHaveBeenCalledTimes(1);
  });
  it("passes other failures through", async () => {
    await expect(restartForCatalog(vi.fn().mockRejectedValue(new Error("generation_conflict")), "s1", 3)).rejects.toThrow("generation_conflict");
  });
});

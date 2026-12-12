// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstalledRuntime, RuntimePrunePlan, RuntimePruneVersion } from "../src/shared/runtimes";
const env = vi.hoisted(() => ({ host: "a", enabled: true, get: vi.fn(), post: vi.fn(), runtimes: vi.fn(), components: vi.fn(), calls: [] as string[] }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: (host: string) => ({ runtimePrunePlan: () => { env.calls.push(`GET:${host}`); return env.get(host); }, cancelRuntimePrunePlan: () => { env.calls.push(`CANCEL:${host}`); }, pruneRuntimes: (ids: string[]) => { env.calls.push(`POST:${host}`); return env.post(host, ids); } }) }));
vi.mock("../src/renderer/src/lib/useArchivedAgents", () => ({ useArchivedAgents: () => {} }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ hosts: { active: env.host }, daemon: { kind: "connected" }, features: new Set(env.enabled ? ["runtime-prune-v1"] : []), byHost: { a: { daemon: { kind: "connected" }, features: new Set(["runtime-prune-v1"]) }, b: { daemon: { kind: "connected" }, features: new Set(["runtime-prune-v1"]) } } }) } }));
vi.mock("../src/renderer/src/lib/runtimesStore", () => ({ refreshRuntimes: (host: string) => env.runtimes(host) }));
vi.mock("../src/renderer/src/lib/componentStore", () => ({ loadComponents: (host: string) => env.components(host) }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => ({ daemon: { kind: "connected" }, features: env.enabled ? CAPS : NO_CAPS }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => env.host }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: object) => key + (vars ? JSON.stringify(vars) : "") }) }));
const CAPS = new Set(["runtime-prune-v1"]);
const NO_CAPS = new Set<string>();
const { useRuntimePruneStore, refreshRuntimePrune, pruneRuntimeVersions, RUNTIME_PRUNE_PLAN_WAIT_MS } = await import("../src/renderer/src/lib/runtimePruneStore");
const { RUNTIME_PRUNE_PLAN_TIMEOUT } = await import("../src/shared/runtimes");
const { captureHostAction, fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
const { RuntimeGroup } = await import("../src/renderer/src/components/RuntimeVersions");
const version = (id: string, extra: Partial<RuntimePruneVersion> = {}): RuntimePruneVersion => ({ id, kind: "native", release: `release-${id}`, bytes: 1024, canPrune: true, blockedReasons: [], ...extra });
const plan = (...versions: RuntimePruneVersion[]): RuntimePrunePlan => ({ versions });
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { resolve, promise }; }
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, node: HTMLDivElement;
beforeEach(() => {
  fireHostReset("a"); fireHostReset("b"); env.host = "a"; env.enabled = true; env.calls = []; vi.clearAllMocks();
  env.get.mockResolvedValue(plan(version("one"))); env.post.mockResolvedValue({ freedBytes: 1024, results: [{ id: "one", status: "deleted", freedBytes: 1024 }] });
  env.runtimes.mockResolvedValue(undefined); env.components.mockResolvedValue(undefined);
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); });
async function render() { await act(async () => root.render(h(RuntimeGroup, { kind: "native", title: "native", list: [] }))); }
const btn = (key: string) => [...node.querySelectorAll("button")].find(b => b.textContent?.startsWith(key))!;

// EVA 2026-11-15: the plan read never answered; the panel said 清理（0） and 正在检查清理计划… for as long as it was open.
it("while the plan loads the action reads 正在检查… and is disabled, never 清理（0）", async () => {
  const a = deferred<RuntimePrunePlan>(); env.get.mockReturnValue(a.promise);
  await render();
  const action = btn("runtimes.prune.checking");
  expect(action.textContent).toBe("runtimes.prune.checking"); expect(action.disabled).toBe(true);
  expect(node.textContent).not.toContain("runtimes.prune.action");
  await act(async () => { a.resolve(plan(version("one"))); await a.promise; });
  expect(btn("runtimes.prune.action").textContent).toBe('runtimes.prune.action{"n":1}');
});
it("gives up after ~20 s: 暂时读不出 · 重试, main's request is dropped, and 重试 reads again", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const late = deferred<RuntimePrunePlan>(); env.get.mockReturnValueOnce(late.promise).mockResolvedValue(plan(version("one")));
    await render();
    expect(RUNTIME_PRUNE_PLAN_WAIT_MS).toBe(20_000);
    await act(async () => { await vi.advanceTimersByTimeAsync(19_999); });
    expect(node.querySelector("[data-prune-timeout]")).toBeNull(); expect(env.calls).not.toContain("CANCEL:a");
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(node.querySelector("[data-prune-timeout]")!.firstChild!.textContent).toBe("runtimes.prune.timeout");
    expect(node.querySelector("[data-prune-timeout] [role=tooltip]")!.textContent).toBe("runtimes.prune.timeoutInfo");
    expect(env.calls).toContain("CANCEL:a");
    expect(btn("runtimes.prune.action")).toBeUndefined(); expect(btn("runtimes.prune.checking")).toBeUndefined();
    expect(node.querySelector("[role=alert]")).toBeNull();
    // A late answer to the abandoned read changes nothing.
    await act(async () => { late.resolve(plan(version("late"))); await late.promise; });
    expect(useRuntimePruneStore.getState().byHost.a?.plan).toBeNull();
    await act(async () => btn("runtimes.prune.retry").click());
    expect(env.get).toHaveBeenCalledTimes(2);
    expect(node.querySelector("[data-prune-timeout]")).toBeNull();
    expect(btn("runtimes.prune.action").textContent).toBe('runtimes.prune.action{"n":1}');
  } finally { vi.useRealTimers(); }
});
it("main's own timeout reads as 暂时读不出, not as a failed cleanup", async () => {
  env.get.mockRejectedValue(new Error(`Error invoking remote method 'daemon': Error: ${RUNTIME_PRUNE_PLAN_TIMEOUT}`));
  await render();
  expect(node.querySelector("[data-prune-timeout]")).not.toBeNull();
  expect(node.querySelector("[role=alert]")).toBeNull();
});
// EVA 2026-12-01 (owner: 清理 always said 无法确认清理结果): cutex answered every plan read 503
// runtime_prune_unavailable (its 3 s plan budget ran out). A plan that can't be read is not a cleanup result.
it("a failed plan read reads 暂时读不出 with its (i), not 无法确认清理结果", async () => {
  env.get.mockRejectedValue(new Error("runtime_prune_unavailable: runtime cleanup could not establish current authority; refresh and retry"));
  await render();
  expect(node.querySelector("[data-prune-timeout]")).not.toBeNull();
  expect(node.querySelector("[role=alert]")).toBeNull();
  expect(node.textContent).not.toContain("runtimes.prune.error");
  expect(btn("runtimes.prune.retry")).toBeDefined();
});
it("a new plan read drops the last error, so 正在检查… never sits next to the old red line", async () => {
  await refreshRuntimePrune("a"); const old = useRuntimePruneStore.getState().byHost.a!.plan!;
  env.post.mockRejectedValue(new Error("uncertain"));
  await pruneRuntimeVersions("a", old, ["one"], captureHostAction("a"));
  expect(useRuntimePruneStore.getState().byHost.a?.error).toBe("Error: uncertain");
  const next = deferred<RuntimePrunePlan>(); env.get.mockReturnValue(next.promise);
  const read = refreshRuntimePrune("a");
  expect(useRuntimePruneStore.getState().byHost.a).toMatchObject({ loading: true, error: null });
  next.resolve(plan(version("one"))); await read;
});
it("closing the panel drops a read still waiting, so it holds no slot; reopening reads again", async () => {
  const a = deferred<RuntimePrunePlan>(); env.get.mockReturnValueOnce(a.promise).mockResolvedValue(plan(version("one")));
  // Two groups (cute-codex and Claude) share one read: closing one keeps it.
  const groups = (...kinds: ("native" | "claude")[]) => act(async () => root.render(h("div", null, ...kinds.map(kind => h(RuntimeGroup, { key: kind, kind, title: kind, list: [] })))));
  await groups("native", "claude");
  expect(env.get).toHaveBeenCalledTimes(1);
  await groups("native");
  expect(env.calls).not.toContain("CANCEL:a");
  await act(async () => root.render(h("div")));
  expect(env.calls).toContain("CANCEL:a");
  expect(useRuntimePruneStore.getState().byHost.a?.loading).toBe(false);
  await act(async () => { a.resolve(plan(version("late"))); await a.promise; });
  expect(useRuntimePruneStore.getState().byHost.a?.plan).toBeNull();
  await render();
  expect(env.get).toHaveBeenCalledTimes(2);
  expect(btn("runtimes.prune.action").textContent).toBe('runtimes.prune.action{"n":1}');
});
// cutex B1 (2026-11-15): directories whose size was not computed come as bytes 0 + bytesEstimated.
it("an uncomputed size reads 未计算, never 0 B, and totals that include one say 至少 / 大小未计算", async () => {
  env.get.mockResolvedValue(plan(version("known"), version("dir", { release: "claude-r0", bytes: 0, bytesEstimated: true })));
  await render();
  const planRows = [...node.querySelectorAll("[data-runtime-cleanup] details li")].map(li => li.textContent);
  expect(planRows.find(r => r!.includes("claude-r0"))).toContain("runtimes.prune.sizeUnknown");
  expect(node.textContent).not.toContain("0 B");
  await act(async () => btn("runtimes.prune.action").click());
  const confirm = node.querySelector("[data-prune-confirm]")!;
  expect(confirm.querySelector("p")!.textContent).toMatch(/runtimes\.prune\.atLeast.*1\.0 KiB/);
  expect([...confirm.querySelectorAll("li")].map(li => li.textContent)).toEqual(["release-known · 1.0 KiB", "claude-r0 · runtimes.prune.sizeUnknown"]);
  await act(async () => btn("runtimes.prune.cancel").click());
  // Only uncomputed sizes: no number at all.
  await act(async () => [...node.querySelectorAll<HTMLButtonElement>("[data-runtime-cleanup] details button")].find(b => b.closest("li")!.textContent!.includes("claude-r0"))!.click());
  expect(node.querySelector("[data-prune-confirm] p")!.textContent).toContain("runtimes.prune.totalUnknown");
  // The POST result's freed bytes stay exact.
  env.post.mockResolvedValue({ freedBytes: 4096, results: [{ id: "dir", status: "deleted", freedBytes: 4096 }] });
  await act(async () => btn("runtimes.prune.delete").click());
  expect(node.textContent).toContain('runtimes.prune.summary{"n":1,"size":"4.0 KiB"}');
});
it("keeps old hosts read-only", async () => {
  env.enabled = false; await render(); expect(env.get).not.toHaveBeenCalled(); expect(node.querySelector("[data-runtime-cleanup]")).toBeNull();
});
it("deduplicates host reads, isolates late replies and fences connection replacements", async () => {
  const a = deferred<RuntimePrunePlan>(); env.get.mockImplementation((id: string) => id === "a" ? a.promise : Promise.resolve(plan(version("b"))));
  const first = refreshRuntimePrune("a"); expect(refreshRuntimePrune("a")).toBe(first);
  env.host = "b"; await refreshRuntimePrune("b"); fireHostReset("a"); a.resolve(plan(version("old"))); await first;
  expect(useRuntimePruneStore.getState().byHost.a).toBeUndefined();
  expect(useRuntimePruneStore.getState().byHost.b?.plan?.versions[0]?.id).toBe("b");
});
it("shows backend protection reasons and confirms exact versions and total bytes inline", async () => {
  env.get.mockResolvedValue(plan(version("one"), version("two"), version("protected", { canPrune: false, blockedReasons: ["inspection_failed", "rollback"] })));
  await render(); expect(btn("runtimes.prune.action").textContent).toContain('"n":2');
  expect(node.textContent).toContain("runtimes.prune.inspection_failed");
  await act(async () => btn("runtimes.prune.action").click());
  const confirm = node.querySelector("[data-prune-confirm]")!;
  expect(confirm.textContent).toContain("release-one"); expect(confirm.textContent).toContain("release-two"); expect(confirm.textContent).toContain("2.0 KiB"); expect(confirm.textContent).not.toContain("release-protected");
  expect(env.post).not.toHaveBeenCalled();
  await act(async () => btn("runtimes.prune.cancel").click()); expect(node.querySelector("[data-prune-confirm]")).toBeNull();
});
it("per-version deletion uses inline confirmation and never displays opaque IDs", async () => {
  env.get.mockResolvedValue(plan(version("opaque/path-token", { release: "r52" })));
  await render(); expect(node.textContent).not.toContain("opaque/path-token");
  await act(async () => btn("runtimes.prune.delete").click());
  expect(node.querySelector("[data-prune-confirm]")?.textContent).toContain("r52");
  await act(async () => btn("runtimes.prune.delete").click());
  expect(env.post).toHaveBeenCalledWith("a", ["opaque/path-token"]);
});
it("limits each confirmation to 100 versions", async () => {
  env.get.mockResolvedValue(plan(...Array.from({ length: 101 }, (_, i) => version(String(i))))); await render();
  await act(async () => btn("runtimes.prune.action").click()); expect(node.querySelectorAll("[data-prune-confirm] li")).toHaveLength(100);
});
it("clears confirmation on target switch and rejects a superseded plan", async () => {
  await render(); await act(async () => btn("runtimes.prune.action").click()); env.host = "b"; await render();
  expect(node.querySelector("[data-prune-confirm]")).toBeNull(); expect(env.post).not.toHaveBeenCalled();
  const old = useRuntimePruneStore.getState().byHost.b!.plan!;
  env.get.mockResolvedValue(plan(version("one")));
  await act(async () => refreshRuntimePrune("b")); await pruneRuntimeVersions("b", old, ["one"], captureHostAction("b")); expect(env.post).not.toHaveBeenCalled();
});
it("locks duplicate actions through refusals and refreshes both installed lists", async () => {
  await render(); const old = useRuntimePruneStore.getState().byHost.a!.plan!;
  const post = deferred<{ freedBytes: number; results: { id: string; status: "refused"; freedBytes: number; reason: string }[] }>();
  env.post.mockReturnValue(post.promise); const refreshed = deferred<RuntimePrunePlan>(); env.get.mockReturnValue(refreshed.promise);
  let pending!: Promise<void>;
  await act(async () => { pending = pruneRuntimeVersions("a", old, ["one"], captureHostAction("a")); });
  expect(btn("runtimes.prune.pending").disabled).toBe(true);
  await pruneRuntimeVersions("a", old, ["one"], captureHostAction("a")); expect(env.post).toHaveBeenCalledTimes(1);
  await act(async () => { post.resolve({ freedBytes: 0, results: [{ id: "one", status: "refused", freedBytes: 0, reason: "running" }] }); await Promise.resolve(); });
  expect(useRuntimePruneStore.getState().byHost.a?.pending).toBe(true);
  await act(async () => { refreshed.resolve(plan(version("one", { canPrune: false, blockedReasons: ["running"] }))); await pending; });
  expect(node.textContent).toContain('runtimes.prune.kept{"reason":"runtimes.prune.running"}');
  expect(env.runtimes).toHaveBeenCalledWith("a"); expect(env.components).toHaveBeenCalledWith("a"); expect(useRuntimePruneStore.getState().byHost.a?.pending).toBe(false);
});
it("rejects reset confirmations and discards an old POST on a replacement connection", async () => {
  await refreshRuntimePrune("a"); const old = useRuntimePruneStore.getState().byHost.a!.plan!, current = captureHostAction("a");
  fireHostReset("a"); await pruneRuntimeVersions("a", old, ["one"], current); expect(env.post).not.toHaveBeenCalled();
  await refreshRuntimePrune("a"); const next = useRuntimePruneStore.getState().byHost.a!.plan!; const post = deferred<never>(); env.post.mockReturnValue(post.promise);
  const request = pruneRuntimeVersions("a", next, ["one"], captureHostAction("a")); fireHostReset("a");
  post.resolve({ freedBytes: 1, results: [] } as never); await request;
  expect(useRuntimePruneStore.getState().byHost.a).toBeUndefined(); expect(env.runtimes).not.toHaveBeenCalled();
});
it("refreshes after uncertain failure and invalidates plans after read failure", async () => {
  await refreshRuntimePrune("a"); const old = useRuntimePruneStore.getState().byHost.a!.plan!;
  env.post.mockRejectedValue(new Error("uncertain")); env.get.mockRejectedValue(new Error("offline"));
  await pruneRuntimeVersions("a", old, ["one"], captureHostAction("a"));
  expect(env.post).toHaveBeenCalledTimes(1); expect(env.runtimes).toHaveBeenCalledWith("a");
  expect(useRuntimePruneStore.getState().byHost.a).toMatchObject({ plan: null, loading: false, pending: false });
});

it("merges plan-only Claude versions and retains both opaque IDs for bulk cleanup", async () => {
  env.get.mockResolvedValue(plan(version("legacy-copy", { kind: "claude", release: "claude-r10", bytes: 1024 }), version("component-copy", { kind: "claude", release: "claude-r10", bytes: 2048 })));
  await act(async () => root.render(h(RuntimeGroup, { kind: "claude", title: "Claude", list: [] })));
  const unused = node.querySelector("[data-unused-runtimes]")!;
  expect(unused.querySelectorAll("li")).toHaveLength(1); expect(unused.textContent).toContain("claude-r10"); expect(unused.textContent).toContain('"n":0');
  await act(async () => btn("runtimes.prune.action").click());
  expect(node.querySelectorAll("[data-prune-confirm] li")).toHaveLength(2); expect(node.querySelector("[data-prune-confirm]")?.textContent).toContain("3.0 KiB");
  await act(async () => btn("runtimes.prune.delete").click());
  expect(env.post).toHaveBeenCalledWith("a", ["legacy-copy", "component-copy"]);
});
it("retains a POST failure message after a successful plan refresh", async () => {
  await refreshRuntimePrune("a"); const old = useRuntimePruneStore.getState().byHost.a!.plan!;
  env.post.mockRejectedValue(new Error("uncertain"));
  await pruneRuntimeVersions("a", old, ["one"], captureHostAction("a"));
  expect(useRuntimePruneStore.getState().byHost.a).toMatchObject({ error: "Error: uncertain", pending: false });
});

it.each(["dsh", "kimi"] as const)("sends only the %s kind's IDs from the shared presentation", async kind => {
  env.get.mockResolvedValue(plan(version("native"), version(`${kind}-opaque`, { kind, release: `${kind}-r1` })));
  await act(async () => root.render(h(RuntimeGroup, { kind, hostId: "a", title: kind, list: [] })));
  await act(async () => btn("runtimes.prune.action").click());
  expect(node.querySelectorAll("[data-prune-confirm] li")).toHaveLength(1);
  await act(async () => btn("runtimes.prune.delete").click());
  expect(env.post).toHaveBeenCalledWith("a", [`${kind}-opaque`]);
});

it("does not derive deletion authority from the display pin count", async () => {
  env.get.mockResolvedValue(plan(version("safe", { release: "r2" }), version("protected", { release: "r1", canPrune: false, blockedReasons: ["rollback"] })));
  const raw = (release: string, agentCount: number) => ({ release, agentCount, agents: [], version: null, sha256Prefix: null, path: null, selected: false, missing: false });
  await act(async () => root.render(h(RuntimeGroup, { kind: "native", title: "native", list: [raw("r2", 99), raw("r1", 0)] })));
  await act(async () => btn("runtimes.prune.action").click());
  expect(node.querySelector("[data-prune-confirm]")?.textContent).toContain("r2");
  expect(node.querySelector("[data-prune-confirm]")?.textContent).not.toContain("r1");
  await act(async () => btn("runtimes.prune.delete").click());
  expect(env.post).toHaveBeenCalledWith("a", ["safe"]);
});

it("keeps mixed deletion outcomes and maps unknown reasons without exposing opaque handles", async () => {
  env.get.mockResolvedValue(plan(version("opaque-deleted", { release: "r3" }), version("opaque-refused", { release: "r2" }), version("opaque-failed", { release: "r1" })));
  env.post.mockResolvedValue({ freedBytes: 1024, results: [
    { id: "opaque-deleted", status: "deleted", freedBytes: 1024 },
    { id: "opaque-refused", status: "refused", freedBytes: 0, reason: "pinned" },
    { id: "opaque-failed", status: "failed", freedBytes: 0, reason: "future_reason" },
  ] });
  await render(); await act(async () => btn("runtimes.prune.action").click());
  await act(async () => btn("runtimes.prune.delete").click());
  for (const key of ["deleted", "kept", "failed", "pinned", "unknown"]) expect(node.textContent).toContain(`runtimes.prune.${key}`);
  // Owner 2026-12-01: a partial cleanup says how many went and what it freed; the kept one is not an error.
  const outcome = node.querySelector("[data-prune-outcome]")!;
  expect(outcome.querySelector("p")!.textContent).toBe('runtimes.prune.summary{"n":1,"size":"1.0 KiB"}runtimes.prune.summarySepruntimes.prune.summaryKept{"n":1}runtimes.prune.summarySepruntimes.prune.summaryFailed{"n":1}');
  expect(outcome.querySelector("[data-prune-result=refused]")!.className).not.toContain("text-danger");
  expect(outcome.querySelector("[data-prune-result=failed]")!.className).toContain("text-danger");
  // The deleted ones fold under the summary; kept and failed stay in view.
  expect(outcome.querySelector<HTMLDetailsElement>("[data-prune-deleted]")!.open).toBe(false);
  expect(outcome.querySelector("[data-prune-deleted] [data-prune-result=deleted]")).not.toBeNull();
  expect(outcome.querySelector("[data-prune-deleted] [data-prune-result=refused]")).toBeNull();
  expect(node.querySelector("[role=alert]")).toBeNull();
  expect(node.textContent).not.toContain("opaque-"); expect(node.textContent).toContain("1.0 KiB");
});

it("uses a neutral summary on prune hosts and exposes actual inspection refusal beside the disabled bulk action", async () => {
  env.get.mockResolvedValue(plan(
    version("rollback", { canPrune: false, blockedReasons: ["rollback"] }),
    version("uninspectable", { canPrune: false, blockedReasons: ["inspection_failed"] }),
  ));
  await render();
  const summary = node.querySelector("[data-unused-runtimes] > summary")!;
  expect(summary.textContent).toBe('runtimes.unreferenced{"n":2}');
  expect(summary.textContent).not.toContain("runtimes.unused");
  const bulk = btn("runtimes.prune.action");
  expect(bulk.disabled).toBe(true);
  const reason = node.querySelector("[data-prune-inspection-blocked]")!;
  expect(reason.textContent).toBe("runtimes.prune.inspection_failed");
  expect(reason.closest("details")).toBeNull();
  expect(reason.parentElement).toBe(bulk.parentElement);
  expect(env.post).not.toHaveBeenCalled();
});

it.each([
  [plan(version("rollback", { canPrune: false, blockedReasons: ["rollback"] }))],
  [plan(version("safe"), version("blocked", { canPrune: false, blockedReasons: ["inspection_failed"] }))],
  [plan(version("other-kind", { kind: "claude", canPrune: false, blockedReasons: ["inspection_failed"] }))],
])("does not add an inspection warning without an actual blocked, zero-candidate group", async fixture => {
  env.get.mockResolvedValue(fixture);
  await render();
  expect(node.querySelector("[data-prune-inspection-blocked]")).toBeNull();
});

// Owner 2026-12-01: 14 old versions only archived Maids pin made a long list; they fold into one closed row, and the
// plan / results call their protection 已保留（被已归档 … 使用）, not a refusal.
describe("versions pinned only by archived agents", () => {
  const entry = (release: string, active: number, archived: number, extra: Partial<InstalledRuntime> = {}): InstalledRuntime =>
    ({ release, version: release, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: active + archived, agents: [], activeAgentCount: active, archivedAgentCount: archived, ...extra });
  const list = [entry("r71", 121, 40, { selected: true }), entry("r70", 2, 5), entry("r69", 0, 3), entry("r68", 0, 1), entry("r40", 0, 0)];

  it("fold into one closed row; the current version stays a row, those active agents use are their own open group", async () => {
    env.get.mockResolvedValue(plan(version("r69", { release: "r69", canPrune: false, blockedReasons: ["pinned"] }), version("r70", { release: "r70", canPrune: false, blockedReasons: ["pinned"] })));
    await act(async () => root.render(h(RuntimeGroup, { kind: "native", hostId: "a", title: "cute-codex", list })));
    const folded = node.querySelector<HTMLDetailsElement>("[data-archived-only-runtimes]")!;
    expect(folded.open).toBe(false);
    expect(folded.querySelector("summary")!.textContent).toContain('runtimes.archivedOnly{"n":2}');
    expect(folded.querySelector("[role=tooltip]")!.textContent).toBe("runtimes.archivedOnlyInfo");
    expect([...folded.querySelectorAll("li")].map(li => li.textContent!.split("runtimes.")[0])).toEqual(["r69", "r68"]);
    const rows = [...node.querySelectorAll("[data-runtime-group] > ul > li")].map(li => li.textContent!.split("runtimes.")[0]);
    expect(rows).toEqual(["r71"]);
    const inUse = node.querySelector<HTMLDetailsElement>("[data-in-use-runtimes]")!;
    expect(inUse.open).toBe(true);
    expect(inUse.querySelector("summary")!.textContent).toContain('runtimes.oldInUse{"n":1}');
    expect([...inUse.querySelectorAll("li")].map(li => li.textContent!.split("runtimes.")[0])).toEqual(["r70"]);
    expect(node.querySelector("[data-unused-runtimes] summary")!.textContent).toContain('"n":1');
    // In the plan: r69 (archived only) is kept for archived agents, r70 stays 有…固定使用.
    const planRows = [...node.querySelectorAll("[data-runtime-cleanup] details li")].map(li => li.textContent);
    expect(planRows.find(r => r!.startsWith("r69"))).toContain("runtimes.prune.archivedOnly");
    expect(planRows.find(r => r!.startsWith("r70"))).toContain("runtimes.prune.pinned");
  });

  it("a refused result for one reads 已保留（被已归档 … 使用）", async () => {
    env.get.mockResolvedValue(plan(version("x68", { release: "r68" }), version("x40", { release: "r40" })));
    env.post.mockResolvedValue({ freedBytes: 2048, results: [{ id: "x40", status: "deleted", freedBytes: 2048 }, { id: "x68", status: "refused", freedBytes: 0, reason: "pinned" }] });
    await act(async () => root.render(h(RuntimeGroup, { kind: "native", hostId: "a", title: "cute-codex", list })));
    await act(async () => btn("runtimes.prune.action").click());
    await act(async () => btn("runtimes.prune.delete").click());
    const outcome = node.querySelector("[data-prune-outcome]")!;
    expect(outcome.querySelector("[data-prune-result=refused]")!.textContent).toBe('r68 · runtimes.prune.kept{"reason":"runtimes.prune.archivedOnly"}');
    expect(outcome.querySelector("p")!.textContent).toContain('runtimes.prune.summary{"n":1,"size":"2.0 KiB"}');
  });

  it("without an exact split a version stays an ordinary row", async () => {
    await act(async () => root.render(h(RuntimeGroup, { kind: "native", hostId: "a", title: "cute-codex", list: [entry("r71", 1, 0, { selected: true }), { ...entry("r69", 0, 0), agentCount: 30, activeAgentCount: null, archivedAgentCount: null }] })));
    expect(node.querySelector("[data-archived-only-runtimes]")).toBeNull();
  });
});

// EVA 2026-12-01: two rows both read 「0.164.0」 — two builds of one upstream version. Each twin adds its folder, or its SHA
// when the folder is its name too; rows with a name of their own add nothing.
describe("rows with the same name", () => {
  it("add the folder or SHA", async () => {
    const r = (release: string, version: string | null, sha: string | null, extra: Partial<InstalledRuntime> = {}): InstalledRuntime =>
      ({ release, version, sha256Prefix: sha, path: null, selected: false, missing: false, agentCount: 1, agents: [], ...extra });
    await act(async () => root.render(h(RuntimeGroup, { kind: "native", hostId: "a", title: "cute-codex", list: [r("r71", "0.172.0-r71", "aaa", { selected: true }), r("0.164.0", "0.164.0", "6d4413910a8b"), r("r55", "0.164.0", "77aa00bb11cc")] })));
    const twins = [...node.querySelectorAll("[data-runtime-twin]")].map(e => e.textContent);
    expect(twins).toEqual(["6d4413910a8b", "r55"]);
    expect(node.querySelector("[data-runtime-twin]")!.getAttribute("data-tip")).toBe("runtimes.twinHint");
  });
});

// Owner 2026-12-01 (cutex r309 `claude-runtime-display-version`): Claude reads 2.1.331-r64 like Native's 0.172.0-r71 — in
// 新智能体使用, the rows and the cleanup plan; CLI / SDK and the folder sit in the (i) / tip. Older hosts keep the release.
describe("Claude display versions", () => {
  const claude = (release: string, extra: Partial<InstalledRuntime> = {}): InstalledRuntime =>
    ({ release, version: null, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 1, agents: [], ...extra });

  it("show the display version; CLI / SDK / folder in the (i) and the row's tip", async () => {
    env.get.mockResolvedValue(plan(
      version("c64", { kind: "claude", release: "claude-r64", displayVersion: "2.1.331-r64", canPrune: false, blockedReasons: ["selected"] }),
      version("c60", { kind: "claude", release: "claude-r60", displayVersion: "2.1.320-r60", cliVersion: "2.1.320" }),
    ));
    const list = [claude("claude-r64", { version: "2.1.331-r64", cliVersion: "2.1.331", sdkVersion: "0.2.188", selected: true }), claude("claude-r63", { version: "2.1.330-r63", agentCount: 2 })];
    await act(async () => root.render(h(RuntimeGroup, { kind: "claude", hostId: "a", title: "Claude", list })));
    const head = node.querySelector("[data-runtime-group] p")!;
    expect(head.querySelector("strong")!.textContent).toBe("2.1.331-r64");
    expect(head.querySelector("[role=tooltip]")!.textContent).toBe('runtimes.claudeCliVersion{"version":"2.1.331"} · runtimes.claudeSdkVersion{"version":"0.2.188"} · runtimes.claudeReleaseDir{"release":"claude-r64"}');
    const rows = [...node.querySelectorAll("[data-runtime-group] > ul > li, [data-in-use-runtimes] li")];
    expect(rows.map((li) => li.querySelector(".font-mono")!.textContent)).toEqual(["2.1.331-r64", "2.1.330-r63"]);
    expect(rows[1]!.querySelector("[data-runtime-details]")!.getAttribute("data-tip")).toBe('runtimes.claudeReleaseDir{"release":"claude-r63"}');
    // The plan-only version (claude-r60) is a row by its display version; the plan names both by display version.
    expect(node.querySelector("[data-unused-runtimes]")!.textContent).toContain("2.1.320-r60");
    const planRows = [...node.querySelectorAll("[data-runtime-cleanup] details li")].map((li) => li.querySelector(".font-mono")!.textContent);
    expect(planRows).toEqual(["2.1.331-r64", "2.1.320-r60"]);
    expect(node.textContent).not.toContain("claude-r60");
  });

  it("an older host shows the release labels without an (i)", async () => {
    env.get.mockResolvedValue(plan(version("c60", { kind: "claude", release: "claude-r60" })));
    await act(async () => root.render(h(RuntimeGroup, { kind: "claude", hostId: "a", title: "Claude", list: [claude("claude-r64", { selected: true })] })));
    const head = node.querySelector("[data-runtime-group] p")!;
    expect(head.querySelector("strong")!.textContent).toBe("claude-r64");
    expect(head.querySelector("[role=tooltip]")).toBeNull();
    expect(node.querySelector("[data-runtime-details]")).toBeNull();
    expect([...node.querySelectorAll("[data-runtime-cleanup] details li")].map((li) => li.querySelector(".font-mono")!.textContent)).toEqual(["claude-r60"]);
  });
});

// dsh-runtime 2026-12-01, cutex `runtime-prune-archived-pins-v1`: `pinned_archived_only` beside `pinned` (kept for older
// UIs); the POST's recheck can time out (503 runtime_prune_recheck_timeout, nothing deleted).
describe("runtime-prune-archived-pins-v1", () => {
  it("folds a version cutex calls archived-only even without exact counts, and shows one reason", async () => {
    env.get.mockResolvedValue(plan(version("x69", { release: "r69", canPrune: false, blockedReasons: ["pinned", "pinned_archived_only"] }), version("x70", { release: "r70", canPrune: false, blockedReasons: ["pinned"] })));
    const row = (release: string, extra: Partial<InstalledRuntime> = {}): InstalledRuntime => ({ release, version: release, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 30, agents: [], ...extra });
    await act(async () => root.render(h(RuntimeGroup, { kind: "native", hostId: "a", title: "cute-codex", list: [row("r71", { selected: true }), row("r70"), row("r69")] })));
    expect([...node.querySelectorAll("[data-archived-only-runtimes] li")].map(li => li.textContent!.split("runtimes.")[0])).toEqual(["r69"]);
    const planRow = [...node.querySelectorAll("[data-runtime-cleanup] details li")].find(li => li.textContent!.startsWith("r69"))!;
    expect(planRow.textContent).toContain("runtimes.prune.archivedOnly");
    expect(planRow.textContent).not.toContain("runtimes.prune.pinned");
  });
  it("a recheck timeout says nothing was deleted", async () => {
    await render(); const old = useRuntimePruneStore.getState().byHost.a!.plan!;
    env.post.mockRejectedValue(new Error("runtime_prune_recheck_timeout: runtime cleanup recheck timed out"));
    await act(async () => pruneRuntimeVersions("a", old, ["one"], captureHostAction("a")));
    expect(node.querySelector("[role=alert]")!.textContent).toBe("runtimes.prune.recheckTimeout");
    env.post.mockRejectedValue(new Error("runtime_prune_recheck_unavailable: reference evidence changed"));
    await act(async () => pruneRuntimeVersions("a", useRuntimePruneStore.getState().byHost.a!.plan!, ["one"], captureHostAction("a")));
    expect(node.querySelector("[role=alert]")!.textContent).toBe("runtimes.prune.recheckUnavailable");
  });
  it("a version restored after a late recheck timeout is kept, not an error", async () => {
    await render();
    env.post.mockResolvedValue({ freedBytes: 0, results: [{ id: "one", status: "refused", freedBytes: 0, reason: "runtime_prune_recheck_timeout" }] });
    await act(async () => btn("runtimes.prune.action").click());
    await act(async () => btn("runtimes.prune.delete").click());
    expect(node.querySelector("[data-prune-result=refused]")!.textContent).toContain('runtimes.prune.kept{"reason":"runtimes.prune.recheckRestored"}');
  });
});

it("a release-only row (the component's version list) takes the plan's Claude display version", async () => {
  const { mergeRuntimePruneVersions } = await import("../src/renderer/src/lib/runtimePruneView");
  const list: InstalledRuntime[] = [{ release: "claude-r10", version: null, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 0, agents: [] }];
  const merged = mergeRuntimePruneVersions(list, [version("c10", { kind: "claude", release: "claude-r10", displayVersion: "2.1.322-r10", sdkVersion: "0.2.180" })]);
  expect(merged).toHaveLength(1);
  expect(merged[0]).toMatchObject({ release: "claude-r10", version: "2.1.322-r10", sdkVersion: "0.2.180" });
  expect(list[0]!.version).toBeNull();
});

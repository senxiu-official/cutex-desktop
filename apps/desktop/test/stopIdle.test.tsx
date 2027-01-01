// @vitest-environment jsdom
// Design 031: stop idle agents. cutex classifies (GET /v2/runtimes/idle); the desktop shows the verdicts,
// adds only the device-local pin as a caution, sends the owner's ticks and can bring the stopped back.
// Refined (owner 2026-10-25): one dialog for any scope (the entry decides the first, a dropdown changes it); the idle
// time only pre-ticks (cutex is asked with 0, any listed agent can be ticked; custom 0 = all); rows grouped by project;
// 🔒 only-the-owner-can-start explained once under 下线; the never-stopped folded into 未列入; one plain menu item.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import type { IdleAgent, IdleRuntimes, StopIdleRequest } from "../src/shared/stopIdle";

// The store double is too thin for the avatar stack (agent looks, Profile pictures): icons are stubbed.
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));

const fx = vi.hoisted(() => ({
  features: new Set<string>(["stop-idle-agents"]),
  pinned: new Set<string>(),
  listing: null as IdleRuntimes | null,
  stopped: [] as StopIdleRequest[],
  actions: [] as [string, string][],
  idleCalls: [] as { minIdleSecs: number; projectId?: string }[],
  hostRows: undefined as Record<string, { projectId?: string | null }> | undefined,
}));
vi.mock("../src/renderer/src/store", () => ({
  featuresOf: () => fx.features,
  pinnedOn: () => fx.pinned,
  sidebarOf: () => ({ active: [], hostRows: fx.hostRows, projects: { projects: [{ project_id: "p1", presentation: { display_name: "Waveline" } }] } }),
  hostApi: () => ({
    idleRuntimes: vi.fn(async (q: { minIdleSecs: number; projectId?: string }) => (fx.idleCalls.push(q), fx.listing)),
    stopIdle: vi.fn(async (body: StopIdleRequest) => {
      fx.stopped.push(body);
      return { mode: body.mode, dryRun: false, results: body.sessionIds.map((id, i) => (i === 0 ? { cutexSessionId: id, result: "skipped", reasons: ["activeTurn"] } : { cutexSessionId: id, result: "stopped", reasons: [] })) };
    }),
  }),
  useApp: Object.assign((select: (s: unknown) => unknown) => select({}), {
    getState: () => ({ hosts: { active: "local", hosts: [{ id: "local", label: "HOST-A" }] }, sessionAction: async (id: string, method: string) => void fx.actions.push([id, method]) }),
  }),
}));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (k:string)=>k, useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.values(v).join(",")})` : k) }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const lib = await import("../src/renderer/src/lib/stopIdle");
const { StopIdleDialog } = await import("../src/renderer/src/components/StopIdleDialog");
const t = (k: string) => k;

const agent = (id: string, verdict: IdleAgent["verdict"], idleSecs: number, reasons: IdleAgent["reasons"] = [], projectId: string | null = "p1"): IdleAgent => ({
  cutexSessionId: id, name: id, projectId, runtime: "codex", idleSince: null, idleSecs, verdict, reasons,
});

beforeEach(() => {
  fx.features = new Set(["stop-idle-agents"]);
  fx.pinned = new Set();
  fx.stopped = [];
  fx.actions = [];
  lib.closeStopIdle();
  lib.clearIdleListings();
  fx.hostRows = undefined;
});

// Owner 2026-10-24: never the Director, never an agent waiting on its own delegations — blocked here, whatever cutex says.
it("the Director and an agent awaiting its delegations can never be ticked", () => {
  const rows = lib.idleRows([agent("d", "caution", 100, ["director"], null), agent("w", "stoppable", 100, ["awaitingDelegations"]), agent("ok", "stoppable", 100)], {}, new Set());
  expect(rows.map((r) => [r.cutexSessionId, r.verdict, r.preselect, r.selectable])).toEqual([
    ["ok", "stoppable", true, true],
    ["d", "blocked", false, false],
    ["w", "blocked", false, false],
  ]);
  expect(lib.blockingReasons(rows[1]!)).toEqual(["director"]);
});

it("rows: a pinned stoppable agent is a caution, blocked rows cannot be ticked, independent scope filters", () => {
  fx.pinned = new Set(["b"]);
  const rows = lib.idleRows([agent("a", "stoppable", 3600), agent("b", "stoppable", 7200), agent("c", "blocked", 9000, ["activeTurn"]), agent("d", "caution", 100, ["director"], null)], {}, fx.pinned);
  expect(rows.map((r) => [r.cutexSessionId, r.verdict, r.preselect, r.selectable])).toEqual([
    ["a", "stoppable", true, true],
    ["b", "caution", false, true],
    ["c", "blocked", false, false],
    ["d", "blocked", false, false],
  ]);
  expect(rows[1]!.reasons).toEqual(["pinned"]);
  expect(lib.idleRows([agent("a", "stoppable", 1), agent("d", "stoppable", 1, [], null)], { independent: true }, new Set()).map((r) => r.cutexSessionId)).toEqual(["d"]);
});


it("the menu: one plain item (下线空闲的…) that opens the dialog, only with the capability", () => {
  fx.features = new Set();
  expect(lib.stopIdleMenuEntries(lib.hostIdleScope("local", "HOST-A"), t)).toEqual([]);
  expect(lib.hostStopIdleEntries(t)).toEqual([]);
  fx.features = new Set(["stop-idle-agents"]);
  const entries = lib.stopIdleMenuEntries(lib.hostIdleScope("local", "HOST-A"), t) as { label: string; title?: string; submenu?: unknown; onSelect(): void }[];
  expect(entries.map((e) => e.label)).toEqual(["stopIdle.menu"]);
  expect(entries[0]!.title).toBe("stopIdle.entryHint");
  expect(entries[0]!.submenu).toBeUndefined();
  entries[0]!.onSelect();
  expect(lib.useStopIdle.getState()).toMatchObject({ open: true, scope: { hostId: "local", label: "HOST-A" } });
  expect(lib.hostStopIdleEntries(t).at(-1)).toBe("separator");
});

it("custom idle time: whole numbers of minutes / hours / days, 0 = all", () => {
  expect(lib.customIdleSecs("0", "m")).toBe(0);
  expect(lib.customIdleSecs("0", "d")).toBe(0);
  expect(lib.customIdleSecs("45", "m")).toBe(2700);
  expect(lib.customIdleSecs("-1", "m")).toBeNull();
  expect(lib.customIdleSecs("", "m")).toBeNull();
});

function mount() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(h(StopIdleDialog)));
  return {
    host,
    rows: () => [...host.querySelectorAll<HTMLElement>("[data-testid=stop-idle-row]")],
    ticked: () => [...host.querySelectorAll<HTMLElement>("[data-testid=stop-idle-row]")].filter((r) => r.querySelector("[role=checkbox]")!.getAttribute("aria-checked") === "true").map((r) => r.querySelector("[role=checkbox]")!.getAttribute("aria-label")),
    confirm: () => host.querySelector<HTMLButtonElement>("[data-testid=stop-idle-confirm]")!,
    done: () => {
      act(() => root.unmount());
      host.remove();
      lib.closeStopIdle();
    },
  };
}

it("lists with 0, ticks the stoppable, folds the blocked into 未列入, takes the ticked offline with 0 and the mode, 撤销 brings them back", async () => {
  fx.idleCalls.length = 0;
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("a", "stoppable", 3600), agent("b", "stoppable", 5000), agent("c", "caution", 4000, ["awaitingDelegations"]), agent("x", "blocked", 9999, ["ownerQueue"])] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", label: "HOST-A" }));
  expect(fx.idleCalls).toEqual([{ minIdleSecs: 0 }]);
  expect(d.rows().map((r) => r.getAttribute("data-verdict"))).toEqual(["stoppable", "stoppable"]);
  const skipped = d.host.querySelector("[data-testid=stop-idle-skipped]")!;
  expect(skipped.querySelector("summary")!.textContent).toBe("stopIdle.notListed(2)stopIdle.reason.ownerQueue 1 · stopIdle.reason.awaitingDelegations 1");
  expect(d.confirm().textContent).toBe("stopIdle.confirmWakeable(2)");
  // Blocked ones cannot be ticked, whatever is clicked.
  act(() => lib.toggleIdleRow("c"));
  act(() => lib.setIdleTicks(["x"], true));
  act(() => lib.setStopIdleMode("stopped"));
  expect(d.confirm().textContent).toBe("stopIdle.confirmStopped(2)");
  await act(async () => d.confirm().click());
  expect(fx.stopped[0]).toMatchObject({ sessionIds: ["b", "a"], minIdleSecs: 0, mode: "stopped" });
  const result = d.host.querySelector("[data-testid=stop-idle-result]")!.textContent;
  expect(result).toContain("stopIdle.doneStopped(1)");
  expect(result).toContain("stopIdle.reason.activeTurn");
  await act(async () => d.host.querySelector<HTMLButtonElement>("[data-testid=stop-idle-undo]")!.click());
  expect(fx.actions).toEqual([["a", "cutex/runtime/online"]]);
  d.done();
});

it("nothing ticked: 下线 stays focusable and says why, a press stops nothing; 取消 is the ghost face (UI audit P1-7)", async () => {
  fx.idleCalls.length = 0;
  fx.stopped.length = 0;
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("a", "stoppable", 3600)] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", label: "HOST-A" }));
  act(() => lib.setIdleTicks(["a"], false));
  const confirm = d.confirm();
  expect(confirm.disabled).toBe(false);
  expect(confirm.getAttribute("aria-disabled")).toBe("true");
  expect(confirm.dataset.tip).toBe("stopIdle.pickFirst");
  await act(async () => confirm.click());
  expect(fx.stopped).toEqual([]);
  expect(confirm.className).toContain("bg-accent");
  const cancel = [...d.host.querySelectorAll("button")].find((b) => b.textContent === "stopIdle.cancel")!;
  expect(cancel.className).toContain("hover:bg-hover");
  expect(cancel.className).not.toContain("bg-surface-2");
  d.done();
});

it("no online agent here, or only blocked ones: 下线 says so, not 「先勾选」 (review P1-7)", async () => {
  fx.stopped.length = 0;
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("x", "blocked", 9999, ["ownerQueue"])] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", label: "HOST-A" }));
  expect(d.confirm().dataset.tip).toBe("stopIdle.none");
  expect(d.confirm().getAttribute("aria-description")).toBe("stopIdle.none");
  await act(async () => d.confirm().click());
  expect(fx.stopped).toEqual([]);
  d.done();
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [] };
  const e = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", label: "HOST-A" }));
  expect(e.confirm().dataset.tip).toBe("stopIdle.noneOnline");
  e.done();
});

it("the idle time only pre-ticks: shorter ones are listed and can be ticked; the owner's ticks survive a new time; 按空闲时间重选 forgets them", async () => {
  fx.idleCalls.length = 0;
  fx.listing = { now: "", minIdleSecs: 0, projectId: "p1", agents: [agent("long", "stoppable", 7200), agent("short", "stoppable", 300), agent("unknown", "stoppable", null as never)] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  expect(fx.idleCalls).toEqual([{ minIdleSecs: 0 }]);
  expect(d.ticked()).toEqual(["long"]);
  expect(d.rows().filter((r) => r.hasAttribute("data-under")).length).toBe(2);
  // Tick the 5-minute one by hand (a click on its box).
  act(() => d.rows()[1]!.querySelector<HTMLButtonElement>("[role=checkbox]")!.click());
  expect(d.ticked()).toEqual(["long", "short"]);
  // 3 hours: long is no longer pre-ticked, short stays (ticked by hand); no new listing.
  const chips = () => [...d.host.querySelectorAll<HTMLButtonElement>("[data-testid=stop-idle-threshold] button")];
  act(() => chips()[3]!.click());
  expect(fx.idleCalls).toHaveLength(1);
  expect(d.ticked()).toEqual(["short"]);
  // 全部 (0): every stoppable one, unknown idle time too.
  act(() => chips()[0]!.click());
  expect(d.ticked()).toEqual(["long", "short", "unknown"]);
  // A custom 0 is the same; 30 minutes and 重选 forget the hand tick.
  const custom = d.host.querySelector<HTMLInputElement>("[data-testid=stop-idle-custom]")!;
  act(() => lib.setIdleThreshold(1800));
  act(() => lib.resetIdleTicks());
  expect(d.ticked()).toEqual(["long"]);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(custom, "0");
    custom.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(lib.useStopIdle.getState().minIdleSecs).toBe(0);
  expect(d.ticked()).toEqual(["long", "short", "unknown"]);
  d.done();
});

it("one dialog for any scope: the dropdown lists 所有项目 / each project / 独立 and keeps the time and the owner's ticks", async () => {
  fx.idleCalls.length = 0;
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("a", "stoppable", 7200), agent("b", "stoppable", 60), agent("i", "stoppable", 7200, [], null)] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  // The scope is a searchable picker (EntitySelect: the project's icon): the trigger carries the value.
  const select = () => d.host.querySelector<HTMLButtonElement>("[data-testid=stop-idle-scope]")!;
  const rows = () => [...document.querySelectorAll<HTMLButtonElement>("[role=option][data-value]")];
  act(() => select().click());
  expect(rows().map((o) => [o.dataset.value, o.textContent])).toEqual([["local|all", "stopIdle.scope.all"], ["local|p:p1", "Waveline"], ["local|independent", "stopIdle.scope.independent"]]);
  expect(rows().filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.dataset.value)).toEqual(["local|p:p1"]);
  act(() => select().click());
  expect(select().dataset.value).toBe("local|p:p1");
  act(() => lib.toggleIdleRow("b"));
  // Closed trigger: ↑ steps to the previous scope, like a native select.
  await act(async () => { select().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); });
  expect(fx.idleCalls).toEqual([{ minIdleSecs: 0 }, { minIdleSecs: 0 }]);
  expect(select().dataset.value).toBe("local|all");
  // All projects: a group per project (independent last) with a box ticking the whole group.
  const groups = () => [...d.host.querySelectorAll<HTMLElement>("[data-testid=stop-idle-group]")];
  expect(groups().map((g) => g.getAttribute("data-project"))).toEqual(["p1", ""]);
  expect(d.ticked()).toEqual(["a", "b", "i"]);
  const box = groups()[0]!.querySelector<HTMLButtonElement>("h3 [role=checkbox]")!;
  expect(box.getAttribute("aria-checked")).toBe("true");
  act(() => box.click());
  expect(d.ticked()).toEqual(["i"]);
  act(() => d.rows()[0]!.querySelector<HTMLButtonElement>("[role=checkbox]")!.click());
  expect(groups()[0]!.querySelector("h3 [role=checkbox]")!.getAttribute("aria-checked")).toBe("mixed");
  // The independent scope: only agents without a project, no group headers.
  act(() => select().click());
  await act(async () => rows().find((o) => o.dataset.value === "local|independent")!.click());
  expect(d.rows().map((r) => r.querySelector("[role=checkbox]")!.getAttribute("aria-label"))).toEqual(["i"]);
  expect(d.host.querySelector("h3")).toBeNull();
  d.done();
});

it("主人启动锁 agents: a lock on the row, said once under 下线, ticked as usual", async () => {
  fx.listing = { now: "", minIdleSecs: 0, projectId: "p1", agents: [{ ...agent("a", "stoppable", 7200), ownerStartLocked: true }, agent("b", "stoppable", 7200, ["ownsServices"])] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  expect(d.ticked()).toEqual(["a", "b"]);
  const lock = d.rows()[0]!.querySelector<HTMLElement>("[data-stop-idle-lock]");
  expect(lock?.dataset.stopIdleLock).toBe("locked");
  expect(lock?.title).toBe("stopIdle.locked");
  expect(d.rows()[1]!.querySelector("[data-stop-idle-lock]")).toBeNull();
  // No repeated reason text on the rows.
  expect(d.rows()[0]!.textContent).not.toContain("stopIdle.locked");
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")!.textContent).toBe("stopIdle.startOnlySome(1)");
  act(() => lib.toggleIdleRow("b"));
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")!.textContent).toBe("stopIdle.startOnlyAll");
  act(() => lib.toggleIdleRow("a"));
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")).toBeNull();
  d.done();
});

// Review ffcd9a552 P1: with the 主人启动锁 (runtime-owner-start-lock) either mode lets cutex start an unlocked agent
// again for new work, so neither may promise 「不自动唤醒」; the locked count shows for both modes, with where to lock.
const modeWords = (host: HTMLElement) => [...host.querySelectorAll("[data-testid=stop-idle-mode] label")].map((l) => l.textContent);
it("a host with the startup lock: the modes say both can wake again, the locked count shows for both, and where to lock", async () => {
  fx.features = new Set(["stop-idle-agents", "runtime-owner-start-lock"]);
  fx.stopped = [];
  fx.listing = { now: "", minIdleSecs: 0, projectId: "p1", agents: [{ ...agent("a", "stoppable", 7200), ownerStartLocked: true }, agent("b", "stoppable", 7200)] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  expect(modeWords(d.host)).toEqual(["stopIdle.mode.wakeableLockstopIdle.mode.wakeableLockHint", "stopIdle.mode.stoppedLockstopIdle.mode.stoppedLockHint"]);
  expect(d.host.textContent).not.toContain("stopIdle.mode.stoppedHint");
  expect(d.host.querySelector("[data-testid=stop-idle-lock-advice]")!.textContent).toBe("stopIdle.lockAdvice");
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")!.textContent).toBe("stopIdle.lockedSome(1)");
  act(() => lib.setStopIdleMode("stopped"));
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")!.textContent).toBe("stopIdle.lockedSome(1)");
  act(() => lib.toggleIdleRow("b"));
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")!.textContent).toBe("stopIdle.lockedAll");
  act(() => lib.toggleIdleRow("a"));
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")).toBeNull();
  expect(d.host.querySelector("[data-testid=stop-idle-lock-advice]")).not.toBeNull();
  // Stopping never writes a lock: only the stop goes out, with the chosen mode.
  act(() => lib.toggleIdleRow("b"));
  fx.actions = [];
  await act(async () => d.confirm().click());
  expect(fx.stopped.at(-1)).toMatchObject({ mode: "stopped", sessionIds: ["b"] });
  expect(fx.actions.filter(([, m]) => m.includes("ownerStartLock"))).toEqual([]);
  d.done();
});

it("an older host (no startup lock): the modes keep their words and no lock advice shows", async () => {
  fx.listing = { now: "", minIdleSecs: 0, projectId: "p1", agents: [agent("a", "stoppable", 7200)] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  expect(modeWords(d.host)).toEqual(["stopIdle.mode.wakeablestopIdle.mode.wakeableHint", "stopIdle.mode.stoppedstopIdle.mode.stoppedHint"]);
  expect(d.host.querySelector("[data-testid=stop-idle-lock-advice]")).toBeNull();
  d.done();
});

// An older backend (r339) still sends the `ownerStartOnly` note: the same lock, in words that name the older backend.
// Review 0882669d9 P1: at 480×560 (English) the list's own min-h-0 let it shrink to nothing under the pickers and
// notes while 下线 8 个 could still be pressed. The list keeps a minimum height; the middle scrolls as one; the buttons
// sit outside it, at the bottom; the panel itself does not scroll (no second scroll around the buttons).
it("a short window: the list keeps a minimum height, the middle scrolls as one, the buttons stay outside it with the count", async () => {
  fx.features = new Set(["stop-idle-agents", "runtime-owner-start-lock"]);
  fx.listing = { now: "", minIdleSecs: 0, projectId: "p1", agents: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => agent(id, "stoppable", 7200)) };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  const panel = d.host.querySelector<HTMLElement>("[data-testid=stop-idle-dialog]")!;
  const body = panel.querySelector<HTMLElement>("[data-testid=stop-idle-body]")!;
  const list = panel.querySelector<HTMLElement>("[data-testid=stop-idle-list]")!;
  const footer = panel.querySelector<HTMLElement>("[data-testid=stop-idle-footer]")!;
  const classes = (el: HTMLElement) => el.className.split(/\s+/);
  expect(classes(panel)).not.toContain("overflow-y-auto");
  expect(classes(body)).toEqual(expect.arrayContaining(["min-h-0", "flex-1", "overflow-y-auto"]));
  expect(classes(list).some((c) => /^min-h-\[(?!0)/.test(c))).toBe(true);
  expect(classes(list)).not.toContain("min-h-0");
  for (const part of ["stop-idle-list", "stop-idle-mode", "stop-idle-lock-note"]) expect(body.contains(panel.querySelector(`[data-testid=${part}]`)), part).toBe(true);
  expect(body.contains(footer)).toBe(false);
  expect(footer.parentElement).toBe(panel);
  expect(classes(footer)).toContain("shrink-0");
  expect(footer.contains(d.confirm())).toBe(true);
  expect(d.confirm().textContent).toContain("(8)");
  d.done();
});

it("an older backend's ownerStartOnly note keeps the lock and the 下线 hint", async () => {
  fx.listing = { now: "", minIdleSecs: 0, projectId: "p1", agents: [agent("a", "stoppable", 7200, ["ownerStartOnly"])] };
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  const lock = d.rows()[0]!.querySelector<HTMLElement>("[data-stop-idle-lock]");
  expect(lock?.dataset.stopIdleLock).toBe("legacy");
  expect(lock?.title).toBe("stopIdle.reason.ownerStartOnly");
  expect(d.rows()[0]!.textContent).not.toContain("stopIdle.reason.ownerStartOnly");
  expect(d.host.querySelector("[data-testid=stop-idle-start-only]")!.textContent).toBe("stopIdle.startOnlyAll");
  d.done();
});

// Owner 2026-12-16: the dialog opens at once from a menu; a listing that fails says so with 重试 (no reopening);
// each idle-time chip shows how many it would pre-tick.
it("a failed listing offers 重试 in the dialog; the idle-time chips carry their counts", async () => {
  fx.listing = null;
  const d = mount();
  await act(async () => lib.openStopIdle({ hostId: "local", label: "HOST-A" }));
  expect(d.host.querySelector("[data-testid=stop-idle-error]")!.textContent).toContain("stopIdle.failed(unsupported)");
  expect(d.host.querySelector("[data-testid=stop-idle-confirm]")).toBeNull();
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("a", "stoppable", 7200), agent("b", "stoppable", 600), agent("x", "blocked", 9999, ["ownerQueue"])] };
  await act(async () => d.host.querySelector<HTMLButtonElement>("[data-testid=stop-idle-retry]")!.click());
  expect(d.host.querySelector("[data-testid=stop-idle-error]")).toBeNull();
  expect(d.rows().length).toBe(2);
  // 全部 / 30 分钟 / 1 小时 / 3 小时 / 1 天: the blocked one never counts.
  expect([...d.host.querySelectorAll("[data-testid=stop-idle-preset-count]")].map((n) => n.textContent)).toEqual(["2", "1", "1", "0", "0"]);
  d.done();
});

it("owner 2026-12-18: cutex lists every agent with projectId null; the host's own membership puts them in their project", async () => {
  // As r337 answers: no projectId on active sessions, whatever the project.
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("g1", "stoppable", 7200, [], null), agent("g2", "blocked", 9999, ["ownerQueue"], null), agent("o", "stoppable", 7200, [], null), agent("i", "stoppable", 7200, [], null)] };
  fx.hostRows = { g1: { projectId: "p1" }, g2: { projectId: "p1" }, o: { projectId: "p2" }, i: { projectId: null } };
  fx.idleCalls.length = 0;
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  expect(fx.idleCalls).toEqual([{ minIdleSecs: 0 }]);
  expect(lib.useStopIdle.getState().rows.map((r) => r.cutexSessionId)).toEqual(["g1", "g2"]);
  await act(async () => lib.setStopIdleScope({ hostId: "local", independent: true, label: "独立" }));
  expect(lib.useStopIdle.getState().rows.map((r) => r.cutexSessionId)).toEqual(["i"]);
  // A host row without membership (older host): the listing's value stands.
  expect(lib.withProjects([agent("z", "stoppable", 1, [], "p9")], { z: {} })[0]!.projectId).toBe("p9");
});

it("the empty state says why: no online agent in the scope, or online ones that cannot go offline now", async () => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [] };
  await act(async () => lib.openStopIdle({ hostId: "local", projectId: "p1", label: "Waveline" }));
  await act(async () => root.render(<StopIdleDialog />));
  expect(el.querySelector("[data-testid=stop-idle-empty]")?.getAttribute("data-empty")).toBe("noneOnline");
  expect(el.textContent).toContain("stopIdle.noneOnline");
  fx.listing = { now: "", minIdleSecs: 0, projectId: null, agents: [agent("x", "blocked", 9999, ["ownerQueue"])] };
  await act(async () => lib.retryStopIdle());
  expect(el.querySelector("[data-testid=stop-idle-empty]")?.getAttribute("data-empty")).toBe("blocked");
  act(() => root.unmount());
  el.remove();
});

// @vitest-environment jsdom
// The agent page's 信息 / 规则 / 管理 tabs and the rows they draw from the agent menu (owner 2026-12-21 方向 A; 2026-12-22
// 方案 1: 权限 joined 规则, 暂停 · 运行时 · 归档 moved from 信息 to 管理):
// - components/ActionRows: a menu action as a page row that does what its menu row does (confirm, click twice when armed,
//   why when disabled, what it does under its label when `explain`);
// - 信息: the 编辑信息 form in place, who the agent is only (保存 saves through the same path as the dialog, without the
//   start switches, and redraws it from the saved agent); it never drops an edit on its own (review of 10a167393 P2-1): 保存
//   writes onto the newest row with a fence taken then, a failure says so, a revision from elsewhere waits while edited;
// - the rows are built when what they show changes, not per streamed frame, and load nothing themselves (P2-2);
// - the quick bar's 「{{agent}}页」 entry opens the page.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

type Life = { pause: unknown[]; runtime: unknown[]; archive: unknown[]; pauseItems: unknown[] };
const state = vi.hoisted(() => ({
  confirms: [] as string[],
  confirmAnswer: true,
  saved: [] as unknown[],
  mounts: 0,
  opened: [] as unknown[],
  life: null as null | Life | ((session: Record<string, unknown>) => Life),
  session: { cutexSessionId: "eva", displayName: "Eva", revision: 3, lifecycle: "active" } as Record<string, unknown>,
  view: { asksPaused: null, runtimeGeneration: 1, frame: 0 } as Record<string, unknown>,
  setups: [] as unknown[],
  save: null as null | (() => Promise<boolean>),
  builds: { settings: [] as unknown[], life: [] as unknown[] },
  preloads: 0,
  features: new Set<string>(),
  guardApplies: [] as boolean[],
}));
// One t per locale, as the app's (a new one only when the locale changes).
vi.mock("../src/renderer/src/i18n", () => { const t = (key: string) => key; return { useI18n: () => ({ t }) }; });
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: (m: string) => (state.confirms.push(m), Promise.resolve(state.confirmAnswer)) }));
vi.mock("../src/renderer/src/store", () => {
  const NO_FEATURES = new Set<string>();
  // The sidebar keeps its row (and lists) until the row changes, like the real snapshot; the view is new every frame.
  let bar: { session: unknown; sidebar: unknown } | null = null;
  const sidebar = () => (bar?.session === state.session ? bar.sidebar : (bar = { session: state.session, sidebar: { active: [state.session], retired: [], hostRows: {} } }).sidebar);
  const app = () => ({ sidebar: sidebar(), view: state.view });
  const useApp = Object.assign((sel: (s: unknown) => unknown) => sel(app()), { getState: app });
  return { useApp, sidebarOf: (s: { sidebar: unknown }) => s.sidebar, featuresOf: () => (state.features.size ? state.features : NO_FEATURES), viewOf: (s: { view: unknown }) => s.view };
});
vi.mock("../src/renderer/src/lib/agentPause", () => ({ useAgentPauses: (sel: (s: unknown) => unknown) => sel(NO_CACHE) }));
vi.mock("../src/renderer/src/lib/quotaContinue", () => ({ quotaContinueApplies: () => false }));
vi.mock("../src/renderer/src/components/QuotaContinueSwitch", () => ({ QuotaContinueSwitch: () => <span data-quota-switch="" /> }));
vi.mock("../src/renderer/src/lib/claudeRepin", () => ({ useRepinCache: (sel: (s: unknown) => unknown) => sel(NO_CACHE) }));
vi.mock("../src/renderer/src/lib/menus", () => ({
  agentInfoSetup: (session: { displayName: string; cutexSessionId: string; revision: number }) => {
    const identity = session.displayName === "Eva" ? {} : { displayName: session.displayName };
    const setup = { session, name: session.displayName, color: null, seed: session.cutexSessionId, initial: { ...identity, note: `saved r${session.revision}` }, options: {}, before: { ...identity, note: `saved r${session.revision}` }, memory: true, autoOnline: false, current: () => true };
    state.setups.push(setup);
    return setup;
  },
  // The real one drops the start switches (tested with lib/menus in agentPageOverview.test); here it marks the setup.
  identityInfoSetup: (setup: Record<string, unknown>) => ({ ...setup, memory: undefined, autoOnline: undefined, identity: true }),
  saveAgentInfo: (setup: unknown, after: unknown) => (state.saved.push([setup, after]), state.save ? state.save() : Promise.resolve(true)),
  agentLifecycleEntries: (...a: unknown[]) => (state.builds.life.push(a[3]), typeof state.life === "function" ? state.life(a[0] as Record<string, unknown>) : state.life),
  agentSettingsParts: (...a: unknown[]) => (state.builds.settings.push(a[3]), { claude: [], quota: null, mcp: null }),
  preloadAgentRows: () => void (state.preloads += 1),
}));
vi.mock("../src/renderer/src/components/AgentInfoDialog", async () => {
  const { useEffect, useState } = await import("react");
  return {
    // The form: its note is the draft; it reports the value it would save after each draw, like the real one.
    AgentInfoDialog: ({ embedded, initial, resolve, onDraft, busy }: { embedded?: boolean; initial: { note: string }; resolve(v: unknown): void; onDraft?(v: unknown): void; busy?: boolean }) => {
      const [original] = useState(initial);
      const [note, setNote] = useState(initial.note);
      useEffect(() => { state.mounts += 1; }, []);
      useEffect(() => { onDraft?.({ ...original, note }); });
      return (
        <div data-dialog-stub={embedded ? "embedded" : "dialog"} data-note={note}>
          <button data-stub-edit="" onClick={() => setNote("edited")} />
          <button data-stub-edit-more="" onClick={() => setNote("edited more")} />
          <button data-stub-save="" disabled={busy} onClick={() => resolve({ ...original, note: note === initial.note ? "new" : note })} />
          <button data-stub-revert="" onClick={() => resolve(null)} />
        </div>
      );
    },
  };
});
// 额度守卫: the real quotaGuardApplies (runtime + the host's `quota-guard` feature); the view is handed over without a load.
vi.mock("../src/renderer/src/lib/quotaGuard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/renderer/src/lib/quotaGuard")>()),
  useQuotaGuard: (_hostId: string, sessionId: string, applies: boolean) => (state.guardApplies.push(applies), applies ? {
    cutexSessionId: sessionId, enabled: false, usedPercent: 98, keepalive: false, stopSubagents: true, setBy: null, setBySession: null, setAt: null,
    note: null, accountId: "default", supported: true, unsupportedReason: null, window: null, trip: null, last: null,
  } : null),
}));
// 规则's auto-approval panel reads the agent's declared tools; none here.
vi.mock("../src/renderer/src/lib/agentCutexRules", () => ({ useAgentCutexRules: () => null }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: (...a: unknown[]) => void state.opened.push(a) }));
vi.mock("../src/renderer/src/modules/conversation/AgentView", () => ({ AgentViewBody: () => null, useAgentViewTab: () => ({ title: "" }) }));

const NO_CACHE = vi.hoisted(() => ({ byKey: {} }));
import { ActionRows } from "../src/renderer/src/components/ActionRows";
import { AgentInfoTab, AgentManageTab, AgentRulesTab } from "../src/renderer/src/modules/conversation/AgentPageTabs";
import { AgentPageTrigger } from "../src/renderer/src/modules/conversation/AgentPageTrigger";
import type { MenuAction } from "../src/renderer/src/lib/contextMenu";
import { beginRuntimeStart, resetRuntimeStarts, runtimeStartView, START_DEADLINE_MS } from "../src/renderer/src/lib/runtimeStart";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  vi.useRealTimers();
  resetRuntimeStarts();
  state.confirms = [];
  state.confirmAnswer = true;
  state.saved = [];
  state.mounts = 0;
  state.opened = [];
  state.life = null;
  state.session = { cutexSessionId: "eva", displayName: "Eva", revision: 3, lifecycle: "active" };
  state.view = { asksPaused: null, runtimeGeneration: 1, frame: 0 };
  state.setups = [];
  state.save = null;
  state.builds = { settings: [], life: [] };
  state.preloads = 0;
  state.features = new Set();
  state.guardApplies = [];
});
const rowButton = (label: string) => host.querySelector(`[data-action-row="${label}"]`) as HTMLButtonElement;
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); };

it("a row does what its menu row does: confirm asks first, armed runs on the second click, the page is told after", async () => {
  const ran: string[] = [];
  const done = vi.fn();
  const entries: MenuAction[] = [
    { label: "Archive", danger: true, confirm: "Archive Eva?", onSelect: () => void ran.push("archive") },
    { label: "Restart", armed: "Click again to restart", onSelect: () => void ran.push("restart") },
  ];
  act(() => root.render(<ActionRows entries={entries} onDone={done} />));
  state.confirmAnswer = false;
  await click(rowButton("Archive"));
  expect(state.confirms).toEqual(["Archive Eva?"]);
  expect(ran).toEqual([]);
  state.confirmAnswer = true;
  await click(rowButton("Archive"));
  expect(ran).toEqual(["archive"]);
  expect(done).toHaveBeenCalledTimes(1);
  await click(rowButton("Restart"));
  expect(rowButton("Restart").textContent).toBe("Click again to restart");
  expect(ran).toEqual(["archive"]);
  await click(rowButton("Restart"));
  expect(ran).toEqual(["archive", "restart"]);
  expect(done).toHaveBeenCalledTimes(2);
});

it("a disabled row says why beside it; `explain` puts what a row does under its label; submenus open out", () => {
  const entries = [
    { label: "Pause", info: "Stops after the running turn.", onSelect: () => {} },
    "separator" as const,
    { label: "More", onSelect: () => {}, submenu: [{ label: "Delete", disabled: true, title: "Archive it first", onSelect: () => {} }] },
  ];
  act(() => root.render(<ActionRows entries={entries} explain />));
  expect([...host.querySelectorAll("[data-action-row]")].map((r) => r.getAttribute("data-action-row"))).toEqual(["Pause", "Delete"]);
  expect(host.querySelector("[data-action-row='Pause'] [data-action-row-info]")!.textContent).toBe("Stops after the running turn.");
  expect(host.querySelector("[data-action-row='Delete'] [data-action-row-why]")!.textContent).toBe("Archive it first");
  expect(rowButton("Delete").disabled).toBe(true);
  // The row's own words are what is clicked (a row with no prompt shows its label, never an empty button).
  expect(host.querySelector("[data-action-row='Pause'] [data-action-row-label]")!.textContent).toBe("Pause");
});

const EMPTY_LIFE = { pause: [], runtime: [], archive: [], pauseItems: [] };
const info = () => act(() => root.render(<AgentInfoTab hostId="local" sessionId="eva" />));
const manage = () => act(() => root.render(<AgentManageTab hostId="local" sessionId="eva" />));
const form = () => host.querySelector("[data-dialog-stub]")!;
/** The agent's row changes (another device, a runtime start): a new row object with a new revision. */
const rowChanges = (revision: number) => { state.session = { ...state.session, revision }; info(); };

it("信息: the 编辑信息 form in place; 保存 saves like the dialog and draws the form again, 还原 only draws it again", async () => {
  state.life = EMPTY_LIFE;
  info();
  expect(form().getAttribute("data-dialog-stub")).toBe("embedded");
  const before = state.mounts;
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  // Who the agent is only: the start switches are not part of what 保存 writes (they live on 管理).
  expect(state.saved).toEqual([[expect.objectContaining({ name: "Eva", seed: "eva", identity: true, memory: undefined, autoOnline: undefined }), { note: "new" }]]);
  expect(host.querySelector("[data-agent-page-lifecycle], [data-agent-page-group]")).toBeNull();
  expect(state.mounts).toBeGreaterThan(before);
  const again = state.mounts;
  await click(host.querySelector("[data-stub-revert]") as HTMLElement);
  expect(state.saved).toHaveLength(1);
  expect(state.mounts).toBeGreaterThan(again);
});

it("信息 保存 writes onto the newest row with a fence taken then, the changes measured from where the form started", async () => {
  state.life = EMPTY_LIFE;
  info();
  await click(host.querySelector("[data-stub-edit]") as HTMLElement);
  // The row moved on while the owner was editing (a host switch in between leaves an old fence stale the same way).
  rowChanges(4);
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  const [setup, after] = state.saved[0] as [{ session: { revision: number }; before: unknown }, unknown];
  expect(setup.session.revision).toBe(4);
  expect(setup.before).toEqual({ note: "saved r3" });
  expect(after).toEqual({ note: "edited" });
});

it("信息 keeps an unsaved edit when the row changes elsewhere, and says so; without an edit it follows at once", async () => {
  state.life = EMPTY_LIFE;
  info();
  const first = state.mounts;
  rowChanges(4);
  expect(state.mounts).toBe(first + 1);
  expect(form().getAttribute("data-note")).toBe("saved r4");
  await click(host.querySelector("[data-stub-edit]") as HTMLElement);
  rowChanges(5);
  expect(form().getAttribute("data-note")).toBe("edited");
  expect(state.mounts).toBe(first + 1);
  expect(host.querySelector("[data-agent-page-info-elsewhere]")!.textContent).toBe("conversation.agentPage.changedElsewhere");
  // 还原 shows the newest.
  await click(host.querySelector("[data-stub-revert]") as HTMLElement);
  expect(form().getAttribute("data-note")).toBe("saved r5");
  expect(host.querySelector("[data-agent-page-info-elsewhere]")).toBeNull();
});

it("信息 says when 保存 wrote nothing or failed, and keeps the form with the edit", async () => {
  state.life = EMPTY_LIFE;
  info();
  await click(host.querySelector("[data-stub-edit]") as HTMLElement);
  const mounted = state.mounts;
  state.save = () => Promise.resolve(false);
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("conversation.agentPage.saveStale");
  state.save = () => Promise.reject(new Error("revision conflict"));
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("conversation.agentPage.saveFailed");
  expect(form().getAttribute("data-note")).toBe("edited");
  expect(state.mounts).toBe(mounted);
});

it("规则: 额度 stands before the permission groups and shows for every agent (owner 2026-12-29)", () => {
  act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />));
  const groups = [...host.querySelectorAll("[data-agent-page-group]")].map((g) => g.getAttribute("data-agent-page-group"));
  expect(groups).toContain("quota");
  for (const later of ["cutex", "tools", "allow"]) if (groups.includes(later)) expect(groups.indexOf("quota")).toBeLessThan(groups.indexOf(later));
  expect(host.querySelector("[data-agent-page-group=quota] [data-quota-switch]")).not.toBeNull();
  // The switch it cannot use is not a rule to set.
  expect(host.querySelector("[data-agent-page-model-hint]")!.textContent).toBe("conversation.agentPage.noRules");
});

it("the rows are built when what they show changes, never per streamed frame, and load once per agent", () => {
  state.life = EMPTY_LIFE;
  manage();
  act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />));
  const life = state.builds.life.length;
  const settings = state.builds.settings.length;
  // Twenty streamed frames: a new view object each time, nothing the rows show.
  for (let frame = 1; frame <= 20; frame++) { state.view = { ...state.view, frame }; act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />)); }
  expect(state.builds.settings.length).toBe(settings);
  // The rows never load (the menu does on each open); the page asks once per agent.
  expect(state.builds.settings.every((o) => (o as { load?: boolean }).load === false)).toBe(true);
  expect(state.builds.life.every((o) => (o as { load?: boolean }).load === false)).toBe(true);
  expect(life).toBe(1);
  expect(state.preloads).toBe(2);
  // Its queue pause changes: built again.
  state.view = { ...state.view, asksPaused: { kind: "owner" } };
  act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />));
  expect(state.builds.settings.length).toBe(settings + 1);
});

it("管理's runtime row follows a start of ours and its deadline, as the menu: 启动中, then 启动未确认 (review of 09f54be3f P3-1)", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  state.session = { ...state.session, runtime: { status: "offline", runtimeGeneration: 1 } };
  // The runtime row says what the menu's would: the start phase lib/runtimeStart reports when it is built.
  state.life = (s) => ({ ...EMPTY_LIFE, runtime: [{ label: runtimeStartView("local", "eva", s.runtime as { status: string; runtimeGeneration: number })?.phase ?? "start", onSelect: () => {} }] });
  manage();
  const label = () => host.querySelector("[data-agent-page-group='runtime'] [data-action-row]")!.getAttribute("data-action-row");
  expect(label()).toBe("start");
  // 启动: cutex has not answered, the agent's row is unchanged.
  act(() => void beginRuntimeStart("local", "eva"));
  expect(label()).toBe("starting");
  act(() => void vi.advanceTimersByTime(START_DEADLINE_MS + 50));
  expect(label()).toBe("unconfirmed");
});

it("信息 保存 waits while a save is in flight, and an edit made meanwhile stays as a new unsaved edit (review of 09f54be3f P3-2)", async () => {
  state.life = EMPTY_LIFE;
  let finish: (ok: boolean) => void = () => {};
  state.save = () => new Promise<boolean>((r) => { finish = r; });
  info();
  await click(host.querySelector("[data-stub-edit]") as HTMLElement);
  const mounted = state.mounts;
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  expect((host.querySelector("[data-stub-save]") as HTMLButtonElement).disabled).toBe(true);
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  expect(state.saved).toHaveLength(1);
  // The owner goes on editing; the save lands (the agent's row is the saved one).
  await click(host.querySelector("[data-stub-edit-more]") as HTMLElement);
  state.session = { ...state.session, revision: 4 };
  await act(async () => { finish(true); });
  info();
  expect(form().getAttribute("data-note")).toBe("edited more");
  expect(state.mounts).toBe(mounted);
  expect(host.querySelector("[data-agent-page-info-form]")!.getAttribute("data-agent-page-info-form")).toBe("dirty");
  expect(host.querySelector("[data-agent-page-info-elsewhere]")).toBeNull();
  expect((host.querySelector("[data-stub-save]") as HTMLButtonElement).disabled).toBe(false);
  // The next 保存 measures from what was saved.
  state.save = null;
  await click(host.querySelector("[data-stub-save]") as HTMLElement);
  const [setup, after] = state.saved[1] as [{ before: unknown }, unknown];
  expect(setup.before).toEqual({ note: "saved r4" });
  expect(after).toEqual({ note: "edited more" });
  // Saved with nothing edited since: the form is drawn again from the saved agent.
  expect(state.mounts).toBe(mounted + 1);
});

it("管理: 暂停 · 运行时 · 归档 from the agent menu's own rows, each saying what it does, 归档 last", () => {
  state.life = {
    pause: [{ label: "Pause Eva", info: "Stops after the running turn.", onSelect: () => {} }, false],
    runtime: [{ label: "Restart runtime", armed: "again", onSelect: () => {} }],
    archive: [{ label: "Archive", danger: true, onSelect: () => {} }],
    pauseItems: [],
  };
  manage();
  const groups = [...host.querySelectorAll("[data-agent-page-lifecycle] [data-agent-page-group]")];
  expect(groups.map((g) => g.getAttribute("data-agent-page-group"))).toEqual(["pause", "runtime", "archive"]);
  expect(groups[0]!.querySelector("[data-action-row-info]")!.textContent).toBe("Stops after the running turn.");
  expect(groups[1]!.querySelector("[data-agent-page-group-info]")!.textContent).toBe("conversation.agentPage.runtimeInfo");
  expect([...groups[2]!.querySelectorAll("[data-agent-page-group-info]")].map((p) => p.textContent)).toEqual(["conversation.agentPage.archiveInfo"]);
});

it("归档's words follow the case: archived, permanently retired, and 删除 when offered (review P3-1)", () => {
  const lines = () => [...host.querySelectorAll("[data-agent-page-group='archive'] [data-agent-page-group-info]")].map((p) => p.textContent);
  state.life = { ...EMPTY_LIFE, archive: [{ label: "menu.restore", onSelect: () => {} }, { label: "menu.delete", danger: true, onSelect: () => {} }] };
  state.session = { ...state.session, lifecycle: "retired", archiveKind: "soft", restorable: true };
  manage();
  expect(lines()).toEqual(["conversation.agentPage.archivedInfo", "conversation.agentPage.deleteInfo"]);
  state.life = { ...EMPTY_LIFE, archive: [{ label: "menu.restore", disabled: true, title: "never", onSelect: () => {} }] };
  state.session = { ...state.session, archiveKind: "permanent", restorable: false };
  manage();
  expect(lines()).toEqual(["conversation.agentPage.retiredInfo"]);
});

it("the quick bar's 「{{agent}}页」 opens the agent page, in the strip and in the composer's row", async () => {
  const toggle = vi.fn();
  for (const where of ["gutter", "composer"] as const) {
    act(() => root.render(<AgentPageTrigger hostId="local" sessionId="eva" open={false} toggle={toggle} where={where} />));
    const button = host.querySelector("[data-agent-page-quick]") as HTMLButtonElement;
    expect(button.getAttribute("aria-label")).toBe("conversation.agentPage.quickBar");
    await click(button);
  }
  expect(state.opened).toEqual([["conversation.agentView", {}, { focus: true, reveal: true }], ["conversation.agentView", {}, { focus: true, reveal: true }]]);
  // The folded strip's list closes behind it (GutterHost: an entry without a list opens no popover).
  expect(toggle).toHaveBeenCalledTimes(2);
});

it("the quick bar entry stands after the others, with no list of its own", async () => {
  vi.resetModules();
  vi.doUnmock("../src/renderer/src/modules/conversation/AgentView");
  const mod = (await import("../src/renderer/src/modules/conversation/index")).default as unknown as { contributes: Record<string, { id: string; anchor?: string; order: number; Body?: unknown; Trigger?: unknown }[]> };
  const entry = mod.contributes["conversation.gutter"]!.find((e) => e.id === "conversation.agentPageQuick");
  expect(entry).toMatchObject({ anchor: "top", order: 120 });
  expect(entry!.Body).toBeUndefined();
  expect(entry!.Trigger).toBeTypeOf("function");
}, 60_000);
it("信息 preserves a rename from elsewhere across consecutive saves of a note", async () => {
  state.life = EMPTY_LIFE;
  state.session = { ...state.session, displayName: "Local" };
  let finish!: (ok: boolean) => void;
  state.save = () => new Promise<boolean>((r) => { finish = r; });
  info();
  await click(host.querySelector("[data-stub-edit]")!);
  await click(host.querySelector("[data-stub-save]")!);
  await click(host.querySelector("[data-stub-edit-more]")!);
  state.session = { ...state.session, displayName: "Remote", revision: 4 };
  await act(async () => { finish(true); });
  await click(host.querySelector("[data-stub-save]")!);
  expect(state.saved[1]).toEqual([expect.objectContaining({ before: { displayName: "Remote", note: "saved r4" } }), { displayName: "Remote", note: "edited more" }]);
});

it.each([true, false])("信息 ignores a late save result after 还原 and a fresh edit (%s)", async (result) => {
  state.life = EMPTY_LIFE;
  let finish!: (ok: boolean) => void;
  state.save = () => new Promise<boolean>((r) => { finish = r; });
  info();
  await click(host.querySelector("[data-stub-edit]")!);
  await click(host.querySelector("[data-stub-save]")!);
  await click(host.querySelector("[data-stub-revert]")!);
  await click(host.querySelector("[data-stub-edit-more]")!);
  await act(async () => { finish(result); });
  expect(form().getAttribute("data-note")).toBe("edited more");
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("规则 › 额度守卫 shows only for a Claude agent of a host with the quota-guard capability (review P3-5)", () => {
  const group = () => host.querySelector("[data-agent-page-group='quota-guard']");
  const claude = { cutexSessionId: "eva", displayName: "Eva", revision: 3, lifecycle: "active", runtime: { backend: "claude_subscription" } };
  // A Claude agent, the host without the capability: hidden, nothing loaded.
  state.session = claude;
  act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />));
  expect(group()).toBeNull();
  expect(state.guardApplies.every((a) => !a)).toBe(true);
  // The capability, but a Codex agent: hidden too.
  state.features = new Set(["quota-guard"]);
  state.session = { cutexSessionId: "eva", displayName: "Eva", revision: 4, lifecycle: "active" };
  act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />));
  expect(group()).toBeNull();
  expect(state.guardApplies.every((a) => !a)).toBe(true);
  // Both: shown.
  state.session = { ...claude, revision: 5 };
  act(() => root.render(<AgentRulesTab hostId="local" sessionId="eva" />));
  expect(group()).not.toBeNull();
  expect(state.guardApplies.at(-1)).toBe(true);
});

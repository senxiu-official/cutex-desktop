// @vitest-environment jsdom
// Owner 2026-12-05 (「二次确认太过分」), group C: deletes / cancels with no inverse call hide the item at once and
// commit when the 撤销 toast goes (lib/undoToast deferWithUndo); 撤销 shows it again and writes nothing. Three
// patterns: a hidden set in the page (ModelList), a row hidden in place (usage Sources, 日历, 定期任务) and a
// module-level hidden set for views that can unmount within the toast (闹钟, the conversation's request card).
// Where a delayed commit could land after an external effect (an alarm / task due within the toast) the second click
// stays. Each pattern: hide → 撤销 → no call; hide → toast goes → exactly one call.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogModel, ProfileModelsView } from "../src/shared/ipc";
import type { AlarmView } from "../src/shared/alarms";
import type { UsageSource, UsageSourcesView } from "../src/shared/usageSources";
import type { PaAssistant, PaRequest, PaTemplate } from "../src/shared/personalAssistants";

const fx = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  host: {} as Record<string, ReturnType<typeof vi.fn>>,
  cancelAlarm: vi.fn(),
  notice: vi.fn(),
  patchAlarm: vi.fn(),
  cancelRequest: vi.fn(),
  refreshRequests: vi.fn(async () => {}),
  // One function for every render (a new `t` each render would re-run effects that depend on it).
  t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key),
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ locale: "en", t: fx.t }),
}));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...(await original<object>()),
  useTargetApi: () => fx.api, useTargetHostId: () => "local", useTargetFeatures: () => new Set<string>(),
}));
vi.mock("../src/renderer/src/lib/modelDisplay", async (original) => ({
  ...(await original<object>()), useModelName: () => (id: string) => id, modelLabel: (id: string) => id, updateProfileModelNames: () => {},
}));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => fx.host, hostDataNow: () => null, openHostAgent: () => Promise.resolve() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: () => ({ cancelAlarm: fx.cancelAlarm }), ui: { notice: fx.notice } } }));
vi.mock("../src/renderer/src/modules/alarms/store", () => ({ patchAlarm: fx.patchAlarm, useAgentAlarms: () => ({ pending: [], recent: [], nextAt: null }) }));
vi.mock("../src/renderer/src/lib/conversationScope", async (original) => ({ ...(await original<object>()), useConvHost: () => "h" }));
vi.mock("../src/renderer/src/lib/personalAssistantStore", async (original) => ({
  ...(await original<object>()), cancelRequest: fx.cancelRequest, refreshRequests: fx.refreshRequests, confirmRequest: vi.fn(),
}));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", async (original) => ({
  ...(await original<object>()),
  usePaHosts: () => [{ hostId: "h", featureSet: new Set<string>() }],
  sessionName: (_h: unknown, id: string | null) => id,
  projectName: (_h: unknown, id: string) => id,
  paErrorText: (e: unknown) => String(e instanceof Error ? e.message : e),
}));
vi.mock("../src/renderer/src/modules/personal-assistants/phase1Api", () => ({ phase1: { scopeRules: vi.fn(), saveScopeRules: vi.fn() } }));
vi.mock("../src/renderer/src/modules/personal-assistants/shelfData", () => ({ askAssistant: vi.fn() }));

const { ModelList } = await import("../src/renderer/src/components/settings/ProfileModels");
const { UsageSources } = await import("../src/renderer/src/modules/usage/Sources");
const { AlarmsBody } = await import("../src/renderer/src/modules/alarms/AlarmsStatus");
const { CalendarImport } = await import("../src/renderer/src/modules/personal-assistants/CalendarImport");
const { TemplatesCard } = await import("../src/renderer/src/modules/personal-assistants/TemplatesCard");
const { RequestToolRow } = await import("../src/renderer/src/modules/personal-assistants/RequestToolRow");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
const { settleShelfToast, undoShelfToast, useShelfToast, SHELF_TOAST_MS } = await import("../src/renderer/src/lib/shelves");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  // A toast left by the previous test commits first (its commit runs a microtask later), then the mocks start clean.
  settleShelfToast();
  await new Promise((r) => setTimeout(r, 0));
  vi.clearAllMocks();
  fx.api = {};
  fx.host = {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  host.remove();
});

const flush = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); });
const toastText = () => useShelfToast.getState().toast?.text ?? null;
const undo = () => act(() => undoShelfToast());
const expire = async () => { act(() => settleShelfToast()); await flush(); };
const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());

describe("ModelList (a hidden set in the page)", () => {
  const model = (id: string): CatalogModel => ({
    id, displayName: null, contextWindow: 272_000, maxContextWindow: 400_000, autoCompactTokenLimit: null, effectiveContextWindowPercent: null,
    inputModalities: ["text"], supportedReasoningEfforts: [], defaultReasoningEffort: null, isDefault: false, discovered: true,
    effective: { contextWindow: 272_000, contextWindowSource: "catalog", autoCompactTokenLimit: 244_800, autoCompactTokenLimitSource: "default90Percent" },
  }) as CatalogModel;
  const view = (ids: string[]): ProfileModelsView => ({
    profile: { id: "p", name: "P" }, catalogSupported: true, catalogPresent: true, selectedModel: "keep",
    profileOverrides: { modelContextWindow: null, modelAutoCompactTokenLimit: null }, discovery: null, models: ids.map(model), unsupportedModelFields: [], precedence: null,
  }) as unknown as ProfileModelsView;
  const removeOf = (id: string) => host.querySelector(`[data-model-row="${id}"] button[aria-label^="agent-config.profile.removeModel"]`);

  it("one click hides the row; 撤销 shows it again and deletes nothing", () => {
    fx.api.deleteModel = vi.fn();
    act(() => root.render(h(ModelList, { profile: "p", view: view(["keep", "gone"]), setView: vi.fn() })));
    click(removeOf("gone"));
    expect(host.querySelector('[data-model-row="gone"]')).toBeNull();
    expect(toastText()).toBe('undoToast.deleted{"name":"gone"}');
    undo();
    expect(host.querySelector('[data-model-row="gone"]')).toBeTruthy();
    expect(fx.api.deleteModel).not.toHaveBeenCalled();
  });

  it("the toast's 7 s end sends exactly one delete, and the answer becomes the view", async () => {
    vi.useFakeTimers();
    const after = view(["keep"]);
    fx.api.deleteModel = vi.fn(async () => after);
    const setView = vi.fn();
    act(() => root.render(h(ModelList, { profile: "p", view: view(["keep", "gone"]), setView })));
    click(removeOf("gone"));
    await act(async () => { await vi.advanceTimersByTimeAsync(SHELF_TOAST_MS); });
    expect(fx.api.deleteModel).toHaveBeenCalledTimes(1);
    expect(fx.api.deleteModel).toHaveBeenCalledWith("p", "gone");
    expect(setView).toHaveBeenCalledWith(after);
  });

  it("a refused delete shows the row again with the error", async () => {
    fx.api.deleteModel = vi.fn(async () => { throw new Error("nope"); });
    act(() => root.render(h(ModelList, { profile: "p", view: view(["keep", "gone"]), setView: vi.fn() })));
    click(removeOf("gone"));
    await expire();
    expect(host.querySelector('[data-model-row="gone"]')).toBeTruthy();
    expect(host.textContent).toContain("nope");
  });
});

describe("usage Sources (a row hidden in place)", () => {
  const source: UsageSource = { id: "src-1", kind: "claude-code", path: "/home/x/.claude", label: "Laptop Claude", billing: "subscription", enabled: true, supported: true, status: { scanning: false, lastScanAt: null, files: 0, rows: 0, errors: 0, lastError: null } } as unknown as UsageSource;
  const sources = { sources: [source], defaults: [], kinds: ["claude-code"], billing: ["subscription", "api"], scanIntervalSecs: 300 } as unknown as UsageSourcesView;
  const row = () => host.querySelector('button[aria-label="usage.sources.remove"]')!.closest("[hidden], div.-mx-4") as HTMLElement;

  it("hide → 撤销: nothing deleted; hide → toast goes: one delete with purge", async () => {
    fx.api.deleteUsageSource = vi.fn(async () => ({ ok: true, purged: true }));
    const onChanged = vi.fn();
    act(() => root.render(h(UsageSources, { view: sources, error: null, unsupported: false, onChanged })));
    click(host.querySelector('button[aria-label="usage.sources.remove"]'));
    expect(row().hidden).toBe(true);
    expect(toastText()).toBe('undoToast.removed{"name":"Laptop Claude"}');
    undo();
    expect(row().hidden).toBe(false);
    expect(fx.api.deleteUsageSource).not.toHaveBeenCalled();
    click(host.querySelector('button[aria-label="usage.sources.remove"]'));
    await expire();
    expect(fx.api.deleteUsageSource).toHaveBeenCalledTimes(1);
    expect(fx.api.deleteUsageSource).toHaveBeenCalledWith("src-1", true);
    expect(onChanged).toHaveBeenCalled();
    // Done: it stays hidden until the list read drops it.
    expect(row().hidden).toBe(true);
  });
});

describe("闹钟 (a module-level hidden set; the second click stays when due within the toast)", () => {
  const alarm = (id: string, inMs: number): AlarmView => ({
    id, alarmId: id, ownerKind: "agent", ownerCutexSessionId: "a", ownerName: null, targetCutexSessionId: "a", targetName: null,
    at: new Date(Date.now() + inMs).toISOString(), delaySeconds: null, state: "scheduled", attempts: 0, lastAttemptAt: null, lastError: null,
    messagePreview: `reminder ${id}`, messageChars: 10, messageTruncated: false,
  });
  const data = (list: AlarmView[]) => ({ hostId: "local", pending: list, recent: [], nextAt: null, error: null }) as never;
  const cancelButton = () => [...host.querySelectorAll("li button")].find((b) => b.textContent === "alarms.cancel");

  it("hide → 撤销: no cancel; hide → toast goes: one cancel; the panel closing meanwhile keeps it hidden", async () => {
    fx.cancelAlarm.mockResolvedValue({ ok: true, alarm: { ...alarm("alarm-1", 3_600_000), state: "cancelled" } });
    act(() => root.render(h(AlarmsBody, { sessionId: "a", data: data([alarm("alarm-1", 3_600_000)]) })));
    click(cancelButton());
    expect(host.querySelector("li")).toBeNull();
    expect(toastText()).toBe('undoToast.cancelled{"name":"reminder alarm-1"}');
    undo();
    expect(host.querySelector("li")).toBeTruthy();
    click(cancelButton());
    // The status panel closes and opens again within the toast: still hidden.
    act(() => root.render(h("div")));
    act(() => root.render(h(AlarmsBody, { sessionId: "a", data: data([alarm("alarm-1", 3_600_000)]) })));
    expect(host.querySelector("li")).toBeNull();
    expect(fx.cancelAlarm).not.toHaveBeenCalled();
    await expire();
    expect(fx.cancelAlarm).toHaveBeenCalledTimes(1);
    expect(fx.cancelAlarm).toHaveBeenCalledWith("alarm-1");
    expect(fx.patchAlarm).toHaveBeenCalledTimes(1);
  });

  it("fired (409) or gone (404) by the time the toast goes: no error notice, the row is not kept hidden", async () => {
    for (const code of ["alarm_already_queued", "alarm_not_found"]) {
      fx.cancelAlarm.mockResolvedValueOnce({ ok: false, error: { code, message: code } });
      act(() => root.render(h(AlarmsBody, { sessionId: "a", data: data([alarm(`alarm-${code}`, 3_600_000)]) })));
      click(cancelButton());
      await expire();
      expect(host.querySelector("li")).toBeTruthy();
    }
    expect(fx.notice).not.toHaveBeenCalled();
  });

  it("an alarm set again under the same name (another unique id) is not hidden", () => {
    act(() => root.render(h(AlarmsBody, { sessionId: "a", data: data([alarm("alarm-old", 3_600_000)]) })));
    click(cancelButton());
    act(() => root.render(h(AlarmsBody, { sessionId: "a", data: data([{ ...alarm("alarm-new", 7_200_000), alarmId: "alarm-old" }]) })));
    expect(host.querySelectorAll("li")).toHaveLength(1);
  });

  it("due within the toast: the second click stays and cancels at once (no toast)", async () => {
    fx.cancelAlarm.mockResolvedValue({ ok: true, alarm: alarm("alarm-soon", 3_000) });
    act(() => root.render(h(AlarmsBody, { sessionId: "a", data: data([alarm("alarm-soon", 3_000)]) })));
    click(cancelButton());
    expect(toastText()).toBeNull();
    expect(fx.cancelAlarm).not.toHaveBeenCalled();
    await act(async () => { cancelButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await flush();
    expect(fx.cancelAlarm).toHaveBeenCalledTimes(1);
  });
});

describe("日历 清除 (hidden in place, sent at the revision of the click)", () => {
  const info = { revision: 7, status: "ready", source: "Work", observedAt: null };
  it("hide → 撤销: nothing sent; hide → toast goes: one clear at revision 7", async () => {
    fx.host.paCalendarClear = vi.fn(async () => ({}));
    const onChanged = vi.fn();
    act(() => root.render(h(CalendarImport, { hostId: "h", assistantId: "pa-1", info, readOnly: false, onChanged })));
    click(host.querySelector("[data-testid=pa-calendar-clear]"));
    expect(host.querySelector("[data-testid=pa-calendar-clear]")).toBeNull();
    expect(toastText()).toBe('undoToast.cleared{"name":"Work"}');
    undo();
    expect(host.querySelector("[data-testid=pa-calendar-clear]")).toBeTruthy();
    expect(fx.host.paCalendarClear).not.toHaveBeenCalled();
    click(host.querySelector("[data-testid=pa-calendar-clear]"));
    await expire();
    expect(fx.host.paCalendarClear).toHaveBeenCalledTimes(1);
    expect(fx.host.paCalendarClear.mock.calls[0]![1]).toMatchObject({ expectedRevision: 7 });
    expect(onChanged).toHaveBeenCalled();
  });
});

describe("定期任务 取消任务 (hidden in place; the second click stays when it runs within the toast)", () => {
  const assistant = { id: "pa-1", revision: 5, enabled: true, sessionId: "pa-s", coordinationProjectId: "pa-c", grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "Life", profile: "claude", homeInstanceId: "inst-a", projectIds: ["desktop"] } } as unknown as PaAssistant;
  const template = (nextRunAt: string | null): PaTemplate => ({
    id: "sch-1", revision: 2, rule: { kind: "daily", time: "09:00" }, enabled: true, nextRunAt, createdAt: "2026-11-20T00:00:00Z", updatedAt: "2026-11-24T00:00:00Z", deletedAt: null, lastRun: null,
    template: { assistantId: "pa-1", assistantRevision: 4, projectRef: { instanceId: "inst-a", projectId: "desktop" }, templateRevision: 2, confirmedSeat: null, task: "projectStatus" },
  }) as unknown as PaTemplate;
  const mount = async (tpl: PaTemplate) => {
    fx.host.paTemplates = vi.fn(async () => ({ items: [tpl], nextCursor: null }));
    fx.host.paTemplateRuns = vi.fn(async () => ({ items: [], nextCursor: null }));
    fx.host.paTemplateStop = vi.fn(async () => ({ ...tpl, revision: 3, enabled: false, deletedAt: "2026-12-05T00:00:00Z", nextRunAt: null }));
    await act(async () => root.render(h(TemplatesCard, { hostId: "h", assistant, host: undefined, readOnly: false, onOpenRequest: vi.fn() })));
    await flush();
  };
  const li = () => host.querySelector<HTMLLIElement>('[data-pa-template="sch-1"]');

  it("hide → 撤销: nothing sent; hide → toast goes: one cancel at the template's revision", async () => {
    await mount(template(new Date(Date.now() + 86_400_000).toISOString()));
    click(host.querySelector("[data-testid=pa-template-cancel]"));
    expect(li()!.hidden).toBe(true);
    undo();
    expect(li()!.hidden).toBe(false);
    expect(fx.host.paTemplateStop).not.toHaveBeenCalled();
    click(host.querySelector("[data-testid=pa-template-cancel]"));
    await expire();
    expect(fx.host.paTemplateStop).toHaveBeenCalledTimes(1);
    expect(fx.host.paTemplateStop!.mock.calls[0]!.slice(0, 3)).toEqual(["pa-1", "sch-1", "cancel"]);
    expect(fx.host.paTemplateStop!.mock.calls[0]![3]).toMatchObject({ expectedRevision: 2 });
  });

  it("due to run within the toast: no toast, the second click (ArmedButton) is still asked for", async () => {
    await mount(template(new Date(Date.now() + 2_000).toISOString()));
    click(host.querySelector("[data-testid=pa-template-cancel]"));
    expect(toastText()).toBeNull();
    expect(li()!.hidden).toBe(false);
    expect(fx.host.paTemplateStop).not.toHaveBeenCalled();
  });
});

describe("the conversation's unsent request card (module-level hidden; re-read before cancelling)", () => {
  const A = "pa-1";
  const req = (over: Partial<PaRequest> = {}): PaRequest => ({
    id: "dr-1", assistantId: A, projectId: "desktop", projectRef: { instanceId: "i1", projectId: "desktop" }, outcome: "Write the checklist", constraints: "read only",
    sourceRef: "chat", director: { sessionId: "eva", epoch: 1 }, assistantRevision: 4, state: "awaitingOwner", revision: 1, updatedAt: "2026-11-29T01:00:00Z", detail: null, ...over,
  }) as PaRequest;
  const call = (r: unknown) => ({ type: "mcpToolCall", id: "c1", server: "cutex", tool: "pa_request_prepare", status: "completed", arguments: {}, result: { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: null } }) as never;
  const live = (r: PaRequest) => usePa.setState({ byHost: { h: { instanceId: "i1", assistants: [], views: {}, requests: { [A]: [r] }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } } as never);
  const render = () => act(async () => root.render(h(RequestToolRow, { item: call(req()), sessionId: "kai" })));

  it("hide → 撤销: nothing sent; hide → toast goes: read again, then one cancel at its revision", async () => {
    live(req());
    fx.host.paRequest = vi.fn(async () => ({ request: req() }));
    await render();
    click(host.querySelector("[data-testid=pa-inline-cancel]"));
    expect(host.querySelector("[data-pa-inline]")).toBeNull();
    undo();
    expect(host.querySelector('[data-pa-inline-kind="waiting"]')).toBeTruthy();
    click(host.querySelector("[data-testid=pa-inline-cancel]"));
    // The conversation row unmounts and comes back within the toast: still hidden.
    act(() => root.render(h("div")));
    await render();
    expect(host.querySelector("[data-pa-inline]")).toBeNull();
    expect(fx.cancelRequest).not.toHaveBeenCalled();
    await expire();
    expect(fx.host.paRequest).toHaveBeenCalledTimes(1);
    expect(fx.cancelRequest).toHaveBeenCalledTimes(1);
    expect(fx.cancelRequest).toHaveBeenCalledWith("h", A, "dr-1", { expectedRevision: 1 });
  });

  it("sent meanwhile (in the Shelf or by rule): the deferred cancel leaves it alone", async () => {
    live(req());
    fx.host.paRequest = vi.fn(async () => ({ request: req({ state: "queued", revision: 2 }) }));
    await render();
    click(host.querySelector("[data-testid=pa-inline-cancel]"));
    await expire();
    expect(fx.cancelRequest).not.toHaveBeenCalled();
    expect(fx.refreshRequests).toHaveBeenCalled();
  });
});

describe("source: the other sites", () => {
  const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");
  it("中文字体包 删除 and 插件 卸载 defer; 快捷键方案 删除 (the active scheme only) keeps its second click", () => {
    const font = src("components/settings/FontPackSettings.tsx");
    expect(font).not.toMatch(/ArmedRemove/);
    expect(font).toMatch(/deferWithUndo\(\s*t\("undoToast\.deleted"/);
    const plugins = src("components/settings/PluginsSettings.tsx");
    expect(plugins).not.toMatch(/useArmed|ARMED_FORM_BUTTON/);
    expect(plugins).toMatch(/deferWithUndo\(t\("undoToast\.uninstalled"/);
    expect(src("components/settings/KeySchemesSection.tsx")).toMatch(/<ArmedRemove key=\{active\.id\} title=\{t\("keySchemes\.deleteTitle"\)\}/);
  });
});

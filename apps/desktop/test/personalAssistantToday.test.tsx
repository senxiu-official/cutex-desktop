// @vitest-environment jsdom
// 个人助理 「今日」 and phase-1 settings (owner 2026-11-27):
// - 范围规则: the most specific scope wins (project > host > folder > all), ties go to the more careful role, a project
//   rule equal to what it inherits is dropped, folders map to refs, and enabling 代你确认 lists the projects first;
// - 默认助理: the first one created is the default; a stored default that is gone falls back to the first;
// - the title-bar popover lists the top waiting requests and what finished in the last day;
// - each assumed call is gated by its feature (no feature → "unsupported" without asking the host);
// - the 今日 Shelf (owner 2026-11-29): the first 待你确认 open as its card, 在办 rows, 简报 / quick add from the assumed
//   contract, 交给助理 only fills the assistant's input box, the wide layout, the header opening the assistant's
//   conversation, and the 个人助理 page's picker in place of its inner list; its tabs lie flat when they fit the row,
//   else 管理 groups the last five (the selection kept across the switch; old 「manage」 links land on the section);
// - 运行方式 (r299 normal-agent assistants): the old kind says so; a mode change is one `runtime` change.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { PaAssistant, PaRequest, PaView } from "../src/shared/personalAssistants";

const calls: { method: string; args: unknown[] }[] = [];
const replies: Record<string, (...args: unknown[]) => unknown> = {};
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => new Proxy({}, {
    get: (_t, m: string) => (m === "then" ? undefined : (...args: unknown[]) => {
      calls.push({ method: m, args });
      const r = replies[m];
      return r ? Promise.resolve().then(() => r(...args)) : Promise.reject(new Error(`no reply for ${m}`));
    }),
  }),
  openHostAgent: (...args: unknown[]) => (calls.push({ method: "openHostAgent", args }), Promise.resolve()),
}));
const services = vi.hoisted(() => ({ ui: { openPage: () => {}, toast: () => {}, notice: () => {} }, side: { open: () => {}, list: () => [] }, panes: { open: () => {} } }));
vi.mock("../src/renderer/src/modules/app", () => {
  const empty: never[] = [];
  const host = { subscribe: () => () => {}, snapshot: () => empty };
  return { services, appModules: () => host };
});
vi.mock("../src/renderer/src/lib/dateText", async (orig) => ({ ...(await orig<object>()), localTimeZone: () => "Australia/Sydney" }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { onPaChanged, readChange, usePa, resetPaStore } from "../src/renderer/src/lib/personalAssistantStore";
import { adoptFirstAssistant, defaultRow, getDefaultAssistant, resetDefaultAssistantCache, setDefaultAssistant } from "../src/renderer/src/modules/personal-assistants/defaultAssistant";
import { OWNER_PINS_CREATE_FEATURE, PA_BRIEF_FEATURE, PA_REMINDERS_WRITE_FEATURE, PA_SCOPE_RULES_FEATURE, type PaScopeRule } from "../src/renderer/src/modules/personal-assistants/phase1Contract";
import { phase1 } from "../src/renderer/src/modules/personal-assistants/phase1Api";
import { affectedBy, effectiveRoles, groupScopes, newlyConfirmForYou, ruleFor, withProjectRole } from "../src/renderer/src/modules/personal-assistants/scopeRules";
import { menuRows } from "../src/renderer/src/modules/personal-assistants/todayMenu";
import { todayTarget } from "../src/renderer/src/modules/personal-assistants/todayModel";
import { TodayShelf } from "../src/renderer/src/modules/personal-assistants/TodayShelf";
import { RequestSplit, ShelfToday } from "../src/renderer/src/modules/personal-assistants/ShelfToday";
import { AssistantsPage } from "../src/renderer/src/modules/personal-assistants/AssistantsPage";
import { AssistantDetail } from "../src/renderer/src/modules/personal-assistants/AssistantDetail";
import { FLAT_TABS_SLACK, flatShelfTabs, openShelf, shelfTabsMode, setShelf, SHELF_TABS, useMainShelf, usePaShelf } from "../src/renderer/src/modules/personal-assistants/shelfModel";
import { setAlaUneScope, useAlaUneScopes } from "../src/renderer/src/modules/personal-assistants/alauneScope";
import { PaHead } from "../src/renderer/src/modules/personal-assistants/PaHead";
import { setProjectPicker, type ProjectPickerSlotProps } from "../src/renderer/src/lib/projectPickerSlot";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import { ScopeRulesCard } from "../src/renderer/src/modules/personal-assistants/ScopeRulesCard";
import { RuntimeCard } from "../src/renderer/src/modules/personal-assistants/RuntimeCard";
import { ProjectScopeCard } from "../src/renderer/src/modules/personal-assistants/ProjectScopeCard";
import { PA_PROJECT_SCOPE_FEATURE } from "../src/shared/personalAssistantsPhase1";
import { useApp } from "../src/renderer/src/store";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = "inst-a", B = "inst-b";
const ref = (instanceId: string, projectId: string) => ({ instanceId, projectId });
const refs = [ref(A, "desktop"), ref(A, "waveline"), ref(B, "thesis")];
const rule = (id: string, scope: PaScopeRule["scope"], role: PaScopeRule["role"]): PaScopeRule => ({ id, scope, role });

describe("范围规则", () => {
  it("the most specific scope wins; with none, the default role (协调)", () => {
    const rules = [rule("all", { kind: "all" }, "observe"), rule("host", { kind: "host", instanceId: A }, "confirmForYou"), rule("p", { kind: "project", ref: ref(A, "waveline") }, "coordinate")];
    expect(effectiveRoles(rules, refs)).toEqual([
      { ref: ref(A, "desktop"), role: "confirmForYou", ruleId: "host" },
      { ref: ref(A, "waveline"), role: "coordinate", ruleId: "p" },
      { ref: ref(B, "thesis"), role: "observe", ruleId: "all" },
    ]);
    expect(effectiveRoles([], refs).every((p) => p.role === "coordinate" && p.ruleId === null)).toBe(true);
  });
  it("a folder beats 全部项目 but not a host; two folders holding one project: the more careful role", () => {
    const g1 = rule("g1", { kind: "group", groupId: "s1", name: "科研 Research", members: [ref(B, "thesis")] }, "confirmForYou");
    const g2 = rule("g2", { kind: "group", groupId: "s2", name: "毕业", members: [ref(B, "thesis")] }, "observe");
    expect(ruleFor([rule("all", { kind: "all" }, "coordinate"), g1], ref(B, "thesis"))?.id).toBe("g1");
    expect(ruleFor([g1, g2], ref(B, "thesis"))?.id).toBe("g2");
    expect(ruleFor([g1, rule("h", { kind: "host", instanceId: B }, "coordinate")], ref(B, "thesis"))?.id).toBe("h");
  });
  it("a project set to what it inherits keeps no rule of its own", () => {
    const base = [rule("all", { kind: "all" }, "observe")];
    const set = withProjectRole(base, ref(A, "desktop"), "confirmForYou", () => "new");
    expect(set).toHaveLength(2);
    expect(withProjectRole(set, ref(A, "desktop"), "observe", () => "x")).toEqual(base);
  });
  it("lists what a broad rule decides and which projects would newly go to 代你确认", () => {
    const own = rule("p", { kind: "project", ref: ref(A, "waveline") }, "observe");
    const all = rule("all", { kind: "all" }, "confirmForYou");
    expect(affectedBy([own], all, refs).map((r) => r.projectId)).toEqual(["desktop", "thesis"]);
    expect(newlyConfirmForYou([own], [own, all], refs).map((r) => r.projectId)).toEqual(["desktop", "thesis"]);
    expect(newlyConfirmForYou([own, all], [own, all], refs)).toEqual([]);
  });
  it("folders (sidebar sections of host keys) become group scopes with refs, only when they hold one of the projects", () => {
    const sections = [
      { id: "s1", name: "科研 Research", members: [JSON.stringify(["remote", "thesis"]), JSON.stringify(["remote", "other"])] },
      { id: "s2", name: "杂项", members: [JSON.stringify(["eva", "notes"])] },
    ];
    const groups = groupScopes(sections, (hostId) => (hostId === "remote" ? B : hostId === "eva" ? A : null), refs);
    expect(groups).toEqual([{ kind: "group", groupId: "s1", name: "科研 Research", members: [ref(B, "thesis"), ref(B, "other")] }]);
  });
});

const assistant = (id: string, name: string, sessionId: string | null = `${id}-s`): PaAssistant => ({
  id, revision: 3, enabled: true, sessionId, coordinationProjectId: `pa-${id}`,
  grants: { tier: "coordinator", operations: [], fullOwner: false },
  config: { name, profile: "claude", homeInstanceId: A, projectIds: ["desktop", "waveline"] },
}) as PaAssistant;
const request = (id: string, state: string, projectId = "desktop", updatedAt = "2026-11-27T09:00:00Z", extra: Partial<PaRequest> = {}): PaRequest => ({
  id, assistantId: "pa-1", projectId, outcome: `做 ${id}`, constraints: "", sourceRef: "", director: { sessionId: "dir", epoch: 1 }, assistantRevision: 3, state, revision: 1, updatedAt, detail: null, ...extra,
});

describe("默认助理", () => {
  beforeEach(() => {
    localStorage.clear();
    resetDefaultAssistantCache();
  });
  it("the first one created is the default; later ones don't replace it; it can be switched", () => {
    adoptFirstAssistant({ hostId: "a", assistantId: "pa-1" });
    adoptFirstAssistant({ hostId: "a", assistantId: "pa-2" });
    expect(getDefaultAssistant()).toEqual({ hostId: "a", assistantId: "pa-1" });
    setDefaultAssistant({ hostId: "b", assistantId: "pa-9" });
    resetDefaultAssistantCache();
    expect(getDefaultAssistant()).toEqual({ hostId: "b", assistantId: "pa-9" });
  });
  it("a stored default that is gone falls back to the first assistant", () => {
    const rows = [{ hostId: "a", assistant: assistant("pa-1", "生活助理") }, { hostId: "a", assistant: assistant("pa-2", "研究助理") }];
    expect(defaultRow(rows, { hostId: "a", assistantId: "pa-2" })?.assistant.id).toBe("pa-2");
    expect(defaultRow(rows, { hostId: "a", assistantId: "gone" })?.assistant.id).toBe("pa-1");
    expect(defaultRow([], null)).toBeNull();
  });
  it("今日 follows the selected assistant's conversation, else shows the default one", () => {
    const byHost = { a: { assistants: [assistant("pa-1", "生活助理"), assistant("pa-2", "研究助理")] } } as never;
    expect(todayTarget(byHost, "a", "pa-2-s", null)).toMatchObject({ own: true, assistant: { id: "pa-2" } });
    expect(todayTarget(byHost, "a", "someone-else", { hostId: "a", assistantId: "pa-2" })).toMatchObject({ own: false, assistant: { id: "pa-2" } });
    expect(todayTarget({} as never, "a", "x", null)).toBeNull();
  });
});

describe("title-bar popover", () => {
  it("the oldest waiting requests first (three, then a count) and what finished within a day", () => {
    const now = Date.parse("2026-11-27T12:00:00Z");
    const list = [
      request("w1", "awaitingOwner", "desktop", "2026-11-27T08:00:00Z"), request("w2", "awaitingOwner", "desktop", "2026-11-27T07:00:00Z"),
      request("w3", "awaitingOwner", "desktop", "2026-11-27T09:00:00Z"), request("w4", "awaitingOwner", "desktop", "2026-11-27T10:00:00Z"),
      request("d1", "completed", "desktop", "2026-11-27T11:00:00Z"), request("d0", "completed", "desktop", "2026-11-25T11:00:00Z"), request("q", "queued"),
    ];
    const rows = menuRows(list, now);
    expect(rows.decide.map((r) => r.id)).toEqual(["w2", "w1", "w3"]);
    expect(rows.moreDecide).toBe(1);
    expect(rows.done.map((r) => r.id)).toEqual(["d1"]);
  });
});

describe("assumed calls are gated by their features", () => {
  beforeEach(() => {
    calls.length = 0;
  });
  it("no feature: unsupported without asking the host", async () => {
    expect(await phase1.scopeRules("a", new Set(), "pa-1")).toBeNull();
    expect(await phase1.brief("a", undefined, "pa-1")).toBeNull();
    expect(calls).toEqual([]);
  });
  it("with the feature: the host is asked", async () => {
    replies.paScopeRules = () => ({ revision: 1, rules: [], effective: [] });
    expect(await phase1.scopeRules("a", new Set([PA_SCOPE_RULES_FEATURE]), "pa-1")).toEqual({ revision: 1, rules: [], effective: [] });
    expect(calls.map((c) => c.method)).toEqual(["paScopeRules"]);
  });
});

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
const setValue = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
};
const paHost = (features: string[], extra: Partial<PaHost> = {}): PaHost => ({
  hostId: "a", look: null, label: "EVA", online: true, instanceId: A, supported: true,
  features: { recurring: true, qualifiedRefs: true, ownerViews: true, crossHost: false, readiness: true }, featureSet: new Set(features),
  projects: [{ project_id: "desktop", presentation: { display_name: "cutex-desktop" } }, { project_id: "waveline", presentation: { display_name: "Waveline" } }],
  names: new Map([["dir", "小侦探"]]), ...extra,
}) as unknown as PaHost;
const hostB = paHost([], { hostId: "b", label: "Remote", instanceId: B, projects: [{ project_id: "thesis", presentation: { display_name: "论文" } }] as never });
let hostsNow: PaHost[] = [];
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", async (orig) => ({ ...(await orig<object>()), usePaHosts: () => hostsNow, usePaRefresh: () => {} }));

beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.length = 0;
  for (const k of Object.keys(replies)) delete replies[k];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetPaStore();
});

describe("今日 Shelf", () => {
  const a = assistant("pa-1", "生活助理");
  const seed = (list: PaRequest[], more: PaAssistant[] = []) => usePa.setState({ byHost: { a: { instanceId: A, assistants: [a, ...more], views: {}, requests: { "pa-1": list }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } });
  const shelf = (own = true) => h(TodayShelf, { hostId: "a", assistant: a, own });
  beforeEach(() => {
    setShelf({ tab: "today", quick: "reminder", focusRequest: null });
    replies.paRequest = (_id, rid) => ({ request: request(String(rid), "awaitingOwner"), currentDirector: { sessionId: "dir", epoch: 1 }, currentAssistantRevision: 3, projectIssue: null });
    replies.paAgenda = () => ({ date: "2026-11-27", timezone: "Australia/Sydney", items: [], reminders: [{ alarmId: "al-1", at: new Date(Date.now() + 3_600_000).toISOString(), message: "看推送排查", state: "pending" }], nextReminderCursor: null, schedules: [], nextScheduleCursor: null });
  });
  it("待你确认: the first request is open as its card with the recipient on the action; the others stay rows; 在办 says who acts next", async () => {
    hostsNow = [paHost([]), hostB];
    seed([request("w1", "awaitingOwner"), request("w2", "awaitingOwner", "waveline"), request("q1", "queued", "waveline"), request("q2", "accepted", "thesis", undefined, { projectRef: ref(B, "thesis") })]);
    await render(shelf());
    expect($$("[data-pa-decide-rows] [data-pa-request-card]").map((e) => e.getAttribute("data-pa-request-card"))).toEqual(["w1"]);
    expect($("[data-pa-card-send]")?.textContent).toContain("小侦探");
    expect($("[data-pa-card-recipient]")?.textContent).toContain("cutex-desktop");
    expect($("[data-pa-decide-row=w2]")).not.toBeNull();
    const open = $$("[data-pa-shelf-section=open] [data-pa-shelf-request]").map((e) => e.textContent);
    expect(open).toHaveLength(2);
    expect(open.some((t) => t?.includes("论文") && t.includes("Remote"))).toBe(true);
    // Another row opens instead.
    await act(async () => $("[data-pa-decide-row=w2]")!.click());
    await settle();
    expect($$("[data-pa-decide-rows] [data-pa-request-card]").map((e) => e.getAttribute("data-pa-request-card"))).toEqual(["w2"]);
  });
  it("a host without the assumed features says so in place (no brief, no reminder, no note)", async () => {
    hostsNow = [paHost([])];
    seed([]);
    await render(shelf());
    expect($("[data-pa-brief-unsupported]")?.textContent).toContain("还不支持简报");
    expect(($("[data-pa-quick-kind=reminder]") as HTMLButtonElement).disabled).toBe(true);
    expect(($("[data-pa-quick-kind=note]") as HTMLButtonElement).disabled).toBe(true);
    expect($$("[data-pa-timeline=reminder]")).toHaveLength(1);
    expect($("[data-pa-shelf-quiet]")).not.toBeNull();
    expect(calls.some((c) => c.method === "paBrief")).toBe(false);
  });
  it("简报 off; a reminder and a note are added from the quick-add bar", async () => {
    hostsNow = [paHost([PA_BRIEF_FEATURE, PA_REMINDERS_WRITE_FEATURE, OWNER_PINS_CREATE_FEATURE])];
    seed([]);
    replies.paBrief = () => ({ revision: 0, times: [], timezone: null, latest: null });
    replies.paReminderCreate = (_id, body) => ({ alarmId: "al-2", at: (body as { at: string }).at, message: (body as { message: string }).message, state: "pending" });
    replies.ownerPinCreate = (body) => ({ pinId: "pin-1", ...(body as object) });
    await render(shelf());
    expect($("[data-pa-brief-off]")).not.toBeNull();
    await act(async () => (setValue($("[data-pa-quick-time]") as HTMLInputElement, "15:30"), setValue($("[data-pa-quick-text]") as HTMLInputElement, "给导师回邮件")));
    await act(async () => $("[data-pa-quick-save]")!.click());
    await settle();
    const reminder = calls.find((c) => c.method === "paReminderCreate")!.args[1] as Record<string, unknown>;
    expect(reminder).toMatchObject({ message: "给导师回邮件" });
    expect(new Date(String(reminder.at)).getHours()).toBe(15);
    expect($("[data-pa-quick-note]")?.getAttribute("data-pa-quick-note")).toBe("ok");
    await act(async () => $("[data-pa-quick-kind=note]")!.click());
    await act(async () => setValue($("[data-pa-quick-text]") as HTMLInputElement, "周五前回复 Mika"));
    await act(async () => $("[data-pa-quick-save]")!.click());
    await settle();
    expect(calls.find((c) => c.method === "ownerPinCreate")!.args[0]).toMatchObject({ kind: "note", title: "周五前回复 Mika", agentId: "pa-1-s" });
  });
  it("交给助理 puts the text into that assistant's input box and opens its conversation; nothing is sent", async () => {
    hostsNow = [paHost([])];
    seed([]);
    const inserted: unknown[][] = [];
    const insertIntoComposer = useApp.getState().insertIntoComposer;
    useApp.setState({ insertIntoComposer: ((...args: unknown[]) => void inserted.push(args)) as never });
    try {
      await render(shelf(false));
      await act(async () => $("[data-pa-quick-kind=ask]")!.click());
      await act(async () => setValue($("[data-pa-quick-text]") as HTMLInputElement, "帮我整理周五组会的议程"));
      await act(async () => $("[data-pa-quick-save]")!.click());
      await settle();
      expect(inserted).toEqual([["pa-1-s", "帮我整理周五组会的议程", "append", undefined, "a"]]);
      expect(calls.filter((c) => c.method === "openHostAgent").map((c) => c.args)).toEqual([["a", "pa-1-s"]]);
      expect(calls.some((c) => /send|turn|message|request(Create|Send)/i.test(c.method))).toBe(false);
      expect(($("[data-pa-quick-text]") as HTMLInputElement).value).toBe("");
    } finally {
      useApp.setState({ insertIntoComposer });
    }
  });
  it("beside another conversation 打开对话 opens the assistant's own; the header's picker names it", async () => {
    hostsNow = [paHost([])];
    seed([]);
    await render(shelf(true));
    expect($("[data-pa-shelf-open]")).toBeNull();
    await render(shelf(false));
    await act(async () => $("[data-pa-shelf-open]")!.click());
    expect(calls.filter((c) => c.method === "openHostAgent").map((c) => c.args)).toEqual([["a", "pa-1-s"]]);
    expect($("[data-pa-picker]")?.getAttribute("data-pa-picker")).toBe("a\npa-1");
    expect($("[data-pa-picker]")?.textContent).toContain("生活助理");
  });
  it("wide: decisions beside the brief and time line; the open card shows its details", async () => {
    hostsNow = [paHost([])];
    seed([request("w1", "awaitingOwner")]);
    await render(h(ShelfToday, { hostId: "a", host: hostsNow[0], hosts: hostsNow, assistant: a, requests: [request("w1", "awaitingOwner")], readOnly: false, wide: true }));
    expect($("[data-pa-shelf-col=decisions] [data-pa-request-card=w1]")).not.toBeNull();
    expect($("[data-pa-shelf-col=day] [data-pa-shelf-section=next]")).not.toBeNull();
    expect($("[data-pa-card-more]")?.getAttribute("aria-expanded")).toBe("true");
  });
  it("请求 on a wide Shelf: the list beside the selected request's card", async () => {
    hostsNow = [paHost([])];
    const rows = [request("w1", "awaitingOwner"), request("q1", "queued", "waveline")];
    seed(rows);
    await render(h(RequestSplit, { hostId: "a", host: hostsNow[0], hosts: hostsNow, assistant: a, rows, readOnly: false }));
    expect($("[data-pa-split-card]")?.getAttribute("data-pa-split-card")).toBe("w1");
    expect($("[data-pa-split-row=w1]")?.getAttribute("aria-current")).toBe("true");
    await act(async () => $("[data-pa-split-row=q1]")!.click());
    await settle();
    expect($("[data-pa-split-card]")?.getAttribute("data-pa-split-card")).toBe("q1");
  });
  it("简报 is read again when the host announces `brief` (a brief written or re-scheduled elsewhere)", async () => {
    expect(readChange({ assistantId: "pa-1", areas: ["brief", "audit"] })?.areas).toEqual(["brief", "audit"]);
    hostsNow = [paHost([PA_BRIEF_FEATURE])];
    seed([]);
    let text = "早上好。今天有 1 件等你确认。";
    replies.paBrief = () => ({ revision: 1, times: ["08:30"], timezone: null, latest: { at: "2026-11-27T08:30:00+11:00", text, sources: ["requests"] } });
    await render(shelf());
    expect($("[data-pa-brief]")?.textContent).toContain("1 件等你确认");
    const reads = () => calls.filter((c) => c.method === "paBrief").length;
    const before = reads();
    // Another area does not re-read the brief…
    await act(async () => onPaChanged("a", { assistantId: "pa-1", areas: ["notes"] }));
    await settle();
    expect(reads()).toBe(before);
    // …`brief` does, and the section shows the new text.
    text = "下午好。等你确认的都处理完了。";
    await act(async () => onPaChanged("a", { assistantId: "pa-1", areas: ["brief", "audit"] }));
    await settle();
    expect(reads()).toBe(before + 1);
    expect($("[data-pa-brief]")?.textContent).toContain("都处理完了");
  });
  it("简报: a run being written says so; a run replaced unwritten warns while the last good brief stays", async () => {
    hostsNow = [paHost([PA_BRIEF_FEATURE])];
    seed([]);
    const latest = { at: "2026-11-27T08:30:00+11:00", text: "早上好。今天有 1 件等你确认。", sources: ["requests"] };
    const at1730 = new Date(2026, 10, 27, 17, 30).toISOString();
    replies.paBrief = () => ({ revision: 3, times: ["08:30", "17:30"], timezone: null, latest, pending: { runId: "run-1730", scheduledAt: at1730, queued: true }, stale: false });
    await render(shelf());
    expect($("[data-pa-brief-writing]")?.textContent).toBe("17:30 的简报正在写…");
    expect($("[data-pa-brief-stale]")).toBeNull();
    expect($("[data-pa-brief]")?.textContent).toContain("1 件等你确认");
    replies.paBrief = () => ({ revision: 4, times: ["08:30", "17:30"], timezone: null, latest, pending: { runId: "run-1730", scheduledAt: at1730, queued: false }, stale: true });
    await act(async () => onPaChanged("a", { assistantId: "pa-1", areas: ["brief"] }));
    await settle();
    expect($("[data-pa-brief-writing]")).toBeNull();
    expect($("[data-pa-brief-stale]")?.textContent).toBe("上一份简报没写成，已换成下一时段");
    expect($("[data-pa-brief]")?.textContent).toContain("1 件等你确认");
  });
  it("简报 with nothing written yet and a run being written shows only the writing line", async () => {
    hostsNow = [paHost([PA_BRIEF_FEATURE])];
    seed([]);
    replies.paBrief = () => ({ revision: 1, times: ["08:00"], timezone: null, latest: null, pending: { runId: "r", scheduledAt: new Date(2026, 10, 28, 8, 0).toISOString(), queued: true }, stale: false });
    await render(shelf());
    expect($("[data-pa-shelf-section=brief]")?.textContent).toContain("08:00 的简报正在写…");
    expect($("[data-pa-shelf-section=brief]")?.textContent).not.toContain("还没写");
  });
});

describe("今日 Shelf tabs: flat when they fit, else grouped under 管理", () => {
  const a = assistant("pa-1", "生活助理");
  const CELL = 50, NEED = 9 * CELL + 8 * 4; // the ruler's nine cells and their gaps
  let rowWidth = 1000;
  const observers: (() => void)[] = [];
  let rect: { mockRestore(): void };
  const tabs = () => $$("[data-pa-shelf-tabs] [data-pa-shelf-tab]").map((e) => e.getAttribute("data-pa-shelf-tab"));
  const mode = () => $("[data-pa-shelf-tabs-mode]")?.getAttribute("data-pa-shelf-tabs-mode");
  const resize = async (w: number) => {
    rowWidth = w;
    await act(async () => observers.forEach((f) => f()));
  };
  beforeEach(() => {
    hostsNow = [paHost([])];
    usePa.setState({ byHost: { a: { instanceId: A, assistants: [a], views: {}, requests: { "pa-1": [] }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } });
    setShelf({ tab: "today", manage: "templates" });
    replies.paAgenda = () => ({ date: "2026-11-27", timezone: "Australia/Sydney", items: [], reminders: [], nextReminderCursor: null, schedules: [], nextScheduleCursor: null });
    observers.length = 0;
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { observers.push(cb); } observe() {} disconnect() {} });
    rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const w = this.hasAttribute("data-pa-shelf-tabs") ? rowWidth : this.hasAttribute("data-pa-shelf-ruler-cell") ? CELL : 0;
      return { width: w, height: 0, top: 0, left: 0, right: w, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
  });
  afterEach(() => {
    rect.mockRestore();
    vi.unstubAllGlobals();
  });
  it("the width rule: flat when the natural widths fit; back to flat only with room to spare", () => {
    expect(flatShelfTabs(true, 400, 0)).toBe(true);
    expect(flatShelfTabs(true, 400, 400)).toBe(true);
    expect(flatShelfTabs(true, 401, 400)).toBe(false);
    expect(flatShelfTabs(false, 400, 400)).toBe(false);
    expect(flatShelfTabs(false, 400, 400 + FLAT_TABS_SLACK)).toBe(true);
  });
  it("wide: one flat row of nine, no 管理 and no second row; a management tab shows its card", async () => {
    rowWidth = 1000;
    await render(h(TodayShelf, { hostId: "a", assistant: a, own: true }));
    expect(mode()).toBe("flat");
    expect(tabs()).toEqual(["today", "projects", "requests", "templates", "notes", "settings", "grants", "contacts", "history"]);
    expect($$("[data-pa-shelf-tab]").map((e) => e.textContent)).toEqual(["要闻", "项目", "请求", "定期任务", "记忆", "设置", "权限", "联络", "历史"]);
    expect($("[data-pa-shelf-manage-tabs]")).toBeNull();
    await act(async () => $("[data-pa-shelf-tab=settings]")!.click());
    expect($("[data-pa-shelf-manage-body]")?.getAttribute("data-pa-shelf-manage-body")).toBe("settings");
  });
  it("narrow: 今日 · 项目 · 请求 · 管理 with the six as a second row; the selection is kept across resizes", async () => {
    rowWidth = 300;
    await render(h(TodayShelf, { hostId: "a", assistant: a, own: true }));
    expect(mode()).toBe("grouped");
    expect(tabs()).toEqual(["today", "projects", "requests", "manage"]);
    expect($("[data-pa-shelf-manage-tabs]")).toBeNull();
    await act(async () => $("[data-pa-shelf-tab=manage]")!.click());
    await act(async () => $("[data-pa-shelf-manage-tab=settings]")!.click());
    expect($("[data-pa-shelf-tab=manage]")?.getAttribute("aria-selected")).toBe("true");
    expect($("[data-pa-shelf-manage-tab=settings]")?.getAttribute("aria-selected")).toBe("true");
    // Wider: flat, 设置 still selected.
    await resize(1000);
    expect(mode()).toBe("flat");
    expect($("[data-pa-shelf-tab=settings]")?.getAttribute("aria-selected")).toBe("true");
    expect($("[data-pa-shelf-manage-body]")?.getAttribute("data-pa-shelf-manage-body")).toBe("settings");
    // Just under the need: grouped again, 管理 › 设置.
    await resize(NEED - 1);
    expect(mode()).toBe("grouped");
    expect($("[data-pa-shelf-manage-tab=settings]")?.getAttribute("aria-selected")).toBe("true");
    // At the boundary it doesn't flicker back until there is room to spare.
    await resize(NEED + 2);
    expect(mode()).toBe("grouped");
    await resize(NEED + FLAT_TABS_SLACK);
    expect(mode()).toBe("flat");
    await resize(NEED);
    expect(mode()).toBe("flat");
  });
  // Astra review of 1c05ebf31 §2: English at ~328 px cut 「Manage」 off the grouped row. When even the grouped row does not
  // fit, it wraps: 管理 stays on screen, its tabs open, and 进展 is reachable again.
  it("narrower than the grouped row: it wraps, 管理 stays and works (with and without 进展)", async () => {
    const GROUPED = 4 * CELL + 3 * 4;
    rowWidth = GROUPED - 1;
    await render(h(TodayShelf, { hostId: "a", assistant: a, own: true }));
    expect(mode()).toBe("wrap");
    expect($("[data-pa-shelf-tabs]")!.className).toContain("flex-wrap");
    expect(tabs()).toEqual(["today", "projects", "requests", "manage"]);
    await resize(GROUPED);
    expect(mode()).toBe("grouped");
    expect($("[data-pa-shelf-tabs]")!.className).not.toContain("flex-wrap");
    // With 进展 the grouped row is one tab longer.
    rowWidth = GROUPED + CELL;
    await render(h(TodayShelf, { hostId: "a", assistant: a, own: true, progress: h("div", { "data-test-progress": "" }) }));
    expect(mode()).toBe("wrap");
    expect(tabs()).toEqual(["today", "progress", "projects", "requests", "manage"]);
    await act(async () => $("[data-pa-shelf-tab=manage]")!.click());
    await act(async () => $("[data-pa-shelf-manage-tab=grants]")!.click());
    expect(usePaShelf.getState().tab).toBe("grants");
    await act(async () => $("[data-pa-shelf-tab=progress]")!.click());
    expect($("[data-test-progress]")).not.toBeNull();
    expect(shelfTabsMode(false, 999, 300, 299)).toBe("wrap");
    expect(shelfTabsMode(false, 999, 300, 300)).toBe("grouped");
    expect(shelfTabsMode(true, 300, 200, 0)).toBe("flat");
  });
  it("old links to a 管理 section land on its tab; 「管理」 alone (title-bar menu) goes back to the last one; the header has no 管理 button", async () => {
    rowWidth = 1000;
    await render(h(TodayShelf, { hostId: "a", assistant: a, own: true }));
    await act(async () => openShelf("manage", { manage: "grants" }));
    expect(usePaShelf.getState().tab).toBe("grants");
    expect($("[data-pa-shelf-tab=grants]")?.getAttribute("aria-selected")).toBe("true");
    await act(async () => setShelf({ tab: "notes" }));
    await act(async () => setShelf({ tab: "today" }));
    await act(async () => openShelf("manage"));
    expect(usePaShelf.getState().tab).toBe("notes");
    expect($("[data-pa-shelf-manage]")).toBeNull();
  });
});

describe("个人助理 page head", () => {
  // Project page v2 stage 4 (owner 2026-12-03): the page's picker and tabs are its title-bar head (./PaHead): 「个人助理 ›
  // 生活助理 ⌄」 and the tabs. The picker is the project page's (lib/projectPickerSlot; its 个人助理 group is the projects
  // module's), stubbed here with its contract: `selected` marks the shown assistant, `onAssistant` picks one.
  const a1 = assistant("pa-1", "生活助理");
  const a2 = assistant("pa-2", "研究助理");
  const seen: { selected?: string }[] = [];
  function StubPicker({ face, selected, onAssistant }: ProjectPickerSlotProps) {
    seen.push({ selected });
    return h("span", { "data-stub-picker": selected ?? "" }, face,
      h("button", { type: "button", "data-stub-pick": "a\npa-2", onClick: () => onAssistant?.("a", "pa-2") }));
  }
  const both = () => h("div", null, h(PaHead, { params: {}, where: "pane" } as never), h(AssistantsPage, { params: {} }));
  beforeEach(() => {
    seen.length = 0;
    setProjectPicker(StubPicker);
    hostsNow = [paHost([])];
    useAlaUneScopes.setState({ shelf: { kind: "follow" }, shelfConv: null, main: { kind: "follow" } });
    useMainShelf.setState({ tab: "today" });
    usePaShelf.setState({ tab: "today" });
    replies.paAgenda = () => ({ date: "2026-11-27", timezone: "Australia/Sydney", items: [], reminders: [], nextReminderCursor: null, schedules: [], nextScheduleCursor: null });
    usePa.setState({ byHost: { a: { instanceId: A, assistants: [a1, a2], views: {}, requests: { "pa-1": [], "pa-2": [request("w9", "awaitingOwner")] }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } });
  });
  afterEach(() => setProjectPicker(null));
  it("the head picks: the default assistant first, another from the picker, 全部 from 「个人助理」; the body has no picker or tab row", async () => {
    await render(both());
    expect($("[data-pa-list]")).toBeNull();
    expect($("[data-pa-detail]")).toBeNull();
    // The main area follows the default assistant (the first one created).
    expect($("[data-pa-page] [data-pa-place=main]")?.getAttribute("data-pa-shelf")).toBe("pa-1");
    expect($("[data-pa-head]")?.getAttribute("data-pa-head")).toBe(hostKey("a", "pa-1"));
    expect($("[data-stub-picker]")?.getAttribute("data-stub-picker")).toBe(`pa:${hostKey("a", "pa-1")}`);
    expect($("[data-stub-picker]")?.textContent).toContain("生活助理");
    expect($("[data-pa-place=main] [data-pa-picker]")).toBeNull();
    expect($("[data-pa-place=main] [data-pa-shelf-tabs]")).toBeNull();
    await act(async () => $("[data-stub-pick]")!.click());
    await settle();
    expect($("[data-pa-place=main]")?.getAttribute("data-pa-shelf")).toBe("pa-2");
    expect($("[data-pa-head]")?.getAttribute("data-pa-head")).toBe(hostKey("a", "pa-2"));
    // 「个人助理」: every assistant together.
    await act(async () => $("[data-pa-head-root]")!.click());
    await settle();
    expect($("[data-pa-place=main]")?.getAttribute("data-pa-shelf")).toBe("all");
    expect($("[data-pa-head]")?.getAttribute("data-pa-head")).toBe("all");
    expect($("[data-stub-picker]")?.getAttribute("data-stub-picker")).toBe("");
    expect($("[data-pa-place=main] [data-pa-shelf-tabs]")).toBeNull();
  });
  it("the head's tabs are the main area's: every tab for one assistant (请求 with its count), À LA UNE · 项目 · 请求 for 全部", async () => {
    const tabs = () => $$("[data-head-tab]").map((e) => e.getAttribute("data-head-tab"));
    // Room for the tab row (jsdom has no layout; components/PageHeadRow folds when it doesn't fit).
    const wide = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(2000);
    onTestFinished(() => wide.mockRestore());
    setAlaUneScope("main", { kind: "one", hostId: "a", assistantId: "pa-2" });
    await render(both());
    expect($("[data-head-row]")?.getAttribute("data-head-row")).toBe("tabs");
    expect(tabs()).toEqual([...SHELF_TABS]);
    expect($("[data-head-tab=requests]")?.textContent).toContain("1");
    await act(async () => $("[data-head-tab=notes]")!.click());
    await settle();
    expect(useMainShelf.getState().tab).toBe("notes");
    expect(usePaShelf.getState().tab).toBe("today");
    await act(async () => $("[data-pa-head-root]")!.click());
    await settle();
    expect(tabs()).toEqual(["today", "projects", "requests"]);
    expect($("[data-head-tab=today]")?.getAttribute("aria-current") ?? $("[data-head-tab=today]")?.getAttribute("aria-selected")).toBeTruthy();
    await act(async () => $("[data-head-tab=requests]")!.click());
    await settle();
    expect(useMainShelf.getState().tab).toBe("requests");
    expect($("[data-pa-place=main]")?.getAttribute("data-pa-shelf")).toBe("all");
  });
});

const view = (a: PaAssistant, extra: Partial<PaView> = {}): PaView => ({ assistant: a, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: "claude", capabilities: { localDirectorRequests: true, agenda: true }, ...extra }) as PaView;

it("shows the assistant's host on settings, runtime and briefing while another host has focus", async () => {
  const previousHosts = useApp.getState().hosts;
  onTestFinished(() => useApp.setState({ hosts: previousHosts }));
  useApp.setState({ hosts: { active: "a", hosts: [{ id: "a", label: "EVA" }, { id: "b", label: "Remote" }] } } as never);
  const saved = assistant("pa-2", "工作助理", null);
  const a = { ...saved, config: { ...saved.config, homeInstanceId: B, projectIds: [] } };
  const policy = { version: 1 as const, initialPermissionMode: "auto" as const, checkInFullAccess: false, authorizedWriteProjects: [] };
  const remote = view(a, { runtime: { behavior: "agent", permissionMode: "auto", policy, workspace: null } });
  await render(h(AssistantDetail, {
    row: { hostId: "b", assistant: a, view: remote, requests: [] },
    hosts: [paHost([]), hostB], refreshKey: 0, tab: "settings", onTab() {},
  }));
  for (const id of ["basics", "runtime", "today"]) {
    const scope = $(`[data-shell-section="${id}"] [data-effect-scope-marker="host:b"]`);
    expect(scope?.textContent).toContain("主机 · Remote");
  }
  expect($('[data-shell-section="assistant-operations"]')?.textContent).toContain("升级该主机的 TethysUNE Core 后即可设置。");
});

describe("范围规则 card", () => {
  const a = { ...assistant("pa-1", "生活助理"), config: { ...assistant("pa-1", "x").config, name: "生活助理", projectRefs: [ref(A, "desktop"), ref(A, "waveline")] } } as PaAssistant;
  it("each project shows its role and which rule set it; turning 代你确认 on lists the projects before saving", async () => {
    hostsNow = [paHost([PA_SCOPE_RULES_FEATURE])];
    const own = rule("p", { kind: "project", ref: ref(A, "waveline") }, "observe");
    replies.paScopeRules = () => ({ revision: 4, rules: [own], effective: [] });
    replies.paScopeRulesSave = (_id, body) => ({ revision: 5, rules: (body as { rules: PaScopeRule[] }).rules, effective: [] });
    await render(h(ScopeRulesCard, { hostId: "a", view: view(a), hosts: hostsNow, readOnly: false }));
    const row = (id: string) => $(`[data-pa-scope-project="${id}"]`)!;
    expect(row("desktop").getAttribute("data-pa-scope-role")).toBe("coordinate");
    expect(row("desktop").textContent).toContain("默认协调");
    expect(row("waveline").getAttribute("data-pa-scope-role")).toBe("observe");
    expect(row("waveline").textContent).toContain("单独设定");
    // desktop → 代你确认 (a project rule), then save: the list names it, and nothing is sent until 确认保存.
    await act(async () => setValue(row("desktop").querySelector("select")!, "confirmForYou"));
    await act(async () => ([...container.querySelectorAll("button")].find((b) => b.textContent === "保存") as HTMLButtonElement).click());
    expect($("[data-pa-scope-confirm]")?.textContent).toContain("cutex-desktop");
    expect(calls.some((c) => c.method === "paScopeRulesSave")).toBe(false);
    await act(async () => ([...container.querySelectorAll("button")].find((b) => b.textContent === "确认保存") as HTMLButtonElement).click());
    await settle();
    const body = calls.find((c) => c.method === "paScopeRulesSave")!.args[1] as { expectedRevision: number; rules: PaScopeRule[] };
    expect(body.expectedRevision).toBe(4);
    expect(body.rules.map((r) => [r.scope.kind, r.role])).toEqual([["project", "observe"], ["project", "confirmForYou"]]);
  });
  it("a host without the feature says so", async () => {
    hostsNow = [paHost([])];
    await render(h(ScopeRulesCard, { hostId: "a", view: view(a), hosts: hostsNow, readOnly: false }));
    expect($("[data-pa-scope-unsupported]")?.textContent).toContain("还不支持范围规则");
    expect(calls).toEqual([]);
  });
});

describe("运行方式", () => {
  const a = assistant("pa-1", "生活助理");
  it("an old restricted assistant says so; a host without the feature shows nothing", async () => {
    await render(h(RuntimeCard, { hostId: "a", view: view(a, { runtime: { behavior: "legacyRestricted", permissionMode: null, policy: null, workspace: null } }), readOnly: false }));
    expect($("[data-pa-runtime=legacy]")?.textContent).toContain("旧版");
    await render(h(RuntimeCard, { hostId: "a", view: view(a), readOnly: false }));
    expect($("[data-pa-runtime]")).toBeNull();
  });
  it("a mode change is one `runtime` change at the shown revision, keeping the rest of the policy", async () => {
    const policy = { version: 1 as const, initialPermissionMode: "fullAccess" as const, checkInFullAccess: false, authorizedWriteProjects: [ref(A, "desktop")] };
    replies.paUpdate = (_id, body) => ({ ...view(a), assistant: { ...a, revision: 4 }, echo: body });
    await render(h(RuntimeCard, { hostId: "a", view: view(a, { runtime: { behavior: "agent", permissionMode: "fullAccess", policy, workspace: "~/pa" } }), readOnly: false }));
    expect($("[data-pa-permission-mode]")?.getAttribute("data-pa-permission-mode")).toBe("fullAccess");
    await act(async () => (container.querySelector('input[type="radio"]') as HTMLInputElement).click());
    await act(async () => ([...container.querySelectorAll("button")].find((b) => b.textContent === "保存") as HTMLButtonElement).click());
    await settle();
    const body = calls.find((c) => c.method === "paUpdate")!.args[1] as { expectedRevision: number; change: unknown };
    expect(body.expectedRevision).toBe(3);
    expect(body.change).toEqual({ kind: "runtime", policy: { ...policy, initialPermissionMode: "auto" } });
  });
  // cutex changes how an assistant runs only while it is offline (`assistant_runtime_stop_required`; Alice v5).
  const online = { cutexSessionId: "pa-1-s", runtime: { status: "online", runtimeGeneration: 7, activeTurnId: null } };
  const order: string[] = [];
  const sessionAction = vi.fn(async (id: string, method: string, params?: Record<string, unknown>, host?: string) => { order.push(`${method}:${id}:${String(params?.expectedRuntimeGeneration)}:${host}`); return null; });
  beforeEach(() => { order.length = 0; sessionAction.mockClear(); useApp.setState({ sessionAction } as never); });
  const armedClick = async (testId: string) => {
    const b = () => container.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement;
    await act(async () => b().click());
    expect(b().hasAttribute("data-armed")).toBe(true);
    await act(async () => b().click());
    await settle();
  };
  it("saving the mode of a running assistant warns first, takes it offline, then saves", async () => {
    const policy = { version: 1 as const, initialPermissionMode: "auto" as const, checkInFullAccess: false, authorizedWriteProjects: [] };
    replies.paUpdate = (_id, body) => { order.push("paUpdate"); return { ...view(a), assistant: { ...a, revision: 4 }, echo: body }; };
    await render(h(RuntimeCard, { hostId: "a", view: view(a, { runtime: { behavior: "agent", permissionMode: "auto", policy, workspace: null } }), readOnly: false, session: online }));
    await act(async () => ([...container.querySelectorAll('input[type="radio"]')][1] as HTMLInputElement).click());
    const save = container.querySelector('[data-testid="pa-runtime-save"]') as HTMLButtonElement;
    expect(save.getAttribute("aria-label")).toBeNull();
    await act(async () => save.click());
    expect(save.getAttribute("aria-label")).toContain("先让它下线");
    expect(calls.some((c) => c.method === "paUpdate")).toBe(false);
    await act(async () => save.click());
    await settle();
    expect(order).toEqual(["cutex/runtime/offline:pa-1-s:7:a", "paUpdate"]);
  });
  it("an old restricted assistant can be upgraded to a normal agent: offline first, then the default policy", async () => {
    replies.paUpdate = (_id, body) => { order.push("paUpdate"); return { ...view(a), assistant: { ...a, revision: 4 }, echo: body }; };
    await render(h(RuntimeCard, { hostId: "a", view: view(a, { runtime: { behavior: "legacyRestricted", permissionMode: null, policy: null, workspace: null } }), readOnly: false, session: online }));
    await armedClick("pa-runtime-upgrade");
    expect(order).toEqual(["cutex/runtime/offline:pa-1-s:7:a", "paUpdate"]);
    const body = calls.find((c) => c.method === "paUpdate")!.args[1] as { change: unknown };
    expect(body.change).toEqual({ kind: "runtime", policy: { version: 1, initialPermissionMode: "auto", checkInFullAccess: false, authorizedWriteProjects: [] } });
  });
});

// r301 项目范围: the host sends the first 100 projects in effect; 显示更多 reads the next pages by cursor.
describe("项目范围 paging", () => {
  const a = assistant("pa-1", "生活助理");
  const scope = (over: Record<string, unknown> = {}) => ({ revision: 2, rules: [{ id: "r1", scope: { kind: "all" }, effect: "include" }], include: [], exclude: [], effective: [ref(A, "desktop")], nextCursor: "c1", ready: true, reason: null, unresolvedGroups: [], ...over });
  it("appends later pages until there are no more", async () => {
    replies.paProjectScope = () => scope();
    replies.paProjectScopeEffective = (_id, cursor) => (cursor === "c1" ? { items: [ref(A, "waveline")], nextCursor: "c2", revision: 2, ready: true, reason: null } : { items: [ref(A, "proto")], nextCursor: null, revision: 2, ready: true, reason: null });
    await render(h(ProjectScopeCard, { hostId: "a", view: view(a), hosts: [paHost([PA_PROJECT_SCOPE_FEATURE])], readOnly: false }));
    const chips = () => [...container.querySelectorAll('[data-pa-pscope-effective] [data-pa-pscope-chip="in"]')].map((c) => c.textContent);
    expect(chips()).toEqual(["cutex-desktop"]);
    await act(async () => (container.querySelector("[data-pa-pscope-load-more]") as HTMLButtonElement).click());
    await settle();
    expect(chips()).toEqual(["cutex-desktop", "Waveline"]);
    await act(async () => (container.querySelector("[data-pa-pscope-load-more]") as HTMLButtonElement).click());
    await settle();
    expect(chips()).toHaveLength(3);
    expect(container.querySelector("[data-pa-pscope-more]")).toBeNull();
    expect(calls.filter((c) => c.method === "paProjectScopeEffective").map((c) => c.args)).toEqual([["pa-1", "c1"], ["pa-1", "c2"]]);
  });
  it("a page from another revision reloads instead of mixing lists", async () => {
    let rev = 2;
    replies.paProjectScope = () => scope({ revision: rev });
    replies.paProjectScopeEffective = () => ({ items: [ref(A, "waveline")], nextCursor: null, revision: 3, ready: true, reason: null });
    await render(h(ProjectScopeCard, { hostId: "b2", view: view(a), hosts: [paHost([PA_PROJECT_SCOPE_FEATURE], { hostId: "b2" })], readOnly: false }));
    rev = 3;
    const reads = calls.filter((c) => c.method === "paProjectScope").length;
    await act(async () => (container.querySelector("[data-pa-pscope-load-more]") as HTMLButtonElement).click());
    await settle();
    expect(calls.filter((c) => c.method === "paProjectScope").length).toBe(reads + 1);
    expect([...container.querySelectorAll('[data-pa-pscope-effective] [data-pa-pscope-chip="in"]')].map((c) => c.textContent)).toEqual(["cutex-desktop"]);
  });
});

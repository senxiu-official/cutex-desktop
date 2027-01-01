// @vitest-environment jsdom
// The 个人助理 surface as one (owner 2026-11-29: the former 个人助理 page and the 今日 Shelf merged; À LA UNE is its first tab):
// - the scope follows the entry point: beside an assistant's conversation that assistant, beside another conversation
//   or in the main area the default one; 全部 only with more than one assistant (the picker hides it with one);
// - the right side and the main area remember their scope and tabs separately; the right side's choice holds only for
//   the conversation it was made beside;
// - the header (picker, assistant line, tabs) stays fixed: it is outside every scroller; each tab's body scrolls;
// - old links (the former page's params, the pane's params, the shell's openers) land on the right scope and tab;
// - 全部 › À LA UNE › 待你确认: by time with each row labelled (default) or by assistant, kept on this device;
// - project and agent references carry their icons (EntityMention, Avatar).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaAssistant, PaRequest } from "../src/shared/personalAssistants";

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
const services = vi.hoisted(() => ({ ui: { openPage: vi.fn(), toast: () => {}, notice: () => {} }, side: { open: () => {}, list: () => [] }, panes: { open: vi.fn() } }));
vi.mock("../src/renderer/src/modules/app", () => ({ services }));
vi.mock("../src/renderer/src/lib/dateText", async (orig) => ({ ...(await orig<object>()), localTimeZone: () => "Australia/Sydney" }));
let hostsNow: PaHost[] = [];
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", async (orig) => ({ ...(await orig<object>()), usePaHosts: () => hostsNow, usePaRefresh: () => {} }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { usePa, resetPaStore, type HostPa } from "../src/renderer/src/lib/personalAssistantStore";
import { openPaSurface, setPaOpeners } from "../src/renderer/src/lib/paOpen";
import { resetDefaultAssistantCache, setDefaultAssistant } from "../src/renderer/src/modules/personal-assistants/defaultAssistant";
import { askFromParams, followTarget, openAlaUneMain, openAlaUneShelf, PA_PAGE, resolveAlaUne, scopeFor, setAlaUneScope, setDecideGrouping, useAlaUneScopes } from "../src/renderer/src/modules/personal-assistants/alauneScope";
import { AlaUne, TodayPaneBody } from "../src/renderer/src/modules/personal-assistants/TodayPane";
import { AssistantsPage } from "../src/renderer/src/modules/personal-assistants/AssistantsPage";
import { setShelf, setShelfIn, useMainShelf, usePaShelf, type ShelfTab } from "../src/renderer/src/modules/personal-assistants/shelfModel";
import { TODAY_KIND } from "../src/renderer/src/modules/personal-assistants/todayModel";
import { useApp } from "../src/renderer/src/store";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = "inst-a";
const NL = "\n";
const assistant = (id: string, name: string): PaAssistant => ({
  id, revision: 3, enabled: true, sessionId: `${id}-s`, coordinationProjectId: `pa-${id}`,
  grants: { tier: "coordinator", operations: [], fullOwner: false },
  config: { name, profile: "claude", homeInstanceId: A, projectIds: ["desktop", "waveline"] },
}) as PaAssistant;
const request = (id: string, assistantId: string, state: string, updatedAt: string, projectId = "desktop"): PaRequest => ({
  id, assistantId, projectId, outcome: `做 ${id}`, constraints: "", sourceRef: "", director: { sessionId: "dir", epoch: 1 }, assistantRevision: 3, state, revision: 1, updatedAt, detail: null,
});
const paHost = (): PaHost => ({
  hostId: "a", look: null, label: "EVA", online: true, instanceId: A, supported: true,
  features: { recurring: true, qualifiedRefs: true, ownerViews: true, crossHost: false, readiness: true }, featureSet: new Set<string>(),
  projects: [{ project_id: "desktop", presentation: { display_name: "cutex-desktop" }, director_cutex_session_id: "dir" },{ project_id: "waveline", presentation: { display_name: "Waveline" } }],
  names: new Map([["dir", "小侦探"]]),
}) as unknown as PaHost;

const life = assistant("pa-1", "生活助理");
const research = assistant("pa-2", "研究助理");
const hostPa = (assistants: PaAssistant[], requests: Record<string, PaRequest[]> = {}): HostPa => ({ instanceId: A, assistants, views: {}, requests: Object.fromEntries(assistants.map((a) => [a.id, requests[a.id] ?? []])), moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null }) as HostPa;
const seed = (assistants: PaAssistant[], requests: Record<string, PaRequest[]> = {}) => usePa.setState({ byHost: { a: hostPa(assistants, requests) } });

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
const click = async (el: HTMLElement | null | undefined) => {
  await act(async () => el!.click());
  await settle();
};
const placeOf = (placement: string) => $(`[data-pa-place=${placement}]`);
const shownIn = (placement: string) => placeOf(placement)?.getAttribute("data-pa-shelf");
const selectedTab = (placement: string) => placeOf(placement)?.querySelector("[data-pa-shelf-tab][aria-selected=true]")?.getAttribute("data-pa-shelf-tab");
const pickRows = () => $$("[role=menuitem]").map((r) => r.getAttribute("data-pa-pick"));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  resetDefaultAssistantCache();
  calls.length = 0;
  for (const k of Object.keys(replies)) delete replies[k];
  replies.paAgenda = () => ({ date: "2026-11-27", timezone: "Australia/Sydney", items: [], reminders: [], nextReminderCursor: null, schedules: [], nextScheduleCursor: null });
  services.ui.openPage.mockClear();
  services.panes.open.mockClear();
  hostsNow = [paHost()];
  useAlaUneScopes.setState({ shelf: { kind: "follow" }, shelfConv: null, main: { kind: "follow" } });
  setShelf({ tab: "today", agenda: false, templateFocus: null, focusRequest: null });
  useMainShelf.setState({ tab: "today", agenda: false, templateFocus: null, focusRequest: null });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetPaStore();
});

describe("scope by entry point", () => {
  const byHost = { a: hostPa([life, research]) };
  const stored = { hostId: "a", assistantId: "pa-2" };
  it("on the right: beside an assistant's conversation that assistant, beside another the default one", () => {
    expect(followTarget("shelf", byHost, "a", "pa-1-s", stored)).toMatchObject({ assistant: { id: "pa-1" }, own: true });
    expect(followTarget("shelf", byHost, "a", "other-s", stored)).toMatchObject({ assistant: { id: "pa-2" }, own: false });
  });
  it("in the main area: the default one, whatever conversation is selected", () => {
    expect(followTarget("main", byHost, "a", "pa-1-s", stored)).toMatchObject({ assistant: { id: "pa-2" }, own: false });
    expect(followTarget("main", byHost, null, null, stored)).toMatchObject({ assistant: { id: "pa-2" } });
  });
  it("全部 only with more than one assistant; a chosen assistant that is gone falls back to what the place follows", () => {
    const follow = followTarget("shelf", byHost, "a", "pa-1-s", stored);
    expect(resolveAlaUne({ kind: "all" }, follow, byHost)).toEqual({ kind: "all" });
    expect(resolveAlaUne({ kind: "one", hostId: "a", assistantId: "pa-2" }, follow, byHost)).toMatchObject({ kind: "one", assistant: { id: "pa-2" }, own: false });
    expect(resolveAlaUne({ kind: "one", hostId: "a", assistantId: "gone" }, follow, byHost)).toMatchObject({ kind: "one", assistant: { id: "pa-1" }, own: true });
    const single = { a: hostPa([life]) };
    expect(resolveAlaUne({ kind: "all" }, followTarget("main", single, null, null, null), single)).toMatchObject({ kind: "one", assistant: { id: "pa-1" } });
  });
  it("rendered: the right side beside the assistant's conversation shows it as its own (no 打开对话); the main area the default", async () => {
    seed([life, research]);
    setDefaultAssistant({ hostId: "a", assistantId: "pa-2" });
    await render(h("div", null, h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "pa-1-s" }), h(AlaUne, { placement: "main", hostId: null, sessionId: null })));
    expect(shownIn("shelf")).toBe("pa-1");
    expect(placeOf("shelf")?.querySelector("[data-pa-shelf-open]")).toBeNull();
    expect(shownIn("main")).toBe("pa-2");
    expect(placeOf("main")?.querySelector("[data-pa-shelf-open]")).not.toBeNull();
  });
});

describe("separate scope memory", () => {
  it("the right side and the main area keep their own scope; the right side's holds only beside its conversation", () => {
    setAlaUneScope("shelf", { kind: "one", hostId: "a", assistantId: "pa-2" }, `a${NL}x-s`);
    const s = () => useAlaUneScopes.getState();
    expect(scopeFor(s(), "shelf", `a${NL}x-s`)).toEqual({ kind: "one", hostId: "a", assistantId: "pa-2" });
    expect(scopeFor(s(), "shelf", `a${NL}y-s`)).toEqual({ kind: "follow" });
    expect(scopeFor(s(), "main", null)).toEqual({ kind: "follow" });
    setAlaUneScope("main", { kind: "all" });
    expect(scopeFor(s(), "main", null)).toEqual({ kind: "all" });
    expect(scopeFor(s(), "shelf", `a${NL}x-s`)).toEqual({ kind: "one", hostId: "a", assistantId: "pa-2" });
  });
  it("rendered side by side: a pick or a tab in the main area leaves the right side as it was", async () => {
    seed([life, research]);
    await render(h("div", null, h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "pa-1-s" }), h(AlaUne, { placement: "main", hostId: null, sessionId: null })));
    // The main area's picker and tabs are in the page's title-bar head (./PaHead); it sets the same stores.
    await act(async () => setAlaUneScope("main", { kind: "all" }));
    await settle();
    expect(shownIn("main")).toBe("all");
    expect(shownIn("shelf")).toBe("pa-1");
    await act(async () => setShelfIn(useMainShelf, { tab: "projects" }));
    await settle();
    expect(useMainShelf.getState().tab).toBe("projects");
    expect(placeOf("main")?.querySelector("[data-pa-picker], [data-pa-shelf-tabs]")).toBeNull();
    expect(usePaShelf.getState().tab).toBe("today");
    expect(selectedTab("shelf")).toBe("today");
  });
  it("beside another conversation the right side follows again", async () => {
    seed([life, research]);
    setAlaUneScope("shelf", { kind: "all" }, `a${NL}pa-1-s`);
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "pa-1-s" }));
    expect(shownIn("shelf")).toBe("all");
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "pa-2-s" }));
    expect(shownIn("shelf")).toBe("pa-2");
  });
});

describe("fixed header, scrolling body", () => {
  const scrollerAbove = (el: HTMLElement) => {
    for (let p = el.parentElement; p && p !== container; p = p.parentElement) if (/\boverflow-(y-)?auto\b/.test(p.className)) return p;
    return null;
  };
  const check = (tab: string, placement: "shelf" | "main") => {
    const top = $("[data-pa-top]"), body = $("[data-pa-body]");
    expect(top, tab).not.toBeNull();
    expect(body, tab).not.toBeNull();
    // The picker, the assistant line and the tabs are in the fixed part, outside any scroller (in the main area the
    // picker and the tabs are the page's title-bar head, ./PaHead)…
    expect(!!top!.querySelector("[data-pa-picker]"), tab).toBe(placement === "shelf");
    expect(!!top!.querySelector("[data-pa-shelf-tabs]"), tab).toBe(placement === "shelf");
    expect(scrollerAbove(top!), tab).toBeNull();
    expect(body!.contains(top!), tab).toBe(false);
    expect(top!.className).toContain("shrink-0");
    // …and the tab's body is what scrolls.
    expect(body!.querySelector("[data-pa-scroll]"), tab).not.toBeNull();
  };
  for (const placement of ["shelf", "main"] as const) {
    it(`one assistant (${placement}): every tab`, async () => {
      seed([life, research], { "pa-1": [request("w1", "pa-1", "awaitingOwner", "2026-11-27T09:00:00Z")] });
      await render(h(AlaUne, { placement, hostId: "a", sessionId: "pa-1-s" }));
      for (const tab of ["today", "projects", "requests", "templates", "notes", "settings", "grants", "history"]) {
        if (placement === "main") {
          await act(async () => setShelfIn(useMainShelf, { tab: tab as ShelfTab }));
          await settle();
        } else {
          const btn = $(`[data-pa-shelf-tab=${tab}]`) ?? $("[data-pa-shelf-tab=manage]");
          await click(btn);
          const sub = $(`[data-pa-shelf-manage-tab=${tab}]`);
          if (sub) await click(sub);
        }
        check(tab, placement);
      }
    });
    it(`全部 (${placement}): À LA UNE · 项目 · 请求`, async () => {
      seed([life, research]);
      setAlaUneScope(placement, { kind: "all" }, placement === "shelf" ? `a${NL}pa-1-s` : null);
      await render(h(AlaUne, { placement, hostId: "a", sessionId: "pa-1-s" }));
      expect(shownIn(placement)).toBe("all");
      if (placement === "shelf") {
        expect($$("[data-pa-shelf-tab]").map((e) => e.getAttribute("data-pa-shelf-tab"))).toEqual(["today", "projects", "requests"]);
        expect($("[data-pa-shelf-tab=today]")?.textContent).toBe("要闻");
      }
      for (const tab of ["today", "projects", "requests"]) {
        if (placement === "main") {
          await act(async () => setShelfIn(useMainShelf, { tab: tab as ShelfTab }));
          await settle();
        } else await click($(`[data-pa-shelf-tab=${tab}]`));
        check(tab, placement);
      }
    });
  }
});

describe("the picker", () => {
  // The right side's picker (the page's is its title-bar head, ./PaHead; personalAssistantToday.test).
  it("hides 全部 with one assistant (and a stored 全部 shows that one)", async () => {
    seed([life]);
    setAlaUneScope("shelf", { kind: "all" }, `a${NL}x-s`);
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "x-s" }));
    expect(shownIn("shelf")).toBe("pa-1");
    await click($("[data-pa-picker]"));
    expect(pickRows()).toEqual([`a${NL}pa-1`, "new"]);
  });
  it("offers 全部 first with two, and 全部 is checked when shown", async () => {
    seed([life, research]);
    setAlaUneScope("shelf", { kind: "all" }, `a${NL}x-s`);
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "x-s" }));
    expect($("[data-pa-picker]")?.getAttribute("data-pa-picker")).toBe("all");
    await click($("[data-pa-picker]"));
    expect(pickRows()).toEqual(["all", `a${NL}pa-1`, `a${NL}pa-2`, "new"]);
    expect($("[data-pa-pick=all]")?.getAttribute("aria-checked")).toBe("true");
  });
});

describe("old links land on the right scope and tab", () => {
  it("the former page's params as an ask", () => {
    expect(askFromParams({})).toBeNull();
    expect(askFromParams({ view: "requests" })).toEqual({ scope: { kind: "all" }, patch: { tab: "requests" } });
    expect(askFromParams({ scope: "all" })).toEqual({ scope: { kind: "all" }, patch: {} });
    expect(askFromParams({ host: "a", id: "pa-2", tab: "requests" })).toEqual({ scope: { kind: "one", hostId: "a", assistantId: "pa-2" }, patch: { tab: "requests", project: null } });
    expect(askFromParams({ host: "a", id: "pa-2", tab: "grants" })?.patch).toEqual({ tab: "grants" });
    // The former 议程 tab: À LA UNE, with the full agenda open only for a page link.
    expect(askFromParams({ host: "a", id: "pa-2", tab: "today" }, true)?.patch).toEqual({ tab: "today", agenda: true });
    expect(askFromParams({ host: "a", id: "pa-2", tab: "today" })?.patch).toEqual({ tab: "today" });
    // An owner notice about a 定期任务: its tab with that template first.
    expect(askFromParams({ host: "a", id: "pa-2", tab: "templates", template: "s1", review: "failed", reviewRevision: "4" })?.patch).toEqual({ tab: "templates", templateFocus: { scheduleId: "s1", templateRevision: 4, reason: "failed", hostId: "a", assistantId: "pa-2" } });
    expect(askFromParams({ host: "a", id: "pa-2", request: "w1" })?.patch).toEqual({ focusRequest: "w1" });
    expect(askFromParams({ tab: "bogus" })).toBeNull();
  });
  it("the page with 全部请求's params opens 全部 › 请求 in the main area; the right side is untouched", async () => {
    seed([life, research]);
    await render(h(AssistantsPage, { params: { view: "requests" } }));
    expect(shownIn("main")).toBe("all");
    expect(useMainShelf.getState().tab).toBe("requests");
    expect(usePaShelf.getState().tab).toBe("today");
    expect(useAlaUneScopes.getState().shelf).toEqual({ kind: "follow" });
  });
  it("the page with an assistant's tab opens it on that tab", async () => {
    seed([life, research]);
    await render(h(AssistantsPage, { params: { host: "a", id: "pa-2", tab: "settings" } }));
    expect(shownIn("main")).toBe("pa-2");
    expect(useMainShelf.getState().tab).toBe("settings");
    expect($("[data-pa-shelf-manage-body]")?.getAttribute("data-pa-shelf-manage-body")).toBe("settings");
  });
  it("the right side's pane params land beside the conversation it opens for", async () => {
    seed([life, research]);
    const instance = { id: "pane-1", kind: TODAY_KIND, state: { host: "a", id: "pa-2", tab: "requests", at: 1 } } as never;
    await render(h(TodayPaneBody, { instance, hostId: "a", sessionId: "other-s", visible: true }));
    expect(shownIn("shelf")).toBe("pa-2");
    expect(usePaShelf.getState().tab).toBe("requests");
    expect(useAlaUneScopes.getState()).toMatchObject({ shelfConv: `a${NL}other-s`, main: { kind: "follow" } });
  });
  it("the openers: main applies the ask to the main area and shows the page; the right side opens the pane with string params", () => {
    openAlaUneMain({ host: "a", id: "pa-2", tab: "projects" });
    expect(useApp.getState().view).toEqual({ kind: "page", page: PA_PAGE, params: {} });
    expect(useAlaUneScopes.getState().main).toEqual({ kind: "one", hostId: "a", assistantId: "pa-2" });
    expect(useMainShelf.getState().tab).toBe("projects");
    openAlaUneShelf({ host: "a", id: "pa-1", tab: "requests", n: 3 });
    expect(services.panes.open).toHaveBeenCalledWith(TODAY_KIND, { host: "a", id: "pa-1", tab: "requests" }, { focus: true });
  });
  it("the shell's entry (lib/paOpen): the module's openers when registered, else the page with the same params", () => {
    setPaOpeners(null);
    openPaSurface("shelf", { scope: "all" });
    expect(services.ui.openPage).toHaveBeenCalledWith(PA_PAGE, { scope: "all" });
    const shelf = vi.fn(), main = vi.fn();
    setPaOpeners({ shelf, main });
    openPaSurface("main", { host: "a", id: "pa-1" });
    openPaSurface("shelf", { host: "a", id: "pa-1", tab: "requests" });
    expect(main).toHaveBeenCalledWith({ host: "a", id: "pa-1" });
    expect(shelf).toHaveBeenCalledWith({ host: "a", id: "pa-1", tab: "requests" });
    setPaOpeners(null);
  });
});

describe("全部 › À LA UNE › 待你确认 grouping", () => {
  const waiting = {
    "pa-1": [request("w1", "pa-1", "awaitingOwner", "2026-11-27T08:00:00Z"), request("w3", "pa-1", "awaitingOwner", "2026-11-27T10:00:00Z", "waveline")],
    "pa-2": [request("w2", "pa-2", "awaitingOwner", "2026-11-27T09:00:00Z")],
  };
  const decideOrder = () => $$("[data-pa-shelf-section=decide] [data-pa-decide-row], [data-pa-shelf-section=decide] [data-pa-request-card]").map((e) => e.getAttribute("data-pa-decide-row") ?? e.getAttribute("data-pa-request-card"));
  beforeEach(() => {
    replies.paRequest = (_id, rid) => ({ request: request(String(rid), "pa-1", "awaitingOwner", "2026-11-27T09:00:00Z"), currentDirector: { sessionId: "dir", epoch: 1 }, currentAssistantRevision: 3, projectIssue: null });
    seed([life, research], waiting);
    setAlaUneScope("main", { kind: "all" });
  });
  it("by time (default): newest first, every row labelled with its assistant (avatar and name)", async () => {
    await render(h(AlaUne, { placement: "main", hostId: null, sessionId: null }));
    expect($("[data-pa-decide-grouping]")?.getAttribute("data-pa-decide-grouping")).toBe("time");
    expect($("[data-pa-grouping=time]")?.getAttribute("aria-checked")).toBe("true");
    expect(decideOrder()).toEqual(["w3", "w2", "w1"]);
    expect($$("[data-pa-decide-group]")).toHaveLength(0);
    const labels = $$("[data-pa-shelf-section=decide] [data-pa-row-assistant]");
    expect(new Set(labels.map((e) => e.getAttribute("data-pa-row-assistant")))).toEqual(new Set(["pa-1", "pa-2"]));
    expect(labels.every((e) => e.querySelector("[data-avatar]"))).toBe(true);
  });
  it("by assistant: small avatar-and-name headers, kept on this device across a reopen", async () => {
    await render(h(AlaUne, { placement: "main", hostId: null, sessionId: null }));
    await click($("[data-pa-grouping=assistant]"));
    expect($("[data-pa-decide-grouping]")?.getAttribute("data-pa-decide-grouping")).toBe("assistant");
    const groups = $$("[data-pa-decide-group]");
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.querySelector("[data-pa-row-assistant] [data-avatar]"))).toBe(true);
    expect(localStorage.getItem("cutex-desktop.personal-assistants.all-decide-by")).toBe("assistant");
    act(() => root.unmount());
    root = createRoot(container);
    await render(h(AlaUne, { placement: "main", hostId: null, sessionId: null }));
    expect($("[data-pa-decide-grouping]")?.getAttribute("data-pa-decide-grouping")).toBe("assistant");
    act(() => setDecideGrouping("time"));
    expect($("[data-pa-decide-grouping]")?.getAttribute("data-pa-decide-grouping")).toBe("time");
  });
  it("assistant faces come from the one avatar source (lib/agentAvatar): another host's agent and an archived one", async () => {
    const snap = (active: unknown[], retired: unknown[] = []) => ({ active, retired, projects: null, hostRows: {} });
    const agent = (id: string, avatar: unknown) => ({ cutexSessionId: id, displayName: id, profile: "omega", runtime: { backend: "codex", status: "online" }, native: { threadId: null, schema: null }, avatar, createdAt: "2026-11-01T00:00:00Z" });
    const before = useApp.getState();
    // Both assistants belong to a. The focus host has the same ids with opposite faces.
    const fox = { kind: "emoji", value: "🦊" }, cat = { kind: "emoji", value: "🐱" };
    useApp.setState({ sidebar: snap([agent("pa-1-s", cat), agent("pa-2-s", fox)]), byHost: { a: { sidebar: snap([agent("pa-1-s", fox)], [agent("pa-2-s", cat)]) } } } as never);
    try {
      await render(h(AlaUne, { placement: "main", hostId: null, sessionId: null }));
      const shown = (el: Element | null | undefined) => { const f = el?.querySelector<HTMLElement>("[data-avatar]"); return f ? (f.textContent ?? "") + [...f.querySelectorAll("img")].map((i) => i.alt).join(" ") : ""; };
      expect(shown($("[data-pa-all-card=pa-1]"))).toMatch(/🦊|fox/i);
      expect(shown($("[data-pa-all-card=pa-2]"))).toMatch(/🐱|cat/i);
      expect(shown($("[data-pa-shelf-section=decide] [data-pa-row-assistant=pa-2]"))).toMatch(/🐱|cat/i);
      await click($("[data-pa-grouping=assistant]"));
      expect(shown($$("[data-pa-decide-group]").map((g) => g.querySelector("[data-pa-row-assistant=pa-1]")).find(Boolean))).toMatch(/🦊|fox/i);
      // The right side's picker (the page's is its title-bar head).
      setAlaUneScope("shelf", { kind: "all" }, `a${NL}x-s`);
      await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "x-s" }));
      await click($("[data-pa-picker]"));
      expect(shown($$("[data-pa-pick]").find((e) => e.getAttribute("data-pa-pick") === `a${NL}pa-2`))).toMatch(/🐱|cat/i);
    } finally {
      act(() => setDecideGrouping("time"));
      useApp.setState({ sidebar: before.sidebar, byHost: before.byHost } as never);
    }
  });
  it("project references carry the project icon; the picker's face the assistant's avatar", async () => {
    setAlaUneScope("shelf", { kind: "all" }, `a${NL}x-s`);
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "x-s" }));
    expect($$("[data-pa-shelf-section=decide] [data-entity-mention=project] [data-entity-icon=project]").length).toBeGreaterThan(0);
    await click($("[data-pa-picker]"));
    // 项目: the Director line names its agent with the agent icon; each project says who covers it (avatars).
    await click($("[data-pa-shelf-tab=projects]"));
    const row = $("[data-pa-shelf-project=desktop]");
    expect(row?.querySelector("[data-entity-mention=agent]")?.textContent).toContain("小侦探");
    expect(row?.querySelectorAll("[data-pa-project-covered] [data-pa-row-assistant] [data-avatar]").length).toBe(2);
    await click($("[data-pa-picker]"));
    expect($$("[data-pa-pick]").find((e) => e.getAttribute("data-pa-pick") === `a${NL}pa-1`)?.querySelector("[data-avatar]")).not.toBeNull();
  });
});

// The 「{{agent}}」 page (owner 2026-12-17): beside an assistant's own conversation this surface is the page's layout,
// with the page's 进展 as the tab after 今日; the right-side entries open that page there.
describe("the 「{{agent}}」 page's assistant layout", () => {
  const progress = h("div", { "data-test-progress": "" }, "panels");
  it("puts 进展 second for the assistant's own conversation and shows the page's panels there", async () => {
    seed([life, research]);
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "pa-1-s", progress }));
    expect($$("[data-pa-shelf-ruler-cell]").length).toBe(11); // ten tabs and 管理
    expect($$("[data-pa-shelf-tabs] [data-pa-shelf-tab]").map((e) => e.getAttribute("data-pa-shelf-tab")).slice(0, 2)).toEqual(["today", "progress"]);
    await click($("[data-pa-shelf-tab=progress]"));
    expect(selectedTab("shelf")).toBe("progress");
    expect($("[data-pa-shelf-progress] [data-test-progress]")).not.toBeNull();
  });
  it("has no 进展 for another assistant (the picker's) or without the page, and a 进展 asked there shows 今日", async () => {
    seed([life, research]);
    setShelf({ tab: "progress" });
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "x-s", progress }));
    expect($("[data-pa-shelf-tab=progress]")).toBeNull();
    expect(selectedTab("shelf")).toBe("today");
    await render(h(AlaUne, { placement: "shelf", hostId: "a", sessionId: "pa-1-s" }));
    expect($("[data-pa-shelf-tab=progress]")).toBeNull();
    expect(selectedTab("shelf")).toBe("today");
  });
  it("the right-side opener: beside the assistant's own conversation the page opens with the ask applied here", async () => {
    seed([life, research]);
    const before = useApp.getState();
    useApp.setState({ selectedId: "pa-1-s", selectedHost: "a" } as never);
    try {
      openAlaUneShelf({ host: "a", id: "pa-1", tab: "requests" });
      expect(services.panes.open).toHaveBeenCalledWith("conversation.agentView", {}, { focus: true });
      expect(usePaShelf.getState().tab).toBe("requests");
      expect(useAlaUneScopes.getState()).toMatchObject({ shelf: { kind: "one", hostId: "a", assistantId: "pa-1" }, shelfConv: `a${NL}pa-1-s` });
      services.panes.open.mockClear();
      useApp.setState({ selectedId: "x-s" } as never);
      openAlaUneShelf({ tab: "today" });
      expect(services.panes.open).toHaveBeenCalledWith(TODAY_KIND, { tab: "today" }, { focus: true });
    } finally {
      useApp.setState({ selectedId: before.selectedId, selectedHost: before.selectedHost } as never);
    }
  });
});

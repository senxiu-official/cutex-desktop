// @vitest-environment jsdom
// ⌘K palette (modules/quick-switch/Palette.tsx + live.ts): keyboard navigation over the rendered rows,
// Tab through the scope chips, Enter / Ctrl+Enter / click → onOpen(item, beside), Esc / Ctrl+K close,
// and the module's Ctrl+K opener dispatching an open to services.panes.open (in place vs beside).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { Globe } from "lucide-react";
import type { QsItem } from "../src/renderer/src/modules/quick-switch/model";

const fx = vi.hoisted(() => ({ items: [] as QsItem[], shelves: false, messages: false, artifactHosts: [] as { id: string; label: string }[], resolve: (async () => null) as (hostId: string, ref: string) => Promise<unknown> }));

vi.mock("../src/renderer/src/modules/quick-switch/useItems", () => ({
  usePaletteItems: () => ({ items: fx.items, shelves: fx.shelves, loadingArtifacts: false, artifactHosts: fx.artifactHosts, resolveArtifact: fx.resolve, hostLook: () => null, preloadMainPage: vi.fn() }),
}));
const fxSearch = vi.hoisted(() => ({ opened: [] as unknown[][] }));
vi.mock("../src/renderer/src/lib/messageSearch", () => ({ openMessageSearch: (...args: unknown[]) => void fxSearch.opened.push(args) }));
vi.mock("../src/renderer/src/lib/messageSearchAvailable", () => ({ useMessageSearchAvailable: () => fx.messages }));
vi.mock("../src/renderer/src/i18n", () => ({
  I18nProvider: ({ children }: { children: unknown }) => children,
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
  loadEnglish: () => Promise.resolve(),
}));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: ({ name }: { name: string }) => h("span", { "data-avatar": name }) }));
vi.mock("../src/renderer/src/components/HostMark", () => ({ HostDot: () => null }));
vi.mock("../src/renderer/src/lib/services", () => ({ openServiceTab: vi.fn(async () => {}) }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: (id: string) => id === "local" }));
vi.mock("../src/renderer/src/lib/openModifiers", () => ({ isMac: () => false }));
vi.mock("../src/renderer/src/modules/quick-switch/shelfPages", () => ({ readShelfPages: () => [], showShelfPage: () => true }));
// The workspaces on screen (live.ts reads them when the palette opens) and lib/workspaces openRef (beside for services / artifacts / pages).
const ws = vi.hoisted(() => ({ panes: [{ paneId: "main", hostId: "local", sessionId: "a1" }] as { paneId: string; hostId: string; sessionId: string | null }[], openRef: null as unknown as Mock<(...args: unknown[]) => Promise<boolean>> }));
vi.mock("../src/renderer/src/lib/workspaces", () => ({ screenOf: () => ({ panes: ws.panes, focused: "main" }), openRef: (...args: unknown[]) => ws.openRef(...args), startWorkspaceDrag: () => {} }));
vi.mock("../src/renderer/src/lib/paneStore", () => ({ usePanes: { getState: () => ({ layout: {} }) } }));
// An agent row's open and preview come from lib/workspaceEffects (008: one effect for both); a service beside's preview from refEffect.
const fxEffect = vi.hoisted(() => ({ agentRuns: [] as { ref: unknown; mode: string }[], foretells: [] as unknown[] }));
vi.mock("../src/renderer/src/lib/workspaceEffects", () => ({
  agentEffect: (ref: { key: string }, mode: string) => ({ foretell: { tone: mode === "beside" ? "beside" : "replace", text: `${mode}:${ref.key}`, marks: [] }, run: () => void fxEffect.agentRuns.push({ ref, mode }) }),
  // As lib/workspaceEffects: the open is lib/workspaces openRef; nothing opened → onFail("unavailable").
  refEffect: (ref: { key: string }, mode: string, opts: { pageParams?: Record<string, string>; onFail?(r: string): void }) => ({
    foretell: { tone: "open", text: `${mode}:${ref.key}`, marks: [] },
    run: () => void ws.openRef(ref, mode, opts.pageParams ? { pageParams: opts.pageParams } : {}).then((ok) => ok || opts.onFail?.("unavailable")),
  }),
}));
vi.mock("../src/renderer/src/lib/paneKinds", () => ({ isFullWindowPage: (page: string) => page === "settings.page" }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = function () {};

const { Palette } = await import("../src/renderer/src/modules/quick-switch/Palette");
const { startQuickSwitch, isQuickSwitchOpen, closeQuickSwitch, itemEffect } = await import("../src/renderer/src/modules/quick-switch/live");

const agent = (id: string, title: string): QsItem => ({ id: `agent:local:${id}`, kind: "agent", title, rank: 0, hostId: "local", lead: { kind: "named", name: title }, target: { kind: "agent", hostId: "local", sessionId: id } });
const service = (slug: string): QsItem => ({ id: `service:local:${slug}`, kind: "service", title: slug, rank: 0, hostId: "local", lead: { kind: "icon", icon: Globe }, target: { kind: "service", hostId: "local", slug } });
const shelfPage = (id: string): QsItem => ({ id: `shelf:s:${id}`, kind: "shelfPage", title: `page ${id}`, rank: 0, target: { kind: "shelfPage", shelfId: "s", pageId: id } });

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeEach(() => {
  ws.panes = [{ paneId: "main", hostId: "local", sessionId: "a1" }];
  ws.openRef = vi.fn(async (..._args: unknown[]) => true);
  // No Shelf pages = no 「Shelf 页」 chip.
  fx.items = [agent("a1", "alpha"), agent("a2", "beta"), service("audiobook")];
  fx.shelves = false;
  fx.messages = false;
  fx.artifactHosts = [];
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  closeQuickSwitch(false);
  document.body.innerHTML = "";
});

function mount(onOpen = vi.fn(), onClose = vi.fn(), screen?: { workspaces: number; otherHostId: string | null }) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(h(Palette, { recent: [], mac: false, onOpen, onClose, ...(screen ? { screen, showsHost: (id: string) => id === "local" } : {}) })));
  return { onOpen, onClose };
}
const press = (key: string, init: KeyboardEventInit = {}) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })));
const selectedTitle = () => document.querySelector("[data-qs-selected]")?.textContent ?? null;
const chips = () => [...document.querySelectorAll('[role="tab"]')].map((b) => b.textContent);
const activeChip = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
const type = (text: string) =>
  act(() => {
    const input = document.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

// Owner 2026-12-14 (search entries design A): with a query, the last row hands the text to 消息搜索.
describe("palette 消息搜索 row", () => {
  it("is the last row with a query, selected when no name matches; Enter opens the page with the text, Ctrl+Enter beside", () => {
    fx.messages = true;
    const { onOpen } = mount();
    expect(document.body.textContent).not.toContain("quick-switch.messages");
    type("alp");
    expect(selectedTitle()).toContain("alpha");
    const rows = [...document.querySelectorAll('[role="option"]')].map((r) => r.textContent ?? "");
    expect(rows.at(-1)).toContain("quick-switch.messages");
    type("打得过谁");
    expect(selectedTitle()).toContain("quick-switch.messages");
    press("Enter");
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "messages:search", target: { kind: "page", page: "session-search.page", params: { q: "打得过谁" }, shelf: true } }), false);
    press("Enter", { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "messages:search" }), true);
  });

  // Owner 2026-12-14: Enter = the main area (not 页面打开位置's Shelf), Ctrl+Enter = a Shelf page — lib/messageSearch decides.
  it("opens through lib/messageSearch: Enter in the main area, Ctrl+Enter in a Shelf", async () => {
    fxSearch.opened.length = 0;
    const row: QsItem = { id: "messages:search", kind: "page", title: "x", rank: 0, target: { kind: "page", page: "session-search.page" as never, params: { q: "flush" }, shelf: true } };
    const here = itemEffect(row, false);
    expect(here.foretell).toBeNull();
    expect(here.plan.via).toBe("run");
    await (here.plan as { run(): Promise<void> }).run();
    await (itemEffect(row, true).plan as { run(): Promise<void> }).run();
    expect(fxSearch.opened).toEqual([[{ q: "flush" }, { newInstance: false, focus: true }], [{ q: "flush" }, { newInstance: true, focus: true }]]);
  });

  it("is absent while 消息搜索 is unavailable", () => {
    const { onOpen } = mount();
    type("打得过谁");
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
    press("Enter");
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("palette keyboard", () => {
  it("focuses the field; ↓ / ↑ move the selection (wrapping); Enter opens in place, Ctrl+Enter beside", () => {
    const { onOpen } = mount();
    expect(document.activeElement?.tagName).toBe("INPUT");
    expect(selectedTitle()).toContain("alpha");
    press("ArrowDown");
    expect(selectedTitle()).toContain("beta");
    press("ArrowDown");
    expect(selectedTitle()).toContain("audiobook");
    press("ArrowDown");
    expect(selectedTitle()).toContain("alpha");
    press("ArrowUp");
    expect(selectedTitle()).toContain("audiobook");
    press("Enter");
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "service:local:audiobook" }), false);
    // Canvas principles §7: a service always goes into a Shelf — beside it = a new page of the Shelf (one workspace).
    press("Enter", { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "service:local:audiobook" }), true);
    press("ArrowUp");
    expect(selectedTitle()).toContain("beta");
    press("Enter", { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringContaining("beta") }), true);
  });

  it("keys do not reach the rest of the window while open", () => {
    mount();
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    press("ArrowDown");
    press("Tab");
    press("a");
    window.removeEventListener("keydown", heard);
    expect(heard.mock.calls.map(([e]) => (e as KeyboardEvent).key)).toEqual(["a"]);
  });

  it("Tab / Shift+Tab cycle the scope chips (Shelf 页 only when there are Shelf pages) and filter the rows", () => {
    mount();
    expect(chips()).toEqual(["quick-switch.scope.all", "quick-switch.scope.agent", "quick-switch.scope.service", "quick-switch.scope.artifact", "quick-switch.scope.page"]);
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(3);
    press("Tab");
    expect(activeChip()).toBe("quick-switch.scope.agent");
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(2);
    press("Tab");
    expect(activeChip()).toBe("quick-switch.scope.service");
    expect(selectedTitle()).toContain("audiobook");
    press("Tab", { shiftKey: true });
    press("Tab", { shiftKey: true });
    press("Tab", { shiftKey: true });
    // Skips the hidden Shelf 页 chip: all ← page.
    expect(activeChip()).toBe("quick-switch.scope.page");
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
  });

  it("with Shelf pages: the chip shows; a Shelf page opens without beside", () => {
    fx.shelves = true;
    fx.items = [...fx.items, shelfPage("1")];
    const { onOpen } = mount();
    expect(chips()).toContain("quick-switch.scope.shelfPage");
    press("Tab", { shiftKey: true });
    expect(activeChip()).toBe("quick-switch.scope.shelfPage");
    press("Enter", { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "shelfPage" }), false);
  });

  it("typing filters and resets the selection; Esc and Ctrl+K close; IME Enter does nothing", () => {
    const { onOpen, onClose } = mount();
    press("ArrowDown");
    type("aud");
    expect(selectedTitle()).toContain("audiobook");
    expect(document.querySelector("mark")?.textContent).toBe("aud");
    press("Enter", { isComposing: true });
    expect(onOpen).not.toHaveBeenCalled();
    type("zzzz");
    expect(document.body.textContent).toContain("quick-switch.empty");
    press("Enter");
    expect(onOpen).not.toHaveBeenCalled();
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    press("k", { ctrlKey: true });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("the selected row's hints say what ↵ and Ctrl+↵ do, per kind and workspace count", () => {
    const hints = () => document.querySelector("[data-qs-selected]")!.textContent!;
    const legend = () => document.querySelector('[role="dialog"] > div:last-child')!.textContent!;
    const pick = (q: string) => type(q);
    mount(vi.fn(), vi.fn(), { workspaces: 1, otherHostId: null });
    expect(hints()).toContain("quick-switch.row.replace");
    expect(hints()).toContain("quick-switch.row.sideBySide");
    expect(legend()).toContain("quick-switch.hint.sideBySide");
    pick("audio");
    expect(hints()).toContain("quick-switch.row.inShelf");
    expect(hints()).toContain("quick-switch.row.newPage");
    expect(legend()).toContain("quick-switch.hint.newPage");
    act(() => root!.unmount());
    host!.remove();
    mount(vi.fn(), vi.fn(), { workspaces: 2, otherHostId: "local" });
    pick("audio");
    expect(hints()).toContain("quick-switch.row.otherShelf");
    expect(legend()).toContain("quick-switch.hint.otherShelf");
    act(() => root!.unmount());
    host!.remove();
    // the other workspace shows another host: no beside for this service (Ctrl+↵ = ↵), no hint
    const onOpen = vi.fn();
    mount(onOpen, vi.fn(), { workspaces: 2, otherHostId: "ssh-b" });
    pick("audio");
    expect(hints()).not.toContain("quick-switch.row.otherShelf");
    expect(legend()).not.toContain("Ctrl ↵");
    press("Enter", { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "service:local:audiobook" }), false);
  });

  it("click opens; Ctrl+click opens beside", () => {
    const { onOpen } = mount();
    const rows = document.querySelectorAll('[role="option"]');
    act(() => void rows[1]!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "agent:local:a2" }), false);
    act(() => void rows[0]!.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "agent:local:a1" }), true);
  });
});

describe("module: Ctrl+K and opens", () => {
  function fakeCtx() {
    const prefs = new Map<string, unknown>();
    const controller = new AbortController();
    const ctx = {
      id: "quick-switch",
      signal: controller.signal,
      generation: 1,
      host: { id: "local", kind: "local", features: new Set<string>() },
      contribute: () => () => {},
      prefs: { get: (k: string, f: unknown) => (prefs.has(k) ? prefs.get(k) : f), set: (k: string, v: unknown) => void prefs.set(k, v), subscribe: () => () => {} },
      t: (k: string, vars?: Record<string, unknown>) => (vars ? `${k}:${JSON.stringify(vars)}` : k),
      services: {
        panes: { open: vi.fn(() => ({ status: "opened", kind: "x", paneId: "p", instanceId: null })) },
        refs: { open: vi.fn(async () => ({ status: "opened", where: "card" })) },
        ui: { notice: vi.fn() },
      },
    };
    return { ctx, prefs, controller };
  }
  const ctrlK = () => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true, cancelable: true })));
  const flush = () => act(async () => {});

  it("Ctrl+K opens the palette over the window; Enter opens the agent in place, Ctrl+Enter beside (lib/workspaceEffects agentEffect); recents recorded", async () => {
    const { ctx, prefs, controller } = fakeCtx();
    startQuickSwitch(ctx as never);
    ctrlK();
    expect(isQuickSwitchOpen()).toBe(true);
    expect(document.querySelector("[data-quick-switch] [role=dialog]")).not.toBeNull();
    press("ArrowDown");
    press("Enter");
    await flush();
    expect(isQuickSwitchOpen()).toBe(false);
    expect(fxEffect.agentRuns.at(-1)).toEqual({ ref: { hostId: "local", key: "a2", title: "beta" }, mode: "replace" });
    expect((prefs.get("recent") as { id: string }[])[0]!.id).toBe("agent:local:a2");

    ctrlK();
    // The recent agent is on top now.
    expect(selectedTitle()).toContain("beta");
    press("Enter", { ctrlKey: true });
    await flush();
    expect(fxEffect.agentRuns.at(-1)).toEqual({ ref: { hostId: "local", key: "a2", title: "beta" }, mode: "beside" });

    ctrlK();
    type("audio");
    press("Enter");
    await flush();
    expect(ctx.services.panes.open).toHaveBeenLastCalledWith("browser.service", { url: "cutex:service/audiobook/" }, { focus: true });

    // Ctrl+Enter on a service: lib/workspaces openRef "beside" (a new Shelf page with one workspace, the other's Shelf with two).
    const panesCalls = ctx.services.panes.open.mock.calls.length;
    ctrlK();
    type("audio");
    press("Enter", { ctrlKey: true });
    await flush();
    expect(ws.openRef).toHaveBeenLastCalledWith({ kind: "service", hostId: "local", key: "audiobook", title: "audiobook" }, "beside", {});
    expect(ctx.services.panes.open.mock.calls.length).toBe(panesCalls);
    ws.panes = [...ws.panes, { paneId: "c2", hostId: "local", sessionId: "a2" }];
    ws.openRef.mockResolvedValueOnce(false);
    ctrlK();
    type("audio");
    press("Enter", { ctrlKey: true });
    await flush();
    expect(ws.openRef).toHaveBeenCalledTimes(2);
    expect(ctx.services.ui.notice).toHaveBeenLastCalledWith('quick-switch.failed:{"name":"audiobook","reason":"quick-switch.notOpened"}', "error");

    // A handled key (e.g. a focused terminal's Ctrl+K) is left alone.
    act(() => {
      const e = new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true, cancelable: true });
      e.preventDefault();
      window.dispatchEvent(e);
    });
    expect(isQuickSwitchOpen()).toBe(false);

    // Stopping the module removes the shortcut and closes an open palette.
    ctrlK();
    expect(isQuickSwitchOpen()).toBe(true);
    act(() => controller.abort());
    expect(isQuickSwitchOpen()).toBe(false);
    ctrlK();
    expect(isQuickSwitchOpen()).toBe(false);
  });

  it("says why an open failed", async () => {
    const { ctx, controller } = fakeCtx();
    ctx.services.panes.open.mockReturnValue({ status: "unavailable", reason: "host-offline" } as never);
    fx.items = [{ id: "page:x.list", kind: "page", title: "list", rank: 0, lead: { kind: "icon", icon: Globe }, target: { kind: "page", page: "x.list" } }];
    startQuickSwitch(ctx as never);
    ctrlK();
    press("Enter");
    await flush();
    expect(ctx.services.ui.notice).toHaveBeenCalledWith('quick-switch.failed:{"name":"list","reason":"host-offline"}', "error");
    act(() => controller.abort());
  });

  // Review 0005c0c1 P2·4: Enter on 「正在查找」 keeps the palette and the query, and opens once the host found it; an
  // edited query drops that. The selection menu's 「打开成果」 (lib/quickFind) is the same open with the link typed in.
  describe("a whole artifact ID still being looked up", () => {
    const ID = "af-b4b1545a57ae4b0a88e07aaef8740c0f";
    const settle = () => act(() => new Promise((r) => setTimeout(r, 300)));
    let answer: (ok: boolean) => void = () => {};
    beforeEach(() => {
      fx.artifactHosts = [{ id: "local", label: "本机" }];
      fx.resolve = (_hostId, ref) => new Promise((resolve) => {
        answer = (ok) => resolve([ok ? { ref, ok: true, artifactId: ID, name: "复测单.md", kind: "report", version: 4, latestVersion: 4, mediaType: "text/markdown", archived: false } : { ref, ok: false, error: "artifact_not_found" }]);
      });
    });
    const input = () => document.querySelector<HTMLInputElement>("[data-quick-switch] input");

    it("Enter waits with the palette and query kept, then opens the artifact found", async () => {
      const { ctx, controller } = fakeCtx();
      startQuickSwitch(ctx as never);
      ctrlK();
      type(`“cutex:artifact/${ID}@4”`);
      await settle();
      press("Enter");
      await flush();
      expect(isQuickSwitchOpen()).toBe(true);
      expect(input()!.value).toBe(`“cutex:artifact/${ID}@4”`);
      expect(document.body.textContent).toContain("quick-switch.direct.willOpen");
      expect(ctx.services.panes.open).not.toHaveBeenCalled();
      await act(async () => answer(true));
      await flush();
      expect(isQuickSwitchOpen()).toBe(false);
      expect(ctx.services.panes.open).toHaveBeenCalledWith("artifacts.view", { ref: `${ID}@4`, name: "复测单.md" }, expect.anything());
      act(() => controller.abort());
    });
    it("an edited query drops the waiting open", async () => {
      const { ctx, controller } = fakeCtx();
      startQuickSwitch(ctx as never);
      ctrlK();
      type(`${ID}@4`);
      await settle();
      press("Enter");
      type(`${ID}@4 x`);
      await act(async () => answer(true));
      await flush();
      expect(isQuickSwitchOpen()).toBe(true);
      expect(ctx.services.panes.open).not.toHaveBeenCalled();
      act(() => controller.abort());
    });
    it("quickFind opens the palette with the reference typed in and opens it once found; not found stays with the reason", async () => {
      const { quickFind } = await import("../src/renderer/src/lib/quickFind");
      const { ctx, controller } = fakeCtx();
      startQuickSwitch(ctx as never);
      let taken = false;
      act(() => void (taken = quickFind(`cutex:artifact/${ID}@4`, { openWhenFound: true })));
      expect(taken).toBe(true);
      expect(input()!.value).toBe(`cutex:artifact/${ID}@4`);
      await settle();
      await act(async () => answer(true));
      await flush();
      expect(isQuickSwitchOpen()).toBe(false);
      expect(ctx.services.panes.open).toHaveBeenCalledTimes(1);
      act(() => void quickFind(`${ID}@5`, { openWhenFound: true }));
      await settle();
      await act(async () => answer(false));
      await flush();
      expect(isQuickSwitchOpen()).toBe(true);
      expect(document.body.textContent).toContain("quick-switch.direct.notFoundSub");
      act(() => controller.abort());
      expect(quickFind("x", { openWhenFound: true })).toBe(false);
    });
  });

  // Review 0810850a P2·2: auto-open waits for every host; several results go to the owner.
  describe("an artifact on several hosts or on a host without a workspace", () => {
    const ID = "af-b4b1545a57ae4b0a88e07aaef8740c0f";
    const X = "ssh-x";
    const settle = () => act(() => new Promise((r) => setTimeout(r, 300)));
    const answers = new Map<string, (ok: boolean) => void>();
    beforeEach(() => {
      fx.artifactHosts = [{ id: "local", label: "本机" }, { id: X, label: "Remote" }];
      fx.items = [agent("a1", "alpha"), { id: `agent:${X}:b1`, kind: "agent", title: "remote-bob", rank: 0, hostId: X, lead: { kind: "named", name: "remote-bob" }, target: { kind: "agent", hostId: X, sessionId: "b1" } }];
      fx.resolve = (hostId, ref) => new Promise((resolve) => {
        answers.set(hostId, (ok) => resolve([ok ? { ref, ok: true, artifactId: ID, name: `复测单-${hostId}.md`, kind: "report", version: 4, latestVersion: 4, mediaType: "text/markdown", archived: false } : { ref, ok: false, error: "artifact_not_found" }]));
      });
    });
    const open = async (ctx: ReturnType<typeof fakeCtx>["ctx"]) => {
      const { quickFind } = await import("../src/renderer/src/lib/quickFind");
      startQuickSwitch(ctx as never);
      act(() => void quickFind(`cutex:artifact/${ID}@4`, { openWhenFound: true }));
      await settle();
    };
    it("waits for every host; two results stay for the owner to pick", async () => {
      ws.panes = [{ paneId: "main", hostId: "local", sessionId: "a1" }, { paneId: "p2", hostId: X, sessionId: "b1" }];
      const { ctx, controller } = fakeCtx();
      await open(ctx);
      await act(async () => answers.get(X)!(true));
      await flush();
      expect(isQuickSwitchOpen()).toBe(true);
      expect(ws.openRef).not.toHaveBeenCalled();
      await act(async () => answers.get("local")!(true));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(isQuickSwitchOpen()).toBe(true);
      expect(ctx.services.panes.open).not.toHaveBeenCalled();
      expect(document.body.textContent).toContain("复测单-local.md");
      expect(document.body.textContent).toContain(`复测单-${X}.md`);
      act(() => controller.abort());
    });
    // Director 2026-12-14 (review 1db07b18): no agent-picking step. No workspace of its host on screen: the row only
    // explains, Enter and the automatic open do nothing, the palette and query stay.
    it("no workspace of its host: the row only explains; nothing opens", async () => {
      const runs = fxEffect.agentRuns.length;
      const { ctx, controller } = fakeCtx();
      await open(ctx);
      await act(async () => answers.get(X)!(true));
      await act(async () => answers.get("local")!(false));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(isQuickSwitchOpen()).toBe(true);
      const row = [...document.querySelectorAll("[role=option]")].find((e) => e.textContent!.includes(`复测单-${X}.md`))!;
      expect(row.getAttribute("aria-disabled")).toBe("true");
      expect(row.textContent).toContain("quick-switch.direct.onHost");
      expect(document.querySelector("[data-qs-pick-host]")).toBeNull();
      press("Enter");
      act(() => (row as HTMLElement).click());
      await flush();
      expect(isQuickSwitchOpen()).toBe(true);
      expect(document.querySelector<HTMLInputElement>("[data-quick-switch] input")!.value).toBe(`cutex:artifact/${ID}@4`);
      expect(fxEffect.agentRuns.length).toBe(runs);
      expect(ws.openRef).not.toHaveBeenCalled();
      expect(ctx.services.panes.open).not.toHaveBeenCalled();
      expect(ctx.services.ui.notice).not.toHaveBeenCalled();
      act(() => controller.abort());
    });
    it("a workspace of its host on screen: it opens there", async () => {
      ws.panes = [{ paneId: "main", hostId: "local", sessionId: "a1" }, { paneId: "p2", hostId: X, sessionId: "b1" }];
      const { ctx, controller } = fakeCtx();
      await open(ctx);
      await act(async () => answers.get(X)!(true));
      await act(async () => answers.get("local")!(false));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      await flush();
      expect(isQuickSwitchOpen()).toBe(false);
      expect(ws.openRef).toHaveBeenCalledWith(expect.objectContaining({ kind: "artifact", hostId: X, key: `${ID}@4` }), "replace", expect.anything());
      act(() => controller.abort());
    });
  });

  it("foretells the selected row after the delay (Ctrl held: the beside one), from the effect its open runs; gone on close", async () => {
    const { useForetellStore } = await import("../src/renderer/src/lib/foretell");
    const { ctx, controller } = fakeCtx();
    vi.useFakeTimers();
    try {
      startQuickSwitch(ctx as never);
      ctrlK();
      expect(useForetellStore.getState().shown).toBeNull();
      act(() => void vi.advanceTimersByTime(200));
      expect(useForetellStore.getState().shown?.text).toBe("replace:a1");
      press("ArrowDown");
      act(() => void vi.advanceTimersByTime(200));
      expect(useForetellStore.getState().shown?.text).toBe("replace:a2");
      act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", ctrlKey: true })));
      act(() => void vi.advanceTimersByTime(200));
      expect(useForetellStore.getState().shown).toMatchObject({ tone: "beside", text: "beside:a2" });
      act(() => void window.dispatchEvent(new KeyboardEvent("keyup", { key: "Control" })));
      // A service in place opens as a Shelf tab (no foretell); beside goes through openRef = refEffect's preview.
      type("audio");
      act(() => void vi.advanceTimersByTime(200));
      expect(useForetellStore.getState().shown).toBeNull();
      act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", ctrlKey: true })));
      act(() => void vi.advanceTimersByTime(200));
      expect(useForetellStore.getState().shown?.text).toBe("beside:audiobook");
      press("Escape");
      expect(isQuickSwitchOpen()).toBe(false);
      expect(useForetellStore.getState().shown).toBeNull();
    } finally {
      vi.useRealTimers();
      act(() => controller.abort());
    }
  });
});

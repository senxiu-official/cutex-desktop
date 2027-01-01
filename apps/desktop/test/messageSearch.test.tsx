// @vitest-environment jsdom
// Opening 消息搜索 from anywhere (owner 2026-12-14, search entries design A; lib/messageSearch): the page's params, a plain
// open in the main area vs Ctrl/⌘ in a Shelf, the selected text the `messageSearch` key takes along, and the conversation
// search's 「在全部会话里搜「…」」 line handing its text over.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ pages: [] as [string, unknown][], refs: [] as unknown[][], views: [] as unknown[] }));
vi.mock("../src/renderer/src/modules/app", () => ({
  services: { ui: { openPage: (page: string, params: unknown) => void fx.pages.push([page, params]) } },
  appModules: () => ({ snapshot: () => [] }),
}));
vi.mock("../src/renderer/src/lib/workspaces", () => ({ openRef: async (...args: unknown[]) => (fx.refs.push(args), true) }));
vi.mock("../src/renderer/src/lib/openSettings", () => ({ leaveCoveringSettings: (go: () => void) => go() }));
vi.mock("../src/renderer/src/lib/messageSearchAvailable", () => ({ useMessageSearchAvailable: () => true }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ hosts: { active: "local" } }), setState: (patch: { view: unknown }) => void fx.views.push(patch.view) } }));

const { messageSearchParams, openMessageSearch, selectedSearchText } = await import("../src/renderer/src/lib/messageSearch");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  fx.pages.length = 0;
  fx.refs.length = 0;
  fx.views.length = 0;
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

describe("opening 消息搜索", () => {
  it("params: the trimmed text (at most 128 characters), host and agent; empty ones left out", () => {
    expect(messageSearchParams({})).toEqual({});
    expect(messageSearchParams({ q: "   " })).toEqual({});
    expect(messageSearchParams({ q: "  flush ", host: "alpha", agent: '["alpha","a1"]' })).toEqual({ q: "flush", host: "alpha", agent: '["alpha","a1"]' });
    expect(messageSearchParams({ q: "x".repeat(200) }).q).toHaveLength(128);
  });

  // Owner 2026-12-14: the main area whatever 页面打开位置 says (its default would put the page in the Shelf), so not through
  // services.ui.openPage: the page over the conversation column (store view), as panes.open's column branch does.
  it("a plain open shows the page in the main area; Ctrl/⌘ puts it in a Shelf (beside)", () => {
    openMessageSearch({ q: "flush" });
    expect(fx.views).toEqual([{ kind: "page", page: "session-search.page", params: { q: "flush" } }]);
    expect(fx.pages).toEqual([]);
    expect(fx.refs).toEqual([]);
    openMessageSearch({ q: "flush" }, { newInstance: true, focus: false });
    expect(fx.views).toHaveLength(1);
    expect(fx.pages).toEqual([]);
    expect(fx.refs).toEqual([[{ kind: "page", hostId: "local", key: "session-search.page" }, "beside", { pageParams: { q: "flush" } }]]);
  });

  it("the key takes the selected text along: one short line only, never a field's own selection", () => {
    const p = document.createElement("p");
    p.textContent = "relay restart";
    document.body.appendChild(p);
    const select = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    };
    select(p);
    expect(selectedSearchText(window)).toBe("relay restart");
    p.textContent = "two\nlines";
    select(p);
    expect(selectedSearchText(window)).toBe("");
    p.textContent = "relay restart";
    select(p);
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    expect(selectedSearchText(window)).toBe("");
  });
});

describe("conversation search → all conversations", () => {
  it("「在全部会话里搜「…」」 under the results opens 消息搜索 with the same text", async () => {
    vi.resetModules();
    const opened: unknown[][] = [];
    vi.doMock("../src/renderer/src/lib/messageSearch", () => ({ useMessageSearchAvailable: () => true, openMessageSearch: (...args: unknown[]) => void opened.push(args) }));
    vi.doMock("../src/renderer/src/store", () => {
      const state = { view: { timeline: { threadId: "th-1" } } };
      const useApp = (sel: (s: typeof state) => unknown) => sel(state);
      return { useApp, viewOf: (s: typeof state) => s.view, hostApi: () => ({ searchThread: async () => ({ data: [], nextCursor: null }) }) };
    });
    vi.doMock("../src/renderer/src/lib/jump", () => ({ jumpToTurn: async () => ({ status: "focused" }) }));
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const { SearchGutter } = await import("../src/renderer/src/modules/thread-search/SearchGutter");
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = vi.fn();
    await act(async () => root.render(h(I18nProvider, null, h(SearchGutter, { hostId: "local", sessionId: "a1", close, docked: false } as never))));
    expect(host.querySelector("[data-thread-search-all]")).toBeNull();
    const input = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "remote");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void vi.advanceTimersByTime(400));
    vi.useRealTimers();
    await act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });
    const line = host.querySelector<HTMLButtonElement>("[data-thread-search-all]")!;
    expect(line.textContent).toBe("Search all conversations for “remote”");
    await act(async () => line.click());
    expect(opened[0]![0]).toEqual({ q: "remote" });
    expect(opened[0]![1]).toEqual({ newInstance: false, focus: true });
    expect(close).toHaveBeenCalled();
    act(() => root.unmount());
  });
});

// @vitest-environment jsdom
// Codex pages (owner 2026-12-10): a reply line `::page-preview{page_id="page_…"}` renders as a title card — the title
// from the reply's own official link or the turn's chatgpt_space tool result, else 「ChatGPT 页面」 and the id; a click
// opens the official address on the ChatGPT Shelf page (⋯: built-in browser, copy link). Nothing else changes: other
// `::name{…}` lines, code blocks, inert Markdown and the message text stay as written.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  open: vi.fn((..._args: unknown[]) => ({ status: "opened", instanceId: "i", where: "card", pageId: null, reused: false })),
  copy: vi.fn(),
  menu: vi.fn((..._args: unknown[]) => {}),
}));
vi.mock("../src/renderer/src/lib/contextMenu", async (original) => ({ ...(await original<object>()), openMenuFrom: (_el: HTMLElement, entries: unknown[]) => fx.menu(entries) }));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideOpen: (...args: unknown[]) => fx.open(...(args as [])), sideShowsHost: () => true, sideRegistry: () => new Map() }));
vi.mock("../src/renderer/src/lib/menus", async (original) => ({ ...(await original<object>()), copyText: (text: string) => fx.copy(text) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: {}, refs: {} } }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, value: unknown) => [value, () => {}], useModuleStatuses: () => new Map() }));

import { Markdown, MarkdownLinkPolicyContext } from "../src/renderer/src/components/Markdown";
import { CodexPageTurnId, CodexPageTurnSource, turnCodexPageTitles } from "../src/renderer/src/lib/codexPagesMarkdown";
import type { TimelineState } from "../src/renderer/src/lib/timeline";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = "page_6a1f0c2e9b";
const LINE = `::page-preview{page_id="${ID}"}`;
const URL_ = `https://chatgpt.com/space/${ID}`;
let node: HTMLDivElement, root: Root;
beforeEach(() => {
  fx.open.mockClear(); fx.copy.mockClear(); fx.menu.mockClear();
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); });
const render = (el: ReturnType<typeof h>) => act(() => root.render(el));
const cards = () => [...node.querySelectorAll<HTMLElement>("[data-codex-page]")];
const titleOf = (card: HTMLElement) => card.querySelector("[data-codex-page-title]")!.textContent;
const sourceOf = (card: HTMLElement) => card.querySelector("[data-codex-page-source]")!.textContent;

describe("Codex page cards in a reply", () => {
  it("a marker line becomes a card titled by the reply's own official link; the paragraph around it stays", () => {
    render(h(Markdown, { text: `I made the page [Trip plan](${URL_}).\n${LINE}\nAnything else?` }));
    const [card] = cards();
    expect(card?.getAttribute("data-codex-page")).toBe(ID);
    expect(titleOf(card!)).toBe("Trip plan");
    expect(sourceOf(card!)).toBe("codexPage.source");
    expect(node.textContent).toContain("I made the page");
    expect(node.textContent).toContain("Anything else?");
    expect(node.textContent).not.toContain("::page-preview");
    // No <div> inside a <p>: the paragraph is split around the card.
    expect(card!.closest("p")).toBeNull();
  });

  it("without a title: the generic name and the page id", () => {
    render(h(Markdown, { text: `Done.\n\n${LINE}` }));
    const [card] = cards();
    expect(titleOf(card!)).toBe("codexPage.untitled");
    expect(sourceOf(card!)).toBe(ID);
  });

  it("a look-alike link gives no title; unknown directives, code and inline mentions stay as text", () => {
    render(h(Markdown, { text: [`[Phish](https://chatgpt.com.evil.test/space/${ID})`, "", LINE, "", '::site-preview{site_id="site_1"}', "", "```", LINE, "```", "", `inline ${LINE} here`].join("\n") }));
    expect(cards()).toHaveLength(1);
    expect(titleOf(cards()[0]!)).toBe("codexPage.untitled");
    expect(node.textContent).toContain('::site-preview{site_id="site_1"}');
    expect(node.querySelector("pre, code")?.textContent).toContain(LINE);
    expect(node.textContent).toContain(`inline ${LINE} here`);
  });

  it("inert Markdown keeps the marker as text", () => {
    render(h(MarkdownLinkPolicyContext.Provider, { value: "inert" }, h(Markdown, { text: LINE })));
    expect(cards()).toHaveLength(0);
    expect(node.textContent).toContain(LINE);
  });

  it("while streaming, a half-written marker is not shown; the finished line becomes the card", () => {
    render(h(Markdown, { text: `Done.\n::page-preview{page_id="page_6a`, streaming: true }));
    expect(node.textContent).toContain("Done.");
    expect(node.textContent).not.toContain("::page");
    render(h(Markdown, { text: `Done.\n\n${LINE}`, streaming: true }));
    expect(cards()).toHaveLength(1);
    render(h(Markdown, { text: `Done.\n\n${LINE}`, streaming: false }));
    expect(cards()).toHaveLength(1);
  });

  it("takes the title from the same turn's chatgpt_space result with the same page id (not another turn's)", () => {
    const tool = (id: string, turnId: string, pageId: string, title: string) => [id, { kind: "tool", id, turnId, item: { type: "mcpToolCall", id, server: "codex_apps", tool: "chatgpt_space.create_page", status: "completed", arguments: {}, result: { content: [], structuredContent: { metadata: { page_id: pageId, title, preview: "summary" } }, _meta: null } } }] as const;
    const timeline = {
      turns: [{ id: "t1", entryIds: ["a", "b"] }, { id: "t2", entryIds: ["c"] }],
      entries: new Map<string, unknown>([tool("a", "t1", ID, "From the tool"), tool("b", "t1", "page_other", "Other"), tool("c", "t2", ID, "Wrong turn")]),
    } as unknown as TimelineState;
    expect([...turnCodexPageTitles(timeline, "t1")]).toEqual([[ID, "From the tool"], ["page_other", "Other"]]);
    const source = { titles: (turnId: string) => turnCodexPageTitles(timeline, turnId) };
    render(h(CodexPageTurnSource.Provider, { value: source }, h(CodexPageTurnId.Provider, { value: "t1" }, h(Markdown, { text: LINE }))));
    expect(titleOf(cards()[0]!)).toBe("From the tool");
    // The reply's own link wins over the tool result.
    render(h(CodexPageTurnSource.Provider, { value: source }, h(CodexPageTurnId.Provider, { value: "t1" }, h(Markdown, { text: `[Linked](${URL_})\n\n${LINE}` }))));
    expect(titleOf(cards()[0]!)).toBe("Linked");
  });

  it("a click opens the official address on the ChatGPT Shelf page; ⋯ offers the built-in browser and copy link", () => {
    render(h(Markdown, { text: LINE }));
    const card = cards()[0]!;
    act(() => card.querySelector<HTMLButtonElement>("[data-codex-page-open]")!.click());
    expect(fx.open).toHaveBeenLastCalledWith("browser.site", { url: URL_, site: "chatgpt" }, { focus: true, reveal: true });
    act(() => card.querySelector<HTMLButtonElement>("button[aria-label='codexPage.more']")!.click());
    const items = (fx.menu.mock.calls[0]![0] as ({ label: string; onSelect(): void } | string)[]).filter((e): e is { label: string; onSelect(): void } => typeof e === "object");
    expect(items.map((i) => i.label)).toEqual(["codexPage.openChatgpt", "codexPage.openBrowser", "menu.copyLink"]);
    act(() => items[1]!.onSelect());
    expect(fx.open).toHaveBeenLastCalledWith("browser.tab", { url: URL_ }, { focus: true, reveal: true });
    items[2]!.onSelect();
    expect(fx.copy).toHaveBeenCalledWith(URL_);
  });
});

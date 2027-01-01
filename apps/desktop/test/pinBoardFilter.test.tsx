// @vitest-environment jsdom
// 长列表 C (docs/ui/long-list.md): the full 备忘 board gets a filter once it holds more than 8 pins; it matches what a row
// shows (title, detail, agent, state word); a resolved pin that matches shows without opening the 已解决 fold; the capped
// widget (max) and the compact list have no filter.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OwnerPin } from "../src/shared/ownerPins";

vi.mock("../src/renderer/src/bridge", () => {
  const files = { hostFile: vi.fn(), fsFile: vi.fn(), browseDirs: vi.fn(), setScope: vi.fn() };
  return { api: files, apiFor: () => files, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: { host?: string }) => (vars?.host ? `${key}:${vars.host}` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: () => NO_ENTRIES, statuses: () => new Map(), modules: [] }),
  services: {
    daemonFor: () => ({ ownerPins: vi.fn(), ownerPinUpdate: vi.fn(), ownerPinAnswer: vi.fn() }),
    ui: { notice: vi.fn() },
    refs: { open: async () => ({ status: "opened" }) },
    side: { open: vi.fn((): unknown => ({ status: "stale" })) },
    agents: { open: vi.fn() },
  },
}));
const NO_ENTRIES: never[] = [];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { useApp } from "../src/renderer/src/store";
import { usePins } from "../src/renderer/src/modules/bookmarks/pins/store";
import { draftKey, setDraft, useAnswerDrafts } from "../src/renderer/src/modules/bookmarks/pins/answerDrafts";
import { PinBoard } from "../src/renderer/src/modules/bookmarks/pins/Board";
import { PinDetail } from "../src/renderer/src/modules/bookmarks/pins/Detail";
import { MemoCard, PinsGutter, PinsTrayButton, PinsTrigger } from "../src/renderer/src/modules/bookmarks/pins/Surfaces";
import { usePinsAgentStatus } from "../src/renderer/src/modules/bookmarks/pins/agentStatus";
import { StatusHostContext } from "../src/renderer/src/lib/statusListLimit";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import { ALL_PINS, parseList, type ListState } from "../src/renderer/src/modules/bookmarks/model";
import { useBookmarksTab } from "../src/renderer/src/modules/bookmarks/hooks";
import { PinToolRow } from "../src/renderer/src/modules/bookmarks/pins/ToolRow";
import { services } from "../src/renderer/src/modules/app";

const pin = (id: string, over: Partial<OwnerPin> = {}): OwnerPin => ({
  pinId: `pin-${id}`, key: null, author: "agent", agentId: "alden", agentName: "Alden", kind: "todo", title: `title ${id}`, detail: null, links: [], turnId: null,
  state: "open", resolvedBy: null, resolution: null, createdAt: "2026-11-19T01:00:00Z", updatedAt: "2026-11-19T01:00:00Z", resolvedAt: null, revision: 3, ...over,
});
const PIN_CALL = { id: "call-1", type: "mcpToolCall", server: "cutex", tool: "owner_pin", status: "completed", arguments: { title: "title a", kind: "todo" }, result: { structuredContent: { ok: true, pinId: "pin-a", created: true, title: "title a", kind: "todo", state: "open" } } };
const H = "h1";
const seed = (pins: OwnerPin[]) => usePins.setState({ byHost: { [H]: { pins, loaded: true, error: null } } });
const ninePins = () => [
  ...Array.from({ length: 7 }, (_, i) => pin(`r${i}`, { title: `routine task ${i}` })),
  pin("zebra", { title: "Feed the zebra" }),
  pin("done", { title: "Old zebra fence", state: "done", resolvedAt: "2026-11-19T02:00:00Z" }),
];

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => {
  usePins.setState({ byHost: {} });
  useAnswerDrafts.setState({ drafts: {}, inflight: {}, resolving: {}, batch: null });
  useApp.setState({ hosts: undefined, selectedHost: null, selectedId: null, features: new Set<string>() } as never);
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});
const render = (el: ReturnType<typeof h>) => act(() => { root = createRoot(host); root.render(el); });
const shownPins = () => [...host.querySelectorAll("[data-owner-pin]")].map((r) => r.getAttribute("data-owner-pin"));
const filterInput = () => host.querySelector<HTMLInputElement>("[data-settings-list-filter] input");
const typeFilter = (value: string) => {
  const input = filterInput();
  expect(input).not.toBeNull();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

it("shows the answer's actual source in both the resolved board and memo detail", () => {
  const answer = { kind: "custom", text: "Review at ten", note: null, answeredAt: "2026-11-19T02:00:00Z" } as const;
  const base = { kind: "decide", state: "done", resolvedBy: "owner", answer } as const;
  const assistant = pin("assistant", { ...base, resolvedBy: "personalAssistant", answeredBySessionId: "cutex.kai" });
  const owner = pin("owner", base);
  const settled = pin("settled", { ...base, resolvedBy: "personalAssistant", answer: null });
  seed([assistant, owner, settled]);
  render(h("div", null, h(PinBoard, { agent: { hostId: H, sessionId: "alden" } }),
    h(PinDetail, { memo: { hostId: H, pinId: assistant.pinId }, onBack() {} })));
  const fold = [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((button) => button.textContent === "bookmarks.memo.resolved");
  expect(fold).toBeDefined();
  act(() => fold!.click());
  expect(host.querySelector('[data-owner-pin="pin-assistant"] [data-owner-pin-answer-shown]')?.textContent).toContain("bookmarks.memo.answer.answeredByAssistant");
  expect(host.querySelector('[data-owner-pin="pin-owner"] [data-owner-pin-answer-shown]')?.textContent).toContain("bookmarks.memo.answer.answeredByOwner");
  expect(host.querySelector('[data-owner-pin="pin-settled"]')?.textContent).toContain("bookmarks.memo.by.assistant");
  expect(host.querySelector("[data-owner-pin-detail] [data-owner-pin-answer-shown]")?.textContent).toContain("bookmarks.memo.answer.answeredByAssistant");
});

it("a long full board filters its pins by title; a resolved match shows without opening the fold", () => {
  seed(ninePins());
  render(h(PinBoard, {}));
  // The resolved pin is folded away until asked for.
  expect(shownPins()).toHaveLength(8);
  expect(shownPins()).not.toContain("pin-done");
  expect(filterInput()).not.toBeNull();

  typeFilter("zebra");
  expect(shownPins()).toEqual(["pin-zebra", "pin-done"]);

  typeFilter("routine task 3");
  expect(shownPins()).toEqual(["pin-r3"]);

  typeFilter("nothing like this");
  expect(shownPins()).toEqual([]);
  expect(host.querySelector("[data-list-filter-none]")).not.toBeNull();
  expect(host.querySelector("[data-owner-pins-empty]")).toBeNull();
  // Clearing the query brings the fold back.
  typeFilter("");
  expect(shownPins()).toHaveLength(8);
  expect(host.querySelector("[data-list-filter-none]")).toBeNull();
});

it("matches the state word a resolved row shows", () => {
  seed(ninePins());
  render(h(PinBoard, {}));
  typeFilter("bookmarks.memo.state.done");
  expect(shownPins()).toEqual(["pin-done"]);
});

it("the capped widget and the compact list have no filter", () => {
  seed(ninePins());
  render(h(PinBoard, { max: 20 }));
  expect(host.querySelector("[data-owner-pins-board]")).not.toBeNull();
  expect(filterInput()).toBeNull();
  act(() => root?.unmount());
  render(h(PinBoard, { compact: true }));
  expect(host.querySelector("[data-owner-pins-board]")).not.toBeNull();
  expect(filterInput()).toBeNull();
});

// Review baad8760d: an open pin shows no state word (no 「open」 to find it by); another host's pin is found by its 「X 上」.
it("an open pin has no state word to match; another host's pin matches its host label", () => {
  seed(ninePins());
  useApp.setState({ hosts: { active: "local", hosts: [{ id: H, label: "Studio" }] } } as never);
  render(h(PinBoard, {}));
  typeFilter("state.open");
  expect(shownPins()).toEqual([]);
  typeFilter("otherHost:Studio");
  expect(shownPins()).toHaveLength(9);
  act(() => useApp.setState({ hosts: { active: H, hosts: [{ id: H, label: "Studio" }] } } as never));
  expect(shownPins()).toEqual([]);
});

// Review baad8760d: without the resolved fold (智能体动态) the filter counts and matches the open pins only.
it("without the resolved fold, the threshold and matches follow the open pins", () => {
  seed(ninePins());
  render(h(PinBoard, { showResolved: false }));
  expect(filterInput()).toBeNull();
  act(() => root?.unmount());
  seed([...ninePins(), pin("extra", { title: "one more" })]);
  render(h(PinBoard, { showResolved: false }));
  typeFilter("zebra");
  expect(shownPins()).toEqual(["pin-zebra"]);
  typeFilter("bookmarks.memo.state.done");
  expect(shownPins()).toEqual([]);
  expect(host.querySelector("[data-list-filter-none]")).not.toBeNull();
});

// Review baad8760d: the fold a query opened closes when clicked; clearing the query brings back how it was.
it("the resolved fold a query opened can be closed; clearing the query restores it", () => {
  seed(ninePins());
  render(h(PinBoard, {}));
  typeFilter("zebra");
  expect(shownPins()).toEqual(["pin-zebra", "pin-done"]);
  act(() => host.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  expect(shownPins()).toEqual(["pin-zebra"]);
  typeFilter("");
  expect(shownPins()).not.toContain("pin-done");
  typeFilter("zebra");
  expect(shownPins()).toEqual(["pin-zebra", "pin-done"]);
});

// Review ebc9fe134: the board emptied while a query is typed keeps the filter and shows its empty state once.
it("a board emptied under a query keeps the filter and shows the empty state", () => {
  seed(ninePins());
  render(h(PinBoard, {}));
  typeFilter("zebra");
  act(() => seed([]));
  expect(filterInput()?.value).toBe("zebra");
  expect(host.querySelector("[data-owner-pins-empty]")).not.toBeNull();
  expect(host.querySelector("[data-list-filter-none]")).toBeNull();
});

// The agent page's 进展 overview (owner 2026-12-22, 方案 1): `line` — one line per pin (kind, title, when, 完成), no detail,
// no answer form, no links, no batch bar; the board's own tab keeps all of them.
it("the one-line board shows each pin on one line, without its detail, answer or links", () => {
  seed([
    pin("a", { kind: "decide", title: "Pick one", detail: "Long detail", options: [{ label: "X", description: null }, { label: "Y", description: null }], links: [{ label: "doc", target: "https://example.test" }] }),
    pin("b", { kind: "decide", title: "Pick two", options: [{ label: "X", description: null }] }),
    pin("c"), pin("d"),
  ]);
  root = createRoot(host);
  act(() => root!.render(h(PinBoard, { agent: { hostId: H, sessionId: "alden" }, max: 3, line: true, showResolved: false, headings: false })));
  const rows = [...host.querySelectorAll("[data-owner-pin]")];
  expect(rows).toHaveLength(3);
  expect(rows.every((r) => r.hasAttribute("data-owner-pin-line"))).toBe(true);
  expect(host.querySelector("[data-owner-pin-preview], [data-owner-pin-meta], [data-owner-pin-actions]")).toBeNull();
  expect(host.textContent).not.toContain("Long detail");
  expect(host.querySelector("[data-owner-pin-done]")).not.toBeNull();
});

it("the conversation popover opens the same list as the 备忘 card, closes itself and keeps unsent choices; docked it stays", () => {
  const open = vi.mocked(services.side.open);
  open.mockClear();
  seed([pin("q", { kind: "decide", options: [{ label: "A" }, { label: "B" }] } as Partial<OwnerPin>)]);
  setDraft(H, { pinId: "pin-q", revision: 3 }, { choice: 1 });
  const close = vi.fn();
  const props = { hostId: H, sessionId: "alden", width: 360, close };
  const button = () => host.querySelector<HTMLButtonElement>("[data-owner-pins-open-shelf]")!;
  render(h(PinsGutter, { ...props, docked: false }));
  expect(button().getAttribute("aria-label")).toBe("pageHeader.openInShelf");
  act(() => button().click());
  expect(close).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith("bookmarks.list", { tab: "pins", agentOnly: true, agentId: "alden", pin: null }, { binding: { kind: "host", hostId: H }, focus: true });
  expect(useAnswerDrafts.getState().drafts[draftKey(H, "pin-q")]?.choice).toBe(1);

  act(() => root!.render(h(PinsGutter, { ...props, docked: true })));
  act(() => button().click());
  expect(open).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledTimes(1);

  // Nothing to handle: the way to the card is still there.
  act(() => seed([]));
  expect(host.querySelector("[data-owner-pins-empty]")).not.toBeNull();
  expect(button()).not.toBeNull();
});

it("the open agent's popover follows the selection; the tray and a pin's tool row show every agent's again", () => {
  const open = vi.mocked(services.side.open);
  open.mockClear();
  seed([pin("a")]);
  useApp.setState({ selectedId: "alden", selectedHost: H } as never);
  render(h("div", null,
    h(PinsGutter, { hostId: H, sessionId: "alden", width: 360, docked: false, close: () => {} }),
    h(PinsTrayButton),
    h(PinToolRow, { sessionId: "alden", item: PIN_CALL as never })));
  const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
  click("[data-owner-pins-open-shelf]");
  click("[data-owner-pins-tray]");
  click("[data-owner-pin-call]");
  expect(open.mock.calls.map((c) => c[1])).toEqual([{ tab: "pins", agentOnly: true, agentId: null, pin: null }, ALL_PINS, ALL_PINS]);
  // The card merges what it is opened with over its state (index.ts init): the last filter must not survive.
  expect({ ...parseList({ tab: "pins", agentOnly: true, agentId: "alden" }), ...ALL_PINS }).toMatchObject({ agentOnly: false, agentId: null, pin: null });
});

it("both memo tabs count only open decisions and tasks in the active agent filter", () => {
  seed([pin("a"), pin("done", { state: "done" }), pin("note", { agentId: "sora", kind: "note" }), pin("d", { agentId: "eva", kind: "decide" })]);
  useApp.setState({ selectedId: "helper", selectedHost: H, features: new Set(["owner-pins"]) });
  const View = ({ state }: { state: ListState }) => {
    const props = { hostId: H, instance: { id: "memo", state } } as never;
    const { badge } = useBookmarksTab(props);
    return h("main", { "data-badge": badge }, h(MemoCard, props));
  };
  const check = (n: number) => {
    expect(host.querySelector("main")?.getAttribute("data-badge")).toBe(n ? String(n) : null);
    expect(host.querySelector('[data-memo-tab="pins"]')?.textContent).toBe("bookmarks.memo.tab.pins" + (n || ""));
  };
  render(h(View, { state: { agentOnly: true } }));
  check(0);
  expect(shownPins()).toEqual([]);
  act(() => useApp.setState({ selectedId: "alden" }));
  check(1);
  act(() => root!.render(h(View, { state: { agentOnly: true, agentId: "sora" } })));
  expect(shownPins()).toEqual(["pin-note"]);
  check(0);
  act(() => root!.render(h(View, { state: ALL_PINS })));
  check(2);
});

it("keeps same-ID agents' badges, status, batch recommendations and summaries on their own hosts", () => {
  const features = new Set(["owner-pins", "owner-pin-answers"]);
  const decide = (id: string) => pin(id, { kind: "decide", options: [{ label: "A", description: null }] });
  const entry = (ids: string[]) => ({ loaded: true, error: null, pins: ids.map(decide) });
  usePins.setState({ byHost: { local: entry(["x", "y"]), remote: entry(["x", "z", "third"]) } });
  const prior = useApp.getState().byHost;
  useApp.setState({ features, byHost: { remote: { features } as never } });
  const Status = () => h("output", null, usePinsAgentStatus("alden")?.data.total);
  const view = (hostId: string) => h(StatusHostContext.Provider, { value: hostId },
    h(Status), h(PinsTrigger, { hostId, sessionId: "alden", open: true, toggle: vi.fn(), where: "gutter" }),
    h(PinsGutter, { hostId, sessionId: "alden", width: 360, docked: true, close: vi.fn() }));
  const check = (ids: string[]) => {
    expect(shownPins()).toEqual(ids.map(id => "pin-" + id));
    expect(host.querySelector("output")?.textContent).toBe(String(ids.length));
    expect(host.querySelector("[data-owner-pins-count]")?.getAttribute("data-owner-pins-count")).toBe(String(ids.length));
  };
  try {
    render(view("local"));
    check(["x", "y"]);
    act(() => host.querySelector<HTMLButtonElement>("[data-owner-pin-recommend]")!.click());
    expect(Object.keys(useAnswerDrafts.getState().drafts).sort()).toEqual(["x", "y"].map(id => draftKey("local", "pin-" + id)));
    const keys = [draftKey("local", "pin-x"), draftKey("local", "pin-y")];
    act(() => useAnswerDrafts.setState({ batch: { scope: hostKey("local", "alden"), keys, failed: keys, total: 2, done: 2, sent: 0, running: false } }));
    expect(host.querySelector("[data-owner-pin-batch-status]")?.textContent).toContain("batch.partly");
    act(() => root!.render(view("remote")));
    check(["x", "z", "third"]);
    expect(host.querySelector("[data-owner-pin-batch-status]")?.textContent).not.toContain("batch.partly");
    act(() => root!.render(h(MemoCard, { hostId: "remote", instance: { id: "memo", state: { agentOnly: true, agentId: "alden" } } } as never)));
    expect(shownPins()).toEqual(["pin-x", "pin-z", "pin-third"]);
    expect(host.querySelector('[data-memo-tab="pins"]')?.textContent).toBe("bookmarks.memo.tab.pins3");
  } finally {
    act(() => useApp.setState({ byHost: prior }));
  }
});

it("the card lists the popover's agent, not the selected one, until another filter is picked; the keyboard follows into the card", async () => {
  seed([pin("a"), pin("b", { agentId: "sora", agentName: "Sora" })]);
  useApp.setState({ selectedId: "alden", selectedHost: H, features: new Set(["owner-pins"]) } as never);
  let state: ListState = { tab: "pins" };
  vi.mocked(services.side.open).mockImplementationOnce((_kind, params) => {
    state = { ...state, ...(params as ListState) };
    return { status: "opened", instanceId: "card-1", where: "card", pageId: null, reused: true };
  });
  const view = () => h("div", null,
    h(PinsGutter, { hostId: H, sessionId: "sora", width: 360, docked: true, close: () => {} }),
    h("main", null, h(MemoCard, { hostId: H, instance: { id: "card-1", state }, setState: (next: ListState) => { state = next; } } as never)));
  const card = () => [...host.querySelectorAll("main [data-owner-pin]")].map((r) => r.getAttribute("data-owner-pin"));
  render(view());
  act(() => host.querySelector<HTMLButtonElement>("[data-owner-pins-open-shelf]")!.click());
  act(() => root!.render(view()));
  expect(card()).toEqual(["pin-b"]);
  expect(host.querySelector("[data-memo-agent]")?.textContent).toBe("Sora");
  await vi.waitFor(() => expect(document.activeElement?.getAttribute("data-memo-tab")).toBe("pins"));

  act(() => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "bookmarks.memo.filter.agent")!.click());
  expect(state).toMatchObject({ agentOnly: true, agentId: null });
  act(() => root!.render(view()));
  expect(card()).toEqual(["pin-a"]);
  expect(host.querySelector("[data-memo-agent]")).toBeNull();
});

it("draws the receipt's dropped decision when the live pin is absent, and uses the live entry when loaded", () => {
  useApp.setState({ selectedId: "alden", selectedHost: H } as never);
  const item = {
    ...PIN_CALL, arguments: { key: "a", state: "dropped" },
    result: { content: [{ type: "text", text: JSON.stringify({
      ok: true, pinId: "pin-a", created: false, key: "a", title: "Decide from the receipt", kind: "decide", state: "dropped",
    }) }] },
  };
  seed([]);
  render(h(PinToolRow, { sessionId: "alden", item }));
  const card = () => host.querySelector('[data-owner-pin-call="pin-a"]');
  expect(card()?.textContent).toContain("Decide from the receipt");
  expect(card()?.textContent).toContain("bookmarks.memo.state.dropped");
  expect(card()?.querySelector('[aria-label="bookmarks.memo.kind.decide"]')).not.toBeNull();
  act(() => seed([pin("a", { state: "done", kind: "note", title: "Live title" })]));
  expect(card()?.textContent).toContain("Live title");
  expect(card()?.textContent).toContain("bookmarks.memo.state.done");
  expect(card()?.textContent).not.toContain("bookmarks.memo.state.dropped");
});

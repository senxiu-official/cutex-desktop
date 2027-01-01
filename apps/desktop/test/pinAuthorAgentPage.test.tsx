// @vitest-environment jsdom
// Owner 2026-12-21 (attention-popover-no-agent-page.png): in 要处理 the memo's author line (avatar · name · when) had no way
// to that agent's 「{{agent}}页」. Now the author is one control that opens it (the conversation's own agent too); an
// agent not in the lists stays plain; the row's ⋯ / right-click menu and the agent menu offer 打开{{agent}}页.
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
  useI18n: () => ({ t: (key: string, vars?: Record<string, string>) => (vars?.name ? `${key}:${vars.name}` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: () => NO_ENTRIES, statuses: () => new Map(), modules: [] }),
  services: {
    daemonFor: () => ({ ownerPins: vi.fn(), ownerPinUpdate: vi.fn(), ownerPinAnswer: vi.fn() }),
    ui: { notice: vi.fn() },
    refs: { open: async () => ({ status: "opened" }) },
    side: { open: vi.fn() },
    agents: { open: vi.fn() },
  },
}));
const openSide = vi.fn();
vi.mock("../src/renderer/src/lib/sideOpen", async (importOriginal) => ({ ...(await importOriginal<object>()), openSide: (...args: unknown[]) => openSide(...args) }));
const NO_ENTRIES: never[] = [];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { useApp } from "../src/renderer/src/store";
import { usePins } from "../src/renderer/src/modules/bookmarks/pins/store";
import { useAnswerDrafts } from "../src/renderer/src/modules/bookmarks/pins/answerDrafts";
import { PinBoard } from "../src/renderer/src/modules/bookmarks/pins/Board";
import { agentMenu } from "../src/renderer/src/lib/menus";
import { AGENT_PAGE_COMPONENT } from "../src/renderer/src/lib/sideKinds";

const pin = (id: string, over: Partial<OwnerPin> = {}): OwnerPin => ({
  pinId: `pin-${id}`, key: null, author: "agent", agentId: "alden", agentName: "Alden", kind: "todo", title: `title ${id}`, detail: null, links: [], turnId: null,
  state: "open", resolvedBy: null, resolution: null, createdAt: "2026-12-21T01:00:00Z", updatedAt: "2026-12-21T01:00:00Z", resolvedAt: null, revision: 3, ...over,
});
const session = (id: string, name: string) => ({ cutexSessionId: id, displayName: name, avatar: null, lifecycle: "active", native: { threadId: null }, runtime: { status: "online" }, cwd: "" });
const H = "local";
const openAgent = vi.fn(async () => {});

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => {
  openSide.mockClear();
  openAgent.mockClear();
  usePins.setState({ byHost: { [H]: { pins: [pin("a"), pin("gone", { agentId: "cutex.0123456789abcdef0123456789abcdef", agentName: "Removed" })], loaded: true, error: null } } });
  useAnswerDrafts.setState({ drafts: {}, inflight: {}, resolving: {}, batch: null });
  useApp.setState({
    hosts: undefined, selectedHost: null, selectedId: null, features: new Set<string>(), openAgent,
    sidebar: { active: [session("alden", "Alden"), session("eva", "Eva")], retired: [], hostRows: {}, projects: null },
  } as never);
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});
const render = (el: ReturnType<typeof h>) => act(() => { root = createRoot(host); root.render(el); });
const authorOf = (pinId: string) => host.querySelector<HTMLElement>(`[data-owner-pin="${pinId}"] [data-owner-pin-meta] [data-agent-page-link]`);

it("the author opens its agent page: its conversation, then the page in the Shelf", async () => {
  render(h(PinBoard, {}));
  const author = authorOf("pin-a")!;
  expect(author.tagName).toBe("BUTTON");
  expect(author.getAttribute("data-agent-page-link")).toBe("alden");
  expect(author.getAttribute("aria-label")).toBe("agentPage.openFor:Alden");
  expect(author.textContent).toContain("Alden");
  await act(async () => { author.click(); });
  expect(openAgent).toHaveBeenCalledWith("alden", H);
  expect(openSide).toHaveBeenCalledWith(AGENT_PAGE_COMPONENT, {}, { focus: true, reveal: true });
});

it("an agent not in the lists keeps its name, with no link", () => {
  render(h(PinBoard, {}));
  const author = authorOf("pin-gone")!;
  expect(author.getAttribute("data-agent-page-link")).toBe("unknown");
  expect(author.tagName).toBe("SPAN");
  expect(author.textContent).toContain("Removed");
});

it("the agent menu offers 打开{{agent}}页 beside 打开文件面板", async () => {
  const t = ((key: string) => key) as never;
  const flat = (entries: ReturnType<typeof agentMenu>): { label: string; onSelect?: () => unknown }[] =>
    entries.flatMap((e) => (e && typeof e === "object" ? [e as { label: string; onSelect?: () => unknown; submenu?: unknown }, ...flat(((e as { submenu?: ReturnType<typeof agentMenu> }).submenu ?? []))] : []));
  const entry = flat(agentMenu(session("eva", "Eva") as never, t, H)).find((e) => e.label === "agentPage.open");
  expect(entry).toBeTruthy();
  await act(async () => { await entry!.onSelect!(); });
  expect(openAgent).toHaveBeenCalledWith("eva", H);
  expect(openSide).toHaveBeenCalledWith(AGENT_PAGE_COMPONENT, {}, { focus: true, reveal: true });
});

// Review 3941280f1 P2-1: an author on a host outside the current device scope is not opened (openAgent would widen the
// scope to 所有设备); the owner is told instead, as a memo's 回到原处 / 打开对话 do.
it("an agent on a host outside the shown devices: nothing opens, the scope stays, a notice says why", async () => {
  const notify = vi.fn();
  const hosts = { active: H, scope: { kind: "host", id: H }, hosts: [{ id: H, label: "This PC" }, { id: "remote", label: "Remote" }], groups: [] };
  useApp.setState({ hosts, notify } as never);
  const { openAgentConversation, openAgentPage } = await import("../src/renderer/src/lib/agentPage");
  await act(async () => { await openAgentPage("remote", "remote-agent"); });
  expect(await openAgentConversation("remote", "remote-agent")).toBe(false);
  expect(openAgent).not.toHaveBeenCalled();
  expect(openSide).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledTimes(2);
  expect(notify.mock.calls[0]![0]).toContain("Remote");
  expect(useApp.getState().hosts).toBe(hosts);
  // In scope (the active host) it opens as before.
  await act(async () => { await openAgentPage(H, "alden"); });
  expect(openAgent).toHaveBeenCalledWith("alden", H);
  expect(openSide).toHaveBeenCalledWith(AGENT_PAGE_COMPONENT, {}, { focus: true, reveal: true });
});

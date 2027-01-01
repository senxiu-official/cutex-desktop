// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentMentionMarkdown } from "@cutex-desktop/cutex-client/mentions";

const mocks = vi.hoisted(() => ({ state: { entries: new Map(), sidebar: null, byHost: {}, hosts: { active: "other-host" } } as { entries: Map<string, any>; openAgent?: (...args: unknown[]) => void; ensureArchived?: () => Promise<void>; sidebar: unknown; byHost: Record<string, any>; daemon?: unknown; hosts: { active: string; hosts?: unknown[] } }, open: vi.fn(), copy: vi.fn(), menu: vi.fn() }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (state: typeof mocks.state) => unknown) => select(mocks.state), { getState: () => mocks.state }),
  sidebarOf: (state: typeof mocks.state, hostId: string) => hostId === state.hosts.active ? state.sidebar : state.byHost[hostId]?.sidebar ?? null,
}));
vi.mock("../src/renderer/src/lib/agentLook", () => ({ agentIndex: (state: typeof mocks.state) => state.entries }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/lib/agentMentionMessages");
  return { useI18n: () => ({ t: (key: string) => key === "mention.agentUnaddressedUnavailable" ? zhCN[key].replace("{{agent}}", "智能体") : key }) };
});
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ openMenuFrom: mocks.menu }));
vi.mock("../src/renderer/src/lib/menus", () => ({ copyText: mocks.copy }));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (value: string) => value }));
vi.mock("../src/renderer/src/components/CutexLink", () => ({ CutexLink: ({ children }: { children: unknown }) => h("span", null, children as string), CutexImage: () => null }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: (props: { seed: string; name: string; status: { presence: string } }) => h("span", { "data-avatar": props.seed, "data-presence": props.status.presence, "aria-hidden": true }) }));
const { AgentMentionChip } = await import("../src/renderer/src/components/AgentMentionChip");
const { Markdown } = await import("../src/renderer/src/components/Markdown");
const id = "cutex.00000000-0000-4000-8000-000000000001";
const instanceId = `ci-${"9".repeat(32)}`;
const hostLabel = "test-box";
const copiedMention = agentMentionMarkdown("Current name", id, hostLabel, instanceId);
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const session = { cutexSessionId: id, displayName: "Current name", formalAgentName: "Original", runtime: { status: "online" }, avatar: { kind: "emoji", value: "🦊" } };
  const daemon = { kind: "connected", instanceId };
  mocks.state = {
    entries: new Map([[id, { hostId: "other-host", session }]]), openAgent: mocks.open,
    sidebar: { active: [session], retired: [] }, byHost: {}, daemon,
    hosts: { active: "other-host", hosts: [{ id: "other-host", label: hostLabel, conn: { epoch: "first", daemon } }] },
  };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.getSelection()?.removeAllRanges(); });
const draw = (interactive = true) => act(() => root.render(h(AgentMentionChip, { id, name: "Old name", interactive })));
function copySelection(range: Range, target: HTMLElement = host) {
  const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  const setData = vi.fn();
  const event = new Event("copy", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { setData } });
  target.dispatchEvent(event);
  return { event, setData };
}

describe("AgentMentionChip rendering and gestures", () => {
  it("opens an agent not listed while a host's archived agents are not read, reading them first", async () => {
    const entry = mocks.state.entries.get(id);
    mocks.state.entries = new Map();
    mocks.state.sidebar = { active: [], retired: [], archivedPending: { count: 2 } };
    mocks.state.ensureArchived = vi.fn(async () => {
      mocks.state.entries = new Map([[id, entry]]);
      mocks.state.sidebar = { active: [], retired: [entry.session] };
    });
    draw();
    expect(host.textContent).toBe("@Old name");
    const link = host.querySelector<HTMLElement>('[role="link"]')!;
    expect(link.getAttribute("aria-description")).toBeNull();
    await act(async () => link.click());
    expect(mocks.state.ensureArchived).toHaveBeenCalledExactlyOnceWith("other-host");
    expect(mocks.open).toHaveBeenCalledWith(id, "other-host");
  });

  it("explains an unavailable bare mention without resolving the same id on another host", () => {
    const foreignSession = { ...mocks.state.entries.get(id).session, displayName: "Foreign agent" };
    mocks.state.sidebar = { active: [], retired: [] };
    mocks.state.byHost = { "foreign-host": { sidebar: { active: [foreignSession], retired: [] } } };
    mocks.state.entries = new Map([[id, { hostId: "foreign-host", session: foreignSession }]]);
    mocks.state.ensureArchived = vi.fn();
    draw();
    const chip = host.querySelector<HTMLElement>("[data-agent-mention]")!;
    expect(chip.textContent).toBe("@Old name");
    expect(chip.getAttribute("role")).toBe("note");
    expect(chip.getAttribute("aria-label")).toBe("@Old name");
    expect(chip.getAttribute("aria-description")).toBe("在当前对话的主机上找不到此智能体。这个提及没有记录主机地址，所以不会去其他主机查找。\nmention.agentIdLine");
    expect(chip.dataset.tip).toBe(chip.getAttribute("aria-description"));
    expect(chip.tabIndex).toBe(0);
    expect(chip.dataset.mentionHost).toBeUndefined();
    expect(chip.querySelector("[data-mention-avatar]")).toBeNull();
    act(() => {
      chip.focus();
      chip.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      chip.click();
    });
    expect(document.activeElement).toBe(chip);
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.state.ensureArchived).not.toHaveBeenCalled();

    draw(false);
    expect(chip.hasAttribute("tabindex")).toBe(false);
    expect(chip.getAttribute("aria-description")).toBeNull();
  });

  it("uses current names, avatar and status, and opens the exact host", () => {
    draw();
    expect(host.textContent).toBe("@Current name");
    expect(host.querySelector("[data-avatar]")?.getAttribute("data-avatar")).toBe(id);
    expect(host.querySelector("[data-presence]")?.getAttribute("data-presence")).toBe("online");
    act(() => (host.querySelector('[role="link"]') as HTMLElement).click());
    expect(mocks.open).toHaveBeenCalledWith(id, "other-host");
    act(() => host.querySelector('[role="link"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(host.querySelector("a[href]")).toBeNull();
  });
  it("the name clips only sideways: its 1em box cuts no @ or descender, a long name still ends in an ellipsis", () => {
    // jsdom has no layout: in the browser `truncate` (overflow: hidden) on this 1em box cut 1.5 px off j / g / y and
    // the @ at 14 px (owner 2026-11-06, @dev-jasmine). The chip keeps its 1em height, so the line box stays the same.
    draw();
    const name = host.querySelector<HTMLElement>("[data-agent-mention-name]")!.className.split(/\s+/);
    expect(name).toEqual(expect.arrayContaining(["min-w-0", "overflow-x-clip", "overflow-y-visible", "text-ellipsis", "whitespace-nowrap"]));
    expect(name).not.toContain("truncate");
    expect(name.some(c => /^overflow-(hidden|y-hidden|y-clip)$/.test(c))).toBe(false);
    expect(host.querySelector<HTMLElement>("[data-agent-mention]")!.className.split(/\s+/)).toEqual(expect.arrayContaining(["h-[1em]", "leading-none"]));
  });

  it("rechecks the owning host on click without following the same id on another host", () => {
    draw();
    act(() => (host.firstChild as HTMLElement).click());
    const session = mocks.state.entries.get(id).session;
    mocks.state.sidebar = { active: [], retired: [] };
    mocks.state.byHost = { "new-host": { sidebar: { active: [session], retired: [] } } };
    mocks.state.entries = new Map([[id, { hostId: "new-host", session }]]);
    act(() => (host.firstChild as HTMLElement).click());
    expect(mocks.open).toHaveBeenCalledExactlyOnceWith(id, "other-host");
    draw();
    expect(host.textContent).toBe("@Old name");
    expect(host.querySelector('[role="link"]')).toBeNull();
  });

  it("uses the verified legacy host for navigation and preserves its address when copying", () => {
    const daemon = { kind: "connected", instanceId: `ci-${"9".repeat(32)}` };
    mocks.state.daemon = daemon;
    mocks.state.hosts.hosts = [{ id: "other-host", label: "test-box", conn: { epoch: "first", daemon } }];
    const drawLegacy = () => act(() => root.render(h(AgentMentionChip, { id, name: "Old name", host: "test-box" })));
    drawLegacy();
    expect(host.textContent).toBe("@Current name");
    act(() => host.firstChild!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    mocks.menu.mock.calls[0]![1][0].onSelect();
    expect(mocks.copy).toHaveBeenCalledWith(copiedMention);
    act(() => (host.querySelector('[role="link"]') as HTMLElement).click());
    expect(mocks.open).toHaveBeenCalledExactlyOnceWith(id, "other-host");

    // A host change after render cannot make the old chip open a different host's same-ID agent.
    const otherDaemon = { kind: "connected", instanceId: `ci-${"8".repeat(32)}` };
    mocks.state.hosts.hosts = [{ id: "new-host", label: "test-box", conn: { epoch: "next", daemon: otherDaemon } }];
    mocks.state.byHost = { "new-host": { daemon: otherDaemon, sidebar: mocks.state.sidebar } };
    act(() => (host.querySelector('[role="link"]') as HTMLElement).click());
    expect(mocks.open).toHaveBeenCalledTimes(1);
    drawLegacy();
    act(() => (host.querySelector('[role="link"]') as HTMLElement).click());
    expect(mocks.open.mock.calls).toEqual([[id, "other-host"], [id, "new-host"]]);
    mocks.state.byHost = {};
    act(() => (host.querySelector('[role="link"]') as HTMLElement).click());
    expect(mocks.open).toHaveBeenCalledTimes(2);
    drawLegacy();
    expect(host.textContent).toBe("@Old name");
    expect(host.querySelector('[role="link"]')).toBeNull();
  });
  it("keeps noninteractive composer chips inert, including context menus", () => {
    draw(false);
    act(() => (host.firstChild as HTMLElement).click());
    act(() => host.firstChild!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })));
    expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.menu).not.toHaveBeenCalled();
    expect(host.querySelector("[tabindex]")).toBeNull();
  });
  it("copies a canonical mention via its menu", () => {
    draw();
    act(() => host.firstChild!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    const entry = mocks.menu.mock.calls[0]![1][0];
    expect(entry.label).toBe("composer.mention.copy"); entry.onSelect();
    expect(mocks.copy).toHaveBeenCalledWith(copiedMention);
  });
  it("copies a reference as plain text if the host has no verifiable instance id", () => {
    mocks.state.daemon = { kind: "connected" };
    draw();
    const chip = host.querySelector<HTMLElement>('[data-agent-mention]')!;
    expect(chip.getAttribute("data-mention-host")).toBe("other-host");
    expect(chip.getAttribute("data-agent-mention-wire")).toBe("@Current name");
    act(() => chip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    mocks.menu.mock.calls[0]![1][0].onSelect();
    expect(mocks.copy).toHaveBeenCalledExactlyOnceWith("@Current name");
  });
  it("shows a copied reference on its own host without repeating the host label", () => {
    act(() => root.render(h(AgentMentionChip, { id, name: "Old name", host: hostLabel, instanceId, raw: copiedMention, interactive: false })));
    expect(host.textContent).toBe("@Current name");
    const chip = host.querySelector<HTMLElement>("[data-agent-mention]")!;
    expect(chip.title).toBe("Current name · other-host\nmention.agentIdLine");
    expect(chip.dataset.agentMentionWire).toBe(copiedMention);
    const range = document.createRange();
    range.selectNodeContents(chip.querySelector("[data-agent-mention-name]")!);
    expect(copySelection(range).setData).toHaveBeenCalledWith("text/plain", copiedMention);
  });
  it("preserves selected mention wire links and surrounding formatting", () => {
    act(() => root.render(h("p", null, h("strong", null, "Before "), h(AgentMentionChip, { id, name: "Old" }), " after")));
    const range = document.createRange(); range.selectNodeContents(host);
    const { event, setData } = copySelection(range);
    expect(event.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith("text/plain", `Before ${copiedMention} after`);
    expect(setData.mock.calls.find(call => call[0] === "text/html")![1]).toContain("<strong>Before </strong>");
  });
  it("does not hijack partial labels, normal text or an editor-owned copy", () => {
    draw();
    const label = host.querySelector("[data-agent-mention] > span:last-child")!.lastChild!;
    const partial = document.createRange(); partial.setStart(label, 1); partial.setEnd(label, 4);
    expect(copySelection(partial).event.defaultPrevented).toBe(false);
    host.setAttribute("contenteditable", "true");
    const range = document.createRange(); range.selectNodeContents(host);
    expect(copySelection(range).event.defaultPrevented).toBe(false);
    host.removeAttribute("contenteditable");
    const stop = (event: Event) => event.preventDefault(); host.addEventListener("copy", stop);
    expect(copySelection(range).setData).not.toHaveBeenCalled(); host.removeEventListener("copy", stop);
  });
  it("does not put selected chrome back into mention clipboard serialization", () => {
    act(() => root.render(h("div", null, "Body ", h(AgentMentionChip, { id, name: "Old" }),
      h("button", null, "COLLAPSE_CHROME"),
      h("div", { "data-streamdown": "code-block-header" }, "LANGUAGE_CHROME"), h("code", null, "copy_command"))));
    const range = document.createRange(); range.selectNodeContents(host);
    const { setData } = copySelection(range);
    const plain = setData.mock.calls.find(call => call[0] === "text/plain")![1];
    const html = setData.mock.calls.find(call => call[0] === "text/html")![1];
    expect(plain).toContain(copiedMention);
    expect(plain).toContain("copy_command");
    expect(plain + html).not.toContain("CHROME");
  });
  it("copies the complete label without needing its outer wrapper selected", () => {
    draw();
    const range = document.createRange(); range.selectNodeContents(host.querySelector("[data-agent-mention-name]")!);
    expect(copySelection(range).setData).toHaveBeenCalledWith("text/plain", copiedMention);
  });
  it("renders real Markdown mention links through the chip, with literal escaped labels", async () => {
    await act(async () => root.render(h(Markdown, { text: `Hello ${agentMentionMarkdown("Old name", id)} and ${agentMentionMarkdown("Unknown ] *literal*", "cutex.ag-missing")}.` })));
    expect(host.querySelector(`[data-agent-mention="${id}"]`)?.textContent).toBe("@Current name");
    expect(host.querySelector('[data-agent-mention="cutex.ag-missing"]')?.textContent).toBe("@Unknown ] *literal*");
    expect(host.querySelector("a[href^='cutex:']")).toBeNull();
  });
  it("does not turn inline code or malformed agent identities into chips", async () => {
    await act(async () => root.render(h(Markdown, { text: `\`${agentMentionMarkdown("Current name", id)}\` and [@short](cutex:agent/short)` })));
    expect(host.querySelector("[data-agent-mention]")).toBeNull();
    expect(host.querySelector("code")?.textContent).toBe(agentMentionMarkdown("Current name", id));
    expect(host.textContent).toContain("@short");
  });
});

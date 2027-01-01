// @vitest-environment jsdom
// 「接下来」 rows show @-mentions as the conversation does (owner 2026-12-20): the agent chip (avatar, name, opens the
// agent); a row without mentions keeps its one line of words; a name that does not resolve stays as written.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentMentionMarkdown } from "@cutex-desktop/cutex-client/mentions";

const mocks = vi.hoisted(() => ({ state: { entries: new Map(), sidebar: null, byHost: {}, hosts: null } as Record<string, any>, open: vi.fn(), openProject: vi.fn() }));
vi.mock("../src/renderer/src/lib/sidebarProjectView", () => ({ openProjectViewPane: mocks.openProject, useProjectViewAvailable: () => true }));
vi.mock("../src/renderer/src/components/AnchoredPanel", () => ({ AnchoredPanel: ({ children }: { children: unknown }) => h("div", { "data-anchored": "" }, children as string) }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (state: typeof mocks.state) => unknown) => select(mocks.state), { getState: () => mocks.state }),
  sidebarOf: (state: typeof mocks.state, hostId: string) => state.byHost[hostId]?.sidebar ?? null,
}));
vi.mock("../src/renderer/src/lib/agentLook", () => ({ agentIndex: (state: typeof mocks.state) => state.entries }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ openMenuFrom: vi.fn() }));
vi.mock("../src/renderer/src/lib/menus", () => ({ copyText: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (value: string) => value }));
vi.mock("../src/renderer/src/components/CutexLink", () => ({ CutexLink: ({ children }: { children: unknown }) => h("span", null, children as string), CutexImage: () => null }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: (props: { seed: string }) => h("span", { "data-avatar": props.seed, "aria-hidden": true }) }));
const { RowMentionText } = await import("../src/renderer/src/components/RowMentionText");
const { RowFullText } = await import("../src/renderer/src/components/RowFullText");

const MIKA = "cutex.12345678-1234-7234-8234-000000000001";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const session = { cutexSessionId: MIKA, displayName: "Mika", formalAgentName: "Mika", runtime: { status: "online" }, avatar: null };
  mocks.state = { entries: new Map([[MIKA, { hostId: "h", session }]]), openAgent: mocks.open, sidebar: null, byHost: { h: { sidebar: { active: [session], retired: [] } } }, hosts: null };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const draw = (text: string) => act(() => root.render(h(RowMentionText, { text, hostId: "h", sessionId: "cutex.alden" })));

describe("RowMentionText", () => {
  it("an agent mention is the chip (avatar and name), on one line with the words around it", () => {
    draw(`请 ${agentMentionMarkdown("Mika", MIKA)}\n  复查一下   截图`);
    const chip = host.querySelector<HTMLElement>("[data-agent-mention]")!;
    expect(chip).not.toBeNull();
    expect(chip.querySelector("[data-avatar]")).not.toBeNull();
    expect(host.textContent).toBe("请 @Mika 复查一下 截图");
  });

  it("next to a mention, a bare attachment reference reads as its word, not the raw ref", () => {
    draw(`${agentMentionMarkdown("Mika", MIKA)} 截图 cutex:attachment/0bdb794d-7582-4b7a-ad0b-cab077148829（此模型无法看图）`);
    expect(host.querySelector("[data-agent-mention]")).not.toBeNull();
    expect(host.textContent).toBe("@Mika 截图 [attachment]（此模型无法看图）"); // the word itself is lib/refWords' (i18n)
  });

  it("without a mention the row is its one line of words; an @name that does not resolve stays as written", () => {
    draw("先跑\n\n测试 @Nobody 再说");
    expect(host.querySelector("[data-agent-mention]")).toBeNull();
    expect(host.querySelector("[data-row-mentions]")).toBeNull();
    expect(host.textContent).toBe("先跑 测试 @Nobody 再说");
  });

  // Review of 5a0d1d51c, item 5.
  it("a bare attachment in brackets next to a mention reads as its word, not its id", () => {
    const ref = "cutex:attachment/0bdb794d-7582-4b7a-ad0b-cab077148829";
    draw(`${agentMentionMarkdown("Mika", MIKA)} 截图(${ref}) 和 <${ref}>`);
    expect(host.textContent).not.toContain("0bdb794d");
    expect(host.textContent).toBe("@Mika 截图([attachment]) 和 <[attachment]>");
  });

  it("a code block at the start is code only up to its close: a mention after it is a chip, one inside is text", () => {
    const fence = "```";
    draw(`${fence}\n例：${agentMentionMarkdown("Mika", MIKA)}\n${fence}\n请 ${agentMentionMarkdown("Mika", MIKA)} 看一下`);
    expect(host.querySelectorAll("[data-agent-mention]")).toHaveLength(1);
    expect(host.textContent).toMatch(/请 @Mika 看一下$/);
  });

  it("in a row, a project mention does its own action only: the row's whole text does not open", () => {
    const text = '看 [project: "desktop", name: "cutex-desktop", director: "Eva"] 的进度';
    act(() => root.render(h(RowFullText, { full: text, exact: null, children: h(RowMentionText, { text, hostId: "h", sessionId: "cutex.alden" }) })));
    expect(host.querySelector("button button")).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>("[data-project-mention-chip]")!.click());
    expect(mocks.openProject).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-testid=row-text]")!.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[data-anchored]")).toBeNull();
    act(() => host.querySelector<HTMLElement>("[data-testid=row-text]")!.click());
    expect(host.querySelector("[data-testid=row-text]")!.getAttribute("aria-expanded")).toBe("true");
  });
});

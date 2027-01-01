// @vitest-environment jsdom
// components/AgentLink (owner 2026-12-07): a name opens its agent on its host; the conversation's own agent and an
// unknown one are text; the link's click never reaches the row around it; a click ending a selection does nothing;
// prose links `name（cutex.…id）` and a resolving `@name` only.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRefEntry } from "../src/renderer/src/lib/agentLink";

const ID_A = "cutex.aaaaaaaa-0000-4000-8000-000000fe61cc";
const ID_K = "cutex.bbbbbbbb-0000-4000-8000-0000009bf30b";
const fx = vi.hoisted(() => ({ openAgent: vi.fn(), ensureArchived: vi.fn(), self: null as string | null, index: new Map<string, AgentRefEntry>(), scoped: new Map<string, ReadonlyMap<string, AgentRefEntry>>() }));
vi.mock("../src/renderer/src/store", () => {
  const state = { openAgent: fx.openAgent, ensureArchived: fx.ensureArchived, sidebar: null, byHost: {} };
  const useApp = Object.assign((pick: (s: typeof state) => unknown) => pick(state), { getState: () => state });
  return { useApp };
});
vi.mock("../src/renderer/src/lib/agentLook", () => ({ agentIndex: (_: unknown, hostId?: string) => hostId ? fx.scoped.get(hostId) ?? new Map() : fx.index }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "local", useConvSession: () => fx.self }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));

const { AgentLink, AgentText } = await import("../src/renderer/src/components/AgentLink");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fx.openAgent.mockReset(); fx.self = null;
  fx.index = new Map<string, AgentRefEntry>([
    [ID_A, { hostId: "local", session: { cutexSessionId: ID_A, displayName: "Astra", formalAgentName: null, lifecycle: "active" }, row: { projectId: "p" } }],
    [ID_K, { hostId: "remote", session: { cutexSessionId: ID_K, displayName: "Kai", formalAgentName: null, lifecycle: "retired" }, row: { projectId: null } }],
  ]);
  fx.scoped = new Map(["local", "remote"].map((hostId) => [hostId, new Map([...fx.index].filter(([, entry]) => entry.hostId === hostId))]));
  div = document.createElement("div"); document.body.append(div); root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });
const draw = (node: ReturnType<typeof h>) => act(() => root.render(node));
const link = () => div.querySelector<HTMLElement>("[data-agent-link]")!;

describe("AgentLink", () => {
  it("opens the agent on its host; the row around it does not get the click", () => {
    const row = vi.fn();
    draw(h("button", { onClick: row }, h(AgentLink, { id: ID_K, name: "Kai" })));
    expect(link().getAttribute("data-agent-link")).toBe(ID_K);
    expect(link().getAttribute("data-agent-link-archived")).toBe("true");
    expect(link().getAttribute("data-tip")).toContain("mention.agentArchived");
    act(() => link().click());
    expect(fx.openAgent).toHaveBeenCalledWith(ID_K, "remote");
    expect(row).not.toHaveBeenCalled();
  });

  it("the conversation's own agent is plain text", () => {
    fx.self = ID_A;
    draw(h(AgentLink, { id: ID_A, name: "Astra" }));
    expect(link().getAttribute("data-agent-link")).toBe("self");
    expect(link().getAttribute("role")).toBeNull();
    act(() => link().click());
    expect(fx.openAgent).not.toHaveBeenCalled();
  });

  it("keeps a host-scoped link on its host, including after the matching session disappears", () => {
    fx.self = ID_A;
    fx.scoped.set("remote", new Map([[ID_A, { hostId: "remote", session: { cutexSessionId: ID_A, displayName: "Remote Astra", formalAgentName: null, lifecycle: "active" } }]]));
    const mention = h(AgentLink, { id: ID_A, name: "Remote Astra", hostId: "remote" });
    draw(mention);
    expect(link().textContent).toBe("Remote Astra");
    act(() => link().click());
    expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith(ID_A, "remote");

    fx.scoped.delete("remote");
    act(() => link().click());
    expect(fx.openAgent).toHaveBeenCalledTimes(1);
    draw(h(AgentLink, { id: ID_A, name: "Remote Astra", hostId: "remote" }));
    expect(link().getAttribute("data-agent-link")).toBe("unknown");
  });

  it("unknown (an ID not in the lists, an ambiguous name) is text with a reason", () => {
    draw(h(AgentLink, { id: "cutex.cccccccc-0000-4000-8000-000000000000", name: "Ghost" }));
    expect(link().getAttribute("data-agent-link")).toBe("unknown");
    expect(link().getAttribute("data-tip")).toContain("mention.agentUnknown");
    expect(div.textContent).toBe("Ghost");
  });

  it("a click that ends a text selection over it does nothing", () => {
    draw(h("p", null, "before ", h(AgentLink, { id: ID_A, name: "Astra" }), " after"));
    const range = document.createRange();
    range.selectNodeContents(div.querySelector("p")!);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    act(() => link().click());
    expect(fx.openAgent).not.toHaveBeenCalled();
    document.getSelection()!.removeAllRanges();
    act(() => link().click());
    expect(fx.openAgent).toHaveBeenCalledWith(ID_A, "local");
  });

  it("dblclick trigger: a single click does nothing (and stays off the row), a double click opens", () => {
    const row = vi.fn();
    draw(h("div", { onClick: row }, h(AgentLink, { id: ID_A, name: "Astra", trigger: "dblclick" })));
    act(() => link().click());
    expect(fx.openAgent).not.toHaveBeenCalled();
    expect(row).not.toHaveBeenCalled();
    act(() => { link().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
    expect(fx.openAgent).toHaveBeenCalledTimes(1);
  });
});

describe("AgentText", () => {
  it("links 「name（cutex.…id）」 and a resolving @name; the rest (and an unknown ID) stays text", () => {
    draw(h(AgentText, { text: "主人启动了成员 Astra（cutex.…fe61cc）。请 @Astra 看；Ghost（cutex.…999999）不在；@nobody 也不在。", hostId: "local" }));
    const links = [...div.querySelectorAll("[data-agent-link]")].map((e) => [e.getAttribute("data-agent-link"), e.textContent]);
    expect(links).toEqual([[ID_A, "Astra"], [ID_A, "@Astra"]]);
    expect(div.textContent).toBe("主人启动了成员 Astra（cutex.…fe61cc）。请 @Astra 看；Ghost（cutex.…999999）不在；@nobody 也不在。");
  });
});

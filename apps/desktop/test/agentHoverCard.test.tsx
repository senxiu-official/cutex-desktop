// @vitest-environment jsdom
// Owner 2026-12-28: hovering an agent tag shows an agent card (state · time as the sidebar shows it, model · effort ·
// Fast, account, queue when any, project · 职责 on one line, the id last and small) instead of a tooltip with the name
// and id; hovering the tag in a tool row floats it beside the row's card, never over it; a tool call's JSON arguments /
// result show structured.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (orig) => ({ ...(await orig<object>()), useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.values(v).join(",")})` : k), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/memberScopes", async (orig) => ({ ...(await orig<object>()), useMemberScope: () => ({ scope: "Composer and the queue panel, and a long tail that the card cuts to one line", editable: false }) }));

import { useApp } from "../src/renderer/src/store";
import { AgentHoverCard, agentStateLine } from "../src/renderer/src/components/AgentHoverCard";
import { JsonSection, jsonValue } from "../src/renderer/src/components/JsonPreview";
import { placeHoverCard } from "../src/renderer/src/lib/hoverCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const t = (k: string) => k;

function session(over: Partial<SessionResource["runtime"]> = {}, rest: Partial<SessionResource> = {}): SessionResource {
  return {
    contractVersion: 2, cutexSessionId: "cutex.mika", revision: 1, lifecycle: "active", retiredAt: null, hostId: "h", displayName: "Mika", threadName: null, cwd: null,
    profile: "GLM", configuredProfile: null, launchedProfile: null, effectiveNextLaunch: { profile: null, source: "unavailable" }, groups: [], registrationClass: null, visible: true,
    native: { threadId: "thr", schema: null },
    runtime: { backend: "managed", status: "online", appServerConnected: true, connectionReason: null, runtimeGeneration: 2, runtimeAgentId: null, activeTurnId: null, activeTurnObservedAt: null, threadStatus: null, threadSettings: { model: "glm-5.3", effort: "high", serviceTier: "fast" }, requiresVisibleTerminal: false, tuiAttached: false, lastEventAt: null, lastError: null, ...over },
    runtimeDefaults: null, activity: { lastConversationAt: new Date(Date.now() - 2 * 3600_000).toISOString() }, focus: null, management: null, createdAt: null, updatedAt: null,
    ...rest,
  } as SessionResource;
}

describe("the agent card's state line is the sidebar's", () => {
  const now = Date.now();
  it("running: since the turn started", () => {
    const s = session({ activeTurnId: "t", activeTurnObservedAt: new Date(now - 6 * 60_000).toISOString(), workState: "generating" });
    expect(agentStateLine(t as never, s, false, now).text).toBe("status.running · 6m");
  });
  it("an open turn without a host verdict is running too (workShownRunning)", () => {
    const s = session({ activeTurnId: "t", activeTurnObservedAt: new Date(now - 90_000).toISOString(), workState: "unknown" }, { workState: "unknown" });
    expect(agentStateLine(t as never, s, false, now).text).toBe("status.running · 1m");
  });
  it("idle: since the last activity; needs input wins", () => {
    expect(agentStateLine(t as never, session({ workState: "idle" }), false, now).text).toMatch(/^status\.idle · /);
    const asked = agentStateLine(t as never, session({ activeTurnId: "t", workState: "generating" }), true, now);
    expect(asked.text).toMatch(/^agentStatus\.reason\.confirm( · |$)/);
    expect(asked.warn).toBe(true);
  });
  it("what the sidebar says first: its 需要你 (delegations, approvals, notes) over 空闲; an archived agent is 已归档", () => {
    const needs = { count: 2, reasons: ["approval" as const, "question" as const], askIds: [] };
    expect(agentStateLine(t as never, session({ workState: "idle" }), false, now, needs).text).toMatch(/^agentStatus\.needsYouN · /);
    const retired = session({}, { lifecycle: "retired", retiredAt: new Date(now - 3 * 86400_000).toISOString() });
    expect(agentStateLine(t as never, retired, false, now)).toEqual({ text: expect.stringMatching(/^agentCard\.archived · /), warn: false });
    expect(agentStateLine(t as never, session({}, { lifecycle: "retired", retiredAt: null }), false, now).text).toBe("agentCard.archived");
  });
});

describe("the agent card", () => {
  let root: Root, node: HTMLElement;
  beforeEach(() => {
    useApp.setState({
      hosts: null, sessions: {}, hostWaiting: {},
      sidebar: { active: [session()], retired: [], hostRows: { "cutex.mika": { id: "cutex.mika", name: "Mika", kind: "Agent", hostId: "h", profile: "GLM", projectId: "desktop", projectName: "cutex-desktop", cwd: null, state: "", generation: 2, nativeId: null } },
        projects: { schema: "x", projects: [{ project_id: "desktop", authority_epoch: 1, director_cutex_session_id: "cutex.eva", presentation: { display_name: "cutex-desktop", badge_label: "CD", color: "cyan" }, active_member_count: 2, lifecycle: "active" }] } },
    } as never);
    node = document.createElement("div"); document.body.append(node); root = createRoot(node);
  });
  afterEach(() => { act(() => root.unmount()); node.remove(); });

  it("shows model · effort · Fast, account, project · 职责 on one line, the id last; no queue line while nothing waits", async () => {
    await act(async () => root.render(h(AgentHoverCard, { session: session(), hostId: "local" })));
    const card = node.querySelector("[data-agent-card]")!;
    expect(card.querySelector("[data-agent-card-state]")!.textContent).toMatch(/^status\.idle · /);
    const model = card.querySelector('[data-agent-card-row="model"]')!.textContent!;
    expect(model).toContain("glm-5.3");
    expect(model).toContain("speed.fast");
    expect(card.querySelector('[data-agent-card-row="account"] [data-agent-profile-chip="GLM"]')).not.toBeNull();
    expect(card.querySelector('[data-agent-card-row="project"]')!.textContent).toContain("cutex-desktop");
    expect(card.querySelector("[data-agent-card-scope]")!.className).toContain("truncate");
    expect(card.querySelector('[data-agent-card-row="queue"]')).toBeNull();
    // The id is last, small.
    expect(card.lastElementChild!.getAttribute("data-agent-card-id")).toBe("");
    expect(card.lastElementChild!.textContent).toBe("cutex.mika");
    expect(card.lastElementChild!.className).toContain("text-caption");
  });

  it("shows the queue when messages wait for an open conversation", async () => {
    useApp.setState({ sessions: { "local\ncutex.mika": { timeline: { pending: new Map(), settings: null }, queue: [{ queueId: "q1" }, { queueId: "q2" }] } } } as never);
    await act(async () => root.render(h(AgentHoverCard, { session: session(), hostId: "local" })));
    expect(node.querySelector('[data-agent-card-row="queue"]')!.textContent).toContain("agentCard.queued(2)");
  });
});

describe("two hover cards never cover each other", () => {
  const view = { width: 1400, height: 1000 };
  const box = { width: 384, height: 130 };
  it("the agent card prefers above its tag", () => {
    const tag = { left: 500, top: 500, right: 560, bottom: 516 };
    expect(placeHoverCard(tag, box, view, "above", []).side).toBe("above");
    expect(placeHoverCard(tag, box, view, "below", []).side).toBe("below");
  });
  it("with no room above, it goes beside the row's card instead of over it", () => {
    const tag = { left: 500, top: 60, right: 560, bottom: 76 };
    const rowCard = { left: 480, top: 82, right: 864, bottom: 400 };
    const p = placeHoverCard(tag, box, view, "above", [rowCard]);
    const r = { left: p.left, top: p.top, right: p.left + box.width, bottom: p.top + box.height };
    expect(r.left >= rowCard.right || r.right <= rowCard.left || r.bottom <= rowCard.top || r.top >= rowCard.bottom).toBe(true);
  });
  it("760×640 with the row at the bottom: too narrow to sit beside, it stacks on the row's card (review P2)", () => {
    const narrow = { width: 760, height: 640 };
    const card = { width: 384, height: 200 };
    const tag = { left: 380, top: 590, right: 430, bottom: 606 };
    const rowCard = { left: 356, top: 224, right: 740, bottom: 584 };
    const p = placeHoverCard(tag, card, narrow, "above", [rowCard]);
    const r = { left: p.left, top: p.top, right: p.left + card.width, bottom: p.top + card.height };
    expect(r.left >= rowCard.right || r.right <= rowCard.left || r.bottom <= rowCard.top || r.top >= rowCard.bottom).toBe(true);
    expect(r.top).toBeGreaterThanOrEqual(16);
    expect(r.right).toBeLessThanOrEqual(narrow.width - 16);
    expect(r.bottom).toBeLessThanOrEqual(narrow.height - 16);
  });
});

describe("a tool call's JSON in its card", () => {
  it("jsonValue reads objects and lists only", () => {
    expect(jsonValue('{"a":1}')).toEqual({ a: 1 });
    expect(jsonValue(" [1,2] ")).toEqual([1, 2]);
    expect(jsonValue('"text"')).toBeUndefined();
    expect(jsonValue("not json {")).toBeUndefined();
    expect(jsonValue(null)).toBeUndefined();
  });
  it("key / value lines, nested indented, long strings cut with 展开, long lists cut; text stays text", async () => {
    const node = document.createElement("div"); document.body.append(node);
    const root = createRoot(node);
    const value = { actionId: "auto-1", ok: true, target: { name: "Mika", projectId: "desktop" }, note: "x".repeat(400), list: Array.from({ length: 25 }, (_, i) => i) };
    await act(async () => root.render(h("div", null, h(JsonSection, { label: "result", value }), h(JsonSection, { label: "plain", value: "just text" }))));
    const section = node.querySelector('[data-json-section="result"]')!;
    const keys = [...section.querySelectorAll('[data-json-level="0"] > div > [data-json-key]')].map((k) => k.textContent);
    expect(keys).toEqual(["actionId:", "ok:", "target:", "note:", "list:"]);
    expect(section.querySelector('[data-json-level="1"]')!.textContent).toContain("name:Mika");
    const long = [...section.querySelectorAll("[data-json-string]")].find((s) => s.textContent!.startsWith("xxx"))!;
    expect(long.textContent!.length).toBeLessThan(200);
    await act(async () => long.querySelector<HTMLButtonElement>("[data-json-show]")!.click());
    expect(long.textContent).toContain("x".repeat(400));
    expect(section.querySelector("[data-json-more]")!.textContent).toBe("jsonPreview.more(5)");
    expect(node.querySelector('[data-json-section="plain"]')!.textContent).toBe("plainjust text");
    act(() => root.unmount()); node.remove();
  });
  it("the titles are in the owner's language; JSON too deep to write as one line renders 「…」 instead of throwing", async () => {
    const node = document.createElement("div"); document.body.append(node);
    const root = createRoot(node);
    let deep: unknown = 0;
    for (let i = 0; i < 20000; i++) deep = [deep];
    const throws = (() => { try { JSON.stringify(deep); return false; } catch { return true; } })();
    await act(async () => root.render(h("div", null, h(JsonSection, { label: "arguments", value: { a: 1 } }), h(JsonSection, { label: "result", value: { deep } }))));
    expect(node.querySelector('[data-json-section="arguments"] > div')!.textContent).toBe("jsonPreview.arguments");
    const result = node.querySelector('[data-json-section="result"]')!;
    expect(result.firstElementChild!.textContent).toBe("jsonPreview.result");
    if (throws) expect(result.textContent).toContain("…");
    act(() => root.unmount()); node.remove();
  });
});

// @vitest-environment jsdom
// An agent created with a task (owner 2026-12-18: 「创建 agent 可能发任务，委托现在不会被折叠，但是创建 agent 会」): cutex
// agent-create-task-delegation hands the task to the new agent as a delegation from the caller, its reply (the same as
// agent_delegate's) at outcome.receipt.result.delegation. The timeline shows that call like an agent_delegate one: never
// folded, a delegation card saying 新建并委托, its state linked like any delegation. task_mode "message" (a plain first
// message; an older cutex sent tasks that way) stands alone like a sent note. Without a task the create still folds.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSummary } from "../src/shared/ipc";
import type { RawItem, TimelineEntry } from "../src/renderer/src/lib/timeline";

const mock = vi.hoisted(() => ({ record: null as AskSummary | null }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "zh-CN", t: (key: string, vars?: Record<string, unknown>) => (vars?.name ? `${key}:${String(vars.name)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (state: unknown) => unknown) => select({ activity: {} }), featuresOf: () => new Set(), sidebarOf: () => null }));
vi.mock("../src/renderer/src/lib/quotaContinue", () => ({ useQuotaContinue: () => null }));
vi.mock("../src/renderer/src/lib/delegationsView", () => ({
  useAgentNames: () => (id: string) => id, useAgentProfile: () => null,
  useDelegationContext: () => () => ({}), useCardDelegation: () => ({ d: mock.record, live: true }),
  useResolvedAskId: (id: string) => id, useOwnerSteered: () => false,
}));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "h" }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({
  hasDelegationViews: () => true, useDelegations: (select: (s: unknown) => unknown) => select({ progress: {}, questions: {}, details: {} }), loadDelegationDetail: vi.fn(), loadCardDelegation: vi.fn(),
}));
vi.mock("../src/renderer/src/lib/p2Access", () => ({ useP2Access: () => ({ delegations: false }) }));
vi.mock("../src/renderer/src/lib/delegationMenu", () => ({ delegationMenu: () => [], runDelegationCommand: vi.fn(), runEndFollowUp: vi.fn(), canEndDelegationFollowUp: () => true, endFollowUpShown: () => true }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ useModelName: () => (id: string) => id }));
vi.mock("../src/renderer/src/lib/time", () => ({ useNow: () => Date.parse("2026-12-18T00:00:00Z") }));
vi.mock("../src/renderer/src/lib/userLayoutToggle", () => ({ useUserLayoutToggle: () => (run: () => void) => run() }));
vi.mock("../src/renderer/src/components/DelegationParts", () => ({
  DelegationHops: () => null, DelegationTag: () => null,
  DelegationStatusMark: ({ status }: { status: { key: string } }) => h("span", { "data-status": status.key }),
}));
vi.mock("../src/renderer/src/components/DelegationReview", () => ({ DelegationReviewActions: () => null }));
vi.mock("../src/renderer/src/components/DelegationComposer", () => ({ OwnerSteeredBadge: () => null }));
vi.mock("../src/renderer/src/components/DelegationPeer", () => ({ DelegationPeerSection: () => null }));
vi.mock("../src/renderer/src/components/Markdown", () => ({ Markdown: () => null }));
vi.mock("../src/renderer/src/components/Parties", () => ({ Who: ({ name }: { name: string }) => h("span", { "data-who": name }) }));
vi.mock("../src/renderer/src/components/PeerParty", () => ({ PeerParty: () => null }));

const { createTaskOf, delegateCallOf, inferDelegations, isDelegateTool } = await import("../src/renderer/src/lib/delegations");
const { isInteractionTool, splitStandalone } = await import("../src/renderer/src/lib/interactionTools");
const { segmentEntries } = await import("../src/renderer/src/lib/workGroups");
const { DelegationCard } = await import("../src/renderer/src/components/DelegationCard");
const { default: delegationsModule } = await import("../src/renderer/src/modules/delegations/index");

const wrap = (body: unknown) => ({ content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: null });
const create = (args: Record<string, unknown>, result: unknown, over: Record<string, unknown> = {}): RawItem =>
  ({ type: "mcpToolCall", id: "c1", server: "cutex", tool: "agent_create", status: "completed", arguments: args, ...(result === undefined ? {} : { result: wrap(result) }), ...over }) as RawItem;
/** The Management envelope of a completed create (agent-create-task-delegation: the delegation reply in its result). */
const receipt = (delegation?: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  schema: "cutex.management-action.v1", action_id: "act-1",
  outcome: { status: "complete", receipt: { result: { kind: "created", agent: { cutex_session_id: "cutex.quokka01" }, ...(delegation ? { task_mode: "delegation", delegation } : {}), ...extra } } },
});
const reply = { ok: true, created: true, delegation: "delegation-0123ab", target: "quokka", target_id: "cutex.quokka01", state: "queued", queue_position: 1 };
const ARGS = { name: "quokka", task: "Map the repo and list the build steps.", action_id: "act-1" };

const delegated = create(ARGS, receipt(reply));
const asMessage = create({ ...ARGS, task_mode: "message" }, receipt(undefined, { task_mode: "message", first_message: { state: "delivered" } }));
const idle = create({ name: "quokka", action_id: "act-2" }, receipt());
const notDelegated = create(ARGS, receipt({ ok: false, code: "target_busy", detail: "the new agent could not take it" }));
// Before agent-create-task-delegation (r240): the task went as the start message; the receipt says nothing about it.
const older = create(ARGS, receipt());
const running = create(ARGS, undefined, { status: "inProgress" });
const refused = create(ARGS, { schema: "cutex.management-action.v1", outcome: { status: "no_write", code: "name_taken", detail: "taken" } }, { status: "failed" });

const cmd = (id: string): TimelineEntry => ({ kind: "tool", id, turnId: "t1", item: { type: "commandExecution", id, command: "ls", status: "completed" } as RawItem });
const at = (item: RawItem, id = "c1"): TimelineEntry => ({ kind: "tool", id, turnId: "t1", item: { ...item, id } as RawItem });
const shape = (entries: TimelineEntry[], standalone: (item: RawItem) => boolean) => segmentEntries(entries, { standalone }).map((s) => (s.kind === "work" ? `work(${s.steps.length})` : s.entry.id));
const base = (item: RawItem) => !!delegationsModule.contributes!["timeline.tool"]![0]!.standalone!(item);

describe("agent_create with a task", () => {
  it("reads the task and how it went: a delegation by default, a first message with task_mode message, nothing without a task", () => {
    expect(createTaskOf(delegated)).toEqual({ task: ARGS.task, mode: "delegation" });
    expect(createTaskOf(asMessage)).toEqual({ task: ARGS.task, mode: "message" });
    expect(createTaskOf(idle)).toBeNull();
    expect(createTaskOf(create({ name: "q", task: "   " }, receipt()))).toBeNull();
    expect(isDelegateTool(delegated)).toBe(true);
    expect(isDelegateTool(asMessage)).toBe(false);
    expect(isDelegateTool(idle)).toBe(false);
  });

  it("the delegation in the create's receipt is read like an agent_delegate reply, with the agent it created", () => {
    expect(delegateCallOf(delegated)).toMatchObject({
      askId: "delegation-0123ab", brief: ARGS.task, title: null, targetId: "cutex.quokka01", targetName: "quokka", created: true,
      snapshot: { execution: "queued", queuePosition: 1 }, createdAgent: { id: "cutex.quokka01", name: "quokka" },
    });
    // The agent exists but never got the task; an older cutex; a refused create; still running: no delegation id.
    for (const item of [notDelegated, older, refused, running]) expect(delegateCallOf(item)?.askId ?? null).toBeNull();
    // An agent_delegate call reads as before (no created agent).
    const plain = { type: "mcpToolCall", id: "d1", server: "cutex", tool: "agent_delegate", status: "completed", arguments: { target: "Helper", title: "T", text: "B" }, result: wrap({ ok: true, delegation: "delegation-9", target: "Helper" }) } as RawItem;
    expect(delegateCallOf(plain)?.createdAgent).toBeUndefined();
  });

  it("its delegation is linked like any other: the transcript's delegations include it", () => {
    const found = inferDelegations([at(delegated)]);
    expect([...found.keys()]).toEqual(["delegation-0123ab"]);
    expect(found.get("delegation-0123ab")).toMatchObject({ execution: "queued" });
  });

  it("a finished one with a delegation is a card that never folds (the interaction switch off too); without a task it folds", () => {
    const off = splitStandalone(false, null, base);
    expect(shape([cmd("a"), at(delegated), cmd("b")], off)).toEqual(["work(1)", "c1", "work(1)"]);
    expect(shape([cmd("a"), at(idle), cmd("b")], off)).toEqual(["work(3)"]);
    // Not delegated / older: a plain row, like a refused agent_delegate.
    expect(base(notDelegated)).toBe(false);
    expect(base(older)).toBe(false);
  });

  it("with 智能体互动单独显示 on (the default), every create with a task stands alone from its first moment, a first message too", () => {
    for (const item of [delegated, asMessage, running, older, notDelegated]) expect(isInteractionTool(item), JSON.stringify(item.arguments)).toBe(true);
    expect(isInteractionTool(idle)).toBe(false);
    // A Claude agent's spelling of the tool.
    expect(isInteractionTool({ ...asMessage, server: "cutex", tool: "mcp__cutex__agent_create" } as RawItem)).toBe(true);
    const on = splitStandalone(true, null, base);
    expect(shape([cmd("a"), at(asMessage), cmd("b")], on)).toEqual(["work(1)", "c1", "work(1)"]);
    expect(shape([cmd("a"), at(running), cmd("b")], on)).toEqual(["work(1)", "c1", "work(1)"]);
    expect(shape([cmd("a"), at(idle), cmd("b")], on)).toEqual(["work(3)"]);
  });
});

describe("the card", () => {
  let root: Root;
  let node: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    mock.record = { askId: "delegation-0123ab", revision: 1, title: "", requester: { kind: "agent", sessionId: "me" }, target: "cutex.quokka01", targetName: "quokka", execution: "queued", attempts: 0, closed: null, createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z" } as AskSummary;
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it("says the agent was created for it (新建并委托, the name on hover) and shows the task", async () => {
    await act(async () => root.render(h(DelegationCard, { item: delegated, sessionId: "me" })));
    const label = node.querySelector<HTMLElement>("[data-delegation-created]")!;
    expect(label.textContent).toBe("delegation.labelCreated");
    expect(label.dataset.tip).toBe("delegation.createdHint:quokka");
    expect(node.querySelector("[data-who]")!.getAttribute("data-who")).toBe("quokka");
    expect(node.textContent).toContain(ARGS.task);
  });

  it("an agent_delegate card keeps 委托", async () => {
    const plain = { type: "mcpToolCall", id: "d1", server: "cutex", tool: "agent_delegate", status: "completed", arguments: { target: "quokka", title: "T", text: "B" }, result: wrap({ ok: true, delegation: "delegation-0123ab", target: "quokka" }) } as RawItem;
    await act(async () => root.render(h(DelegationCard, { item: plain, sessionId: "me" })));
    expect(node.querySelector("[data-delegation-created]")).toBeNull();
    expect(node.textContent).toContain("delegation.label");
  });
});

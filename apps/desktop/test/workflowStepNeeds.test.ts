// Approvals of a workflow's hidden steps in 需要你 (cutex r349; lib/workflowStepNeeds, shared/attention). The host files
// them under the step's unlisted session with `workflowStep` and `activityLink`; the desktop keeps both (checked), shows
// one item per run, and answers only the linked request of the same runtime generation. Hosts without the fields: as before.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { readAttentionSnapshot, nativeRequestLinkOf, workflowStepOf } = await import("../src/shared/attention");
const { workflowNeedGroups, workflowNeedItems, dismissalsByAgent, stepRequestState, workflowStepNeed, WORKFLOW_NEED_PREFIX } = await import("../src/renderer/src/lib/workflowStepNeeds");
const { needReason } = await import("../src/renderer/src/lib/needsYouView");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");

const key = (n: number) => n.toString(16).padStart(64, "0");
const step = (runId: string, extra: Record<string, unknown> = {}) => ({ runId, name: runId === "run-a" ? "发布前检查" : "周报汇总", projectId: null, stepKey: "s", callIndex: 0, label: "跑测试", runtimeGeneration: 4, ...extra });
const link = (sessionId: string, requestId: string | number) => ({ next: "openNativeRequest", target: { kind: "nativeRequest", sessionId, requestId } });
const wfNeed = (n: number, sessionId: string, runId: string, requestId: string | number, extra: Record<string, unknown> = {}) => ({
  kind: "approval", id: `native:${requestId}`, title: "t", at: `2026-12-23T0${n}:00:00Z`, itemKey: key(n),
  workflowStep: step(runId, extra), activityLink: link(sessionId, requestId),
});
const snap = (unlisted: { agentId: string; needs: unknown[] }[], agents: unknown[] = []) =>
  readAttentionSnapshot({ instanceId: "i", personKey: "p", cursor: { streamId: "s", after: "1" }, agents, unlistedNeeds: unlisted, needsYouCount: unlisted.length })!;
/** lib/hostAttention's state of a snapshot (listed and unlisted agents in one map). */
const stateOf = (s: ReturnType<typeof snap>) => ({
  instanceId: s.instanceId, personKey: s.personKey, needsYouCount: s.needsYouCount,
  agents: new Map([...s.agents.map((a) => [a.agentId, a] as const), ...s.unlistedNeeds.map((g) => [g.agentId, { agentId: g.agentId, unreadTurns: 0, latest: null, running: null, lastTurnStartedAt: null, needs: g.needs }] as const)]),
});

describe("the snapshot keeps a hidden step's run and link (checked)", () => {
  it("keeps workflowStep and activityLink, the request id's type included", () => {
    const s = snap([{ agentId: "step-1", needs: [wfNeed(1, "step-1", "run-a", 7)] }, { agentId: "step-2", needs: [wfNeed(2, "step-2", "run-a", "req-7")] }]);
    expect(s.unlistedNeeds[0]!.needs[0]).toMatchObject({ workflowStep: { runId: "run-a", name: "发布前检查", callIndex: 0, label: "跑测试", runtimeGeneration: 4 }, activityLink: { sessionId: "step-1", requestId: 7 } });
    expect(s.unlistedNeeds[1]!.needs[0]!.activityLink!.requestId).toBe("req-7");
  });

  it("drops a malformed run or link (both, or neither); the need itself stays", () => {
    const bad = [
      { ...wfNeed(1, "x", "run-a", 1), workflowStep: { ...step("run-a"), callIndex: -1 } },
      { ...wfNeed(2, "x", "run-a", 2), activityLink: { next: "openDelegation", target: { kind: "nativeRequest", sessionId: "x", requestId: 2 } } },
      { ...wfNeed(3, "x", "run-a", 3), activityLink: link("x", 1.5) },
      { ...wfNeed(4, "x", "run-a", 4), activityLink: undefined },
    ];
    const s = snap([{ agentId: "x", needs: bad }]);
    expect(s.unlistedNeeds[0]!.needs).toHaveLength(4);
    for (const n of s.unlistedNeeds[0]!.needs) expect(n.workflowStep ?? n.activityLink).toBeUndefined();
    expect(workflowStepOf({ ...step("run-a"), label: "", projectId: 5 })).toMatchObject({ label: null, projectId: null });
    expect(nativeRequestLinkOf(link("", 1))).toBeNull();
  });

  it("an older host (no fields): no workflow item, the list is as before", () => {
    const s = snap([{ agentId: "x", needs: [{ kind: "approval", id: "native:1", title: "t", at: null, itemKey: key(1) }] }]);
    expect(workflowNeedGroups(stateOf(s) as never, () => false)).toEqual([]);
    expect(workflowNeedItems({ hosts: ["local"], stateOf: () => stateOf(s) as never, listed: () => false })).toEqual([]);
  });
});

describe("one 需要你 item per workflow run", () => {
  const s = snap([
    { agentId: "step-1", needs: [wfNeed(1, "step-1", "run-a", 7)] },
    // The same request number in another step's session: its own item (never merged by `native:<id>`).
    { agentId: "step-2", needs: [wfNeed(2, "step-2", "run-a", 7, { stepKey: "s2", callIndex: 2, label: null })] },
    { agentId: "step-3", needs: [wfNeed(3, "step-3", "run-b", 9)] },
  ]);
  const items = workflowNeedItems({ hosts: ["local"], stateOf: () => stateOf(s) as never, listed: () => false });

  it("groups the steps under their run, named by the workflow", () => {
    expect(items.map((i) => [i.chip.id, i.chip.name, i.chip.count, i.workflow!.steps.map((x) => x.agentId)])).toEqual([
      [`${WORKFLOW_NEED_PREFIX}run-a`, "发布前检查", 2, ["step-1", "step-2"]],
      [`${WORKFLOW_NEED_PREFIX}run-b`, "周报汇总", 1, ["step-3"]],
    ]);
    expect(items[0]!.key).toBe(hostKey("local", "wf:run-a"));
    expect(items[0]!.itemKeys).toEqual([key(1), key(2)]);
    expect(items[0]!.chip.signal).toBe("needsYou");
  });

  it("says which step waits, or how many", () => {
    const t = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ""}`;
    expect(needReason(t as never, items[1]!)).toBe('workflowNeeds.reasonOne{"step":"跑测试"}');
    expect(needReason(t as never, items[0]!)).toBe('workflowNeeds.reasonMany{"n":2}');
    // No label: 「第 N 步」 from the call index.
    const unlabelled = { ...items[0]!, workflow: { ...items[0]!.workflow!, steps: [items[0]!.workflow!.steps[1]!] } };
    expect(needReason(t as never, unlabelled)).toBe('workflowNeeds.reasonOne{"step":"workflowNeeds.stepN{\\"n\\":3}"}');
  });

  it("a × dismisses exactly those items, per step session", () => {
    expect([...dismissalsByAgent(items[0]!.workflow!)]).toEqual([["step-1", [key(1)]], ["step-2", [key(2)]]]);
  });

  it("a step session the sidebar lists stays on its own row; a link to another session is not this item's", () => {
    expect(workflowNeedGroups(stateOf(s) as never, (id) => id === "step-3").map((g) => g.runId)).toEqual(["run-a"]);
    const s2 = snap([{ agentId: "step-1", needs: [{ ...wfNeed(1, "author", "run-a", 7) }] }]);
    expect(workflowNeedGroups(stateOf(s2) as never, () => false)).toEqual([]);
  });

  it("a need the owner does not handle (owner filter) is left out", () => {
    expect(workflowNeedItems({ hosts: ["local"], stateOf: () => stateOf(s) as never, listed: () => false, ownerNeed: (_h, n) => n.itemKey !== key(3) }).map((i) => i.chip.id)).toEqual(["wf:run-a"]);
  });
});

describe("the linked request is answered only while it is there, in the same runtime generation", () => {
  const s = snap([{ agentId: "step-1", needs: [wfNeed(1, "step-1", "run-a", 7)] }]);
  const need = workflowStepNeed("step-1", s.unlistedNeeds[0]!.needs[0]!)!;
  const view = (o: Partial<{ loading: boolean; error: string | null; resyncing: boolean; runtimeGeneration: number; pending: (string | number)[]; answering: string[] }> = {}) => ({
    loading: o.loading ?? false, error: o.error ?? null, resyncing: o.resyncing ?? false, runtimeGeneration: o.runtimeGeneration ?? 4,
    timeline: { pending: new Map((o.pending ?? [7]).map((id) => [String(id), { id }])), answering: new Set(o.answering ?? []) },
  });

  it("open when pending in the step's generation", () => {
    expect(stepRequestState(view(), need)).toBe("open");
  });

  it("gone when answered elsewhere / expired, or of another runtime generation (the host is read again)", () => {
    expect(stepRequestState(view({ pending: [] }), need)).toBe("gone");
    expect(stepRequestState(view({ runtimeGeneration: 5 }), need)).toBe("gone");
    // Linked as the number 7: a pending "7" (text) is another request, not this one.
    expect(stepRequestState(view({ pending: ["7"] }), need)).toBe("gone");
  });

  it("loading, failed, answering and a view being read again take no answer", () => {
    expect(stepRequestState(undefined, need)).toBe("loading");
    expect(stepRequestState(view({ loading: true }), need)).toBe("loading");
    expect(stepRequestState(view({ error: "x" }), need)).toBe("failed");
    expect(stepRequestState(view({ answering: ["7"], pending: [] }), need)).toBe("answering");
    expect(stepRequestState(view({ resyncing: true }), need)).toBe("stale");
    expect(stepRequestState(view({ resyncing: true, pending: [] }), need)).toBe("loading");
  });
});

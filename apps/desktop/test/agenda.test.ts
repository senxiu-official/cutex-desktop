// 项目议程 (design docs/design/agenda-module.md; contract 1.37 §34; host project-agendas-v1, agenda-api.md v2): the rules
// the module shows with (list order, status marks, counts with raw unknown codes, pin and ref moves, the switch's state,
// the timeline gathered from events), the readers of the host's replies, main's request checks and wire bodies (codes and
// a 409's details kept raw), and the store: batched lookups by askRef (one call per project on one host, at most 100 per
// call), a lost reply replayed with the same actionId, and an attach whose binding revision moved.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hostCalls = vi.hoisted(() => ({
  lookups: [] as { hostId: string; projectId: string; askRefs: { hostId: string; askId: string }[] }[],
  actions: [] as unknown[],
  reply: null as null | ((askRefs: { hostId: string; askId: string }[]) => unknown),
  act: null as null | ((action: unknown, n: number) => unknown),
  settings: { ok: true, value: { hostName: "eva-host", choice: "on", defaultEnabled: false, effectiveEnabled: true, revision: 1, canChange: true } } as unknown,
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: (hostId: string) => ({
    agendaSettings: async () => hostCalls.settings,
    agendaLookup: async (projectId: string, askRefs: { hostId: string; askId: string }[]) => {
      hostCalls.lookups.push({ hostId, projectId, askRefs });
      return hostCalls.reply ? hostCalls.reply(askRefs) : { ok: true, value: askRefs.map((r) => ({ ...r, agenda: null, source: "none", bindingRevision: 0 })) };
    },
    agendaAction: async (_projectId: string, action: unknown) => {
      hostCalls.actions.push(structuredClone(action));
      return hostCalls.act ? hostCalls.act(action, hostCalls.actions.length) : { ok: true, value: { actionId: (action as { actionId: string }).actionId } };
    },
    agendas: async () => ({ ok: false, code: "skip", message: "" }),
    agenda: async () => ({ ok: false, code: "skip", message: "" }),
    agendaEvents: async () => ({ ok: false, code: "skip", message: "" }),
  }),
}));

import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import { agendasApi } from "../src/main/agendasApi";
import { agendaActionBody, checkAgendaAction, isAgendaId, readApprovalSelection, readBindingConflict, readDetail, readEvents, readList, readLookup, readSettings, readSummary, type AgendaAction, type AgendaCounts, type AgendaEvent, type AgendaSettings } from "../src/shared/agendas";
import { countParts, oneLine, pinOrderMoved, pinOrderWith, refsMoved, shortDate, sortAgendas, statusMarks, switchState, timelineRows, totalCount } from "../src/renderer/src/modules/agenda/model";
import { agendaAct, fileAsk, lookupFiling, resetAgendaStore, useAgendaStore } from "../src/renderer/src/modules/agenda/store";

const zero = (): AgendaCounts => ({ queued: 0, running: 0, awaiting: 0, ended: 0, interrupted: 0, other: 0, unknown: {} });

describe("model", () => {
  it("orders pinned agendas by pin order, then the latest work, then the id", () => {
    const a = (agendaId: string, pinOrder: number | null, lastActivityAt: string | null) => ({ agendaId, pinOrder, lastActivityAt, updatedAt: "2026-01-01T00:00:00Z" });
    const got = sortAgendas([a("c", null, "2026-12-01T00:00:00Z"), a("p1", 1, null), a("b", null, "2026-12-09T00:00:00Z"), a("p0", 0, "2026-01-01T00:00:00Z"), a("a", null, "2026-12-09T00:00:00Z")]);
    expect(got.map((x) => x.agendaId)).toEqual(["p0", "p1", "a", "b", "c"]);
  });

  it("lists non-zero counts in reading order with unknown source states last by raw code", () => {
    const c = { ...zero(), running: 2, ended: 5, interrupted: 1, other: 2, unknown: { teleporting: 1, zeta: 0, alpha: 3 } };
    expect(countParts(c)).toEqual([{ key: "running", n: 2 }, { key: "ended", n: 5 }, { key: "interrupted", n: 1 }, { key: "other", n: 2 }, { code: "alpha", n: 3 }, { code: "teleporting", n: 1 }]);
    expect(totalCount(c)).toBe(14);
    expect(countParts(zero())).toEqual([]);
  });

  it("keeps stale and newer-activity as two marks; no status line is never stale", () => {
    expect(statusMarks({ statusLine: "ok", statusStale: true, newerActivity: true })).toEqual({ none: false, stale: true, newer: true });
    expect(statusMarks({ statusLine: null, statusStale: true, newerActivity: false })).toEqual({ none: true, stale: false, newer: false });
  });

  it("pins at the end, unpins, and moves within the pinned group only", () => {
    const items = [{ agendaId: "a", pinOrder: 1 }, { agendaId: "b", pinOrder: 0 }, { agendaId: "c", pinOrder: null }];
    expect(pinOrderWith(items, "c", true)).toEqual(["b", "a", "c"]);
    expect(pinOrderWith(items, "b", false)).toEqual(["a"]);
    expect(pinOrderMoved(items, "a", -1)).toEqual(["a", "b"]);
    expect(pinOrderMoved(items, "b", -1)).toBeNull();
    expect(pinOrderMoved(items, "c", 1)).toBeNull();
    const refs = [{ refId: "r1", label: "", target: { kind: "url" as const, url: "https://x" } }, { refId: "r2", label: "", target: { kind: "url" as const, url: "https://y" } }];
    expect(refsMoved(refs, "r2", -1)).toEqual(["r2", "r1"]);
    expect(refsMoved(refs, "r2", 1)).toBeNull();
  });

  it("reads the switch: absent without the capability, unknown before a read, on/off with whether it is the default", () => {
    const s = (choice: AgendaSettings["choice"], effectiveEnabled: boolean): AgendaSettings => ({ hostName: "eva", choice, defaultEnabled: false, effectiveEnabled, revision: 1, canChange: true });
    expect(switchState(s("on", true), { capability: false })).toEqual({ kind: "absent" });
    expect(switchState(undefined, { capability: true, code: "unreachable" })).toEqual({ kind: "unknown", code: "unreachable" });
    expect(switchState(s("inherit", false), { capability: true })).toEqual({ kind: "off", byDefault: true });
    expect(switchState(s("on", true), { capability: true })).toEqual({ kind: "on", byDefault: false });
  });

  it("gathers one row per delegation from events (newest first): latest binding source, milestones apart, unknown kinds raw", () => {
    const ev = (seq: number, kind: string, askId: string | null, o: Partial<AgendaEvent> = {}): AgendaEvent =>
      ({ seq, kind, at: `t${seq}`, actor: "owner", askRef: askId ? { hostId: "eva", askId } : null, title: null, milestone: null, answerRevision: null, ...o });
    const rows = timelineRows([
      ev(9, "delegationAccepted", "a", { milestone: "accepted" }),
      ev(8, "delegationReturned", "a", { milestone: "returned", title: "A" }),
      ev(7, "delegationReturned", "a", { milestone: "returned" }),
      ev(6, "update", null),
      ev(5, "detach", "b", { title: "B" }),
      ev(4, "attach", "b"),
      ev(3, "approvalSelection", "a", { title: "old A" }),
      ev(2, "delegationChanged", "c", { title: "C" }),
      ev(1, "delegationTeleported", "c", { milestone: "teleported" }),
    ]);
    expect(rows).toEqual([
      { hostId: "eva", askId: "a", title: "A", at: "t9", milestones: [{ kind: "returned", at: "t8" }, { kind: "accepted", at: "t9" }], source: "approval", unknownKinds: [] },
      { hostId: "eva", askId: "b", title: "B", at: "t5", milestones: [], source: "detached", unknownKinds: [] },
      { hostId: "eva", askId: "c", title: "C", at: "t2", milestones: [{ kind: "teleported", at: "t1" }], source: "inherited", unknownKinds: ["delegationTeleported"] },
    ]);
  });

  it("folds one-line fields and writes short dates", () => {
    expect(oneLine("  a\nb\r\nc  ", 80)).toBe("a b c");
    expect(oneLine("一二三四", 2)).toBe("一二");
    const now = new Date(2026, 11, 11).getTime();
    expect(shortDate(new Date(2026, 11, 8, 9).toISOString(), now)).toBe("12-08");
    expect(shortDate(new Date(2025, 0, 2).toISOString(), now)).toBe("2025-01-02");
    expect(shortDate("not a date", now)).toBeNull();
  });
});

describe("readers", () => {
  it("reads a summary: byState counts (awaitingAcceptance, interrupted, the host's unknown as other, new codes raw), id actors", () => {
    const s = readSummary({
      agendaId: "ag-1", title: "T", state: "archivedLater", pinOrder: 2, statusBy: "eva", closedById: "owner", closedByRole: "owner",
      counts: { byState: { running: 1, awaitingAcceptance: 2, interrupted: 1, unknown: 4, teleporting: 2, bad: -1 } }, statusStale: true, projectionState: "partial",
      inactiveDays: 3, latestResult: { askRef: { hostId: "eva", askId: "x" }, title: "X", preview: "p", at: "t", answerRevision: 2 }, allowedActions: ["update", 3],
    });
    expect(s).toMatchObject({
      agendaId: "ag-1", title: "T", goal: "", state: "archivedLater", statusLine: null, pinOrder: 2, statusStale: true, newerActivity: false, projection: "partial",
      statusBy: { role: "agent", id: "eva", name: null }, closedBy: { role: "owner", id: null, name: null }, inactiveDays: 3, verified: 10, allowedActions: ["update"],
      latestResult: { hostId: "eva", askId: "x", title: "X", preview: "p", at: "t", answerRevision: 2 },
    });
    expect(s?.counts).toEqual({ ...zero(), running: 1, awaiting: 2, interrupted: 1, other: 4, unknown: { teleporting: 2 } });
    expect(readSummary({ agendaId: "a", title: "A", statusBy: "owner" })?.statusBy).toEqual({ role: "owner", id: null, name: null });
    expect(readSummary({ title: "no id" })).toBeNull();
    expect(s?.limited).toBe(false);
  });

  it("reads a shared viewer's summary view (id, title, state, status line) as limited, with no actions", () => {
    const v = readDetail({ agenda: { agendaId: "ag-1", title: "研究计划", state: "open", statusLine: "已完成首轮比较" } });
    expect(v).toMatchObject({ agendaId: "ag-1", title: "研究计划", state: "open", statusLine: "已完成首轮比较", limited: true, allowedActions: [], refs: [], notes: "", counts: zero() });
    expect(readList({ hostId: "h", projectId: "p", items: [{ agendaId: "a", title: "A", state: "paused", statusLine: null }], nextCursor: null, allowedActions: [] })?.items[0]?.limited).toBe(true);
  });

  it("counts are only verified ones while partial or catching up", () => {
    const byState = { running: 2, ended: 1 };
    expect(readSummary({ agendaId: "a", title: "A", revision: 1, counts: { byState }, projectionState: "catchingUp" })?.verified).toBe(3);
    expect(readSummary({ agendaId: "a", title: "A", revision: 1, counts: { byState }, projectionState: "complete" })?.verified).toBeNull();
  });

  it("keeps one following artifact plus a separately pinned historical version and leaves older rows untagged", () => {
    const target = { hostId: "eva", artifactId: "af-" + "a".repeat(32) };
    const artifact = { kind: "artifact", label: "Notes" };
    const refs = readDetail({ agenda: { agendaId: "ag-1", title: "T", refs: [
      { ...artifact, refId: "follow", audience: "owner", target: { ...target, version: "latest" } },
      { ...artifact, refId: "history", audience: "team", target: { ...target, version: 2 } },
      { ...artifact, refId: "legacy", target: { ...target, version: 1 } },
      { ...artifact, refId: "invalid", target: { ...target, version: "new" } },
      { refId: "file", label: "Plan", kind: "file", audience: "team", target: { hostId: "eva", absolutePath: "/plan" } },
    ] } })!.refs;
    expect(refs.map(r => [r.refId, r.audience])).toEqual([["follow", "owner"], ["history", "team"], ["legacy", undefined], ["file", undefined]]);
    expect(refs[0]!.target).toEqual({ ...target, kind: "artifact", version: "latest" });
    const visible = refs.filter(r => r.audience !== "team");
    expect(refsMoved(refs, "legacy", -1, visible)).toEqual(["legacy", "history", "follow", "file"]);
    expect(refsMoved(refs, "follow", -1, visible)).toBeNull();
  });

  it("allows only explicit artifact versions and strips extra renderer fields before writing", () => {
    const id = "af-" + "a".repeat(32);
    for (const op of ["attach", "detach"] as const) {
      const action = { op, agendaId: "ag-1", artifactId: id + "@latest", expectedRevision: 4, actionId: "act-1" };
      expect(checkAgendaAction(action)).toBe(true);
      expect(checkAgendaAction({ ...action, artifactId: id + "@3" })).toBe(true);
      expect(checkAgendaAction({ ...action, artifactId: id })).toBe(false);
      expect(checkAgendaAction({ ...action, artifactId: id + "@0" })).toBe(false);
      expect(checkAgendaAction({ ...action, askRef: { hostId: "h", askId: "a" } })).toBe(false);
      expect(checkAgendaAction({ ...action, expectedRevision: undefined })).toBe(false);
      expect(agendaActionBody({ ...action, audience: "owner", hostId: "extra" } as AgendaAction)).toEqual(action);
    }
    expect(checkAgendaAction({ op: "refs", actionId: "act-1", agendaId: "ag-1", expectedRevision: 0,
      change: { type: "add", label: "Notes", target: { kind: "artifact", hostId: "h", artifactId: id, version: "latest" } } })).toBe(false);
  });

  it("reads a detail under {agenda}: kind beside the target, an unknown kind kept as its code, a non-http URL dropped", () => {
    const d = readDetail({ agenda: { agendaId: "ag-1", title: "T", refCount: 0, notes: null, refs: [
      { refId: "r1", label: "f", kind: "file", target: { hostId: "remote", absolutePath: "/srv/x" } },
      { refId: "r2", label: "a", kind: "artifact", target: { hostId: "eva", artifactId: "rep", version: 3 } },
      { refId: "r3", label: "j", kind: "url", target: { url: "javascript:alert(1)" } },
      { refId: "r4", label: "?", kind: "dataset", target: { id: "x" } },
    ] } });
    expect(d?.refs.map((r) => r.target)).toEqual([{ kind: "file", hostId: "remote", absolutePath: "/srv/x" }, { kind: "artifact", hostId: "eva", artifactId: "rep", version: 3 }, { kind: "other", code: "dataset" }]);
    expect(d?.refCount).toBe(3);
    expect(d?.notes).toBe("");
  });

  it("reads lists, events, settings (host name, setChoice) and lookups (every asked ref gets a row)", () => {
    expect(readList({ hostId: "eva-host", items: [{ agendaId: "a", title: "A" }, { bad: 1 }], orderRevision: 4, projectionState: "catchingUp" })).toMatchObject({ hostName: "eva-host", items: [{ agendaId: "a" }], orderRevision: 4, projection: "catchingUp" });
    expect(readList({})).toBeNull();
    expect(readEvents({ events: [{ seq: 2, kind: "attach", at: "t", actor: "eva", askRef: { hostId: "h", askId: "a" }, title: "A" }, { kind: "noSeq" }], nextCursor: "c" })).toEqual({
      events: [{ seq: 2, kind: "attach", at: "t", actor: "eva", askRef: { hostId: "h", askId: "a" }, title: "A", milestone: null, answerRevision: null }], nextCursor: "c",
    });
    expect(readSettings({ hostId: "eva-host", choice: "inherit", effectiveEnabled: false, defaultEnabled: false, revision: 2, allowedActions: ["setChoice"] })).toEqual({ hostName: "eva-host", choice: "inherit", defaultEnabled: false, effectiveEnabled: false, revision: 2, canChange: true });
    expect(readSettings({ choice: "on", effectiveEnabled: true, allowedActions: [] })?.canChange).toBe(false);
    expect(readSettings({ choice: "maybe", effectiveEnabled: true })).toBeNull();
    const now = Date.parse("2026-12-11T00:00:00Z");
    const asked = [{ hostId: "h", askId: "a1" }, { hostId: "h", askId: "a2" }];
    expect(readLookup({ items: [{ askRef: { hostId: "h", askId: "a1" }, agendaId: "ag", title: "G", statusLine: "s", statusAsOf: "2026-12-01T00:00:00Z", refCount: 2, source: "inherited", bindingRevision: 3 }, { askRef: { hostId: "x" } }] }, asked, now)).toEqual([
      { hostId: "h", askId: "a1", agenda: { agendaId: "ag", title: "G", statusLine: "s", statusAsOf: "2026-12-01T00:00:00Z", statusStale: true, refCount: 2 }, source: "inherited", bindingRevision: 3 },
      { hostId: "h", askId: "a2", agenda: null, source: "none", bindingRevision: 0 },
    ]);
  });

  it("reads a binding conflict's details and the approval's agendaSelection", () => {
    expect(readBindingConflict({ agendaId: "ag", bindingRevision: 4 })).toEqual({ agendaId: "ag", bindingRevision: 4 });
    expect(readBindingConflict({ agendaId: null, bindingRevision: 0 })).toEqual({ agendaId: null, bindingRevision: 0 });
    expect(readBindingConflict({ agendaId: "ag" })).toBeNull();
    expect(readApprovalSelection({ agendaId: "ag", askRef: { hostId: "h", askId: "a" }, bindingRevision: 2 })).toEqual({ ok: true, pending: false, agendaId: "ag", askRef: { hostId: "h", askId: "a" }, bindingRevision: 2 });
    expect(readApprovalSelection({ agendaId: null, askRef: { hostId: "h", askId: "a" }, bindingRevision: 3 })).toMatchObject({ ok: true, pending: false, agendaId: null });
    // v4: a conflict carries the delegation's current agenda and revision; a binding still to be made is pending.
    expect(readApprovalSelection({ code: "revision_conflict", agendaId: "ag-now", bindingRevision: 4 })).toEqual({ ok: false, code: "revision_conflict", agendaId: "ag-now", bindingRevision: 4 });
    expect(readApprovalSelection({ code: "revision_conflict" })).toEqual({ ok: false, code: "revision_conflict", agendaId: null, bindingRevision: null });
    expect(readApprovalSelection({ state: "pending" })).toEqual({ ok: true, pending: true });
    expect(readApprovalSelection(null)).toBeNull();
  });
});

describe("request checks and bodies", () => {
  const askRef = { hostId: "eva-host", askId: "ask-1" };
  it("accepts well-formed actions and refuses malformed ones", () => {
    expect(isAgendaId("ag-1:x")).toBe(true);
    expect(isAgendaId("../x")).toBe(false);
    expect(checkAgendaAction({ op: "create", actionId: "a1", title: "试验 X", goal: "比较" })).toBe(true);
    expect(checkAgendaAction({ op: "create", actionId: "a1", title: "  ", goal: "g" })).toBe(false);
    expect(checkAgendaAction({ op: "create", actionId: "a1", title: "a\nb", goal: "g" })).toBe(false);
    expect(checkAgendaAction({ op: "create", actionId: "a1", title: "x".repeat(81), goal: "g" })).toBe(false);
    expect(checkAgendaAction({ op: "update", actionId: "a1", agendaId: "ag", expectedRevision: 2, notes: null, statusLine: null })).toBe(true);
    expect(checkAgendaAction({ op: "setState", actionId: "a1", agendaId: "ag", expectedRevision: 2, state: "deleted" })).toBe(false);
    expect(checkAgendaAction({ op: "attach", actionId: "a1", agendaId: "ag", askRef, expectedBindingRevision: 0 })).toBe(true);
    expect(checkAgendaAction({ op: "attach", actionId: "a1", agendaId: "ag", askId: "ask", expectedBindingRevision: 0 })).toBe(false);
    expect(checkAgendaAction({ op: "detach", actionId: "a1", agendaId: "ag", askRef: { ...askRef, extra: 1 }, expectedBindingRevision: 0 })).toBe(false);
    expect(checkAgendaAction({ op: "undo", actionId: "a2", undoActionId: "a1", expectedBindingRevision: 3 })).toBe(true);
    expect(checkAgendaAction({ op: "setPinOrder", actionId: "a1", agendaIds: ["a", "a"], expectedOrderRevision: 1 })).toBe(false);
    expect(checkAgendaAction({ op: "refs", actionId: "a1", agendaId: "ag", expectedRevision: 1, change: { type: "add", label: "x", target: { kind: "url", url: "file:///etc/passwd" } } })).toBe(false);
    expect(checkAgendaAction({ op: "refs", actionId: "a1", agendaId: "ag", expectedRevision: 1, change: { type: "add", label: "x", target: { kind: "file", hostId: "eva", absolutePath: "D:/x" } } })).toBe(true);
    expect(checkAgendaAction({ op: "refs", actionId: "a1", agendaId: "ag", expectedRevision: 1, change: { type: "rename" } })).toBe(false);
    expect(checkAgendaAction({ op: "drop", actionId: "a1" })).toBe(false);
  });

  it("applies the host's hard limits: notes 16 KiB in UTF-8, paths and URLs 8192, other target ids 256", () => {
    const upd = (notes: string) => checkAgendaAction({ op: "update", actionId: "a1", agendaId: "ag", expectedRevision: 1, notes });
    expect(upd("x".repeat(16384))).toBe(true);
    expect(upd("一".repeat(5462))).toBe(false); // 16 386 bytes
    const add = (target: unknown) => checkAgendaAction({ op: "refs", actionId: "a1", agendaId: "ag", expectedRevision: 1, change: { type: "add", label: "x", target } });
    expect(add({ kind: "file", hostId: "eva", absolutePath: `D:/${"p".repeat(8189)}` })).toBe(true);
    expect(add({ kind: "file", hostId: "eva", absolutePath: `D:/${"p".repeat(8190)}` })).toBe(false);
    expect(add({ kind: "service", hostId: "eva", slug: "s".repeat(256) })).toBe(true);
    expect(add({ kind: "service", hostId: "eva", slug: "s".repeat(257) })).toBe(false);
  });

  it("builds the host's body: allow-listed fields, a reference's kind beside its target", () => {
    const sneaky = { op: "create", actionId: "a1", title: "T", goal: "G", projectId: "other" } as AgendaAction;
    expect(agendaActionBody(sneaky)).toEqual({ op: "create", actionId: "a1", title: "T", goal: "G" });
    expect(agendaActionBody({ op: "refs", actionId: "a1", agendaId: "ag", expectedRevision: 2, change: { type: "add", label: " 计划 ", target: { kind: "artifact", hostId: "eva", artifactId: "rep", version: 2 } } }))
      .toEqual({ op: "refs", actionId: "a1", agendaId: "ag", expectedRevision: 2, change: { type: "add", label: "计划", kind: "artifact", target: { hostId: "eva", artifactId: "rep", version: 2 } } });
    expect(agendaActionBody({ op: "detach", actionId: "a1", agendaId: "ag", askRef, expectedBindingRevision: 1 })).toEqual({ op: "detach", actionId: "a1", agendaId: "ag", askRef, expectedBindingRevision: 1 });
    expect(agendaActionBody({ op: "setPinOrder", actionId: "a1", agendaIds: ["b", "a"], expectedOrderRevision: 4 })).toEqual({ op: "setPinOrder", actionId: "a1", agendaIds: ["b", "a"], expectedOrderRevision: 4 });
  });
});

describe("main agendasApi", () => {
  const client = (request: (method: string, path: string, opts?: unknown) => Promise<unknown>) => ({ request: vi.fn(request) }) as unknown as CutexClient & { request: ReturnType<typeof vi.fn> };

  it("calls the fixed routes with encoded ids and parsed replies", async () => {
    const c = client(async (_m, path) => (path.endsWith("/lookup") ? { items: [] } : path.endsWith("/events") ? { events: [] } : { items: [], orderRevision: 1 }));
    const api = agendasApi(c);
    expect(await api.agendas("p:1", { state: "all", limit: 1000 })).toMatchObject({ ok: true, value: { orderRevision: 1 } });
    expect(c.request).toHaveBeenLastCalledWith("GET", "/v2/projects/p%3A1/agendas", { query: { state: "all", limit: "100" } });
    const refs = [{ hostId: "eva-host", askId: "a" }, { hostId: "eva-host", askId: "b" }];
    expect(await api.agendaLookup("p", refs)).toEqual({ ok: true, value: refs.map((r) => ({ ...r, agenda: null, source: "none", bindingRevision: 0 })) });
    expect(c.request).toHaveBeenLastCalledWith("POST", "/v2/projects/p/agendas/lookup", { body: { askRefs: refs } });
    expect(await api.agendaEvents("p", "ag", "c1")).toEqual({ ok: true, value: { events: [], nextCursor: null } });
    expect(c.request).toHaveBeenLastCalledWith("GET", "/v2/projects/p/agendas/ag/events", { query: { cursor: "c1", limit: "50" } });
  });

  it("refuses malformed requests without calling the host", async () => {
    const c = client(async () => ({}));
    const api = agendasApi(c);
    expect(await api.agenda("p", "../../x")).toMatchObject({ ok: false, code: "bad_request" });
    expect(await api.agendaAction("p", { op: "drop" } as never)).toMatchObject({ ok: false, code: "bad_request" });
    expect(await api.agendaLookup("p", Array.from({ length: 101 }, (_, i) => ({ hostId: "h", askId: `a${i}` })))).toMatchObject({ ok: false, code: "bad_request" });
    expect(await api.agendaLookup("p", ["a"] as never)).toMatchObject({ ok: false, code: "bad_request" });
    expect(await api.setAgendaSettings("p", { actionId: "x", choice: "maybe" as never, expectedRevision: 0 })).toMatchObject({ ok: false, code: "bad_request" });
    expect(c.request).not.toHaveBeenCalled();
  });

  it("keeps the host's codes raw, with a 409's details", async () => {
    const reply = (e: unknown) => agendasApi(client(async () => { throw e; })).agendaSettings("p");
    expect(await reply(new CutexApiError(404, "not_found", "no agenda"))).toMatchObject({ ok: false, code: "not_found" });
    expect(await reply(new CutexApiError(409, "agenda_disabled", "off"))).toMatchObject({ ok: false, code: "agenda_disabled" });
    const conflict = await agendasApi(client(async () => { throw new CutexApiError(409, "revision_conflict", "moved", false, { agendaId: "ag", bindingRevision: 3 }); }))
      .agendaAction("p", { op: "attach", actionId: "a1", agendaId: "ag2", askRef: { hostId: "h", askId: "a" }, expectedBindingRevision: 1 });
    expect(conflict).toEqual({ ok: false, code: "revision_conflict", message: "moved", details: { agendaId: "ag", bindingRevision: 3 } });
    expect(await reply(new CutexUnreachableError("http://127.0.0.1:1", new Error("down")))).toMatchObject({ ok: false, code: "unreachable" });
    expect(await agendasApi(client(async () => ({ nope: true }))).agendaSettings("p")).toMatchObject({ ok: false, code: "invalid_reply" });
  });
});

describe("store", () => {
  beforeEach(() => { hostCalls.lookups = []; hostCalls.actions = []; hostCalls.reply = null; hostCalls.act = null; resetAgendaStore(); });
  afterEach(() => resetAgendaStore());

  it("batches the cards of one project into one call per host by askRef (the host's name), at most 100 per call", async () => {
    for (let i = 0; i < 105; i++) lookupFiling("eva", "p1", `ask${i}`);
    lookupFiling("eva", "p2", "other");
    lookupFiling("remote", "p1", "ask0");
    lookupFiling("eva", "p1", "ask0");
    await vi.waitFor(() => expect(useAgendaStore.getState().filings["eva\np1\nask104"]?.status).toBe("ok"));
    await vi.waitFor(() => expect(hostCalls.lookups).toHaveLength(4));
    const calls = hostCalls.lookups.map((c) => `${c.hostId} ${c.projectId} ${c.askRefs.length}`).sort();
    expect(calls).toEqual(["eva p1 100", "eva p1 5", "eva p2 1", "remote p1 1"]);
    expect(hostCalls.lookups[0]!.askRefs[0]).toEqual({ hostId: "eva-host", askId: expect.any(String) });
  });

  it("keeps an ask's last filing under a refusal, with the raw code", async () => {
    hostCalls.reply = (refs) => ({ ok: true, value: refs.map((r) => ({ ...r, agenda: { agendaId: "ag", title: "G", statusLine: null, statusAsOf: null, statusStale: false, refCount: 0 }, source: "explicit", bindingRevision: 1 })) });
    lookupFiling("eva", "p1", "a");
    await vi.waitFor(() => expect(useAgendaStore.getState().filings["eva\np1\na"]?.status).toBe("ok"));
    lookupFiling("eva", "p1", "a");
    expect(hostCalls.lookups).toHaveLength(1);
    hostCalls.reply = () => ({ ok: false, code: "agenda_unavailable", message: "later" });
    lookupFiling("eva", "p1", "a", true);
    await vi.waitFor(() => expect(useAgendaStore.getState().filings["eva\np1\na"]?.status).toBe("error"));
    expect(useAgendaStore.getState().filings["eva\np1\na"]).toMatchObject({ code: "agenda_unavailable", value: { agenda: { agendaId: "ag" } } });
  });

  it("replays a lost reply once with the same action", async () => {
    hostCalls.act = (action, n) => (n === 1 ? { ok: false, code: "unreachable", message: "lost" } : { ok: true, value: { actionId: (action as { actionId: string }).actionId } });
    const r = await agendaAct("eva", "p1", { op: "create", actionId: "act-1", title: "T", goal: "G" });
    expect(r.ok).toBe(true);
    expect(hostCalls.actions).toEqual([{ op: "create", actionId: "act-1", title: "T", goal: "G" }, { op: "create", actionId: "act-1", title: "T", goal: "G" }]);
  });

  it("files with the shown binding revision; resends once when the 409 says it is still where shown, else re-reads", async () => {
    hostCalls.reply = (refs) => ({ ok: true, value: refs.map((r) => ({ ...r, agenda: { agendaId: "ag-old", title: "O", statusLine: null, statusAsOf: null, statusStale: false, refCount: 0 }, source: "explicit", bindingRevision: 2 })) });
    lookupFiling("eva", "p1", "a");
    await vi.waitFor(() => expect(useAgendaStore.getState().filings["eva\np1\na"]?.status).toBe("ok"));
    hostCalls.act = (_action, n) => (n === 1 ? { ok: false, code: "revision_conflict", message: "moved", details: { agendaId: "ag-old", bindingRevision: 5 } } : { ok: true, value: { actionId: "x", bindingRevision: 6 } });
    expect((await fileAsk("eva", "p1", "a", "ag-new")).ok).toBe(true);
    expect(hostCalls.actions).toMatchObject([
      { op: "attach", agendaId: "ag-new", askRef: { hostId: "eva-host", askId: "a" }, expectedBindingRevision: 2 },
      { op: "attach", agendaId: "ag-new", askRef: { hostId: "eva-host", askId: "a" }, expectedBindingRevision: 5 },
    ]);
    const [first, second] = hostCalls.actions as { actionId: string }[];
    expect(first!.actionId).not.toBe(second!.actionId);

    // Moved elsewhere meanwhile: no resend; the filing is read again and the refusal returned.
    await vi.waitFor(() => expect(useAgendaStore.getState().filings["eva\np1\na"]?.status).toBe("ok"));
    hostCalls.actions = [];
    const lookups = hostCalls.lookups.length;
    hostCalls.act = () => ({ ok: false, code: "revision_conflict", message: "moved", details: { agendaId: "ag-third", bindingRevision: 7 } });
    expect(await fileAsk("eva", "p1", "a", null)).toMatchObject({ ok: false, code: "revision_conflict" });
    expect(hostCalls.actions).toMatchObject([{ op: "detach", agendaId: "ag-old", expectedBindingRevision: 2 }]);
    await vi.waitFor(() => expect(hostCalls.lookups.length).toBeGreaterThan(lookups));
  });
});

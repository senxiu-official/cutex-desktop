// @vitest-environment jsdom
// project-agenda-pin-ops-v1 (requirement .claude/reports/agenda-pin-incremental-api-20261219.md; host handoff
// cutex feat/agenda-pin-ops af24d039): the shared request checks and bodies, the list's / receipt's whole pin order
// (absent from an older host: not an empty order), the desktop's order rules, and the preview host, which keeps every
// pin it is not asked about — other states, the host's next page, rows a filter hides.
import { describe, expect, it } from "vitest";
import { agendaActionBody, checkAgendaAction, readActionResult, readList, type AgendaAction, type AgendaActionResult, type AgendaList } from "../src/shared/agendas";
import { pinNeighbour, withPinned } from "../src/renderer/src/modules/agenda/model";
import { refusalKey } from "../src/renderer/src/lib/agendaCodes";
import { mock } from "../src/renderer/src/modules/agenda/mock";
import type { JobResult } from "../src/shared/ipc";

/** An action without its id (one per member of the union). */
type NoId<A> = A extends unknown ? Omit<A, "actionId"> : never;

describe("the shared pin requests", () => {
  it("accepts pin / unpin / one way of moving, and sends only their own fields", () => {
    const ok: AgendaAction[] = [
      { op: "pin", actionId: "a1", agendaId: "ag-c" },
      { op: "pin", actionId: "a1", agendaId: "ag-c", position: "start" },
      { op: "unpin", actionId: "a1", agendaId: "ag-c" },
      { op: "movePin", actionId: "a1", agendaId: "ag-c", before: "ag-a" },
      { op: "movePin", actionId: "a1", agendaId: "ag-c", after: "ag-a" },
      { op: "movePin", actionId: "a1", agendaId: "ag-c", step: -1 },
    ];
    for (const a of ok) expect(checkAgendaAction(a)).toBe(true);
    expect(agendaActionBody({ op: "pin", actionId: "a1", agendaId: "ag-c" })).toEqual({ op: "pin", actionId: "a1", agendaId: "ag-c" });
    expect(agendaActionBody({ op: "movePin", actionId: "a1", agendaId: "ag-c", before: "ag-a" })).toEqual({ op: "movePin", actionId: "a1", agendaId: "ag-c", before: "ag-a" });
    expect(agendaActionBody({ op: "unpin", actionId: "a1", agendaId: "ag-c", agendaIds: ["x"] } as never)).toEqual({ op: "unpin", actionId: "a1", agendaId: "ag-c" });
  });

  it("refuses a move with no way, two ways, itself as the anchor, or a longer step", () => {
    const base = { op: "movePin", actionId: "a1", agendaId: "ag-c" };
    expect(checkAgendaAction(base)).toBe(false);
    expect(checkAgendaAction({ ...base, before: "ag-a", after: "ag-b" })).toBe(false);
    expect(checkAgendaAction({ ...base, before: "ag-a", step: 1 })).toBe(false);
    expect(checkAgendaAction({ ...base, after: "ag-c" })).toBe(false);
    expect(checkAgendaAction({ ...base, step: 2 })).toBe(false);
    expect(checkAgendaAction({ op: "pin", actionId: "a1", agendaId: "ag-c", position: "middle" })).toBe(false);
    expect(checkAgendaAction({ op: "unpin", actionId: "a1" })).toBe(false);
  });

  it("reads the whole order from a list and a receipt; an older host's (none) or a malformed one is not an empty order", () => {
    const list = (pinned: unknown) => readList({ items: [], orderRevision: 3, allowedActions: ["setPinOrder"], ...(pinned === undefined ? {} : { pinned }) })!.pinned;
    expect(list(["ag-a", "ag-b"])).toEqual(["ag-a", "ag-b"]);
    expect(list([])).toEqual([]);
    expect(list(undefined)).toBeNull();
    expect(list(["ag-a", "ag-a"])).toBeNull();
    expect(list(["ag-a", 3])).toBeNull();
    expect(readActionResult({ actionId: "p1", op: "pin", agendaId: null, revision: null, orderRevision: 1, pinned: ["ag-c"] }, "p1")).toMatchObject({ orderRevision: 1, pinned: ["ag-c"] });
    expect(readActionResult({ actionId: "p1", op: "setPinOrder", orderRevision: 1 }, "p1")!.pinned).toBeNull();
  });

  it("explains the new refusals; any other code stays unknown (shown raw)", () => {
    for (const code of ["agenda_already_pinned", "agenda_not_pinned", "agenda_pin_at_end", "agenda_pin_limit", "agenda_pin_order_incomplete"]) expect(refusalKey(code)).toBe(`agenda.code.${code}`);
    expect(refusalKey("agenda_pin_something_new")).toBeNull();
  });
});

describe("the desktop's order rules", () => {
  const rows = (pins: Record<string, number | null>) => Object.entries(pins).map(([agendaId, pinOrder]) => ({ agendaId, pinOrder }));
  it("the whole order decides each row's pin, over the row's own pinOrder; without it the rows stay", () => {
    expect(withPinned(rows({ a: 0, b: null, c: 7 }), ["x", "b", "a"])).toEqual(rows({ a: 2, b: 1, c: null }));
    expect(withPinned(rows({ a: 0, c: 7 }), null)).toEqual(rows({ a: 0, c: 7 }));
  });
  it("a move's anchor is the pinned row shown next to it, in pin order", () => {
    const shown = rows({ z: null, b: 5, a: 1, c: 9 });
    expect(pinNeighbour(shown, "b", -1)).toBe("a");
    expect(pinNeighbour(shown, "b", 1)).toBe("c");
    expect(pinNeighbour(shown, "a", -1)).toBeNull();
    expect(pinNeighbour(shown, "c", 1)).toBeNull();
    expect(pinNeighbour(shown, "z", 1)).toBeNull();
  });
});

describe("the preview host", () => {
  const host = () => mock.api!({ emitHost: () => {} } as never) as unknown as {
    agendas(projectId: string, query?: { state?: string }): Promise<JobResult<AgendaList>>;
    agendaAction(projectId: string, action: AgendaAction): Promise<JobResult<AgendaActionResult>>;
  };
  let n = 0;
  const id = () => `t-${++n}`;
  const value = <T,>(r: JobResult<T>): T => { if (!r.ok) throw new Error(`${r.code}: ${r.message}`); return r.value; };
  // Three new agendas on the "desktop" project: one left open, one paused, one closed; its own pins kept.
  async function setup() {
    const h = host();
    const make = async (title: string) => value(await h.agendaAction("desktop", { op: "create", actionId: id(), title, goal: "g" })).agendaId!;
    const [o, pz, cl] = [await make("open one"), await make("paused one"), await make("closed one")];
    value(await h.agendaAction("desktop", { op: "setState", actionId: id(), agendaId: pz, expectedRevision: 1, state: "paused" }));
    value(await h.agendaAction("desktop", { op: "setState", actionId: id(), agendaId: cl, expectedRevision: 1, state: "closed" }));
    const before = value(await h.agendas("desktop", { state: "open" })).pinned!;
    return { h, o, pz, cl, before };
  }
  const act = async (h: ReturnType<typeof host>, a: NoId<AgendaAction>) => h.agendaAction("desktop", { ...a, actionId: id() } as AgendaAction);

  it("pins across states and keeps every pin it was not asked about", async () => {
    const { h, o, pz, cl, before } = await setup();
    expect(value(await act(h, { op: "pin", agendaId: cl })).pinned).toEqual([...before, cl]);
    expect(value(await act(h, { op: "pin", agendaId: pz, position: "start" })).pinned).toEqual([pz, ...before, cl]);
    // The 进行中 page lists neither, yet its whole order has both.
    const open = value(await h.agendas("desktop", { state: "open" }));
    expect(open.items.some((a) => a.agendaId === cl || a.agendaId === pz)).toBe(false);
    expect(open.pinned).toEqual([pz, ...before, cl]);
    expect(value(await act(h, { op: "pin", agendaId: o })).pinned).toEqual([pz, ...before, cl, o]);
    expect(value(await act(h, { op: "unpin", agendaId: before[0]! })).pinned).toEqual([pz, ...before.slice(1), cl, o]);
  });

  it("moves next to an anchor: the pins between stay in their order", async () => {
    const { h, o, pz, cl, before } = await setup();
    for (const x of [o, cl, pz]) value(await act(h, { op: "pin", agendaId: x }));
    // Whole order: …before, o, cl (closed), pz (paused); each move leaves the others in their order.
    expect(value(await act(h, { op: "movePin", agendaId: pz, before: o })).pinned).toEqual([...before, pz, o, cl]);
    expect(value(await act(h, { op: "movePin", agendaId: pz, after: cl })).pinned).toEqual([...before, o, cl, pz]);
    expect(value(await act(h, { op: "movePin", agendaId: o, step: 1 })).pinned).toEqual([...before, cl, o, pz]);
  });

  it("refuses with the host's codes and changes nothing", async () => {
    const { h, o, pz, before } = await setup();
    const code = async (a: NoId<AgendaAction>) => { const r = await act(h, a); return r.ok ? "ok" : r.code; };
    expect(await code({ op: "unpin", agendaId: o })).toBe("agenda_not_pinned");
    value(await act(h, { op: "pin", agendaId: o }));
    expect(await code({ op: "pin", agendaId: o })).toBe("agenda_already_pinned");
    expect(await code({ op: "movePin", agendaId: o, before: pz })).toBe("agenda_not_pinned");
    expect(await code({ op: "movePin", agendaId: o, step: 1 })).toBe("agenda_pin_at_end");
    expect(await code({ op: "movePin", agendaId: o, before: "ag-nowhere" })).toBe("not_found");
    expect(value(await h.agendas("desktop", { state: "all" })).pinned).toEqual([...before, o]);
  });

  it("holds at most 100 pins over every state", async () => {
    const h = host();
    const pinned = value(await h.agendas("desktop", { state: "all" })).pinned!.length;
    for (let i = pinned; i < 100; i++) {
      const a = value(await h.agendaAction("desktop", { op: "create", actionId: id(), title: `pin ${i}`, goal: "g" })).agendaId!;
      value(await act(h, { op: "pin", agendaId: a }));
    }
    const extra = value(await h.agendaAction("desktop", { op: "create", actionId: id(), title: "one more", goal: "g" })).agendaId!;
    const r = await act(h, { op: "pin", agendaId: extra });
    expect(r.ok ? "ok" : r.code).toBe("agenda_pin_limit");
  });
});

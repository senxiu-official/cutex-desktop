import { describe, expect, it, vi } from "vitest";
import type { AskSummary, DaemonApi } from "../src/shared/ipc";
import { PROJECT_AGENDAS_FEATURE } from "../src/shared/agendas";
import { BOUNDED_BUS_FEATURE } from "../src/shared/boundedBus";
import { RESTRICTED_FEATURE } from "../src/shared/users";
import { ASKS_FEATURE } from "../src/renderer/src/lib/delegations";
import { hasProjectComms, projectPageTabs, tabId } from "../src/renderer/src/lib/projectPages";
import { assignmentOf, busEvent, firstSentence, matches, namedAsk, taskId, type Assignment, type BusEvent, type Result } from "../src/renderer/src/modules/projects/comms/model";
import { CommunicationReader } from "../src/renderer/src/modules/projects/comms/reader";
import { original } from "../src/renderer/src/modules/projects/comms/original";

const members = new Set(["a", "b"]);
const features = new Set([BOUNDED_BUS_FEATURE, ASKS_FEATURE]);
const time = new Date(2026, 11, 14, 16).getTime();
const since = time - 10 * 86400_000;
const iso = (at: number) => new Date(at).toISOString();
const ask = {
  askId: "d", projectId: "p", target: "b", requester: { kind: "agent", cutexSessionId: "a" },
  createdAt: iso(time - 100), updatedAt: iso(time), execution: "answered", answerId: "ans",
  attempt: { state: "answered", endedAt: iso(time - 50) }, answerPreview: "reply", title: "Do this",
} as AskSummary;
const note = { messageId: "m", toCutexSessionId: "b", sentAt: iso(time), deliveryKind: "note", body: "First. Full message" };
const page = (id: string, messages: unknown[] = [], nextCursor: string | null = null) => ({
  cutexSessionId: id, direction: "sent", messages, page: { nextCursor, hasMore: !!nextCursor },
});
const valid = () => true;
const api = (over: object = {}) => ({
  asks: vi.fn(async () => [ask]), busMessages: vi.fn(async (id: string) => page(id)), ...over,
}) as unknown as DaemonApi;

describe("project communications", () => {
  it("is only offered on the local owner's project", () => {
    const tabs = (host: string, flags = features) => projectPageTabs([], [], hasProjectComms(host, flags)).map(tabId);
    expect(tabs("local")).toContain("communications");
    expect(tabs("remote")).not.toContain("communications");
    expect(tabs("local", new Set([RESTRICTED_FEATURE]))).not.toContain("communications");
  });

  it("keeps the original text separate from the first sentence", () => {
    expect(firstSentence("写好了。第二行。")).toBe("写好了。…");
    expect(firstSentence(note.body)).toBe("First.…");
    expect(firstSentence("r1.2\n详情")).toBe("r1.2…");
    expect(busEvent(note, "a", members)?.text).toBe(note.body);
  });

  it("joins a note carrying a delegation line to that delegation: the delegation filter and its jump", async () => {
    const revision = { ...note, messageId: "r", body: "[delegation d · revision v2] from agent a\nOnly the legend." };
    const row = busEvent(revision, "a", members)!;
    expect(row.delegation).toMatchObject({ kind: "revision", askRef: "d", revision: "v2", text: "Only the legend." });
    const assignment = assignmentOf(ask, "p", members)!;
    expect(namedAsk(row, new Map([["d", assignment]]))).toBe("d");
    expect(namedAsk({ ...row, delegation: { ...row.delegation!, askRef: "other" } } as BusEvent, new Map<string, Assignment>([["d", assignment]]))).toBeUndefined();
    const reader = new CommunicationReader(api({ busMessages: vi.fn(async (id: string) => page(id, id === "a" ? [revision, note] : [])) }), "p", members, features);
    const { rows } = await reader.read(valid);
    const joined = rows.find(r => r.id === "bus:r")!;
    const plain = rows.find(r => r.id === "bus:m")!;
    expect(taskId(joined)).toBe("d");
    expect(matches(joined, "", "tasks", "d")).toBe(true);
    expect(matches(joined, "", "tasks", "")).toBe(true);
    expect(matches(plain, "", "tasks", "")).toBe(false);
    expect(matches(plain, "", "all", "d")).toBe(false);
  });

  // Review 12-30 P2: a short id two listed delegations share names neither; a note the other way (target → requester)
  // joins none; and a row is judged again when the list changes.
  const full = (tail: string) => "ask-98bbd6" + tail.padEnd(26, "0");
  const asked = (askId: string, title: string) => assignmentOf({ ...ask, askId, title } as AskSummary, "p", members)!;
  const revisionNote = (from: string, to: string) => busEvent({ ...note, messageId: "r", toCutexSessionId: to, body: "[delegation delegation-98bbd6 · revision v2] from agent x\nOnly the legend." }, from, members)!;

  it("a short id two listed delegations share joins neither", () => {
    const one = asked(full("aa"), "First");
    const two = asked(full("bb"), "Second");
    const row = revisionNote("a", "b");
    expect(namedAsk(row, new Map([[one.ask.askId, one]]))).toBe(one.ask.askId);
    expect(namedAsk(row, new Map([[one.ask.askId, one], [two.ask.askId, two]]))).toBeUndefined();
  });

  it("only a line from the delegation's requester to its target joins it", () => {
    const one = asked(full("aa"), "First");
    const list = new Map([[one.ask.askId, one]]);
    expect(namedAsk(revisionNote("a", "b"), list)).toBe(one.ask.askId);
    expect(namedAsk(revisionNote("b", "a"), list)).toBeUndefined();
    // The exact full id too.
    const exact = busEvent({ ...note, messageId: "e", toCutexSessionId: "a", body: `[delegation ${one.ask.askId} · revision v2] from agent b\nx` }, "b", members)!;
    expect(namedAsk(exact, list)).toBeUndefined();
  });

  it("judges a joined row again when a later delegation makes its short id ambiguous", async () => {
    const revision = { ...note, messageId: "r", body: "[delegation delegation-98bbd6 · revision v2] from agent a\nOnly the legend." };
    // The first page of delegations is full (32), so the next read grows it: the second page brings a delegation
    // sharing the short id.
    const fill = Array.from({ length: 31 }, (_, i) => ({ ...ask, askId: "other-" + i, answerId: null, createdAt: iso(time - 1000 - i) }));
    const asks = vi.fn(async ({ limit }: { limit: number }) => limit <= 32
      ? [{ ...ask, askId: full("aa"), answerId: null }, ...fill]
      : [{ ...ask, askId: full("aa"), answerId: null }, ...fill, { ...ask, askId: full("bb"), answerId: null, createdAt: iso(time - 5000) }]);
    const reader = new CommunicationReader(api({ asks, busMessages: vi.fn(async (id: string) => page(id, id === "a" ? [revision] : [])) }), "p", members, features);
    const first = await reader.read(valid);
    expect(taskId(first.rows.find(r => r.id === "bus:r")!)).toBe(full("aa"));
    const again = await reader.read(valid);
    expect(asks).toHaveBeenCalledTimes(2);
    const row = again.rows.find(r => r.id === "bus:r")!;
    expect(taskId(row)).toBeUndefined();
    expect(matches(row, "", "tasks", full("aa"))).toBe(false);
  });

  it("never guesses participants from names or message contents", () => {
    for (const change of [{ projectId: "q" }, { requester: { kind: "owner" } }, { remote: {} }, { target: "past" }])
      expect(assignmentOf({ ...ask, ...change } as AskSummary, "p", members)).toBeNull();
    for (const change of [{ toCutexSessionId: "other" }, { deliveryKind: "interrupt" }, { sentAt: "" }, { remote: {} }, { sourceKind: "service" }])
      expect(busEvent({ ...note, ...change }, "a", members)).toBeNull();
  });

  it("publishes a fast member's records without waiting for a slow member or the list of delegations", async () => {
    let finish!: () => void;
    const blocked = new Promise<void>(resolve => { finish = resolve; });
    const daemon = api({
      asks: async () => { await blocked; return [ask]; },
      busMessages: async (id: string) => {
        if (id === "b") await blocked;
        return page(id, id === "a" ? [note] : []);
      },
    });
    const reader = new CommunicationReader(daemon, "p", members, features);
    const preview = vi.fn();
    const request = reader.read(valid, undefined, preview);
    await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce());
    expect(preview.mock.calls[0]![0].rows).toMatchObject([{ id: "bus:m" }]);
    finish();
    expect((await request).rows.map(r => r.id)).toEqual(["ask:d", "answer:ans", "bus:m"]);
  });

  it("reads a single sent page per member, merges overlapping pages and has no fixed age limit", async () => {
    const old = { ...note, messageId: "old", sentAt: iso(since) };
    const busMessages = vi.fn(async (id: string, q: { cursor?: string }) => {
      if (id === "b") return page(id);
      if (!q.cursor) return page(id, [note], "page2");
      if (q.cursor === "page2") return page(id, [old, note], "page3");
      return page(id, [old]);
    });
    const daemon = api({ busMessages });
    const reader = new CommunicationReader(daemon, "p", members, features);
    const win = await reader.read(valid);
    expect(daemon.asks).toHaveBeenCalledWith({ project: "p", limit: 32, background: true });
    expect(busMessages).toHaveBeenCalledTimes(2);
    expect(win.rows.map(r => r.id)).toEqual(["ask:d", "answer:ans", "bus:m"]);
    expect(win.rows[1]).toMatchObject({ at: time - 50, from: "b", to: "a" });
    expect(win.rows.filter(r => matches(r, "b", "tasks", "d"))).toHaveLength(2);
    expect(win.rows.filter(r => matches(r, "z", "all", ""))).toHaveLength(0);
    const next = await reader.read(valid);
    expect(busMessages).toHaveBeenCalledWith("a", { direction: "sent", cursor: "page2", limit: 32 });
    expect(next.rows.map(r => r.id)).toEqual(["bus:old", "ask:d", "answer:ans", "bus:m"]);
    expect(next.earlier).toBe(since);
    await reader.read(valid, since + 1);
    expect(busMessages).toHaveBeenCalledTimes(3);
    expect((await reader.read(valid)).earlier).toBeNull();
    expect(busMessages).toHaveBeenCalledTimes(4);
    expect(daemon.asks).toHaveBeenCalledOnce();
  });

  it("grows the newest prefix only on demand, deduplicates and reports the actual cap", async () => {
    const limits: number[] = [];
    const daemon = api({ asks: async ({ limit }: { limit: number }) => {
      limits.push(limit);
      return Array.from({ length: limit }, (_, i) => ({ ...ask, askId: String(i), answerId: null, createdAt: iso(time - i) }));
    } });
    const reader = new CommunicationReader(daemon, "p", members, features);
    for (const n of [32, 64, 128, 256, 512, 1000]) {
      const result = await reader.read(valid);
      expect(result.rows).toHaveLength(n);
      expect(result.truncated).toBe(n === 1000);
      expect(result.earlier === null).toBe(n === 1000);
    }
    expect(limits).toEqual([32, 64, 128, 256, 512, 1000]);
  });

  it("defers older answer details and agenda pages when the first batch is full", async () => {
    const older = { ...ask, createdAt: iso(since - 100), updatedAt: iso(since - 10), attempt: null };
    const daemon = api({
      asks: async () => [older],
      ask: vi.fn(async () => ({ askId: "d", answer: { answerId: "ans", createdAt: iso(since - 50) } })),
      busMessages: async (id: string) => page(id, Array.from({ length: 32 }, (_, i) => ({ ...note, messageId: String(i) }))),
      agendas: vi.fn(async (_project, query) => ({ ok: true, value: query.cursor
        ? { items: [], nextCursor: null } : { items: [{ agendaId: "g", updatedAt: iso(since) }], nextCursor: "older" } })),
      agendaEvents: vi.fn(async () => ({ ok: true, value: { events: [] } })),
    });
    const reader = new CommunicationReader(daemon, "p", members, new Set([...features, PROJECT_AGENDAS_FEATURE]));
    await reader.read(valid, undefined, () => {});
    expect(daemon.ask).not.toHaveBeenCalled();
    expect(daemon.agendaEvents).not.toHaveBeenCalled();
    expect(daemon.agendas).toHaveBeenCalledOnce();
    expect((await reader.read(valid, -Infinity)).rows[1]?.at).toBe(since - 50);
    expect(daemon.agendas).toHaveBeenCalledTimes(2);
    expect(daemon.agendaEvents).toHaveBeenCalledOnce();
  });

  it("keeps independent agenda edits, never writes delegation updates or milestones as separate rows", async () => {
    const agenda = { agendaId: "g", title: "Agenda", updatedAt: iso(time) };
    const event = { seq: 8, kind: "attach", actor: "a", at: iso(time), askRef: { hostId: "here", askId: "d" } };
    const daemon = api({
      agendas: async () => ({ ok: true, value: { items: [agenda, { ...agenda, agendaId: "limited", limited: true }] } }),
      agendaEvents: vi.fn(async () => ({ ok: true, value: { events: [
        event, { ...event, seq: 9, kind: "delegationChanged", askRef: null },
        { ...event, seq: 10, kind: "delegationAccepted", milestone: "accepted" },
        { ...event, seq: 11, kind: "update", askRef: null },
      ] } })),
    });
    const win = await new CommunicationReader(daemon, "p", members, new Set([...features, PROJECT_AGENDAS_FEATURE])).read(valid);
    expect(daemon.agendaEvents).toHaveBeenCalledOnce();
    expect(win.rows.map(r => r.kind)).toEqual(["assignment", "result", "agenda"]);
    expect(matches(win.rows[2]!, "a", "agenda", "")).toBe(true);
    expect(matches(win.rows[2]!, "b", "agenda", "")).toBe(false);
  });

  it("keeps partial results and reports failed reads and invalid cursors across batches", async () => {
    const daemon = api({ busMessages: async (id: string) => {
      if (id === "a") throw Error("access_refused");
      return page(id, [], "again");
    } });
    const reader = new CommunicationReader(daemon, "p", members, features);
    await reader.read(valid);
    const win = await reader.read(valid);
    expect(win.issues.sort()).toEqual(["access_refused", "history_cursor_repeated"]);
    expect(win.rows).toHaveLength(2);
  });

  it("bounds concurrency and stops previews and later reads after a host or roster change", async () => {
    const ids = new Set(["a", "b", "c", "d", "e", "f"]);
    let alive = true;
    const daemon = api({ asks: async () => { await Promise.resolve(); alive = false; return []; } });
    const show = vi.fn();
    await new CommunicationReader(daemon, "p", ids, features).read(() => alive, undefined, show);
    expect(daemon.busMessages).toHaveBeenCalledTimes(3);
    expect(show).not.toHaveBeenCalled();
  });

  it("reads only the requested brief and never splices a replacement answer into earlier text", async () => {
    const a = assignmentOf(ask, "p", members)!;
    const result: Result = { ...a, kind: "result", answerId: "ans" };
    const first = { askId: "d", answerId: "ans", revision: 1, cursor: 0, nextCursor: 3, text: "abc" };
    const daemon = api({
      ask: async () => ({ askId: "d", targetCutexSessionId: "b", body: { text: "short", textArtifact: "file" } }),
      artifact: async () => ({ encoding: "utf8", content: "full brief" }),
      askAnswer: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce({ ...first, cursor: 3, nextCursor: null, text: "def" })
        .mockResolvedValueOnce({ ...first, cursor: 3, nextCursor: null, revision: 2 })
        .mockResolvedValueOnce({ ...first, answerId: "new" }),
    });
    expect(await original(daemon, a, valid)).toEqual({ text: "full brief" });
    const chunk = await original(daemon, result, valid);
    expect((await original(daemon, result, valid, chunk!))?.text).toBe("abcdef");
    expect(await original(daemon, result, valid, chunk!)).toBeNull();
    expect(await original(daemon, result, valid)).toBeNull();
  });
});

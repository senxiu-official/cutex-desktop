// 构筑 (Loadout), main side (main/workModesApi.ts, shared/workModes.ts): fixed routes, bodies rebuilt from known fields,
// checked values only, parsed replies with unknown codes kept raw and unknown counts null; daemon.ts sends nothing to a
// host without `workModesV1`.
import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { workModesApi } from "../src/main/workModesApi";
import { readDetail, readHead, readTraffic, type Command, type Policy, type Preview } from "../src/shared/workModes";

const head = { scope: { host: "HOST-A", project: "cutex-e" }, revision: 4, active: 2, roster: 12, directorEpoch: 3, activeName: "发版", phase: "active", pending: 0, sealed: null, binding: "current", reason: null, seq: "s9" };
const fence = { expectedRevision: 4, expectedRoster: 12, expectedDirectorEpoch: 3 };
const policy: Policy = {
  schema: 1, id: "release", name: "发版", nodes: [{ subject: { session: "cutex.a" }, state: "focus" }],
  rules: [{ id: "quiet", name: "静默留言", enabled: true, direction: "receive", source: "any", target: "any", priority: 20, order: 0, when: { channels: ["wakeTell"] }, then: { wake: "quiet" } }],
};

function client(reply: unknown | Error) {
  const request = vi.fn(async (..._args: unknown[]) => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { request, api: workModesApi({ request } as never) };
}

describe("workModesApi routes", () => {
  it("reads the head and loadouts on the fixed route with cursor and limit", async () => {
    const { request, api } = client({ head, modes: { items: [{ id: "release", name: "发版", version: 3, at: "2026-12-18T00:00:00Z", active: false }], nextCursor: null } });
    const r = await api.workModesList("cutex-e.项目", { cursor: "c1", limit: 10 });
    expect(r).toMatchObject({ ok: true, value: { head: { phase: "active", sealed: null }, modes: { items: [{ id: "release" }] } } });
    expect(request).toHaveBeenCalledWith("GET", "/v2/projects/cutex-e.%E9%A1%B9%E7%9B%AE/work-modes", { query: { cursor: "c1", limit: "10" } });
  });

  it("history, one version, isolation, traffic, reason and cards use their own fixed paths", async () => {
    const { request, api } = client({});
    await api.workModesHistory("p", { before: 7, limit: 5 });
    await api.workModesDetail("p", 3);
    await api.workModesIsolation("p", { state: "sealed", sessionId: "cutex.a" });
    await api.workModesTraffic("p", { after: "s1", direction: "send", disposition: "held" });
    await api.workModesReason("p", "ev/1");
    await api.workModesCards("p", { state: "open" });
    expect(request.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([
      ["GET", "/v2/projects/p/work-modes/history", { query: { before: "7", limit: "5" } }],
      ["GET", "/v2/projects/p/work-modes/versions/3", undefined],
      ["GET", "/v2/projects/p/work-modes/isolation", { query: { state: "sealed", sessionId: "cutex.a" } }],
      ["GET", "/v2/projects/p/work-modes/traffic", { query: { after: "s1", disposition: "held", direction: "send" } }],
      ["GET", "/v2/projects/p/work-modes/traffic/ev%2F1", undefined],
      ["GET", "/v2/projects/p/work-modes/cards", { query: { state: "open" } }],
    ]);
  });

  it("posts a change with the known fields only; unknown fields are dropped before they leave main", async () => {
    const { request, api } = client({ receipt: { ...head, actor: "owner", at: "2026-12-18T00:00:00Z", actionId: "a1" }, head, replayed: false });
    const extra = { ...policy, sneaky: 1, rules: [{ ...policy.rules[0], script: "x" }] } as unknown as Policy;
    const r = await api.workModesChange("p", { ...fence, actionId: "a1", change: { save: extra }, extra: true } as unknown as Command);
    expect(r).toMatchObject({ ok: true, value: { replayed: false, receipt: { actionId: "a1" } } });
    expect(request).toHaveBeenCalledWith("POST", "/v2/projects/p/work-modes/changes", { body: { ...fence, actionId: "a1", change: { save: policy } } });
    await api.workModesChange("p", { ...fence, actionId: "a2", change: "disable" });
    await api.workModesChange("p", { ...fence, expectedDirectorEpoch: null, actionId: "a3", change: { activate: { version: 2 } } });
    expect(request.mock.calls.slice(1).map((c) => (c[2] as { body: unknown }).body)).toEqual([
      { ...fence, actionId: "a2", change: "disable" },
      { ...fence, expectedDirectorEpoch: null, actionId: "a3", change: { activate: { version: 2 } } },
    ]);
  });

  it("previews, resolves and acts with checked bodies", async () => {
    const { request, api } = client({});
    const sample = { key: "k1", source: { host: "h", session: "a" }, target: { host: "h", session: "b" }, channel: "delegate", address: "explicit", hypothetical: { availability: "busy", queued: 1 } } as const;
    await api.workModesPreview("p", { ...fence, candidate: { draft: policy }, samples: [sample, { key: "k2", eventId: "ev-1" }] });
    await api.workModesResolve("p", { ...fence, actionId: "r1", items: [{ id: "i1", expectedItemRevision: 1, action: "restore" }] });
    await api.workModesAct("p", "card 1", { ...fence, actionId: "c1", expectedCardRevision: 2, expectedGeneration: 1, action: "assign", target: { host: "h", session: "b" } });
    expect(request.mock.calls.map((c) => c[1])).toEqual(["/v2/projects/p/work-modes/preview", "/v2/projects/p/work-modes/isolation/resolve", "/v2/projects/p/work-modes/cards/card%201/actions"]);
    expect((request.mock.calls[0]![2] as { body: Preview }).body.samples).toEqual([sample, { key: "k2", eventId: "ev-1" }]);
  });

  it("refuses malformed requests without calling the host", async () => {
    const { request, api } = client({});
    const sample = (key: string) => ({ key, source: { host: "h", session: "a" }, target: { host: "h", session: "b" }, channel: "delegate" as const, address: "explicit" as const });
    for (const r of [
      await api.workModesList("../x"),
      await api.workModesList("p", { limit: 51 }),
      await api.workModesList("p", { cursor: "x".repeat(3000) }),
      await api.workModesHistory("p", { before: -1 }),
      await api.workModesDetail("p", 1.5),
      await api.workModesChange("p", { ...fence, actionId: " a", change: "disable" }),
      await api.workModesChange("p", { ...fence, expectedRevision: -1, actionId: "a", change: "disable" }),
      await api.workModesChange("p", { ...fence, actionId: "a", change: { save: { ...policy, schema: 2 as 1 } } }),
      await api.workModesChange("p", { ...fence, actionId: "a", change: { save: { ...policy, rules: [{ ...policy.rules[0]!, when: { channels: ["teleport" as never] } }] } } }),
      await api.workModesChange("p", { ...fence, actionId: "a", change: { save: { ...policy, rules: [{ ...policy.rules[0]!, priority: 2 ** 31 }] } } }),
      await api.workModesChange("p", { ...fence, actionId: "a", change: "enable" as never }),
      await api.workModesPreview("p", { ...fence, candidate: "current", samples: [sample("k"), sample("k")] }),
      await api.workModesPreview("p", { ...fence, candidate: "current", samples: Array.from({ length: 257 }, (_, i) => sample(`k${i}`)) }),
      await api.workModesTraffic("p", { after: "s1", cursor: "c1" }),
      await api.workModesTraffic("p", { direction: "both" as never }),
      await api.workModesResolve("p", { ...fence, actionId: "r", items: [] }),
      await api.workModesResolve("p", { ...fence, actionId: "r", items: Array.from({ length: 51 }, (_, i) => ({ id: `i${i}`, expectedItemRevision: 1, action: "keep" as const })) }),
      await api.workModesResolve("p", { ...fence, actionId: "r", items: [{ id: "i", expectedItemRevision: 1, action: "delete" as never }] }),
      await api.workModesAct("p", "c", { ...fence, actionId: "c", expectedCardRevision: 1, expectedGeneration: 1, action: "assign" }),
      await api.workModesAct("p", "c", { ...fence, actionId: "c", expectedCardRevision: 1, expectedGeneration: 1, action: "reject", until: "2026-12-19T00:00:00Z" }),
    ]) expect(r).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the host's code, message and details; an unreadable reply is invalid_reply", async () => {
    const conflict = new CutexApiError(409, "revision_conflict", "the loadout changed", false, { revision: 5 });
    expect(await client(conflict).api.workModesList("p")).toEqual({ ok: false, code: "revision_conflict", message: "the loadout changed", details: { revision: 5 } });
    expect(await client(new CutexApiError(400, "brand_new_code", "new")).api.workModesDetail("p", 1)).toMatchObject({ ok: false, code: "brand_new_code" });
    expect(await client({ head: { nope: 1 } }).api.workModesList("p")).toMatchObject({ ok: false, code: "invalid_reply" });
  });
});

describe("workModes readers", () => {
  it("an unknown count is null, never 0; an unknown phase or binding stays raw", () => {
    const h = readHead({ ...head, pending: undefined, sealed: "3", phase: "draining", binding: "migrating" });
    expect(h).toMatchObject({ pending: null, sealed: null, phase: "draining", binding: "migrating" });
    expect(readHead({ ...head, directorEpoch: null })).toMatchObject({ directorEpoch: null });
    expect(readHead({ ...head, revision: -1 })).toBeNull();
  });

  it("a version with fields this version does not know is read but marked (never re-saved trimmed)", () => {
    const receipt = { ...head, actor: "owner", at: "2026-12-18T00:00:00Z", actionId: "a" };
    const d = readDetail({ receipt, command: { ...fence, actionId: "a", change: { save: { ...policy, quietHours: { from: "23:00" }, rules: [{ ...policy.rules[0], when: { channels: ["wakeTell", "hologram"] } }] } } } });
    expect(d?.command).not.toBeNull();
    expect(d?.unread).toEqual(["policy.quietHours", "rules[0].when.channels[1]"]);
    expect(readDetail({ receipt, command: { ...fence, actionId: "a", change: { save: policy } } })?.unread).toEqual([]);
    expect(readDetail({ receipt, command: { ...fence, actionId: "a", change: { teleport: 1 } } })).toMatchObject({ command: null, unread: ["command.change"] });
  });

  it("traffic keeps a gap and an unknown count set as null", () => {
    expect(readTraffic({ items: [], nextCursor: null, seq: "9", gap: true, counts: null })).toMatchObject({ gap: true, counts: null });
    expect(readTraffic({ items: [], nextCursor: null, seq: "9", gap: false })).toMatchObject({ counts: null });
  });
});

// Review 2026-12-19 (G0 P2): a path parameter stays one segment once the URL is built; every write body is size-checked.
describe("workModesApi path segments and body size", () => {
  it("refuses dot segments for the project, event and card without asking", async () => {
    const { request, api } = client({});
    for (const id of [".", ".."]) {
      expect(await api.workModesList(id)).toMatchObject({ ok: false, code: "bad_request" });
      expect(await api.workModesReason("p", id)).toMatchObject({ ok: false, code: "bad_request" });
      expect(await api.workModesAct("p", id, { ...fence, actionId: "a", expectedCardRevision: 1, expectedGeneration: 1, action: "reject" } as never)).toMatchObject({ ok: false, code: "bad_request" });
    }
    expect(request).not.toHaveBeenCalled();
    // A dotted id that is not a dot segment still passes as one encoded segment.
    await api.workModesReason("p", "ev.1");
    expect(request.mock.calls[0]![1]).toBe("/v2/projects/p/work-modes/traffic/ev.1");
    expect(new URL(request.mock.calls[0]![1] as string, "https://fixture.invalid/").pathname).toBe("/v2/projects/p/work-modes/traffic/ev.1");
  });

  it("a preview body of exactly 600 KiB goes; one byte more stops in main", async () => {
    const { WORK_MODE_CHANNELS, previewBody } = await import("../src/shared/workModes");
    const { api, request } = client({ head, impact: {}, simulated: true, results: [] });
    const samples = Array.from({ length: 240 }, (_, i) => ({ key: `k${i}`, source: { host: "h", session: "a" }, target: { host: "h", session: "b" }, channel: WORK_MODE_CHANNELS[0]!, address: "explicit" as const, tags: Array.from({ length: 22 }, (_, n) => `测试${"x".repeat(89)}${n}`) }));
    const body = { ...fence, candidate: "current" as const, samples };
    const bytes = () => Buffer.byteLength(JSON.stringify(previewBody(body)));
    let n = 600 * 1024 - bytes();
    for (const s of samples) for (let i = 0; i < s.tags.length && n > 0; i++) { const len = Math.min(50, n); s.tags[i] += "y".repeat(len); n -= len; }
    expect(bytes()).toBe(614400);
    await api.workModesPreview("p", body);
    expect(request).toHaveBeenCalledTimes(1);
    samples[0]!.tags[0] += "x";
    expect(bytes()).toBe(614401);
    expect(await api.workModesPreview("p", body)).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

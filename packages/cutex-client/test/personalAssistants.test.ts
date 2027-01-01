import { describe, expect, it, vi } from "vitest";
import { CutexApiError, CutexClient, personalAssistantsApi } from "../src/index";
import { PA_PARITY_DEFAULTS, paUpdateBody, readPaList, readPaView } from "../src/personalAssistants";
import { mergePaProjectActions, type PaProjectAction } from "../src/personalAssistantsPhase1";

function fixture(reply: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(reply, { status }));
  const client = new CutexClient({ baseUrl: "http://phone-host:1234", token: "fixture" }, { fetch });
  return { api: personalAssistantsApi(client), fetch };
}

describe("personal assistant routes on a paired host", () => {
  it("reads an encoded assistant path and parses request pagination", async () => {
    const { api, fetch } = fixture({ items: [{ id: "request-2", revision: 3, state: "queued" }], nextCursor: 2 });
    await expect(api.paRequests("pa:1", { cursor: 7, state: "queued", limit: 4 })).resolves.toMatchObject({
      items: [{ id: "request-2", state: "queued", director: { sessionId: null, epoch: 0 } }], nextCursor: 2,
    });
    const [input, init] = fetch.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe("http://phone-host:1234/v2/personal-assistants/pa%3A1/requests");
    expect(Object.fromEntries(url.searchParams)).toEqual({ cursor: "7", state: "queued", limit: "4" });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture");
  });

  it("sends checked owner decisions and preserves the permission refusal", async () => {
    const { api, fetch } = fixture({ error: { code: "assistant_owner_required", message: "full scope required" } }, 403);
    const base = { actionId: "action-1", expectedRevision: 2 };
    const confirm = { ...base, expectedAssistantRevision: 4, director: { sessionId: "s", epoch: 1 } };
    for (const operation of [
      () => api.paConfirm("pa", "r:1", confirm),
      () => api.paCancel("pa", "r:1", confirm),
    ]) {
      const error = await operation().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CutexApiError);
      expect(error).toMatchObject({ status: 403, code: "assistant_owner_required" });
    }
    expect(fetch.mock.calls.map(([input, init]) => [
      new URL(String(input)).pathname, init?.method, JSON.parse(String(init?.body)),
    ])).toEqual([
      ["/v2/personal-assistants/pa/requests/r%3A1/confirm", "POST", confirm],
      ["/v2/personal-assistants/pa/requests/r%3A1/cancel", "POST", base],
    ]);
  });

  it("rejects invalid IDs before transport and rejects malformed replies", async () => {
    const { api, fetch } = fixture({ items: [{ id: "request-2" }] });
    await expect(api.paRequest("pa", "..")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    await expect(api.paRequests("pa")).rejects.toThrow();
  });

  it("saves only the 12 action switches on the existing revisioned PATCH", async () => {
    const agent = { id: "pa-1", revision: 8, config: {}, grants: {}, enabled: true };
    const parity = { ...PA_PARITY_DEFAULTS, memoWrite: true };
    const { api, fetch } = fixture({ assistant: { ...agent, parity } });
    const input = { actionId: "pa-parity-1", expectedRevision: 7, change: { kind: "parity" as const, parity } };
    await expect(api.paUpdate(agent.id, input)).resolves.toMatchObject({ assistant: { revision: 8, parity } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe("/v2/personal-assistants/pa-1");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual(input);

    const { memberPause, ...missing } = parity;
    for (const invalid of [missing, { ...parity, memberPause: "true" }, { ...parity, fullOwner: true }, null, []]) {
      await expect(api.paUpdate(agent.id, { ...input, change: { kind: "parity", parity: invalid as never } })).rejects.toThrow("invalid parity");
    }
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the saved switches in list and detail and leaves older or incomplete views readable", () => {
    const agent = { id: "pa-1", revision: 8, config: {}, grants: {}, enabled: true };
    const parity = { ...PA_PARITY_DEFAULTS, memberContact: false, upgradeRead: true };
    expect(readPaList({ items: [{ ...agent, parity }] }).items[0]?.parity).toEqual(parity);
    expect(readPaView({ assistant: { ...agent, parity } }).assistant.parity).toEqual(parity);
    expect(readPaList({ items: [agent] }).items[0]).not.toHaveProperty("parity");
    expect(readPaView({ assistant: { ...agent, parity: { ...parity, upgradeRead: null } } }).assistant).not.toHaveProperty("parity");
  });

  it("r307: saves the complete project creation policy; a duplicate root or an unknown key never leaves", () => {
    const body = (policy: unknown) => paUpdateBody({ actionId: "a1", expectedRevision: 4, change: { kind: "projectCreation", policy } as never });
    expect(body({ autoConfirm: false, allowedWorkspaceRoots: ["D:\Projects"], defaultProjectRoot: null }).change)
      .toEqual({ kind: "projectCreation", policy: { autoConfirm: false, allowedWorkspaceRoots: ["D:\Projects"], defaultProjectRoot: null } });
    expect(body({ autoConfirm: true, allowedWorkspaceRoots: [] }).change).toEqual({ kind: "projectCreation", policy: { autoConfirm: true, allowedWorkspaceRoots: [] } });
    expect(() => body({ autoConfirm: false, allowedWorkspaceRoots: ["/a", "/a"] })).toThrow();
    expect(() => body({ autoConfirm: false, allowedWorkspaceRoots: [], extra: 1 })).toThrow();
    expect(() => body({ autoConfirm: "yes", allowedWorkspaceRoots: [] })).toThrow();
    expect(() => body({ autoConfirm: false, allowedWorkspaceRoots: [], defaultProjectRoot: 3 })).toThrow();
  });

  it("quota access: every account but the unticked ones, or an explicit list; bad lists never leave", () => {
    const body = (change: unknown) => paUpdateBody({ actionId: "a1", expectedRevision: 4, change: change as never }).change;
    expect(body({ kind: "profileAccessAll", excludedProfileIds: ["p2"] })).toEqual({ kind: "profileAccessAll", excludedProfileIds: ["p2"] });
    expect(body({ kind: "profileAccessAll", excludedProfileIds: [] })).toEqual({ kind: "profileAccessAll", excludedProfileIds: [] });
    expect(body({ kind: "profileAccess", policy: { profileIds: ["p1"] } })).toEqual({ kind: "profileAccess", policy: { profileIds: ["p1"] } });
    expect(() => body({ kind: "profileAccessAll", excludedProfileIds: ["p", "p"] })).toThrow();
    expect(() => body({ kind: "profileAccessAll", excludedProfileIds: [" "] })).toThrow();
    expect(() => body({ kind: "profileAccessAll" })).toThrow();
    expect(() => body({ kind: "profileAccess", policy: { profileIds: Array.from({ length: 33 }, (_, i) => `p${i}`) } })).toThrow();
    expect(() => body({ kind: "profileAccess", policy: { profileIds: [], extra: 1 } })).toThrow();
  });

  it("quota access: reads cutex's explicit map, the exclusions, or nothing (every account)", () => {
    const view = (more: Record<string, unknown>) => readPaView({ assistant: { id: "pa", revision: 1, config: { name: "A" }, grants: { tier: "coordinator" }, enabled: true, ...more } }).assistant.profileAccess;
    expect(view({})).toBeUndefined();
    expect(view({ profileAccessExcluded: ["p2", 3] })).toEqual({ mode: "all", excludedProfileIds: ["p2"] });
    expect(view({ profileAccess: { profiles: { p1: "binding" } }, profileAccessExcluded: ["p2"] })).toEqual({ mode: "selected", profileIds: ["p1"] });
  });

  it("keeps action switches and both quota modes independent across owner PATCHes", async () => {
    const assistant = { id: "pa-1", revision: 7, config: {}, grants: {}, enabled: true };
    const explicit = { profiles: { p1: { binding: "opaque" } } };
    const initial = {
      ...assistant, parity: { ...PA_PARITY_DEFAULTS, futureAction: true }, profileAccess: explicit, futureField: true,
    };
    const { api, fetch } = fixture({ assistant: initial });
    const onWire = (value: Record<string, unknown>) => Response.json({ assistant: value });
    const initialView = (await api.paGet(assistant.id)).assistant;
    expect(initialView.parity).toEqual(PA_PARITY_DEFAULTS);
    expect(initialView.profileAccess).toEqual({ mode: "selected", profileIds: ["p1"] });
    expect(initialView).not.toHaveProperty("futureField");

    const parity = { ...initialView.parity!, memoWrite: true };
    const savedParity = { ...parity, futureAction: true };
    fetch.mockResolvedValueOnce(onWire({ ...initial, revision: 8, parity: savedParity }));
    const actionUpdate = { actionId: "switch-1", expectedRevision: initialView.revision, change: { kind: "parity" as const, parity } };
    const afterAction = (await api.paUpdate(assistant.id, actionUpdate)).assistant;
    expect(afterAction).toMatchObject({ revision: 8, parity, profileAccess: initialView.profileAccess });

    const excludedProfileIds = ["p2", "p-unlisted"];
    const exclusionUpdate = { actionId: "quota-1", expectedRevision: afterAction.revision, change: { kind: "profileAccessAll" as const, excludedProfileIds } };
    fetch.mockResolvedValueOnce(onWire({ ...assistant, revision: 9, parity: savedParity, profileAccessExcluded: excludedProfileIds }));
    const afterExclusions = (await api.paUpdate(assistant.id, exclusionUpdate)).assistant;
    expect(afterExclusions).toMatchObject({ revision: 9, parity, profileAccess: { mode: "all", excludedProfileIds } });

    const selectedUpdate = { actionId: "quota-2", expectedRevision: afterExclusions.revision, change: { kind: "profileAccess" as const, policy: { profileIds: ["p1"] } } };
    fetch.mockResolvedValueOnce(onWire({ ...assistant, revision: 10, parity: savedParity, profileAccess: explicit }));
    const afterSelected = (await api.paUpdate(assistant.id, selectedUpdate)).assistant;
    expect(afterSelected).toMatchObject({ revision: 10, parity, profileAccess: initialView.profileAccess });

    expect(fetch.mock.calls.slice(1).map(([url, init]) => [
      new URL(String(url)).pathname, init?.method, JSON.parse(String(init?.body)),
    ])).toEqual([actionUpdate, exclusionUpdate, selectedUpdate].map(body => ["/v2/personal-assistants/pa-1", "PATCH", body]));

    const older = readPaList({ items: [{ ...assistant, profileAccess: explicit }] }).items[0];
    expect(older?.profileAccess).toEqual(initialView.profileAccess);
    expect(older).not.toHaveProperty("parity");
  });

  it("r307: one receipt per action over moving pages; completed wins over an earlier blocked", () => {
    const item = (actionId: string, state: string, at: string, more: Partial<PaProjectAction> = {}): PaProjectAction => ({
      actionId, state, projectRef: { instanceId: "i", projectId: actionId }, operation: "createProject", result: null, committedAt: "2026-12-01T01:00:00Z",
      actor: { assistantId: "pa", cutexSessionId: null, assistantRevision: null }, ownerActionRequired: false, updatedAt: at, ...more });
    const page1 = [item("a", "blocked", "2026-12-01T02:00:00Z", { reason: "project_workspace_changed" }), item("b", "pending", "2026-12-01T01:30:00Z")];
    const page2 = [item("c", "completed", "2026-12-01T00:30:00Z"), item("a", "completed", "2026-12-01T01:59:00Z")];
    const merged = mergePaProjectActions([...page1, ...page2]);
    expect(merged.map((x) => [x.actionId, x.state])).toEqual([["a", "completed"], ["b", "pending"], ["c", "completed"]]);
    // A completed receipt read first is not replaced by a later blocked one either.
    expect(mergePaProjectActions([...page2, ...page1]).find((x) => x.actionId === "a")!.state).toBe("completed");
    // Neither completed: the one changed last.
    expect(mergePaProjectActions([item("d", "blocked", "2026-12-01T03:00:00Z"), item("d", "pending", "2026-12-01T02:00:00Z")])[0]!.state).toBe("blocked");
  });
});

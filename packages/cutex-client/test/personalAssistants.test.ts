import { describe, expect, it, vi } from "vitest";
import { CutexApiError, CutexClient, personalAssistantsApi } from "../src/index";
import { paUpdateBody } from "../src/personalAssistants";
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

// 成员请示, main side (main/memberRequestsApi.ts): fixed routes and checked values only, parsed replies, the host's code kept.
import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { memberRequestsApi } from "../src/main/memberRequestsApi";

const page = { projectId: "cutex-e", settings: { enabled: true, revision: 1 }, director: null, items: [], nextCursor: null };

function client(reply: unknown | Error) {
  const request = vi.fn(async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { request, api: memberRequestsApi({ request } as never) };
}

describe("memberRequestsApi", () => {
  it("reads a project's list on the fixed route with state and cursor", async () => {
    const { request, api } = client(page);
    expect(await api.memberRequests("cutex-e", { state: "all", cursor: "c1" })).toEqual({ ok: true, value: page });
    expect(request).toHaveBeenCalledWith("GET", "/v2/projects/cutex-e/member-requests", { query: { state: "all", cursor: "c1" } });
    await api.memberRequests("cutex-e");
    expect(request).toHaveBeenLastCalledWith("GET", "/v2/projects/cutex-e/member-requests", { query: {} });
  });

  it("writes the switch with enabled and expectedRevision only", async () => {
    const { request, api } = client({ settings: { enabled: false, revision: 2 } });
    expect(await api.setMemberRequestsEnabled("cutex-e", { enabled: false, expectedRevision: 1 })).toEqual({ ok: true, value: { enabled: false, revision: 2 } });
    expect(request).toHaveBeenCalledWith("PATCH", "/v2/projects/cutex-e/member-requests/settings", { body: { enabled: false, expectedRevision: 1 } });
  });

  it("refuses paths, bad states, bad revisions without calling the host", async () => {
    const { request, api } = client(page);
    for (const r of [
      await api.memberRequests("../x"),
      await api.memberRequests("p", { state: "closed" as never }),
      await api.memberRequests("p", { cursor: "x".repeat(3000) }),
      await api.setMemberRequestsEnabled("p", { enabled: "yes" as never, expectedRevision: 0 }),
      await api.setMemberRequestsEnabled("p", { enabled: true, expectedRevision: -1 }),
    ]) expect(r).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the host's refusal code; an unreadable reply is invalid_reply", async () => {
    const conflict = new CutexApiError(409, "revision_conflict", "The request has changed.");
    expect(await client(conflict).api.setMemberRequestsEnabled("p", { enabled: true, expectedRevision: 0 })).toMatchObject({ ok: false, code: "revision_conflict", message: "The request has changed." });
    expect(await client({ nope: 1 }).api.memberRequests("p")).toMatchObject({ ok: false, code: "invalid_reply" });
  });
});

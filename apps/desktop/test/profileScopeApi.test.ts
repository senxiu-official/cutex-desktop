// 项目可用 Profile, main side (main/profileScopeApi.ts) and the shared reader (cutex-client/profileScope): the fixed route,
// checked values only, the whole setting written, the host's code kept; missing fields read as their defaults.
import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { checkProjectProfileScopeWrite, profileInScope, readProjectProfileScope, scopeDefaultValid } from "@cutex-desktop/cutex-client/profileScope";
import { toolErrorCode } from "@cutex-desktop/cutex-client/toolRows";
import { profileScopeApi } from "../src/main/profileScopeApi";

const view = { revision: 4, allowedProfileIds: ["gamma", "pro"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: ["alden"] };

function client(reply: unknown | Error) {
  const request = vi.fn(async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { request, api: profileScopeApi({ request } as never) };
}

describe("profileScopeApi", () => {
  it("reads and writes the whole setting on the fixed route", async () => {
    const { request, api } = client(view);
    expect(await api.projectProfileScope("cutex-e")).toEqual({ ok: true, value: { ...view, ultrafastPolicies: {} } });
    expect(request).toHaveBeenCalledWith("GET", "/v2/projects/cutex-e/profile-scope");
    await api.setProjectProfileScope("cutex-e", { expectedRevision: 4, allowedProfileIds: ["pro", "pro"], defaultProfileId: null });
    expect(request).toHaveBeenLastCalledWith("PUT", "/v2/projects/cutex-e/profile-scope", { body: { expectedRevision: 4, allowedProfileIds: ["pro"], defaultProfileId: null } });
  });

  it("refuses paths and bad values without calling the host", async () => {
    const { request, api } = client(view);
    for (const r of [
      await api.projectProfileScope("../x"),
      await api.setProjectProfileScope("p", { expectedRevision: -1, allowedProfileIds: [], defaultProfileId: null }),
      await api.setProjectProfileScope("p", { expectedRevision: 0, allowedProfileIds: [3] as never, defaultProfileId: null }),
      await api.setProjectProfileScope("p", { expectedRevision: 0, allowedProfileIds: [], defaultProfileId: 7 as never }),
    ]) expect(r).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the host's refusal code; an unreadable reply is invalid_reply", async () => {
    const conflict = new CutexApiError(409, "project_profile_scope_revision_conflict", "The scope changed.");
    expect(await client(conflict).api.setProjectProfileScope("p", { expectedRevision: 0, allowedProfileIds: [], defaultProfileId: null })).toMatchObject({ ok: false, code: "project_profile_scope_revision_conflict", message: "The scope changed." });
    expect(await client({ revision: "x" }).api.projectProfileScope("p")).toMatchObject({ ok: false, code: "invalid_reply" });
  });
});

describe("cutex-client profileScope", () => {
  it("reads missing fields as 0 / [] / null / []", () => {
    expect(readProjectProfileScope({})).toEqual({ revision: 0, allowedProfileIds: [], defaultProfileId: null, outOfScopeMemberSessionIds: [], ultrafastPolicies: {} });
    expect(readProjectProfileScope({ allowedProfileIds: "gamma" })).toBeNull();
    expect(readProjectProfileScope(null)).toBeNull();
  });

  it("an empty list limits nothing; a default must come from a non-empty list", () => {
    expect(profileInScope({ allowedProfileIds: [] }, "any")).toBe(true);
    expect(profileInScope({ allowedProfileIds: ["gamma"] }, "pro")).toBe(false);
    expect(scopeDefaultValid([], "pro")).toBe(true);
    expect(scopeDefaultValid(["gamma"], "pro")).toBe(false);
    expect(scopeDefaultValid(["gamma"], null)).toBe(true);
    expect(checkProjectProfileScopeWrite({ expectedRevision: 1, allowedProfileIds: ["a"], defaultProfileId: "" })).toBeNull();
  });

  it("the refusal codes have words (the conflict reads as the shared revision conflict)", () => {
    expect(toolErrorCode("project_profile_out_of_scope", null)?.code).toBe("project_profile_out_of_scope");
    expect(toolErrorCode("project_profile_scope_revision_conflict", null)?.code).toBe("revision_conflict");
  });
});

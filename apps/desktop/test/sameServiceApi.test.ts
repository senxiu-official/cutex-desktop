import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { sameServiceApi } from "../src/main/sameServiceApi";
import { SAME_SERVICE_FEATURE, validSwitchGroupName, type SwitchGroupWrite } from "../src/shared/sameService";
import { OWNER_ONLY_CAPABILITIES } from "../src/shared/users";

const snapshot = { revision: 4, groups: [{ id: "group", name: "GPT", profileIds: ["first", "second"] }] };
const preview = {
  previewId: "review", expiresAt: "2030-01-01T00:00:00Z", sourceProfileId: "first", targetProfileId: "second", targetModel: "model",
  sessionRevision: 45, targetEndpoint: "https://api.example.com:8443", when: "afterTurn",
  boundary: { throughTurnId: null, waitingForTurnId: "turn-2" }, context: { coverage: "unknown", cache: "cold" },
};
const scheduled = {
  actionId: "action", cutexSessionId: "member", nativeThreadId: "thread", sourceProfileId: "first", targetProfileId: "second",
  status: "scheduled", effectiveProfileId: "first", throughTurnId: null, failure: null,
};

function fixture(value: unknown) {
  const request = vi.fn().mockResolvedValue(value);
  return { api: sameServiceApi({ request } as never), request };
}

describe("same-service host contract", () => {
  it("reads and edits owner groups by ID and revision, not by display name", async () => {
    expect(OWNER_ONLY_CAPABILITIES).toContain(SAME_SERVICE_FEATURE);
    const { api, request } = fixture(snapshot);
    expect(await api.profileSwitchGroups()).toEqual({ ok: true, value: snapshot });
    expect(request.mock.calls[0]?.slice(0, 2)).toEqual(["GET", "/v2/profile-switch-groups"]);
    const operations: SwitchGroupWrite["operation"][] = [{ kind: "create", name: "GPT", profileIds: [] }, { kind: "update", ...snapshot.groups[0]! }, { kind: "delete", id: "group" }];
    for (const operation of operations) {
      const write = { actionId: "unique", expectedRevision: 4, operation: { ...operation } };
      await api.changeProfileSwitchGroup(write);
      expect(request).toHaveBeenLastCalledWith("POST", "/v2/profile-switch-groups", { body: write });
    }
    request.mockRejectedValueOnce(new CutexApiError(409, "revision_conflict", "changed"));
    expect(await api.profileSwitchGroups()).toMatchObject({ ok: false, code: "revision_conflict" });
  });

  it("counts Unicode characters and rejects empty names, duplicate IDs and non-segment paths before transport", async () => {
    expect(validSwitchGroupName("🐨".repeat(128))).toBe(true);
    for (const invalid of ["\n", "a\tb", " ", "🐨".repeat(129)]) expect(validSwitchGroupName(invalid)).toBe(false);
    const { api, request } = fixture(null);
    const write = { actionId: "write", expectedRevision: 1, operation: { kind: "create" as const, name: "group", profileIds: ["a", "a"] } };
    expect((await api.changeProfileSwitchGroup(write)).ok).toBe(false);
    for (const id of ["", "..", "bad/id", "bad#id", "a\\b"]) {
      expect((await api.sameServiceTargets(id)).ok).toBe(false);
      expect((await api.sameServiceReceipt("member", id)).ok).toBe(false);
    }
    expect(request).not.toHaveBeenCalled();
  });

  it("checks the confirmed target, revision, history boundary and endpoint before displaying a preview", async () => {
    const { api, request } = fixture(preview);
    const read = () => api.previewSameServiceSwitch("member", "second", 45);
    expect(await read()).toEqual({ ok: true, value: preview });
    expect(request).toHaveBeenCalledWith("POST", "/v2/sessions/member/same-service-switch/preview", { body: { targetProfileId: "second", expectedRevision: 45 } });
    for (const change of [{ targetProfileId: "other" }, { sessionRevision: 46 }, { boundary: {} }, { targetEndpoint: "https://example.com/path" }]) {
      request.mockResolvedValueOnce({ ...preview, ...change });
      expect(await read()).toMatchObject({ ok: false, code: "invalid_reply" });
    }
  });

  it("requires explicit eligibility and an explanation for each disabled candidate", async () => {
    const reply = { sourceProfileId: "first", sessionRevision: 42, groupRevision: 9, targets: [{ profileId: "second", eligible: false, reason: { code: "new_code", message: "" } }] };
    const { api, request } = fixture(reply);
    expect(await api.sameServiceTargets("member")).toEqual({ ok: true, value: reply });
    expect(request.mock.calls[0]?.slice(0, 2)).toEqual(["GET", "/v2/sessions/member/same-service-switch"]);
    for (const target of [{ eligible: false, reason: null }, { eligible: true, reason: { code: "false", message: "" } }, {}]) {
      request.mockResolvedValueOnce({ ...reply, targets: [{ profileId: "second", ...target }] });
      expect(await api.sameServiceTargets("member")).toMatchObject({ ok: false, code: "invalid_reply" });
    }
  });

  it("separates submit and lookup, and checks the effective account and receipt identity", async () => {
    const { api, request } = fixture(scheduled);
    expect(await api.submitSameServiceSwitch("member", "action", "review")).toEqual({ ok: true, value: scheduled });
    expect(request).toHaveBeenCalledWith("POST", "/v2/sessions/member/same-service-switch", { body: { actionId: "action", previewId: "review" } });
    const read = () => api.sameServiceReceipt("member", "action");
    expect((await read()).ok).toBe(true);
    expect(request.mock.calls[1]?.slice(0, 2)).toEqual(["GET", "/v2/sessions/member/same-service-switch/action"]);
    for (const change of [{ actionId: "wrong" }, { cutexSessionId: "other" }, { status: "switched" }, { status: "failed" }]) {
      request.mockResolvedValueOnce({ ...scheduled, ...change });
      expect((await read()).ok).toBe(false);
    }
    request.mockResolvedValueOnce({ ...scheduled, status: "failed", effectiveProfileId: null, failure: { code: "profile_switch_failed", message: "", recovery: "unconfirmed" } });
    expect((await read()).ok).toBe(true);
  });

  it("keeps an unconfirmed recovery's cause and detail, and rejects them when they are not text", async () => {
    const failed = { ...scheduled, status: "failed", effectiveProfileId: null };
    const failure = { code: "profile_switch_recovery_unconfirmed", message: "", recovery: "unconfirmed", cause: "profile_switch_preview_stale", detail: "could not start the source runtime" };
    const { api, request } = fixture({ ...failed, failure });
    expect(await api.sameServiceReceipt("member", "action")).toEqual({ ok: true, value: { ...failed, failure } });
    for (const change of [{ cause: 7 }, { detail: { text: "x" } }]) {
      request.mockResolvedValueOnce({ ...failed, failure: { ...failure, ...change } });
      expect((await api.sameServiceReceipt("member", "action")).ok).toBe(false);
    }
    request.mockResolvedValueOnce({ ...failed, failure: { ...failure, cause: null, detail: undefined } });
    expect((await api.sameServiceReceipt("member", "action")).ok).toBe(true);
  });
});

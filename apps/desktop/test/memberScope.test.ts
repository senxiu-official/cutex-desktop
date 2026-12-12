// Members' 职责 (cutex project-member-scope-v1, owner 2026-12-05): what main sends and accepts (shared/memberScope).
import { describe, expect, it } from "vitest";
import { MEMBER_SCOPE_FEATURE, MEMBER_SCOPE_MAX, memberScopeKey, memberScopeProblem, memberScopeRequest, normalizeMemberScope, parseMemberScopeRow, parseMemberScopes } from "../src/shared/memberScope";
import { OWNER_ONLY_CAPABILITIES } from "../src/shared/users";

describe("member scope contract", () => {
  it("is the owner's capability (a non-owner connection does not see it)", () => {
    expect(MEMBER_SCOPE_FEATURE).toBe("project-member-scope-v1");
    expect(OWNER_ONLY_CAPABILITIES).toContain(MEMBER_SCOPE_FEATURE);
  });

  it("indexes by project + persistent session", () => {
    expect(memberScopeKey("p", "s")).not.toBe(memberScopeKey("p\ns", ""));
    expect(memberScopeKey("desktop", "eva")).toBe("desktop\neva");
  });

  it("sends trimmed text; empty clears", () => {
    expect(normalizeMemberScope("  后端发布  ")).toBe("后端发布");
    expect(normalizeMemberScope("   ")).toBeNull();
    expect(normalizeMemberScope(null)).toBeNull();
  });

  it("allows one line of at most 80 Unicode characters (code points, not UTF-16 units)", () => {
    expect(MEMBER_SCOPE_MAX).toBe(80);
    expect(memberScopeProblem("职".repeat(80))).toBeNull();
    expect(memberScopeProblem("职".repeat(81))).toBe("too_long");
    expect(memberScopeProblem("😀".repeat(80))).toBeNull();
    expect(memberScopeProblem("a\nb")).toBe("multiline");
    expect(memberScopeProblem(`a${String.fromCharCode(0x2028)}b`)).toBe("multiline");
    expect(memberScopeProblem(null)).toBeNull();
  });

  it("builds only well-formed requests (main sends nothing else)", () => {
    expect(memberScopeRequest("desktop", "eva", " 发布 ")).toEqual({ projectId: "desktop", sessionId: "eva", scope: "发布" });
    expect(memberScopeRequest("desktop", "eva", "")).toEqual({ projectId: "desktop", sessionId: "eva", scope: null });
    expect(memberScopeRequest("desktop", "eva", null)).toEqual({ projectId: "desktop", sessionId: "eva", scope: null });
    for (const bad of [["", "eva", "x"], ["desktop", "", "x"], [1, "eva", "x"], ["desktop", "eva", 3], ["desktop", "eva", undefined], ["desktop", "eva", "a\nb"], ["desktop", "eva", "x".repeat(81)]] as const) {
      expect(() => memberScopeRequest(bad[0], bad[1], bad[2])).toThrow();
    }
  });

  it("reads replies defensively", () => {
    expect(parseMemberScopeRow({ projectId: "p", sessionId: "s", scope: "x" })).toEqual({ projectId: "p", sessionId: "s", scope: "x" });
    expect(parseMemberScopeRow({ projectId: "p", sessionId: "s", scope: null })).toEqual({ projectId: "p", sessionId: "s", scope: null });
    expect(parseMemberScopeRow({ projectId: "p", sessionId: "s", scope: "  " })?.scope).toBeNull();
    expect(parseMemberScopeRow({ projectId: "p" })).toBeNull();
    expect(parseMemberScopeRow(null)).toBeNull();
    expect(parseMemberScopes({ members: [{ projectId: "p", sessionId: "s", scope: "x" }, { projectId: "p", sessionId: "t", scope: null }, { bad: 1 }, 7] })).toEqual({ members: [{ projectId: "p", sessionId: "s", scope: "x" }] });
    expect(parseMemberScopes({})).toEqual({ members: [] });
    expect(parseMemberScopes(null)).toEqual({ members: [] });
  });
});

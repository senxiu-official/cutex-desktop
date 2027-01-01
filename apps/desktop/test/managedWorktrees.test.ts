// cutex managed-worktrees-create-v1 in the desktop: the request field and identity (cutex-client), the main checks
// on what the renderer sends, the renderer's words for the error codes, its local records, and the workspace scope
// of an agent whose folder is outside its project (a managed worktree).
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, apiFor: () => ({}) }));
import { isFullObjectId, managedWorktreeField, RequestIdentity, shortObjectId, worktreeErrorCode, worktreeRetryable } from "@cutex-desktop/cutex-client/worktrees";
import { forkRequestParams, requestIdOf, worktreeOf } from "../src/main/sessionFork";
import { forkWorktreeBlocked, isManagedWorktreeBranch, recordWorktree, worktreeBaseOf, worktreeChoiceShown, worktreeErrorWords, worktreeRecord } from "../src/renderer/src/lib/managedWorktrees";
import { scopeFor } from "../src/renderer/src/lib/workspace";
import type { GitStatus, SidebarSnapshot } from "../src/shared/ipc";

const SHA = "6b1d8bd0c4f2a9e7135d8b0f6a2c4e9d7b1f3a5c";
const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key);

describe("request field and identity (cutex-client)", () => {
  it("sends only a full committed object ID", () => {
    expect(isFullObjectId(SHA)).toBe(true);
    expect(isFullObjectId("a".repeat(64))).toBe(true);
    for (const bad of ["6b1d8bd", SHA.toUpperCase(), "HEAD", `${SHA} `, null, 42]) expect(isFullObjectId(bad)).toBe(false);
    expect(managedWorktreeField(SHA)).toEqual({ baseSha: SHA });
    expect(managedWorktreeField("main")).toBeNull();
    expect(shortObjectId(SHA)).toBe("6b1d8bd");
  });
  it("keeps one requestId per payload until the operation settles", () => {
    let n = 0;
    const ids = new RequestIdentity(() => `id-${++n}`);
    expect(ids.idFor("a")).toBe("id-1");
    expect(ids.idFor("a")).toBe("id-1"); // a retry of the same payload
    expect(ids.idFor("b")).toBe("id-2"); // a changed payload is a new operation
    ids.settle();
    expect(ids.peek()).toBeNull();
    expect(ids.idFor("b")).toBe("id-3");
  });
  it("reads the code from a structured error or the client's 「code: message」 text", () => {
    expect(worktreeErrorCode({ code: "worktree_conflict" })).toBe("worktree_conflict");
    expect(worktreeErrorCode(new Error("Error invoking remote method: CutexApiError: worktree_not_git: no repo"))).toBe("worktree_not_git");
    expect(worktreeErrorCode(new Error("worktree_future_thing: x"))).toBe("worktree_future_thing");
    expect(worktreeErrorCode(new Error("session_not_found"))).toBeNull();
    expect(worktreeRetryable(new Error("worktree_create_failed: git"))).toBe(true);
    expect(worktreeRetryable(Object.assign(new Error("worktree_create_failed: git"), { retryable: false }))).toBe(false);
    expect(worktreeRetryable(new Error("worktree_conflict: x"))).toBe(false);
  });
});

describe("main checks what the renderer sends", () => {
  it("accepts a requestId of the client's shape only", () => {
    expect(requestIdOf(undefined)).toBeUndefined();
    expect(requestIdOf("0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0")).toBe("0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0");
    for (const bad of ["short", "has space in it!!!!", 42, "x".repeat(129)]) expect(() => requestIdOf(bad)).toThrow("invalid request id");
  });
  it("passes the worktree field only with a full base", () => {
    expect(worktreeOf(undefined)).toBeUndefined();
    expect(worktreeOf({ baseSha: SHA })).toEqual({ baseSha: SHA });
    expect(() => worktreeOf({ baseSha: "6b1d8bd" })).toThrow("worktree_invalid_base");
    expect(forkRequestParams({ afterTurnId: "turn", worktree: { baseSha: SHA } })).toEqual({ afterTurnId: "turn", worktree: { baseSha: SHA } });
    expect(forkRequestParams({ afterTurnId: null })).toEqual({ afterTurnId: null });
  });
});

describe("renderer helpers", () => {
  const status = (over: Partial<GitStatus> = {}): GitStatus => ({ isRepo: true, branch: "main", upstream: null, ahead: 0, behind: 0, head: { sha: SHA, subject: "s" }, files: [], ...over }) as GitStatus;
  it("takes the base from Git status: none without a repository or a committed HEAD", () => {
    expect(worktreeBaseOf(status())).toEqual({ state: "ready", sha: SHA, branch: "main", subject: "s", dirty: false });
    expect(worktreeBaseOf(status({ files: [{ path: "a", origPath: null, status: "untracked", staged: false, added: null, deleted: null }] as GitStatus["files"] }))).toMatchObject({ dirty: true });
    expect(worktreeBaseOf(status({ isRepo: false }))).toEqual({ state: "none" });
    expect(worktreeBaseOf(status({ head: { sha: "6b1d8bd", subject: "" } }))).toEqual({ state: "none" });
  });
  it("shows the choice for a repository, and keeps it while a chosen worktree's base is read", () => {
    expect(worktreeChoiceShown({ state: "ready", sha: SHA, branch: null, subject: "", dirty: false }, "source")).toBe(true);
    expect(worktreeChoiceShown({ state: "loading" }, "source")).toBe(false);
    expect(worktreeChoiceShown({ state: "loading" }, "worktree")).toBe(true);
    expect(worktreeChoiceShown({ state: "none" }, "worktree")).toBe(false);
  });
  it("blocks a fork into a worktree for ACP runtimes only", () => {
    expect(forkWorktreeBlocked({})).toBeNull(); // Codex
    expect(forkWorktreeBlocked({ native: { schema: { protocol: "claude-code-compat", capabilities: {} } } } as never)).toBeNull();
    expect(forkWorktreeBlocked({ launchBinding: { runtime: "dsh" } })).toBe("runtime");
  });
  it("words known codes, says when a retry reuses the request, and shows an unknown code as is", () => {
    expect(worktreeErrorWords(t, new Error("worktree_conflict: x"))).toBe("worktree.error.worktree_conflict");
    expect(worktreeErrorWords(t, new Error("worktree_create_failed: git"))).toBe("worktree.error.worktree_create_failed worktree.error.retrySame");
    expect(worktreeErrorWords((k) => (k === "worktree.error.worktree_create_failed" ? "无法准备独立工作树。" : "可以重试。"), new Error("worktree_create_failed: git"))).toBe("无法准备独立工作树。可以重试。");
    expect(worktreeErrorWords(t, new Error("worktree_quota_exceeded: 40"))).toBe("worktree.error.other(worktree_quota_exceeded)");
    expect(worktreeErrorWords(t, new Error("profile_not_found"))).toBeNull();
  });
  it("recognises cutex's managed branch names", () => {
    expect(isManagedWorktreeBranch("cutex/review-a1b2c3")).toBe(true);
    expect(isManagedWorktreeBranch("main")).toBe(false);
    expect(isManagedWorktreeBranch(null)).toBe(false);
  });
});

describe("local records of the base", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  });
  it("keeps the base per host and session, and ignores a short base", () => {
    recordWorktree("host-A", "s1", { baseSha: SHA, branch: null });
    recordWorktree("host-A", "s2", { baseSha: "6b1d8bd", branch: null });
    expect(worktreeRecord("host-A", "s1")?.baseSha).toBe(SHA);
    expect(worktreeRecord("host-B", "s1")).toBeNull();
    expect(worktreeRecord("host-A", "s2")).toBeNull();
  });
});

describe("workspace scope of a member outside the project folder", () => {
  const sidebar = (cwd: string): SidebarSnapshot => ({
    active: [{ cutexSessionId: "a", cwd, runtimeDefaults: null }],
    retired: [],
    hostRows: { a: { projectId: "p" } },
    projects: { projects: [{ project_id: "p", workspace_root: "D:\\Apps\\cutex-desktop" }] },
  }) as unknown as SidebarSnapshot;
  it("uses the project inside its folder and the agent's own folder outside it", () => {
    expect(scopeFor(sidebar("D:\\Apps\\cutex-desktop"), "a")).toEqual({ kind: "project", id: "p" });
    expect(scopeFor(sidebar("d:/apps/cutex-desktop/apps/desktop"), "a")).toEqual({ kind: "project", id: "p" });
    expect(scopeFor(sidebar("C:\\Users\\sam\\.cutex\\wt\\a1b2c3\\cutex-desktop"), "a")).toEqual({ kind: "session", id: "a" });
    expect(scopeFor(sidebar(""), "a")).toEqual({ kind: "project", id: "p" });
  });
});

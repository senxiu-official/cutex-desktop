// @vitest-environment jsdom
// managed-worktrees-ownership-v1: rows as cutex sends them (keyed by instanceId + id, never merged by path), the
// last rows of an unreachable daemon as 离线未知, words with unknown values raw, the main-process checks, and the
// project page's 成员工作树 card (open blocked with a reason, 登记 with one requestId across a retry).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorktreeRow } from "@cutex-desktop/cutex-client/worktrees";
const env = vi.hoisted(() => ({ list: vi.fn(), register: vi.fn(), openAgent: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, apiFor: () => ({ worktrees: env.list, registerExternalWorktree: env.register }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign(() => null, { getState: () => ({ openAgent: env.openAgent }) }) }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openChanges: vi.fn(), openFolder: vi.fn() }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostLook: () => ({ label: "HOST-A" }) }));
vi.mock("../src/renderer/src/components/OverviewSection", () => ({ OverviewHeading: ({ title, actions }: { title: string; actions?: unknown }) => h("div", null, title, actions as never) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.values(v).join(",")})` : k) }) }));
import { offlineRows, worktreeListPath, worktreeRowKey, worktreeRowOf, worktreeRowsOf } from "@cutex-desktop/cutex-client/worktrees";
import { availabilityWords, ownershipWords, rowOpenBlocked, rowsByMember } from "../src/renderer/src/lib/worktreeOwnership";
import { MemberWorktrees } from "../src/renderer/src/modules/projects/MemberWorktrees";

const SHA = "6b1d8bd0c4f2a9e7135d8b0f6a2c4e9d7b1f3a5c";
const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.values(v).join(",")})` : k);
const row = (over: Partial<WorktreeRow> = {}): WorktreeRow => ({
  id: "wt-1", instanceId: "inst-a", hostId: "host-a", projectId: "p", cutexSessionId: "alden", memberName: "Alden", ownership: "managed", availability: "present",
  repoId: "r", repoPath: "/r/.git", baseSha: SHA, branch: "cutex/alden-1", path: "/wt/1/app", cwd: "/wt/1/app", headSha: SHA, uncommittedCount: 2, ...over,
});

describe("ownership rows", () => {
  it("parses rows, drops rows without identity, keeps unknown values", () => {
    expect(worktreeRowsOf({ worktrees: [row(), { id: "x" }, row({ id: "wt-2", ownership: "borrowed", uncommittedCount: -1 as never })] }).map((r) => [r.id, r.ownership, r.uncommittedCount])).toEqual([["wt-1", "managed", 2], ["wt-2", "borrowed", null]]);
    expect(worktreeRowOf(null)).toBeNull();
    expect(worktreeListPath({ projectId: "a b" })).toBe("/v2/worktrees?projectId=a%20b");
    expect(worktreeListPath({ cutexSessionId: "s/1" })).toBe("/v2/worktrees?cutexSessionId=s%2F1");
  });
  it("two daemons' checkouts of the same folder name stay two rows", () => {
    const rows = [row({ instanceId: "inst-a" }), row({ instanceId: "inst-b", hostId: "host-b" })];
    expect(new Set(rows.map(worktreeRowKey)).size).toBe(2);
    expect(rowsByMember(rows)[0]!.rows).toHaveLength(2);
  });
  it("an unreachable daemon's last rows are offline with no live Git fields", () => {
    expect(offlineRows([row()])[0]).toMatchObject({ availability: "offlineUnknown", branch: null, headSha: null, uncommittedCount: null, baseSha: SHA, path: "/wt/1/app" });
  });
  it("words, unknown values raw, and why a row cannot open", () => {
    expect(ownershipWords(t, "external")).toBe("worktree.ownership.external");
    expect(ownershipWords(t, "borrowed")).toBe("worktree.unknownValue(borrowed)");
    expect(availabilityWords(t, "parked")).toBe("worktree.unknownValue(parked)");
    expect(rowOpenBlocked(t, row())).toBeNull();
    expect(rowOpenBlocked(t, row({ availability: "missing" }))).toBe("worktree.open.missing");
    expect(rowOpenBlocked(t, row({ availability: "offlineUnknown" }))).toBe("worktree.open.offline");
    expect(rowOpenBlocked(t, row({ availability: "parked" }))).toBe("worktree.open.unknown(parked)");
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement, n = 0;
const members = [{ cutexSessionId: "alden", displayName: "Alden", cwd: "/wt/1/app" }, { cutexSessionId: "mika", displayName: "Mika", cwd: "/work/mika-app" }] as never[];
async function mount() { await act(async () => root.render(h(MemberWorktrees, { hostId: `host-${++n}`, projectId: "p", members, canRegister: true }))); await act(async () => {}); }
const buttons = (key: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === key);
beforeEach(() => {
  env.list.mockReset().mockResolvedValue([row(), row({ id: "wt-9", cutexSessionId: "helper", memberName: "Helper", availability: "missing", headSha: null, branch: null, uncommittedCount: null })]);
  env.register.mockReset();
  env.openAgent.mockReset().mockResolvedValue(undefined);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("成员工作树 card", () => {
  it("lists each member's checkouts with base, HEAD and uncommitted, and opens the member's view", async () => {
    await mount();
    expect(env.list).toHaveBeenCalledWith({ projectId: "p" });
    const alden = host.querySelector("[data-worktree-member=alden]")!;
    expect(alden.textContent).toContain("/wt/1/app");
    expect(alden.textContent).toContain("6b1d8bd");
    expect(alden.textContent).toContain("worktree.row.uncommitted(2)");
    await act(async () => { buttons("worktree.row.changes")[0]!.click(); });
    expect(env.openAgent).toHaveBeenCalledWith("alden", expect.stringMatching(/^host-/));
  });
  it("a missing checkout says why it cannot open and does not open", async () => {
    await mount();
    const missing = host.querySelector("[data-worktree-availability=missing]")!;
    const open = missing.querySelector<HTMLButtonElement>("[data-disabled-reason]")!;
    expect(open.getAttribute("data-disabled-reason")).toBe("worktree.open.missing");
    await act(async () => { open.click(); });
    expect(env.openAgent).not.toHaveBeenCalled();
  });
  it("登记 offers members without a checkout, keeps the requestId across a retry and words the refusals", async () => {
    await mount();
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-worktree-register-open]")!.click(); });
    const form = host.querySelector("[data-worktree-register]")!;
    expect([...form.querySelectorAll("option")].map((o) => o.value)).toEqual(["mika"]);
    expect(form.querySelector("input")!.value).toBe("/work/mika-app");
    const submit = () => act(async () => { buttons("worktree.register.submit")[0]!.click(); });
    env.register.mockRejectedValueOnce(new Error("fetch failed"));
    await submit();
    env.register.mockRejectedValueOnce(new Error("idempotency_conflict: different payload"));
    await submit();
    expect(form.querySelector("[role=alert]")!.textContent).toBe("worktree.register.idempotency");
    const [first, second] = env.register.mock.calls.map((c) => c[0] as { requestId: string; cutexSessionId: string; path: string });
    expect(second!.requestId).toBe(first!.requestId);
    expect(first).toMatchObject({ cutexSessionId: "mika", path: "/work/mika-app" });
    env.register.mockRejectedValueOnce(new Error("worktree_conflict: bound elsewhere"));
    await submit();
    expect(form.querySelector("[role=alert]")!.textContent).toBe("worktree.register.conflict");
    env.register.mockResolvedValueOnce(row({ id: "wt-ext", cutexSessionId: "mika", memberName: "Mika", ownership: "external", baseSha: null }));
    await submit();
    expect(host.querySelector("[data-worktree-register]")).toBeNull();
  });
  it("an unreachable host shows the last rows as 离线未知", async () => {
    await mount();
    env.list.mockRejectedValue(new Error("fetch failed: ECONNREFUSED"));
    await act(async () => { buttons("worktree.list.retry")[0]?.click(); });
    // No retry link while ready: reload through a remount on the same host.
    act(() => root.unmount()); root = createRoot(host); n--;
    await mount();
    expect(host.textContent).toContain("worktree.list.offline");
    expect(host.querySelector("[data-worktree-availability=offlineUnknown]")).not.toBeNull();
  });
});

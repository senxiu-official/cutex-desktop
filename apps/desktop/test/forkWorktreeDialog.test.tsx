// @vitest-environment jsdom
// 分叉 → 工作副本 (cutex managed-worktrees-create-v1): the base from the source's Git status, the dirty warning, one
// requestId across a retry of the same fork, ACP sources and a refusal from cutex turning the choice off.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionForkPreview } from "../src/shared/sessionFork";
const SHA = "6b1d8bd0c4f2a9e7135d8b0f6a2c4e9d7b1f3a5c";
const env = vi.hoisted(() => ({ source: {} as Record<string, unknown>, files: [] as unknown[], fork: vi.fn(), close: vi.fn(), git: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, apiFor: () => ({ forkPreview: async (): Promise<SessionForkPreview> => ({ contractVersion: 2, cutexSessionId: "source", afterTurnId: "turn-1", profile: null, sourceProfile: "p", sourceCliKind: "codex", sourceProviderFamily: null, targets: [], eligible: true, reason: null, historyBytes: null, historyBytesEstimate: "unavailable", historyBytesMeaning: "", coldCache: false, boundaryNote: "" }) as unknown as SessionForkPreview, profileAutoPick: async () => ({ providers: [] }), gitStatus: env.git }) }));
vi.mock("../src/renderer/src/store", () => {
  const state = { get sidebar() { return { active: [{ cutexSessionId: "source", ...env.source }], retired: [] }; } };
  return { featuresOf: () => new Set(["session-fork-profile", "session-fork-preview", "managed-worktrees-create-v1"]), sidebarOf: (s: { sidebar: unknown }) => s.sidebar, useApp: Object.assign((selector: (v: object) => unknown) => selector(state), { getState: () => ({ forkSession: env.fork }) }) };
});
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ loadProfileList: async () => ({ profiles: [] }) }));
vi.mock("../src/renderer/src/lib/hostSwitch", () => ({ captureHostAction: () => () => true, onHostSwitch: () => () => {}, onHostReset: () => () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostLook: () => ({ label: "HOST-A" }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k} ${Object.values(v).join(" ")}` : k) }) }));
vi.mock("../src/renderer/src/components/EntitySelect", () => import("./helpers/entitySelectStub"));
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
import { ForkForm } from "../src/renderer/src/components/ForkForm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement, n = 0;
async function mount() { await act(async () => root.render(h(ForkForm, { sessionId: "source", hostId: `host-${++n}`, afterTurnId: "turn-1", onBack: env.close }))); await act(async () => {}); }
const radio = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("[data-worktree-choice] [role=radio]")].find((b) => b.textContent === label);
async function choose(label: string) { await act(async () => { radio(label)!.click(); }); }
async function submit() { await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); }
beforeEach(() => {
  env.source = {};
  env.files = [{ path: "a.ts", origPath: null, status: "modified", staged: false, added: 1, deleted: 0 }];
  env.git.mockReset().mockImplementation(async () => ({ isRepo: true, branch: "main", upstream: null, ahead: 0, behind: 0, head: { sha: SHA, subject: "s" }, files: env.files }));
  env.fork.mockReset().mockResolvedValue(undefined);
  env.close.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("fork into a separate worktree", () => {
  it("defaults to the same folder, and choosing a worktree shows the base, host and dirty warning without submitting", async () => {
    await mount();
    expect(env.git).toHaveBeenCalledWith({ kind: "session", id: "source" });
    expect(radio("worktree.choice.sourceFork")!.getAttribute("aria-checked")).toBe("true");
    await choose("worktree.choice.worktree");
    expect(env.fork).not.toHaveBeenCalled(); // a choice inside the form is never a submit
    const box = host.querySelector("[data-worktree-choice]")!;
    expect(box.querySelector("[data-worktree-base]")!.getAttribute("data-worktree-base")).toBe(SHA);
    expect(box.textContent).toContain("6b1d8bd");
    expect(box.textContent).toContain("HOST-A");
    expect(box.querySelector("[data-worktree-dirty]")).not.toBeNull();
  });
  it("sends the base, and a retry after a retryable failure reuses the requestId", async () => {
    await mount();
    await choose("worktree.choice.worktree");
    env.fork.mockRejectedValueOnce(new Error("worktree_create_failed: git worktree add exited 128"));
    await submit();
    expect(host.querySelector("[role=alert]")!.textContent).toBe("worktree.error.worktree_create_failed worktree.error.retrySame");
    act(() => root.render(null));
    await act(async () => root.render(h(ForkForm, { sessionId: "source", hostId: `host-${n}`, afterTurnId: "turn-1", onBack: env.close })));
    await choose("worktree.choice.worktree");
    await submit();
    expect(env.fork).toHaveBeenCalledTimes(2);
    const [first, second] = env.fork.mock.calls.map((c) => c[4] as { worktree: { baseSha: string }; requestId: string });
    expect(first!.worktree).toEqual({ baseSha: SHA });
    expect(second!.requestId).toBe(first!.requestId);
    expect(env.close).toHaveBeenCalledOnce();
  });
  it("a final failure ends the operation: the next submit has a new requestId", async () => {
    await mount();
    await choose("worktree.choice.worktree");
    env.fork.mockRejectedValueOnce(new Error("worktree_conflict: path differs"));
    await submit();
    expect(host.querySelector("[role=alert]")!.textContent).toBe("worktree.error.worktree_conflict");
    await submit();
    const ids = env.fork.mock.calls.map((c) => (c[4] as { requestId: string }).requestId);
    expect(ids[1]).not.toBe(ids[0]);
  });
  it("shows an unknown worktree code as is", async () => {
    await mount();
    await choose("worktree.choice.worktree");
    env.fork.mockRejectedValueOnce(new Error("worktree_quota_exceeded: 40"));
    await submit();
    expect(host.querySelector("[role=alert]")!.textContent).toBe("worktree.error.other worktree_quota_exceeded");
  });
  it("the same folder keeps the old call", async () => {
    await mount();
    await submit();
    expect(env.fork).toHaveBeenCalledWith("source", "turn-1", expect.any(String), undefined);
  });
  it("an ACP source cannot choose a worktree and says why", async () => {
    env.source = { launchBinding: { runtime: "dsh" } };
    await mount();
    expect(radio("worktree.choice.worktree")!.disabled).toBe(true);
    expect(host.querySelector("[data-worktree-choice]")!.textContent).toContain("worktree.runtimeUnsupported");
  });
  it("cutex's runtime refusal turns the choice off and falls back to the same folder", async () => {
    await mount();
    await choose("worktree.choice.worktree");
    env.fork.mockRejectedValueOnce(new Error("worktree_runtime_unsupported: Claude adapter cannot fork with a cwd"));
    await submit();
    expect(host.querySelector("[role=alert]")!.textContent).toBe("worktree.error.worktree_runtime_unsupported");
    expect(radio("worktree.choice.worktree")!.disabled).toBe(true);
    expect(radio("worktree.choice.sourceFork")!.getAttribute("aria-checked")).toBe("true");
  });
  it("a clean source shows no warning; a folder that is not a repository shows no choice", async () => {
    env.files = [];
    await mount();
    await choose("worktree.choice.worktree");
    expect(host.querySelector("[data-worktree-dirty]")).toBeNull();
    act(() => root.unmount()); root = createRoot(host);
    env.git.mockImplementation(async () => ({ isRepo: false, branch: null, upstream: null, ahead: 0, behind: 0, head: null, files: [] }));
    await mount();
    expect(host.querySelector("[data-worktree-choice]")).toBeNull();
  });
});

// @vitest-environment jsdom
// 长列表 B (docs/ui/long-list.md, Director 12-18): lists that showed the host's order now have one a person can read and
// that the list says — storage's cleanup candidates (the ones that can be picked first, then by path) and cleanup
// history (newest first), archived workspaces (most recently archived first), member worktrees (members by name, each
// one's checkouts by path), Settings → 主机 (this device first, then by name) and 我的设备 (this computer first, then by
// name) — with the filter once long, 「没有匹配的项」 and 「再显示 N 个」.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorageCleanupPreview, StorageCleanupRun } from "../src/shared/storageCleanup";
import type { ArchivedWorkspaceRow } from "../src/shared/archivedWorkspaces";
import type { WorktreeRow } from "@cutex-desktop/cutex-client/worktrees";
import type { UserTokenRecord } from "../src/shared/users";

vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
const fx = vi.hoisted(() => ({ cleanup: {} as Record<string, unknown>, archived: [] as unknown[] | null, details: {} as Record<string, unknown>, calls: [] as string[] }));
vi.mock("../src/renderer/src/modules/storage/cleanupHooks", () => ({ useCleanup: () => fx.cleanup }));
vi.mock("../src/renderer/src/store", () => {
  const state = { hosts: { hosts: [{ id: "test", label: "Test host" }] } };
  const sidebar = { active: [{ cutexSessionId: "kai", displayName: "Orchid" }], retired: [] };
  return { useApp: (select: (s: unknown) => unknown) => select(state), sidebarOf: () => sidebar };
});
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/time", () => ({ useNow: () => Date.now() }));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/lib/archivedWorkspaces", async (original) => ({
  ...(await original<object>()),
  useArchivedWorkspacesEnabled: () => true,
  useArchivedWorkspaces: () => ({ rows: fx.archived, loading: false, error: null, details: fx.details }),
  openArchivedDetail: async (_host: string, id: string) => { fx.calls.push(id); },
  loadArchivedWorkspaces: async () => {},
}));
vi.mock("../src/renderer/src/components/ArchivedWorkspaceRow", () => ({ ArchivedWorkspaceRow: ({ row }: { row: ArchivedWorkspaceRow }) => h("div", { "data-archived-row": row.projectId }, row.name) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Card: ({ children }: { children: ReactNode }) => h("div", null, children), SubPageRow: ({ title, summary, onOpen }: { title: ReactNode; summary?: ReactNode; onOpen(): void }) => h("button", { type: "button", "data-settings-subpage": "", onClick: onOpen }, title, summary), Segmented: () => null,
  EmptyState: ({ children }: { children: ReactNode }) => h("p", null, children),
  SettingRow: ({ label, children }: { label?: ReactNode; children?: ReactNode }) => h("div", null, label, children),
  Select: () => null,
  SettingsGroup: ({ children }: { children: ReactNode }) => children,
  Button: (props: object) => h("button", props),
  ErrorNote: ({ children }: { children: ReactNode }) => h("p", { role: "alert" }, children),
  Loading: () => null,
  Section: ({ title, actions, children }: { title?: string; actions?: ReactNode; children: ReactNode }) => h("section", null, h("h2", null, title), actions, children),
  TextInput: ({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) => h("input", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
const { CleanupSection } = await import("../src/renderer/src/modules/storage/CleanupSection");
const { ArchivedWorkspacesSection } = await import("../src/renderer/src/modules/storage/ArchivedWorkspacesSection");
const { rowsByMember } = await import("../src/renderer/src/lib/worktreeOwnership");
const { mergeMyDevices } = await import("../src/renderer/src/lib/myDevices");
const { hostListOrder } = await import("../src/renderer/src/lib/hosts");
const { hostRowText } = await import("../src/renderer/src/lib/hostListText");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let unmount = () => {};
let rerender = (_node: ReactNode) => {};
afterEach(() => { unmount(); document.body.innerHTML = ""; fx.details = {}; fx.calls = []; });
function mount(node: ReactNode) {
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(node));
  rerender = (next) => act(() => root.render(next));
  unmount = () => act(() => root.unmount());
  return box;
}
function type(box: HTMLElement, value: string, at = 0) {
  const input = box.querySelectorAll<HTMLInputElement>("[data-settings-list-filter] input")[at]!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
const click = (el: Element | null) => act(() => (el as HTMLElement).click());

function cleanupState(over: Record<string, unknown>) {
  fx.cleanup = { hostId: "test", supported: true, connected: true, allowed: true, preview: null, selected: [], run: null, history: [], error: null, historyError: null, pending: null, loading: false, executing: false, historyLoading: false, historyLoaded: true,
    controller: { clearPreview: vi.fn(), preview: vi.fn(), select: vi.fn(), execute: vi.fn(), retry: vi.fn(), loadHistory: vi.fn(), loadRun: vi.fn() }, ...over };
}

describe("storage cleanup", () => {
  const item = (path: string, eligible = true, reason = "old") => ({ id: `id-${path}`, path, bytes: 1024, files: 1, mtime: null, eligible, code: eligible ? "eligible" : "active", reason });
  const preview = (items: ReturnType<typeof item>[]): StorageCleanupPreview => ({ previewId: "p1", action: "orphan-homes", expiresAt: new Date(Date.now() + 600_000).toISOString(), risk: "high", freeableBytes: 0, items } as StorageCleanupPreview);
  const paths = (box: HTMLElement) => [...box.querySelectorAll("[data-cleanup-items] [data-cleanup-item] .font-mono")].map((el) => el.textContent);

  it("candidates: the ones that can be picked first, then by path as read (a2 before a10); the order is said", () => {
    cleanupState({ preview: preview([item("homes/a10"), item("homes/busy", false), item("homes/a2"), item("homes/B1")]) });
    const box = mount(h(CleanupSection, { view: "items" }));
    expect(paths(box)).toEqual(["homes/a2", "homes/a10", "homes/B1", "homes/busy"]);
    expect(box.querySelector("[data-cleanup-items] [data-list-order]")!.textContent).toBe("list.order.eligibleFirst");
  });

  it("a long preview: the card says how many and opens the sub-page; there 20 a page, a filter on the path and reason, 「没有匹配的项」 when none", () => {
    const items = Array.from({ length: 120 }, (_, i) => item(`homes/h${i + 1}`, true, i === 77 ? "special reason" : "old"));
    cleanupState({ preview: preview(items) });
    const card = mount(h(CleanupSection));
    expect(paths(card)).toEqual([]);
    expect(card.querySelector("[data-settings-subpage]")!.textContent).toContain('list.all{"n":120}');
    unmount();
    const box = mount(h(CleanupSection, { view: "items" }));
    expect(paths(box)).toHaveLength(20);
    expect(paths(box)[1]).toBe("homes/h2");
    click(box.querySelector("[data-cleanup-items] [data-list-page-next]"));
    expect(paths(box)[0]).toBe("homes/h21");
    type(box, "special");
    expect(paths(box)).toEqual(["homes/h78"]);
    type(box, "h11");
    expect(paths(box)).toEqual(["homes/h11", ...Array.from({ length: 10 }, (_, i) => `homes/h${110 + i}`)]);
    type(box, "nothing");
    expect(paths(box)).toEqual([]);
    expect(box.querySelector("[data-cleanup-items] [data-list-filter-none]")).not.toBeNull();
  });

  it("a Native temp candidate is found by the agent name its row shows (review d1124d583)", () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`tmp/t${i}`, true, i === 3 ? "kai · generation 6 · stopped; publication lease released" : "No launch ownership receipt was published"));
    cleanupState({ preview: { ...preview(items), action: "stock-tmp" } as StorageCleanupPreview });
    const box = mount(h(CleanupSection, { stockTmp: true, view: "items" }));
    type(box, "Orchid");
    expect(paths(box)).toEqual(["tmp/t3"]);
  });

  it("history: newest first (a run without a time last), the order said", () => {
    const run = (runId: string, createdAt?: string, startedAt?: string): StorageCleanupRun => ({ runId, action: "old-logs", state: "completed", createdAt, startedAt, freedBytes: 0, items: [] });
    cleanupState({ history: [run("old", "2026-12-01T00:00:00Z"), run("none"), run("newest", "2026-12-18T00:00:00Z"), run("started", undefined, "2026-12-10T00:00:00Z")] });
    const box = mount(h(CleanupSection, { view: "runs" }));
    const history = box.querySelector("[data-cleanup-history]")!;
    expect([...history.querySelectorAll("[data-cleanup-run]")].map((li) => li.querySelector("span span")!.textContent)).toEqual([
      new Date("2026-12-18T00:00:00Z").toLocaleString("en"), new Date("2026-12-10T00:00:00Z").toLocaleString("en"), new Date("2026-12-01T00:00:00Z").toLocaleString("en"), "none",
    ]);
    expect(history.querySelector("[data-list-order]")!.textContent).toBe("list.order.newest");
  });
});

describe("archived workspaces", () => {
  const row = (projectId: string, name: string, archivedAt: string): ArchivedWorkspaceRow => ({ projectId, name, workspaceRoot: `/w/${projectId}`, archivedAt, state: "ready", insideCutexHome: false, overlappingStorageBuckets: [], summary: null, scan: null, lastScanOutcome: null });
  it("the most recently archived first, the order said, a filter on the names once long", () => {
    fx.archived = [row("p1", "Alpha", "2026-11-01T00:00:00Z"), row("p2", "Beta", "2026-12-15T00:00:00Z"), row("p3", "Gamma", "bad"), ...Array.from({ length: 7 }, (_, i) => row(`q${i}`, `Quiet ${i}`, `2026-10-0${i + 1}T00:00:00Z`))];
    const card = mount(h(ArchivedWorkspacesSection, { hostId: "test" }));
    expect(card.querySelectorAll("[data-archived-row]")).toHaveLength(5);
    expect(card.querySelector("[data-list-basis]")!.textContent).toBe("list.order.archived");
    unmount();
    const box = mount(h(ArchivedWorkspacesSection, { hostId: "test", all: true }));
    const ids = () => [...box.querySelectorAll<HTMLElement>("[data-archived-row]")].map((el) => el.dataset.archivedRow);
    expect(ids()).toEqual(["p2", "p1", "q6", "q5", "q4", "q3", "q2", "q1", "q0", "p3"]);
    expect(box.querySelector("[data-list-order]")!.textContent).toBe("list.order.archived");
    type(box, "alpha");
    expect(ids()).toEqual(["p1"]);
    type(box, "/w/q3");
    expect(ids()).toEqual(["q3"]);
    type(box, "zzz");
    expect(ids()).toEqual([]);
    expect(box.textContent).toContain("settings.filterNone");
  });
});

describe("archived workspaces: refresh and details", () => {
  const row = (projectId: string, at: string, summary = true): ArchivedWorkspaceRow => ({ projectId, name: projectId, workspaceRoot: `/w/${projectId}`, archivedAt: at, state: "ready", insideCutexHome: false, overlappingStorageBuckets: [], summary: summary ? ({} as never) : null, scan: null, lastScanOutcome: null });
  it("a refresh that empties the list keeps the filter (to clear it) and says only that it is empty", () => {
    fx.archived = Array.from({ length: 10 }, (_, i) => row(`p${i}`, `2026-12-0${i}T00:00:00Z`, false));
    const box = mount(h(ArchivedWorkspacesSection, { hostId: "test", all: true }));
    type(box, "zzz");
    fx.archived = [];
    rerender(h(ArchivedWorkspacesSection, { hostId: "test", all: true }));
    expect(box.querySelector("[data-settings-list-filter] input")).not.toBeNull();
    expect(box.textContent).toContain("archivedWs.empty");
    expect(box.querySelector("[data-list-filter-none]")).toBeNull();
  });
  it("details are read for the first 50 rows (the sub-page; the card its 5) with a summary, a cached one not again; filtering or another page reads none", () => {
    fx.archived = Array.from({ length: 60 }, (_, i) => row(`p${String(i).padStart(2, "0")}`, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()));
    fx.details = { p59: {}, p58: {} };
    mount(h(ArchivedWorkspacesSection, { hostId: "test" }));
    expect(fx.calls).toEqual(["p57", "p56", "p55"]);
    unmount(); fx.calls = [];
    const box = mount(h(ArchivedWorkspacesSection, { hostId: "test", all: true }));
    expect(fx.calls).toHaveLength(48);
    expect(fx.calls[0]).toBe("p57");
    expect(fx.calls).not.toContain("p59");
    expect(fx.calls).not.toContain("p09");
    click(box.querySelector("[data-list-page-next]"));
    type(box, "p1");
    expect(fx.calls).toHaveLength(48);
  });
});

describe("orders of the other lists", () => {
  it("member worktrees: members by name, each one's checkouts by path as read", () => {
    const wt = (cutexSessionId: string, memberName: string, path: string): WorktreeRow => ({ id: path, instanceId: "i", hostId: "h", projectId: "p", cutexSessionId, memberName, ownership: "managed", availability: "present", repoId: "r", repoPath: "/r", baseSha: null, branch: null, path, cwd: path, headSha: null, uncommittedCount: 0 } as WorktreeRow);
    const groups = rowsByMember([wt("z", "Zed", "/wt/z"), wt("b", "bob", "/wt/b10"), wt("a", "Ann", "/wt/a"), wt("b", "bob", "/wt/b2")], "en");
    expect(groups.map((g) => g.memberName)).toEqual(["Ann", "bob", "Zed"]);
    expect(groups[1]!.rows.map((r) => r.path)).toEqual(["/wt/b2", "/wt/b10"]);
  });

  it("hosts: this device first, the others by name as read", () => {
    const hosts = [{ kind: "ssh", label: "node 10" }, { kind: "ssh", label: "alpha" }, { kind: "local", label: "zeta" }, { kind: "ssh", label: "node 2" }] as const;
    expect([...hosts].sort(hostListOrder((v) => v, "en")).map((v) => v.label)).toEqual(["zeta", "alpha", "node 2", "node 10"]);
  });

  it("hosts: the filter has what a row shows — the SSH target and the owner, not only the name", () => {
    const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key);
    const text = hostRowText(t as never, { id: "ssh-1", view: { kind: "ssh", label: "box", target: "me@gpu.lan", paired: true } }, { displayName: "Mia" } as never, "host.status.online", (x) => x).join(" ");
    expect(text).toContain("me@gpu.lan");
    expect(text).toContain("Mia");
    expect(hostRowText(t as never, { id: "local", view: { kind: "local", label: "here", target: null, paired: true } }, null, "s", (x) => x)).toContain("connection.thisDevice");
  });

  it("my devices: this computer first, the others by name as read", () => {
    const token = (tokenId: string, name: string) => ({ tokenId, name, platform: tokenId, userId: "owner" }) as unknown as UserTokenRecord;
    const rows = mergeMyDevices([{ hostId: "h", hostLabel: "H", ownTokenId: "own", tokens: [token("t10", "Phone 10"), token("own", "Zeta"), token("t2", "Phone 2"), token("ta", "ipad")] }], (t) => (t as unknown as { name: string }).name, "en");
    expect(rows.map((r) => r.name)).toEqual(["Zeta", "ipad", "Phone 2", "Phone 10"]);
  });
});

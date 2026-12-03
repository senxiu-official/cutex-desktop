// @vitest-environment jsdom
// Settings → 协作 → 共享的访问 (mention grants v1): the owner's shares with a Director's re-shares under each, who / what /
// when, and 撤销 (armed in place) in the same place on every row — disabled with why on an ended share; a revoke that
// lost a race (staleRevision) refreshes the row and says so; a revoked share whose peer has not synced says that.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({ ...(await importOriginal<object>()), useTargetHostId: () => "local", useTargetFeatures: () => new Set(["mention-grants-v1"]) }));
vi.mock("../src/renderer/src/lib/settingsFocus", () => ({ useScrollToSettingsAnchor: () => {} }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AF = "af-" + "e".repeat(32);
const grant = (patch: Record<string, unknown>) => ({
  grantId: "g", parentId: null, depth: 0, revision: 1, recipient: { hostId: "local", sessionId: "cutex.ag-a" },
  resource: { kind: "artifact", hostId: "local", artifactId: AF, version: 4 }, rights: ["read"], issuer: { kind: "owner", hostId: "local" },
  createdAt: "2026-11-27T01:00:00Z", expiresAt: null, revokedAt: null, originMessageId: "m", state: "active", sync: "confirmed", childCount: 0, ...patch,
});
const roots = [grant({ grantId: "root", childCount: 1 }), grant({ grantId: "old", state: "expired", expiresAt: "2026-11-20T00:00:00Z" })];
const children = [grant({ grantId: "child", parentId: "root", depth: 1, recipient: { hostId: "local", sessionId: "cutex.ag-b" }, issuer: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.ag-a" }, projectId: "p" } })];
const list = vi.fn(async (q: { parentId?: string }) => ({ ok: true, value: { items: q.parentId ? children : roots, nextCursor: null } }));
const revoke = vi.fn();
const get = vi.fn();
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ mentionGrantList: list, mentionGrantRevoke: revoke, mentionGrantGet: get, artifactStoreGet: async () => ({ artifact: { name: "plan.md" }, versions: [] }) }) }));

const { GrantsPage } = await import("../src/renderer/src/modules/mention-grants/GrantsSettings");
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });

describe("共享的访问", () => {
  it("lists roots with their re-shares, the same 撤销 on every row (disabled with why when ended), and revokes", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(h(GrantsPage)));
    await flush();
    const rows = () => [...host.querySelectorAll<HTMLElement>("[data-grant-row]")];
    expect(rows().map(r => r.dataset.grantRow)).toEqual(["root", "old"]);
    // Re-shares under their root.
    act(() => rows()[0]!.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
    await flush();
    expect(rows().map(r => r.dataset.grantRow)).toEqual(["root", "child", "old"]);
    expect(rows()[1]!.textContent).toContain("mention-grants.settings.byAgent");
    // Every row has 撤销; the expired one disabled with its state as the reason.
    const revokeOf = (row: HTMLElement) => [...row.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "mention-grants.settings.revoke")!;
    expect(rows().every(r => !!revokeOf(r))).toBe(true);
    expect(revokeOf(rows()[2]!).disabled).toBe(true);
    expect(revokeOf(rows()[2]!).title).toBe("mention-grants.settings.state.expired");
    // A lost race: refreshed, said.
    revoke.mockResolvedValueOnce({ ok: false, error: { code: "staleRevision", retryable: false } });
    get.mockResolvedValueOnce({ ok: true, value: grant({ grantId: "root", revision: 2, childCount: 1 }) });
    act(() => revokeOf(rows()[0]!).click());
    act(() => [...rows()[0]!.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "mention-grants.settings.revokeArmed")!.click());
    await flush();
    expect(revoke).toHaveBeenCalledWith("root", { actionId: "revoke:root:1", expectedRevision: 1 });
    expect(host.textContent).toContain("mention-grants.settings.revokeStale");
    // Revoked; the other host still syncing.
    revoke.mockResolvedValueOnce({ ok: true, value: { grant: grant({ grantId: "root", revision: 3, state: "revoked", revokedAt: "2026-11-28T02:00:00Z", sync: "pending", childCount: 1 }), pendingPeers: 1 } });
    act(() => revokeOf(rows()[0]!).click());
    act(() => [...rows()[0]!.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "mention-grants.settings.revokeArmed")!.click());
    await flush();
    expect(revoke).toHaveBeenLastCalledWith("root", { actionId: "revoke:root:2", expectedRevision: 2 });
    expect(rows()[0]!.textContent).toContain("mention-grants.settings.revokedSyncPending");
    act(() => root.unmount());
    host.remove();
  });
});

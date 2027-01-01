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
const list = vi.fn(async (q: { parentId?: string }) => ({ ok: true, value: { items: q.parentId ? children : roots, nextCursor: null as string | null } }));
const revoke = vi.fn();
const get = vi.fn();
const names: Record<string, () => Promise<string>> = {};
const artifactStoreGet = vi.fn(async (id: string) => ({ artifact: { name: names[id] ? await names[id]!() : "plan.md" }, versions: [] }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ mentionGrantList: list, mentionGrantRevoke: revoke, mentionGrantGet: get, artifactStoreGet }) }));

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
    act(() => revokeOf(rows()[0]!).click()); // the armed button keeps its label; the second click removes (UI audit P0-1)
    await flush();
    expect(revoke).toHaveBeenCalledWith("root", { actionId: "revoke:root:1", expectedRevision: 1 });
    expect(host.textContent).toContain("mention-grants.settings.revokeStale");
    // Revoked; the other host still syncing.
    revoke.mockResolvedValueOnce({ ok: true, value: { grant: grant({ grantId: "root", revision: 3, state: "revoked", revokedAt: "2026-11-28T02:00:00Z", sync: "pending", childCount: 1 }), pendingPeers: 1 } });
    act(() => revokeOf(rows()[0]!).click());
    act(() => revokeOf(rows()[0]!).click());
    await flush();
    expect(revoke).toHaveBeenLastCalledWith("root", { actionId: "revoke:root:2", expectedRevision: 2 });
    expect(rows()[0]!.textContent).toContain("mention-grants.settings.revokedSyncPending");
    act(() => root.unmount());
    host.remove();
  });

  // 长列表 A review (988db6ac8) P2-1 / P2-2: the filter covers only what is loaded and says so; a share on the next page is
  // found by its artifact's name once loaded (its name read though its row is not on screen), not 「none」 meanwhile.
  it("filters loaded shares, says so, and finds a later page's artifact by its name", async () => {
    const first = Array.from({ length: 9 }, (_, i) => grant({ grantId: `g${i}`, resource: { kind: "artifact", hostId: "local", artifactId: `af-${String(i).repeat(32)}`, version: 1 }, createdAt: `2026-11-27T0${i}:00:00Z` }));
    const secret = "af-" + "f".repeat(32);
    let release!: () => void;
    names[secret] = () => new Promise<string>((r) => { release = () => r("secret-plan.md"); });
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: first, nextCursor: "c2" } }));
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: [grant({ grantId: "s", resource: { kind: "artifact", hostId: "local", artifactId: secret, version: 1 }, createdAt: "2026-11-01T00:00:00Z" })], nextCursor: null } }));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(h(GrantsPage)));
    await flush();
    expect(host.querySelector("[data-list-order]")?.textContent).toBe("list.order.newest");
    const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "secret-plan"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(host.querySelector("[data-list-loaded-only]")?.textContent).toBe("list.loadedOnly");
    expect(host.textContent).toContain("list.noneLoaded");
    // 长列表 batch 1: the host-paged pager; past the last row read, 下一页 reads the host's next page.
    expect(host.querySelector("[data-list-pager-range]")?.textContent).toContain("list.pager");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    await flush();
    // Read while its row is hidden; until then not 「none」.
    expect(artifactStoreGet).toHaveBeenCalledWith(secret);
    expect(host.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("resolving");
    await act(async () => { release(); });
    await flush();
    expect([...host.querySelectorAll<HTMLElement>("[data-grant-row]")].map((r) => r.dataset.grantRow)).toEqual(["s"]);
    expect(host.querySelector("[data-list-loaded-only]")).toBeNull();
    act(() => root.unmount());
    host.remove();
  });

  // Review 71e1792b0 P3 1–2: the state a row says (已过期…) is filtered on, and 「正在读取名称…」 stays while a name is
  // still being read even when other rows already match.
  it("filters on the state a row says, and says names are still being read beside the rows that match", async () => {
    const plan = "af-" + "a".repeat(32);
    const late = "af-" + "b".repeat(32);
    let release!: () => void;
    names[plan] = async () => "plan-a.md";
    names[late] = () => new Promise<string>((r) => { release = () => r("plan-b.md"); });
    const items = [
      ...Array.from({ length: 8 }, (_, i) => grant({ grantId: `p${i}`, resource: { kind: "artifact", hostId: "local", artifactId: plan, version: 1 }, createdAt: `2026-11-27T0${i}:00:00Z` })),
      grant({ grantId: "late", resource: { kind: "artifact", hostId: "local", artifactId: late, version: 1 }, createdAt: "2026-11-01T00:00:00Z" }),
      grant({ grantId: "gone", state: "expired", expiresAt: "2026-11-20T00:00:00Z", resource: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.ag-z" } }, createdAt: "2026-10-01T00:00:00Z" }),
    ];
    list.mockImplementationOnce(async () => ({ ok: true, value: { items, nextCursor: null } }));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(h(GrantsPage)));
    await flush();
    const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    const type = (value: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
    const rows = () => [...host.querySelectorAll<HTMLElement>("[data-grant-row]")].map((r) => r.dataset.grantRow);
    type("plan-");
    expect(rows()).toHaveLength(8);
    expect(host.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("resolving");
    await act(async () => { release(); });
    await flush();
    expect(rows()).toHaveLength(9);
    expect(host.querySelector("[data-list-filter-none]")).toBeNull();
    type("mention-grants.settings.state.expired");
    expect(rows()).toEqual(["gone"]);
    act(() => root.unmount());
    host.remove();
  });

  it("pages by 20 over the host's pages: back is no new request; past the last row read the next host page is read (长列表 batch 1)", async () => {
    const at = (i: number) => new Date(Date.UTC(2026, 10, 27, 0, 59 - i)).toISOString();
    const first = Array.from({ length: 30 }, (_, i) => grant({ grantId: `a${i}`, resource: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.ag-z" } }, createdAt: at(i) }));
    const second = Array.from({ length: 5 }, (_, i) => grant({ grantId: `b${i}`, resource: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.ag-z" } }, createdAt: at(40 + i) }));
    list.mockClear();
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: first, nextCursor: "c2" } }));
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: second, nextCursor: null } }));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(h(GrantsPage)));
    await flush();
    const rows = () => [...host.querySelectorAll<HTMLElement>("[data-grant-row]")].map((r) => r.dataset.grantRow);
    const next = () => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!;
    expect(rows()).toHaveLength(20);
    expect(rows()[0]).toBe("a0");
    await act(async () => next().click());
    expect(rows()).toEqual(Array.from({ length: 10 }, (_, i) => `a${20 + i}`));
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => host.querySelector<HTMLButtonElement>("[data-list-page-prev]")!.click());
    expect(rows()[0]).toBe("a0");
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => next().click());
    expect(list).toHaveBeenCalledTimes(1);
    // The last page read is not full: 下一页 reads the next host page and fills it where it is.
    await act(async () => next().click());
    await flush();
    expect(list).toHaveBeenCalledTimes(2);
    expect(rows()).toEqual([...Array.from({ length: 10 }, (_, i) => `a${20 + i}`), "b0", "b1", "b2", "b3", "b4"]);
    expect(next().disabled).toBe(true);
    act(() => root.unmount());
    host.remove();
  });
});

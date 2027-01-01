// @vitest-environment jsdom
// 设置 › 协作 › 共享的访问 as a host-paged list page: the long-list review 4157ce3b3 cases.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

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
const list = vi.fn<(q: { parentId?: string; state?: string; cursor?: string }) => Promise<unknown>>(async (q) => ({ ok: true, value: { items: q.parentId ? children : roots, nextCursor: null as string | null } }));
const revoke = vi.fn();
const get = vi.fn();
const names: Record<string, () => Promise<string>> = {};
const artifactStoreGet = vi.fn(async (id: string) => ({ artifact: { name: names[id] ? await names[id]!() : "plan.md" }, versions: [] }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ mentionGrantList: list, mentionGrantRevoke: revoke, mentionGrantGet: get, artifactStoreGet }) }));

const { GrantsPage } = await import("../src/renderer/src/modules/mention-grants/GrantsSettings");
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });


// 长列表 batch 1 review 4157ce3b3: a late answer does not overwrite another range (P2-4); a link opens its record on its
// page, under 全部 when 有效 does not hold it, or says it was not found (P2-3); a 撤销 refused after its row left the page
// is said in the bar with what was shared, and under the row once it is back (P2-5).
const { useApp } = await import("../src/renderer/src/store");
const many = (n: number, prefix = "g", patch: (i: number) => Record<string, unknown> = () => ({})) =>
  Array.from({ length: n }, (_, i) => grant({ grantId: `${prefix}${i}`, resource: { kind: "agent", agent: { hostId: "local", sessionId: `cutex.ag-${prefix}${i}` } }, createdAt: new Date(Date.UTC(2026, 10, 27, 23, 59 - i)).toISOString(), ...patch(i) }));
const deferred = () => { let release!: () => void; const p = new Promise<void>((r) => { release = r; }); return { p, release }; };
// Every page mounted is unmounted after its case, and the host mocks reset, even when an assertion stopped it early
// (review e4eedff49 P3: a page left mounted made the next case fail too).
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanups.splice(0)) done();
  vi.useRealTimers();
  list.mockReset(); get.mockReset(); revoke.mockReset();
  useApp.setState({ settingsFocus: null });
});
async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let gone = false;
  const done = () => { if (gone) return; gone = true; act(() => root.unmount()); host.remove(); };
  cleanups.push(done);
  await act(async () => root.render(h(GrantsPage)));
  await flush();
  return { host, done };
}
// Rows scrolled to (one stub for the file: each describe's cases read and clear it).
const scrolled: string[] = [];
Element.prototype.scrollIntoView = function (this: Element) { scrolled.push((this as HTMLElement).dataset.grantRow ?? this.id); };
const ids = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-grant-row]")].map((r) => r.dataset.grantRow);

describe("共享的访问 · review 4157ce3b3", () => {
  it("P2-4: a next page under 有效 that answers after 全部 was chosen does not replace 全部's rows", async () => {
    const held = deferred();
    list.mockReset();
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: many(30), nextCursor: "c2" } }));
    list.mockImplementationOnce(async () => { await held.p; return { ok: true, value: { items: many(10, "late"), nextCursor: null } }; });
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: many(25, "all"), nextCursor: null } }));
    const { host, done } = await mount();
    const next = () => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!;
    await act(async () => next().click());
    await act(async () => next().click()); // past the 30 read: asks the host's next page (held)
    await act(async () => [...host.querySelectorAll<HTMLElement>("[role=radio]")].find((b) => b.textContent === "mention-grants.settings.filter.all")!.click());
    await flush();
    expect(ids(host)[0]).toBe("all0");
    await act(async () => held.release());
    await flush();
    expect(ids(host)[0]).toBe("all0");
    expect(ids(host)).toHaveLength(20);
    expect(host.querySelector("[data-mention-grants-count]")?.textContent).toContain("countAll");
    done();
  });

  it("P2-3: a link to a record on page 2 turns to it; a record not 有效 is found under 全部; one not there says so", async () => {
    list.mockReset();
    list.mockImplementation(async (q: { parentId?: string; state?: string }) => ({ ok: true, value: { items: q.state === "active" ? many(46) : [...many(46), grant({ grantId: "gone", state: "expired", createdAt: "2026-10-01T00:00:00Z", resource: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.ag-x" } } })], nextCursor: null } }));
    get.mockResolvedValue({ ok: false, error: { code: "notFound", retryable: false } });
    const { host, done } = await mount();
    expect(ids(host)).toContain("g0");
    await act(async () => { useApp.setState({ settingsFocus: { anchor: "grant-g34" } }); });
    await flush();
    expect(ids(host)).toContain("g34");
    expect(host.querySelector("[data-list-pager-range]")?.textContent).toContain('"from":21');
    // A filter typed after the link is kept.
    const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "ag-g1"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await flush();
    expect(input.value).toBe("ag-g1");
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, ""); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { useApp.setState({ settingsFocus: { anchor: "grant-gone" } }); });
    await flush();
    await flush();
    expect(host.querySelector('[role=radio][aria-checked=true]')?.textContent).toBe("mention-grants.settings.filter.all");
    expect(ids(host)).toContain("gone");
    await act(async () => { useApp.setState({ settingsFocus: { anchor: "grant-nowhere" } }); });
    await flush();
    await flush();
    expect(host.querySelector("[data-grant-link-missing]")?.textContent).toContain("mention-grants.settings.linkMissing");
    list.mockReset();
    done();
  });

  it("P2-5: a 撤销 refused after its row left the page is said in the bar, and under the row once back", async () => {
    list.mockReset();
    list.mockImplementation(async () => ({ ok: true, value: { items: many(30), nextCursor: null } }));
    const held = deferred();
    revoke.mockImplementationOnce(async () => { await held.p; return { ok: false, error: { code: "peerUnavailable", retryable: true } }; });
    const { host, done } = await mount();
    const row = host.querySelector<HTMLElement>('[data-grant-row="g1"]')!;
    const button = [...row.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "mention-grants.settings.revoke")!;
    act(() => button.click());
    act(() => button.click());
    await act(async () => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    await act(async () => held.release());
    await flush();
    const away = host.querySelector('[data-grant-failed-away="g1"]');
    expect(away?.textContent).toContain("mention-grants.settings.revokeFailed");
    expect(host.querySelector("[data-list-subpage-notice]")).not.toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>("[data-list-page-prev]")!.click());
    expect(host.querySelector('[data-grant-failed="g1"]')?.textContent).toContain("peerUnavailable");
    list.mockReset();
    done();
  });
});

// Review f9c359c46: finding a linked record stops on a failed read or a cursor given again (P2-1); a re-share is found
// however slow its read, past a cache read before it was made, and past the root's first page of re-shares (P2-2); a
// next page that answers after a filter was typed and cleared again does not move the page (P2-3).
describe("共享的访问 · review f9c359c46", () => {
  const cursorReads = (cursor: string) => list.mock.calls.filter(([q]) => (q as { cursor?: string }).cursor === cursor).length;
  const open = (id: string) => act(async () => { useApp.setState({ settingsFocus: { anchor: `grant-${id}` } }); });
  const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };

  it.each([
    ["refused", async () => ({ ok: false, error: { code: "notAllowed", retryable: false } })],
    ["thrown", async () => { throw new Error("boom"); }],
  ] as const)("P2-1: a read %s while finding a link stops; no more reads of that cursor until 重试", async (_, fail) => {
    list.mockReset();
    list.mockImplementation(async (q: { state?: string; cursor?: string }) => (q.cursor === "c2" ? fail() : { ok: true, value: { items: many(q.state === "active" ? 5 : 30), nextCursor: q.state === "active" ? null : "c2" } }));
    const { host, done } = await mount();
    await open("far");
    await settle();
    expect(cursorReads("c2")).toBe(1);
    expect(host.querySelector("[data-grant-read-failed]")).not.toBeNull();
    // 重试 reads it once more, and stops again.
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[data-grant-read-failed] button")].find((b) => b.textContent === "hostAction.retry")!.click());
    await settle();
    expect(cursorReads("c2")).toBe(2);
    list.mockReset();
    done();
  });

  it("P2-1: a cursor the host gives again ends the finding as not found", async () => {
    list.mockReset();
    list.mockImplementation(async (q: { state?: string; cursor?: string }) => ({ ok: true, value: { items: q.cursor ? [] : many(q.state === "active" ? 5 : 30), nextCursor: q.state === "active" ? null : "c2" } }));
    get.mockResolvedValue({ ok: false, error: { code: "notFound", retryable: false } });
    const { host, done } = await mount();
    await open("far");
    await settle();
    expect(cursorReads("c2")).toBe(1);
    expect(host.querySelector('[data-grant-link-missing="far"]')).not.toBeNull();
    list.mockReset();
    done();
  });

  const rootOf = (n: number) => [grant({ grantId: "root", childCount: n, createdAt: "2026-11-28T00:00:00Z" }), ...many(3)];
  const kids = (ids: readonly string[]) => ids.map((id) => grant({ grantId: id, parentId: "root", depth: 1 }));

  it("P2-2: a re-share whose read answers after more than 3 s is scrolled to once drawn", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    try {
      const held = deferred();
      list.mockReset();
      list.mockImplementation(async (q: { parentId?: string }) => { if (q.parentId) await held.p; return { ok: true, value: { items: q.parentId ? kids(["k1", "k2"]) : rootOf(2), nextCursor: null } }; });
      get.mockImplementation(async (id: string) => ({ ok: true, value: grant({ grantId: id, parentId: "root", depth: 1 }) }));
      scrolled.length = 0;
      const { host, done } = await mount();
      await open("k2");
      await settle();
      await act(async () => { vi.advanceTimersByTime(4000); });
      await act(async () => held.release());
      await settle();
      expect(ids(host)).toContain("k2");
      expect(scrolled).toContain("k2");
      list.mockReset(); get.mockReset();
      done();
    } finally { vi.useRealTimers(); }
  });

  it("P2-2: a re-share made after its root's re-shares were read: read again, found and scrolled to", async () => {
    let made = ["k1"];
    list.mockReset();
    list.mockImplementation(async (q: { parentId?: string }) => ({ ok: true, value: { items: q.parentId ? kids(made) : rootOf(made.length), nextCursor: null } }));
    get.mockImplementation(async (id: string) => ({ ok: true, value: grant({ grantId: id, parentId: "root", depth: 1 }) }));
    scrolled.length = 0;
    const { host, done } = await mount();
    await open("k1");
    await settle();
    expect(scrolled).toContain("k1");
    made = ["k1", "k9"];
    await open("k9");
    await settle();
    expect(ids(host)).toContain("k9");
    expect(scrolled).toContain("k9");
    expect(host.querySelector("[data-grant-link-missing]")).toBeNull();
    list.mockReset(); get.mockReset();
    done();
  });

  it("P2-2: the 101st re-share (the root's second page of re-shares) is read, found and scrolled to", async () => {
    const first = Array.from({ length: 100 }, (_, i) => `k${i}`);
    list.mockReset();
    list.mockImplementation(async (q: { parentId?: string; cursor?: string }) => ({ ok: true, value: q.parentId ? (q.cursor === "p2" ? { items: kids(["k100"]), nextCursor: null } : { items: kids(first), nextCursor: "p2" }) : { items: rootOf(101), nextCursor: null } }));
    get.mockImplementation(async (id: string) => ({ ok: true, value: grant({ grantId: id, parentId: "root", depth: 1 }) }));
    scrolled.length = 0;
    const { host, done } = await mount();
    await open("k100");
    await settle();
    expect(ids(host)).toContain("k100");
    expect(scrolled).toContain("k100");
    list.mockReset(); get.mockReset();
    done();
  });

  it("P2-3: a next page asked for, then a filter typed and cleared again: its late answer does not move the page", async () => {
    const held = deferred();
    list.mockReset();
    list.mockImplementationOnce(async () => ({ ok: true, value: { items: many(40), nextCursor: "c2" } }));
    list.mockImplementationOnce(async () => { await held.p; return { ok: true, value: { items: many(20, "late"), nextCursor: null } }; });
    const { host, done } = await mount();
    const next = () => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!;
    await act(async () => next().click());
    expect(ids(host)[0]).toBe("g20");
    await act(async () => next().click()); // past the 40 read: asks the host (held)
    const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    const type = (v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v); input.dispatchEvent(new Event("input", { bubbles: true })); });
    type("zzz");
    await flush();
    type("");
    await flush();
    expect(ids(host)[0]).toBe("g0");
    await act(async () => held.release());
    await flush();
    expect(ids(host)[0]).toBe("g0");
    list.mockReset();
    done();
  });
});

// Review c04570503: 重试 after a re-share read failed (in the bar or under the row, first page of re-shares or a later
// one) goes on with the finding — the notice goes and the re-share is scrolled to (P2-1); the host's grantNotFound is
// "not found", not a failed read (P2-2); a batch the host gives again adds no rows and does not turn the page (P3).
describe("共享的访问 · review c04570503", () => {
  const open = (id: string) => act(async () => { useApp.setState({ settingsFocus: { anchor: `grant-${id}` } }); });
  const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };
  const roots = [grant({ grantId: "root", childCount: 101, createdAt: "2026-11-28T00:00:00Z" }), ...many(3)];
  const kids = (ids: readonly string[]) => ids.map((id) => grant({ grantId: id, parentId: "root", depth: 1 }));
  const first = Array.from({ length: 100 }, (_, i) => `k${i}`);

  it.each([
    ["the bar", "first", "[data-grant-link-failed] button"],
    ["the row", "first", "[data-grant-children-failed] button"],
    ["the bar", "later", "[data-grant-link-failed] button"],
    ["the row", "later", "[data-grant-children-failed] button"],
  ] as const)("P2-1: 重试 in %s after the %s page of re-shares failed once: found, scrolled to, no notice left", async (_, which, button) => {
    let failed = false;
    list.mockReset();
    list.mockImplementation(async (q: { parentId?: string; cursor?: string }) => {
      if (!q.parentId) return { ok: true, value: { items: roots, nextCursor: null } };
      if (!failed && (which === "first" ? !q.cursor : q.cursor === "p2")) { failed = true; return { ok: false, error: { code: "peerUnavailable", retryable: true } }; }
      return { ok: true, value: q.cursor === "p2" ? { items: kids(["k100"]), nextCursor: null } : { items: kids(first), nextCursor: "p2" } };
    });
    get.mockImplementation(async (id: string) => ({ ok: true, value: grant({ grantId: id, parentId: "root", depth: 1 }) }));
    scrolled.length = 0;
    const { host, done } = await mount();
    await open("k100");
    await settle();
    expect(host.querySelector("[data-grant-link-failed]")).not.toBeNull();
    expect(scrolled).not.toContain("k100");
    const retry = [...host.querySelectorAll<HTMLButtonElement>(button)].find((b) => b.textContent === "hostAction.retry")!;
    await act(async () => retry.click());
    await settle();
    expect(ids(host)).toContain("k100");
    expect(scrolled.filter((id) => id === "k100")).toHaveLength(1);
    expect(host.querySelector("[data-grant-link-failed]")).toBeNull();
    expect(host.querySelector("[data-grant-children-failed]")).toBeNull();
    list.mockReset(); get.mockReset();
    done();
  });

  it("P2-2: the host's grantNotFound says not found, without 重试", async () => {
    list.mockReset();
    list.mockImplementation(async () => ({ ok: true, value: { items: many(5), nextCursor: null } }));
    get.mockResolvedValue({ ok: false, error: { code: "grantNotFound", retryable: false } });
    const { host, done } = await mount();
    await open("nowhere");
    await settle();
    expect(host.querySelector('[data-grant-link-missing="nowhere"]')).not.toBeNull();
    expect(host.querySelector("[data-grant-link-failed]")).toBeNull();
    get.mockReset(); list.mockReset();
    done();
  });

  it("P3: a batch the host gives again adds no rows and does not turn the page", async () => {
    list.mockReset();
    list.mockImplementation(async () => ({ ok: true, value: { items: many(20), nextCursor: "same" } }));
    const { host, done } = await mount();
    await act(async () => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    await flush();
    expect(ids(host)).toHaveLength(20);
    expect(new Set(ids(host)).size).toBe(20);
    expect(ids(host)[0]).toBe("g0");
    list.mockReset();
    done();
  });
});

// @vitest-environment jsdom
// Long lists by where they are (docs/ui/long-list.md §0/§3, owner 2026-12-19): a list sharing a page shows five rows and
// 「全部（M）›」; a list that is its page is paged (每页 20 / 50 / 100 / 全部, remembered per list), the filter or the range
// going back to page 1 and a linked row's page shown. Applied first to 浏览器 → 「Maid 的身份」: the card's five are live
// agents, open tabs first then the most recently used; 清除身份数据 is confirmed by a second click in the ⋯ menu.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }), translate: (key: string) => key }));
const menus: { entries: unknown[] }[] = [];
vi.mock("../src/renderer/src/lib/contextMenu", async (load) => {
  const real = await load<typeof import("../src/renderer/src/lib/contextMenu")>();
  return { ...real, openMenuFrom: (_el: HTMLElement, entries: unknown[]) => { menus.push({ entries }); } };
});

const pages = await import("../src/renderer/src/lib/listPages");
const { pageCount, pageNumbers, pageOf, pageRange, readPageSize, usePagedList, ON_PAGE, DEFAULT_PAGE_SIZE } = pages;
type PagedList<T> = import("../src/renderer/src/lib/listPages").PagedList<T>;
const { ListPager } = await import("../src/renderer/src/components/ListPager");
const { ListPreview } = await import("../src/renderer/src/components/ListPreview");
const { useApp } = await import("../src/renderer/src/store");
const { cardRows, inScope, recentFirst } = await import("../src/renderer/src/modules/browser/agentIdentityList");
const { selectStep } = await import("../src/renderer/src/lib/contextMenu");
const { mockBrowserIdentities } = await import("../src/renderer/src/modules/browser/mock");
const { AgentIdentitiesSection, AgentIdentitiesSubPage } = await import("../src/renderer/src/modules/browser/IdentityAccess");
const { useBrowserAccess } = await import("../src/renderer/src/lib/browserIdentityAccess");
type AgentIdRow = import("../src/renderer/src/modules/browser/agentIdentityList").AgentIdRow;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
}
beforeEach(() => { localStorage.clear(); menus.length = 0; });
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = root = null;
});

describe("pages", () => {
  it("counts, ranges and the page of a row", () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(189, 20)).toBe(10);
    expect(pageCount(189, 0)).toBe(1);
    expect(pageRange(10, 20, 189)).toEqual({ page: 10, from: 180, to: 189 });
    // Past the last page (rows removed): the last page.
    expect(pageRange(12, 20, 189)).toEqual({ page: 10, from: 180, to: 189 });
    expect(pageRange(3, 0, 189)).toEqual({ page: 1, from: 0, to: 189 });
    expect(pageOf(0, 20)).toBe(1);
    expect(pageOf(39, 20)).toBe(2);
    expect(pageOf(40, 20)).toBe(3);
    expect(pageOf(150, 0)).toBe(1);
  });
  it("page buttons: first, last, the current one and its neighbours", () => {
    expect(pageNumbers(1, 10)).toEqual([1, 2, "gap", 10]);
    expect(pageNumbers(7, 10)).toEqual([1, "gap", 6, 7, 8, "gap", 10]);
    expect(pageNumbers(3, 4)).toEqual([1, 2, 3, 4]);
    expect(pageNumbers(1, 1)).toEqual([1]);
  });
});

function mountPaged(items: readonly string[], opts: { id?: string; scope?: string; order?: string; reveal?(x: string): boolean; revealKey?: string | null } = {}) {
  const out: { list: PagedList<string> | null; render(next: Partial<typeof opts> & { items?: readonly string[] }): void } = { list: null, render: () => {} };
  function Probe(p: typeof opts & { items: readonly string[] }) {
    out.list = usePagedList(p.items, { id: p.id ?? "test.list", text: (x) => [x], compare: (a, b) => a.localeCompare(b), scope: p.scope, order: p.order, reveal: p.reveal, revealKey: p.revealKey });
    return null;
  }
  let props = { ...opts, items };
  mount(h(Probe, props));
  out.render = (next) => { props = { ...props, ...next }; act(() => root!.render(h(Probe, props))); };
  return out;
}
const rows = (n: number) => Array.from({ length: n }, (_, i) => `row ${String(i).padStart(3, "0")}`);

describe("usePagedList", () => {
  it("20 a page by default, in order; turns pages", () => {
    const at = mountPaged([...rows(189)].reverse());
    expect(at.list!.size).toBe(DEFAULT_PAGE_SIZE);
    expect(at.list!.pages).toBe(10);
    expect(at.list!.rows[0]).toBe("row 000");
    expect(at.list!.rows).toHaveLength(20);
    act(() => at.list!.setPage(7));
    expect(at.list!.from).toBe(120);
    expect(at.list!.rows[0]).toBe("row 120");
    act(() => at.list!.setPage(10));
    expect(at.list!.rows).toHaveLength(9);
  });
  it("remembers the page size per list; a new size starts at page 1", () => {
    const at = mountPaged(rows(189), { id: "list.a" });
    act(() => at.list!.setPage(4));
    act(() => at.list!.setSize(50));
    expect(at.list!.page).toBe(1);
    expect(at.list!.pages).toBe(4);
    expect(readPageSize("list.a")).toBe(50);
    expect(readPageSize("list.b")).toBe(DEFAULT_PAGE_SIZE);
    act(() => root!.unmount());
    host!.remove();
    const again = mountPaged(rows(189), { id: "list.a" });
    expect(again.list!.size).toBe(50);
    act(() => again.list!.setSize(0));
    expect(again.list!.rows).toHaveLength(189);
    expect(again.list!.pages).toBe(1);
  });
  it("ignores a stored size that is not on offer", () => {
    localStorage.setItem("cutex-desktop.listPageSize", JSON.stringify({ "list.a": 37 }));
    expect(readPageSize("list.a")).toBe(DEFAULT_PAGE_SIZE);
    localStorage.setItem("cutex-desktop.listPageSize", "{not json");
    expect(readPageSize("list.a")).toBe(DEFAULT_PAGE_SIZE);
  });
  it("a new filter or range goes back to page 1; clearing the filter does not restore the old page", () => {
    const at = mountPaged(rows(189));
    act(() => at.list!.setPage(6));
    act(() => at.list!.setQuery("row 1"));
    expect(at.list!.page).toBe(1);
    expect(at.list!.matched).toHaveLength(89);
    act(() => at.list!.setPage(3));
    act(() => at.list!.setQuery(""));
    expect(at.list!.page).toBe(1);
    act(() => at.list!.setPage(5));
    at.render({ scope: "archived" });
    expect(at.list!.page).toBe(1);
  });
  it("a page left past the end by a removal shows the last page", () => {
    const at = mountPaged(rows(189));
    act(() => at.list!.setPage(10));
    at.render({ items: rows(150) });
    expect(at.list!.page).toBe(8);
    expect(at.list!.rows.at(-1)).toBe("row 149");
  });
  it("a row a link opened: its page is shown, once per link", () => {
    const at = mountPaged(rows(189), { reveal: (x) => x === "row 133", revealKey: "link-1" });
    expect(at.list!.page).toBe(7);
    expect(at.list!.rows).toContain("row 133");
    act(() => at.list!.setPage(2));
    at.render({});
    expect(at.list!.page).toBe(2);
    at.render({ reveal: (x) => x === "row 045", revealKey: "link-2" });
    expect(at.list!.page).toBe(3);
  });
  it("a filter that hides the linked row is cleared", () => {
    const at = mountPaged(rows(189));
    act(() => at.list!.setQuery("row 0"));
    at.render({ reveal: (x) => x === "row 170", revealKey: "link-3" });
    expect(at.list!.query).toBe("");
    expect(at.list!.page).toBe(9);
    expect(at.list!.rows).toContain("row 170");
  });
});

describe("ListPager", () => {
  function Paged({ n }: { n: number }) {
    const list = usePagedList(rows(n), { id: "pager", text: (x) => [x] });
    return h(ListPager, { list });
  }
  it("nothing while every row fits the smallest page", () => {
    mount(h(Paged, { n: 20 }));
    expect(host!.querySelector("[data-list-pager]")).toBeNull();
  });
  it("the range, the pages and the size; ‹ › turn pages", () => {
    mount(h(Paged, { n: 189 }));
    expect(host!.querySelector("[data-list-pager-range]")!.textContent).toBe('list.pager.range {"from":1,"to":20,"total":189}');
    expect([...host!.querySelectorAll("[data-list-page]")].map((b) => b.textContent)).toEqual(["1", "2", "10"]);
    expect((host!.querySelector("[data-list-page-prev]") as HTMLButtonElement).disabled).toBe(true);
    act(() => (host!.querySelector("[data-list-page-next]") as HTMLButtonElement).click());
    expect(host!.querySelector("[data-list-pager-range]")!.textContent).toBe('list.pager.range {"from":21,"to":40,"total":189}');
    act(() => (host!.querySelector('[data-list-page="10"]') as HTMLButtonElement).click());
    expect(host!.querySelector('[aria-current="page"]')!.textContent).toBe("10");
    expect((host!.querySelector("[data-list-page-next]") as HTMLButtonElement).disabled).toBe(true);
    expect([...host!.querySelectorAll("[data-list-page-size] option")].map((o) => o.getAttribute("value"))).toEqual(["20", "50", "100", "0"]);
  });
});

const agent = (key: string, extra: Partial<AgentIdRow["view"]> = {}, row: Partial<AgentIdRow> = {}): AgentIdRow => ({
  view: { key, hostId: "local", sessionId: key, agentName: key, createdAt: 0, lastUsedAt: 0, openTabs: 0, ...extra },
  name: key, formal: null, session: null, retired: false, gone: false, sites: 0, ...row,
});

describe("「Maid 的身份」: the card's five and the ranges", () => {
  it("live agents only; open tabs first, then the most recently used", () => {
    const list = [
      agent("old", { lastUsedAt: 10 }), agent("recent", { lastUsedAt: 900 }), agent("tabs-old", { lastUsedAt: 5, openTabs: 2 }),
      agent("archived", { lastUsedAt: 9999, openTabs: 1 }, { retired: true }), agent("gone", { lastUsedAt: 9998 }, { gone: true }),
      agent("b", { lastUsedAt: 500 }), agent("a", { lastUsedAt: 500 }), agent("mid", { lastUsedAt: 300 }), agent("tabs-new", { lastUsedAt: 800, openTabs: 1 }),
    ];
    expect(cardRows(list).map((r) => r.view.key)).toEqual(["tabs-new", "tabs-old", "recent", "a", "b"]);
    expect(cardRows(list)).toHaveLength(ON_PAGE);
    expect([...list].sort(recentFirst)[0]!.view.key).toBe("archived");
  });
  it("在用 / 有 Cookie / 已归档: archived and no-longer-listed agents only under 已归档", () => {
    const list = [agent("live"), agent("cookies", {}, { sites: 3 }), agent("failed", {}, { sites: "failed" }), agent("retired", {}, { retired: true, sites: 4 }), agent("gone", {}, { gone: true })];
    const of = (scope: "live" | "cookies" | "archived") => list.filter((r) => inScope(r, scope)).map((r) => r.view.key);
    expect(of("live")).toEqual(["live", "cookies", "failed"]);
    expect(of("cookies")).toEqual(["cookies"]);
    expect(of("archived")).toEqual(["retired", "gone"]);
  });
});

describe("「Maid 的身份」 in Settings (mock bridge, 200 identities)", () => {
  let ids: ReturnType<typeof mockBrowserIdentities>;
  beforeEach(() => {
    history.replaceState(null, "", "/?maidIds");
    ids = mockBrowserIdentities();
    (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = ids;
    useBrowserAccess.setState({ supported: false, identities: null, agents: null });
  });
  afterEach(() => { history.replaceState(null, "", "/"); delete (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities; });

  it("the card: five rows and 全部（200）", async () => {
    mount(h(AgentIdentitiesSection));
    await flush(); await flush();
    expect(host!.querySelectorAll("[data-list-preview] [data-agent-identity]")).toHaveLength(ON_PAGE);
    expect(host!.querySelector("[data-settings-subpage]")!.textContent).toContain('list.all {"n":200}');
    // Open tabs first.
    const tabs = [...host!.querySelectorAll("[data-agent-identity]")].map((r) => Number(r.querySelector("[data-agent-identity-tabs]")?.getAttribute("data-agent-identity-tabs") ?? 0));
    expect(tabs.every((n) => n > 0)).toBe(true);
  });

  it("the sub-page: 20 a page, the range in its bar; ⋯ arms 清除身份数据 before clearing", async () => {
    mount(h(AgentIdentitiesSubPage));
    await flush(); await flush();
    expect(host!.querySelectorAll("[data-list-subpage] [data-agent-identity]")).toHaveLength(20);
    expect(host!.querySelector("[data-list-pager-range]")!.textContent).toBe('list.pager.range {"from":1,"to":20,"total":200}');
    const first = host!.querySelector("[data-list-subpage] [data-agent-identity]")!;
    const key = first.getAttribute("data-agent-identity")!;
    act(() => (first.querySelector("button") as HTMLButtonElement).click());
    const entries = menus.at(-1)!.entries.filter(Boolean) as { label: string; armed?: string; danger?: boolean; note?: boolean; onSelect(): void }[];
    expect(entries[0]!.label).toMatch(/^browser\.agentIds\.lastUsed /);
    expect(entries[0]!.note).toBe(true);
    expect(entries.slice(1).map((e) => e.label)).toEqual(["browser.agentIds.signIn", "browser.agentIds.clear"]);
    const clear = entries[2]!;
    expect(clear.danger).toBe(true);
    expect(clear.armed).toMatch(/^browser\.agentIds\.clearArmed /);
    // The first select arms the row; only the second runs it.
    expect(selectStep(clear, null)).toBe("arm");
    expect(selectStep(clear, clear)).toBe("run");
    await act(async () => clear.onSelect());
    await flush();
    expect((await ids.agentIdentities()).some((a) => a.key === key)).toBe(false);
  });
});

// Review 3dd355ca4 (P2-1, P2-2, P2-3): each case below failed on 3dd355ca4.
describe("review 3dd355ca4 P2-1: any change of view starts at page 1, and stays there", () => {
  it("clearing the filter without turning a page does not bring the old page back", () => {
    const at = mountPaged(rows(189));
    act(() => at.list!.setPage(7));
    act(() => at.list!.setQuery("row"));
    expect(at.list!.page).toBe(1);
    act(() => at.list!.setQuery(""));
    expect(at.list!.page).toBe(1);
    expect(at.list!.rows[0]).toBe("row 000");
  });
  it("a range there and back again: page 1", () => {
    const at = mountPaged(rows(189), { scope: "live" });
    act(() => at.list!.setPage(7));
    at.render({ scope: "cookies" });
    expect(at.list!.page).toBe(1);
    at.render({ scope: "live" });
    expect(at.list!.page).toBe(1);
  });
  it("another order starts at page 1", () => {
    const at = mountPaged(rows(189), { order: "name" });
    act(() => at.list!.setPage(5));
    at.render({ order: "recent" });
    expect(at.list!.page).toBe(1);
  });
  it("41 → 40 → 41 rows: the page a removal fell back to is kept", () => {
    const at = mountPaged(rows(41));
    act(() => at.list!.setPage(3));
    at.render({ items: rows(40) });
    expect(at.list!.page).toBe(2);
    at.render({ items: rows(41) });
    expect(at.list!.page).toBe(2);
  });
  it("another list reads its own page size and starts at page 1", () => {
    localStorage.setItem("cutex-desktop.listPageSize", JSON.stringify({ "list.b": 50 }));
    const at = mountPaged(rows(189), { id: "list.a" });
    act(() => at.list!.setPage(7));
    at.render({ id: "list.b" });
    expect(at.list!.size).toBe(50);
    expect(at.list!.page).toBe(1);
  });
  it("the view key changes with filter, range and page size, not with the page", () => {
    const at = mountPaged(rows(189));
    const first = at.list!.view;
    act(() => at.list!.setPage(3));
    expect(at.list!.view).toBe(first);
    act(() => at.list!.setSize(50));
    expect(at.list!.view).not.toBe(first);
  });
  it("ListSubPage: another view of a list scrolled past its top goes back to its first row", async () => {
    const { ListSubPage } = await import("../src/renderer/src/components/ListSubPage");
    const scrolled = vi.fn();
    const page = (view: string) => h(ListSubPage, { query: "", onQuery: () => {}, order: "", view, children: h("div") });
    mount(page("a"));
    const section = host!.querySelector("[data-list-subpage]") as HTMLElement;
    const bar = host!.querySelector("[data-list-subpage-bar]") as HTMLElement;
    section.getBoundingClientRect = () => ({ top: -600 }) as DOMRect;
    bar.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    section.scrollIntoView = scrolled;
    act(() => root!.render(page("a")));
    expect(scrolled).not.toHaveBeenCalled();
    act(() => root!.render(page("b")));
    expect(scrolled).toHaveBeenCalledWith({ block: "start" });
  });
});

describe("review 3dd355ca4 P2-2: a row not on the card always has a way in", () => {
  const card = (total: number, shown: number) => {
    mount(h(ListPreview, { total, shown, basis: "basis", none: "none", onAll: () => {}, children: null }));
    const out = { all: host!.querySelector("[data-settings-subpage]")?.textContent ?? null, basis: host!.querySelector("[data-list-basis]")?.textContent ?? null };
    act(() => root!.unmount()); host!.remove();
    return out;
  };
  it("1 identity, archived: 全部（1） and 「none」, not the basis", () => {
    expect(card(1, 0)).toEqual({ all: 'list.all {"n":1}', basis: "none" });
  });
  it("5 identities, 2 in use: 全部（5）", () => {
    expect(card(5, 2).all).toBe('list.all {"n":5}');
  });
  it("6 → 5 identities, all in use: 全部 while one is left out, none once all are on the card", () => {
    expect(card(6, 5).all).toBe('list.all {"n":6}');
    expect(card(5, 5)).toEqual({ all: null, basis: null });
  });
});

describe("review 3dd355ca4 P2-2 / P2-3 in Settings (mock bridge)", () => {
  let ids: ReturnType<typeof mockBrowserIdentities>;
  const before = useApp.getState().sidebar;
  beforeEach(() => {
    ids = mockBrowserIdentities();
    (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = ids;
    useBrowserAccess.setState({ supported: false, identities: null, agents: null });
  });
  afterEach(() => {
    useApp.setState({ sidebar: before });
    history.replaceState(null, "", "/");
    delete (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities;
  });

  it("3 identities, one in use (Kai archived, Eva no longer listed): one row, 「全部（3）」", async () => {
    // This computer's list read: Kai archived, Eva not in it; Rei is on a host not read (not judged).
    useApp.setState({ sidebar: { active: [], retired: [{ cutexSessionId: "kai", displayName: "Kai" }], hostRows: {} } as unknown as ReturnType<typeof useApp.getState>["sidebar"] });
    mount(h(AgentIdentitiesSection));
    await flush(); await flush();
    expect([...host!.querySelectorAll("[data-list-preview] [data-agent-identity]")].map((r) => r.getAttribute("data-agent-identity"))).toHaveLength(1);
    expect(host!.querySelector("[data-settings-subpage]")!.textContent).toContain('list.all {"n":3}');
  });

  it("a failed clear is reported on its row, with the reason", async () => {
    ids.clearAgentIdentity = async () => { throw new Error("browser_identity_busy"); };
    mount(h(AgentIdentitiesSection));
    await flush(); await flush();
    const row = host!.querySelector("[data-agent-identity]")!;
    act(() => (row.querySelector("button") as HTMLButtonElement).click());
    const clear = (menus.at(-1)!.entries.filter(Boolean) as { label: string; onSelect(): void }[]).find((e) => e.label === "browser.agentIds.clear")!;
    await act(async () => clear.onSelect());
    await flush();
    const alert = row.querySelector('[role="alert"][data-agent-identity-failed]');
    expect(alert?.textContent).toMatch(/^browser\.agentIds\.clearFailed /);
  });

  it("a failure of a row on another page shows in the bar, which stays in view", async () => {
    history.replaceState(null, "", "/?maidIds");
    ids = mockBrowserIdentities();
    ids.clearAgentIdentity = async () => { throw new Error("browser_identity_busy"); };
    (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = ids;
    mount(h(AgentIdentitiesSubPage));
    await flush(); await flush();
    const row = host!.querySelector("[data-list-subpage] [data-agent-identity]")!;
    const key = row.getAttribute("data-agent-identity");
    act(() => (row.querySelector("button") as HTMLButtonElement).click());
    const clear = (menus.at(-1)!.entries.filter(Boolean) as { label: string; onSelect(): void }[]).find((e) => e.label === "browser.agentIds.clear")!;
    act(() => (host!.querySelector("[data-list-page-next]") as HTMLButtonElement).click());
    await act(async () => clear.onSelect());
    await flush();
    expect(host!.querySelector(`[data-list-subpage-bar] [data-agent-identity-failed-away="${key}"]`)).not.toBeNull();
    act(() => (host!.querySelector('[data-list-page="1"]') as HTMLButtonElement).click());
    expect(host!.querySelector(`[data-agent-identity="${key}"] [data-agent-identity-failed]`)).not.toBeNull();
    expect(host!.querySelector("[data-list-subpage-notice]")).toBeNull();
  });
});

// Review 560029caf P2-3: on the row's own page, a failure line the pager covers or that is scrolled away is said in the bar.
describe("review 560029caf P2-3: a failure line not readable where it is", () => {
  let ids: ReturnType<typeof mockBrowserIdentities>;
  const realRect = Element.prototype.getBoundingClientRect;
  const realHeight = window.innerHeight;
  const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 800, width: 800, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  /** A 1440 × 900 page: the bar at 200–240, the pager at 847–891, the failure line where `line` puts it. */
  function layout(line: number) {
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.matches("[data-list-subpage-bar]")) return box(200, 40);
      if (this.matches("[data-list-pager]")) return box(847, 44);
      if (this.matches("[data-agent-identity-failed]")) return box(line, 34);
      return box(0, 0);
    };
  }
  beforeEach(() => {
    history.replaceState(null, "", "/?maidIds");
    ids = mockBrowserIdentities();
    ids.clearAgentIdentity = async () => { throw new Error("browser_identity_busy"); };
    (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = ids;
    useBrowserAccess.setState({ supported: false, identities: null, agents: null });
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = realRect;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: realHeight });
    history.replaceState(null, "", "/");
    delete (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities;
  });
  async function failOnRow(index: number) {
    mount(h(AgentIdentitiesSubPage));
    await flush(); await flush();
    const row = host!.querySelectorAll("[data-list-subpage] [data-agent-identity]")[index]!;
    act(() => (row.querySelector("button") as HTMLButtonElement).click());
    const clear = (menus.at(-1)!.entries.filter(Boolean) as { label: string; onSelect(): void }[]).find((e) => e.label === "browser.agentIds.clear")!;
    await act(async () => clear.onSelect());
    await flush();
    return row.getAttribute("data-agent-identity")!;
  }
  it("the 12th row of the first page: its line falls under the pager — the bar says it too", async () => {
    layout(845);
    const key = await failOnRow(11);
    expect(host!.querySelector(`[data-agent-identity="${key}"] [data-agent-identity-failed]`)).not.toBeNull();
    expect(host!.querySelector(`[data-list-subpage-notice] [data-agent-identity-failed-away="${key}"]`)).not.toBeNull();
  });
  it("scrolled far down the same page before the answer came: the bar says it", async () => {
    layout(-1160);
    const key = await failOnRow(0);
    expect(host!.querySelector(`[data-list-subpage-notice] [data-agent-identity-failed-away="${key}"]`)).not.toBeNull();
  });
  it("a line in plain view: only under the row", async () => {
    layout(400);
    const key = await failOnRow(0);
    expect(host!.querySelector(`[data-agent-identity="${key}"] [data-agent-identity-failed]`)).not.toBeNull();
    expect(host!.querySelector("[data-list-subpage-notice]")).toBeNull();
  });
});

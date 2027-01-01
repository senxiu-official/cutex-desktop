// @vitest-environment jsdom
// 长列表 A (docs/ui/long-list.md, Director 12-18): events newest first, resources by name, a filter once long, 「再显示
// N 个」 a page at a time, a linked row always on screen — lib/longList and components/ShowMore — and the lists on it.
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { createElement as h, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { byName, byNewest, LIST_PAGE, useLongList, type LongList } from "../src/renderer/src/lib/longList";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, p?: object) => `${key} ${JSON.stringify(p)}`, locale: "en" }) }));
const { ShowMore } = await import("../src/renderer/src/components/ShowMore");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("orders", () => {
  it("resources by name: case-blind, numbers by value", () => {
    expect(["b", "a10", "A2", "a1"].sort(byName((x) => x, "en"))).toEqual(["a1", "A2", "a10", "b"]);
  });
  it("events newest first; a row without a readable time last, in the order given", () => {
    const rows = [{ id: "old", at: "2026-12-01T00:00:00Z" }, { id: "none", at: null }, { id: "new", at: "2026-12-18T00:00:00Z" }, { id: "bad", at: "soon" }, { id: "mid", at: "2026-12-10T00:00:00Z" }];
    expect([...rows].sort(byNewest((r) => r.at)).map((r) => r.id)).toEqual(["new", "mid", "old", "none", "bad"]);
  });
});

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = root = null;
});

function mountList(items: readonly string[], opts: { reveal?(item: string): boolean } = {}) {
  const out: { list: LongList<string> | null } = { list: null };
  function Probe({ rows }: { rows: readonly string[] }) {
    out.list = useLongList(rows, { compare: byName((x) => x), text: (x) => [x], ...opts });
    return null;
  }
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(h(Probe, { rows: items })));
  return out;
}

describe("useLongList", () => {
  const many = Array.from({ length: 120 }, (_, i) => `row ${String(i).padStart(3, "0")}`);
  it("a page at a time, in order; a new query starts at the first page", () => {
    const at = mountList([...many].reverse());
    expect(at.list!.shown).toHaveLength(LIST_PAGE);
    expect(at.list!.shown[0]).toBe("row 000");
    act(() => at.list!.more());
    expect(at.list!.shown).toHaveLength(2 * LIST_PAGE);
    act(() => at.list!.setQuery("row 1"));
    expect(at.list!.matched).toHaveLength(20);
    expect(at.list!.shown).toHaveLength(20);
    act(() => at.list!.setQuery("row"));
    expect(at.list!.shown).toHaveLength(LIST_PAGE);
    expect(at.list!.total).toBe(120);
  });
  it("a row a link opened is on screen even past the first page", () => {
    const at = mountList(Array.from({ length: 175 }, (_, i) => `row ${String(i).padStart(3, "0")}`), { reveal: (x) => x === "row 077" });
    expect(at.list!.shown).toHaveLength(78);
    // 「再显示 50 个」 adds exactly that many from what is on screen (review 988db6ac8: 78 → 150).
    act(() => at.list!.more());
    expect(at.list!.shown).toHaveLength(78 + LIST_PAGE);
    act(() => at.list!.more());
    expect(at.list!.shown).toHaveLength(175);
  });
  it("clearing the filter goes back to the first page (review 988db6ac8: it restored the old pages)", () => {
    const at = mountList(many);
    act(() => at.list!.more());
    expect(at.list!.shown).toHaveLength(100);
    act(() => at.list!.setQuery("row 0"));
    expect(at.list!.shown).toHaveLength(LIST_PAGE);
    act(() => at.list!.setQuery(""));
    expect(at.list!.shown).toHaveLength(LIST_PAGE);
  });
});

describe("ShowMore", () => {
  const render = (shown: number, total: number) => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(h(ShowMore, { shown, total, onMore: () => {} })));
    return host.querySelector("[data-list-more]");
  };
  it("names the next page and the total; nothing once all are shown", () => {
    expect(render(50, 120)?.textContent).toBe('list.showMore {"n":"50","total":"120"}');
    act(() => root!.unmount());
    host!.remove();
    expect(render(30, 70)?.textContent).toBe('list.showMore {"n":"40","total":"70"}');
    act(() => root!.unmount());
    host!.remove();
    expect(render(120, 120)).toBeNull();
  });
});

// 长列表 batch 1 (docs/ui/long-list.md §0 / §3, owner 2026-12-19): no list in a page shows 「再显示 N 个」 any more — a
// list that shares a page shows its first 5 and 「全部（M）›」, a list that is its page has the pager. Only the C lists
// keep theirs: 改动 (modules/workspace/Changes.tsx) and the service links (components/ServiceLinks.tsx, a filter only).
describe("no 「再显示 N 个」 long list in a page (batch 1 guard)", () => {
  const root = join(process.cwd(), "src/renderer/src");
  const files = (readdirSync(root, { recursive: true }) as string[])
    .map((p) => p.split(sep).join("/"))
    .filter((p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p));
  // Read once, while the cases are collected (review 1803b20c1 P3: the two cases each read ~3,000 files, which timed out
  // under load); only the files that name what the cases look for are kept.
  const sources = new Map(files.flatMap((rel) => { const text = readFileSync(join(root, rel), "utf8"); return /ShowMore|useLongList/.test(text) ? [[rel, text] as const] : []; }));
  const read = (rel: string) => sources.get(rel) ?? "";
  it("ShowMore is used only by the C list 改动", () => {
    expect(files.filter((rel) => /<ShowMore\b/.test(read(rel)))).toEqual(["modules/workspace/Changes.tsx"]);
  });
  it("useLongList is only a filter (page: Infinity), never a page at a time", () => {
    const paged = files.flatMap((rel) => {
      if (rel === "lib/longList.ts") return [];
      const text = read(rel);
      // The call's options: from 「useLongList(」 to the end of its statement.
      return [...text.matchAll(/useLongList\(/g)].filter((m) => !text.slice(m.index, text.indexOf(");", m.index) + 2).includes("page: Infinity")).map(() => rel);
    });
    expect(paged).toEqual([]);
  });
});

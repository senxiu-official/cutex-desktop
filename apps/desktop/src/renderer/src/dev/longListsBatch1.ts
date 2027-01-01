// `?longLists=N` (long lists batch 1, docs/ui/long-list.md): every batch-1 list in the mock preview gets N rows (extra
// generated rows next to the usual ones), so the card's first five + 「全部（M）›」 and the sub-page's filter and pager
// can be looked at. `?longLists` without a value = 30. Without the flag every mock is as before.
// Lists: 主机, 你 → 我的设备, 远程访问 → 在线的桌面, 外部 MCP (services, and > 20 grants on 百度网盘), 浏览器 → 浏览器身份
// (turns on the preview's identities bridge like `?browserIdentities`), 协作 → 共享的访问 (host pages of 100),
// 存储 (已归档项目的工作区, a 清理 preview, 清理记录), 成员工作树, 成员请示 (host pages of 50), 工作流 runs.
// Plain module (no React): dev/ code imports it; module mocks get it through `MockCore.longLists` (`mockLongLists`).
import type { MockLongLists } from "./mockTypes";

const DEFAULT_ROWS = 30;
const MAX_ROWS = 5000;

function parse(): number | null {
  if (typeof location === "undefined") return null;
  const q = new URLSearchParams(location.search);
  if (!q.has("longLists")) return null;
  const raw = q.get("longLists") ?? "";
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n) || n < 1) return DEFAULT_ROWS;
  return Math.min(Math.floor(n), MAX_ROWS);
}

/** Rows per list under `?longLists=N`; null when the flag is absent. */
export const LONG_LISTS: number | null = parse();

/** How many rows to add to a list that already has `existing` rows (0 without the flag). */
export function longListExtra(existing: number): number {
  return LONG_LISTS === null ? 0 : Math.max(0, LONG_LISTS - existing);
}

/** Host-style cursor paging over an in-memory list (`cursor` = the next offset as a string). */
export function longListPage<T>(all: readonly T[], cursor: string | null | undefined, size = 100): { items: T[]; nextCursor: string | null } {
  const start = cursor ? Number(cursor) || 0 : 0;
  const end = start + size;
  return { items: all.slice(start, end), nextCursor: end < all.length ? String(end) : null };
}

const FIRST = ["Aiko", "Bram", "Chen", "Dara", "Elio", "Fumi", "Greta", "Hugo", "Ines", "Jun", "Kira", "Lars", "Maya", "Nils", "Orla", "Pavel", "Quinn", "Rosa", "Seo-yeon", "Tomas", "Uma", "Vik", "Wen", "Xiao", "Yara", "Zeno"];
const WORDS = ["atlas", "beacon", "cedar", "delta", "ember", "fjord", "garnet", "harbor", "iris", "juniper", "kestrel", "lumen", "maple", "nimbus", "onyx", "pebble", "quartz", "raven", "sierra", "tundra", "umber", "vesper", "willow", "xenon", "yonder", "zephyr"];

/** A person-like name, distinct for each i (letters vary first so sorting by name mixes with sorting by time). */
export function longListPerson(i: number): string {
  const name = FIRST[(i * 7) % FIRST.length]!;
  const round = Math.floor(i / FIRST.length);
  return round ? `${name} ${round + 1}` : name;
}

/** A slug-like word pair, distinct for each i: `cedar-quartz-12`. */
export function longListSlug(i: number): string {
  return `${WORDS[(i * 11) % WORDS.length]}-${WORDS[(i * 5 + 3) % WORDS.length]}-${i + 1}`;
}

/** Milliseconds ago for row i: spread unevenly over about two months (not in index order). */
export function longListAgoMs(i: number): number {
  return ((i * 7919) % 1440) * 3_600_000 + ((i * 131) % 60) * 60_000 + 30_000;
}

/** A hex id of `length` characters, stable for (seed, i). */
export function longListHex(seed: number, i: number, length = 16): string {
  let out = "";
  let x = (seed * 2_654_435_761 + i * 40_503 + 1) >>> 0;
  while (out.length < length) {
    x = (Math.imul(x ^ (x >>> 15), 2_246_822_519) + 0x9e3779b9) >>> 0;
    out += x.toString(16).padStart(8, "0");
  }
  return out.slice(0, length);
}

/** What the core hands the module mocks as `MockCore.longLists`. */
export const mockLongLists: MockLongLists = {
  rows: LONG_LISTS,
  extra: longListExtra,
  page: longListPage,
  person: longListPerson,
  slug: longListSlug,
  agoMs: longListAgoMs,
  hex: longListHex,
};

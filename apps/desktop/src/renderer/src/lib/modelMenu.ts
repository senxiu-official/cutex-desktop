// Model menu ordering (owner 2026-11-29, after study b97e49): big provider catalogues (a Gemini Profile lists 79 models,
// sorted by id) opened on antigravity-preview / deep-research rows because the menu took the first four rows of the
// list. Pure; works from what `model/list` gives, preferring backend metadata where it exists.
//
// - top: explicit pins in their saved order. Otherwise the account default, models in use (by agent count),
//   and recent versions. A small list shows every row.
// - more: chat models in account order, with headings for consecutive series; each
//   line's stable id carries its dated snapshots and previews folded under it.
// - specialised: search / research / tts / image / embedding / live … — backend `modelSpecialty` when the catalogue
//   fills it; else a token list on the id (FRAGILE: misses names without such a token, e.g. `nano-banana-pro-preview`).
//
// Inference from ids is flagged per helper; each fails soft (an unknown id is a plain chat row in catalogue order).

import { orderedModels, usagePriority, type ModelOrder } from "./modelOrder";

export interface MenuModel {
  id?: string;
  model: string;
  isDefault?: boolean;
  hidden?: boolean;
  /** Codex `Model.modelSpecialty` (protocol v2), when the backend fills it. */
  specialty?: string | null;
}

export interface MenuLine<T> {
  /** The line's main row: its stable id, else its newest preview / snapshot. */
  main: T;
  /** Dated snapshots and previews of the same line, newest first (folded). */
  older: T[];
}

export interface MenuGroup<T> {
  stem: string;
  lines: MenuLine<T>[];
}

export interface ModelMenu<T> {
  models: T[];
  top: T[];
  /** Why the top rows are there (pins win). */
  topSource: "pins" | "auto" | "all";
  /** The leading `top` rows that count as pinned (movable, 「取消固定」): the pins, or the auto rows, which become
   *  pins on the first pin / move; 0 for a small list without pins. */
  pinnedCount: number;
  groups: MenuGroup<T>[];
  specialised: T[];
  /** Rows not in `top` (the 「更多模型」 count). */
  moreCount: number;
}

export const SMALL = 8;
export const TOP_MAX = 5;
/** Auto top rows, leaving room to pin a new model. */
export const TOP_AUTO = 4;

/** FRAGILE (id tokens): what a chat picker should push down. Prefer `modelSpecialty` from the backend. */
const SPECIAL_TOKENS = ["search", "research", "tts", "image", "imagen", "embedding", "embed", "live", "audio", "veo", "lyria", "robotics", "computer", "aqa", "generate", "transcribe", "realtime", "moderation"];

const tokens = (id: string) => id.toLowerCase().split(/[-_/:.]/);

/** A specialised model (not a general chat model). */
export function isSpecialised(m: MenuModel): boolean {
  if (m.specialty) return true;
  const t = tokens(m.model.replace(/\d+(\.\d+)?/g, ""));
  return SPECIAL_TOKENS.some((s) => t.includes(s)) || /embedding|^text-embedding/.test(m.model);
}

// A trailing date / build stamp: -09-2026, -06-05, -20251001, -2025-08-07, -001, -1206. Common to Google, Anthropic and
// OpenAI ids; FRAGILE only in that a new stamp shape would not fold (the row stays a plain row).
const STAMP = /-(?:\d{2}-\d{4}|\d{4}-\d{2}-\d{2}|\d{8}|\d{2}-\d{2}|\d{3,4})$/;
const PREVIEW = /-(?:preview|exp|experimental)(?=-|$)/;

/** id → its line (stamp and preview tokens removed): gemini-2.5-flash-preview-09-2025 → gemini-2.5-flash. */
export function lineOf(id: string): string {
  let s = id.toLowerCase();
  for (let i = 0; i < 3; i++) s = s.replace(STAMP, "").replace(PREVIEW, "");
  return s;
}

const isStable = (id: string) => lineOf(id) === id.toLowerCase();

/** The name stem: letters before the first version number (gemini, gemma, claude-opus, gpt). */
export function stemOf(id: string): string {
  const m = /^(.*?)-?\d/.exec(lineOf(id));
  return (m?.[1] || lineOf(id).replace(/-latest$/, "").split("-")[0] || id).replace(/-$/, "");
}

/** A stamp for ordering snapshots newest first: MM-YYYY / YYYYMMDD / -NNN → a comparable number. */
function stampRank(id: string): number {
  const s = id.toLowerCase();
  const my = /-(\d{2})-(\d{4})(?:-|$)/.exec(s);
  if (my) return Number(my[2]) * 100 + Number(my[1]);
  const ymd = /-(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);
  if (ymd) return Number(ymd[1]) * 100 + Number(ymd[2]);
  const n = /-(\d{3,4})$/.exec(s);
  return n ? Number(n[1]) / 10000 : 0;
}

export function modelMenu<T extends MenuModel>(listed: readonly T[], opts: { current: string | null; order?: ModelOrder; pins?: readonly string[] }): ModelMenu<T> {
  // Hidden rows (Profile page) are not offered, except the current model.
  const visible = listed.filter((m) => !m.hidden || m.model === opts.current);
  const identity = (m: T) => ({ id: m.id ?? m.model, isDefault: m.isDefault, current: m.model === opts.current });
  const models = orderedModels(visible, identity, opts.order);
  const priority = (m: T) => usagePriority(identity(m), opts.order) > 0;
  const byId = new Map(models.map((m) => [m.model, m]));
  const chat = models.filter((m) => !isSpecialised(m));
  const specialised = models.filter((m) => isSpecialised(m));

  let top: T[];
  let topSource: ModelMenu<T>["topSource"];
  if (opts.pins) {
    top = [...new Set(opts.pins)].map((p) => byId.get(p)).filter((m): m is T => !!m).slice(0, TOP_MAX);
    topSource = "pins";
  } else if (models.length <= SMALL) {
    top = [...models];
    topSource = "all";
  } else {
    const inUse = models.filter(priority);
    top = inUse.slice(0, TOP_MAX);
    topSource = "auto";
  }

  // Lines: one main row per line, its stamps / previews folded under it.
  const lines = new Map<string, T[]>();
  for (const m of chat) {
    const key = lineOf(m.model);
    lines.set(key, [...(lines.get(key) ?? []), m]);
  }
  const groups: MenuGroup<T>[] = [];
  for (const [, members] of lines) {
    const sorted = [...members].sort((a, b) => Number(isStable(b.model)) - Number(isStable(a.model)) || stampRank(b.model) - stampRank(a.model));
    const [main, ...older] = sorted;
    const stem = stemOf(main!.model);
    if (groups.at(-1)?.stem !== stem) groups.push({ stem, lines: [] });
    groups.at(-1)!.lines.push({ main: main!, older });
  }
  // The first ranked member determines a line's position. Fill from distinct lines so a
  // preview cannot displace its stable counterpart or another model in the short list.
  if (topSource === "auto") {
    for (const { main, older } of groups.flatMap(g => g.lines)) {
      if (top.length >= TOP_AUTO) break;
      if (![main, ...older].some(priority)) top.push(main);
    }
  }
  const pinnedCount = topSource === "all" ? 0 : top.length;
  // A small list shows every row: the pinned ones first, the rest in account order.
  if (models.length <= SMALL && topSource === "pins") top = [...top, ...models.filter((m) => !top.includes(m))];
  return { models, top, topSource, pinnedCount, groups, specialised, moreCount: models.filter((m) => !top.includes(m)).length };
}

// Model menu ordering (owner 2026-11-29, after study b97e49): big provider catalogues (a Gemini Profile lists 79 models,
// sorted by id) opened on antigravity-preview / deep-research rows because the menu took the first four rows of the
// list. Pure; works from what `model/list` gives, preferring backend metadata where it exists.
//
// - top: the owner's pins in the owner's order (at most TOP_MAX); without pins the current model, the ones recently
//   picked on this host + Profile, the catalogue default — never "the first N of the list". Small lists (≤ SMALL)
//   show every model up front, pinned ones first.
// - more: chat models by name stem (gemini / gemma / …; the current model's stem first), newest version first; each
//   line's stable id carries its dated snapshots and previews folded under it; `-latest` ids lead their stem.
// - specialised: search / research / tts / image / embedding / live … — backend `modelSpecialty` when the catalogue
//   fills it; else a token list on the id (FRAGILE: misses names without such a token, e.g. `nano-banana-pro-preview`).
//
// Inference from ids is flagged per helper; each fails soft (an unknown id is a plain chat row in catalogue order).

export interface MenuModel {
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
/** Auto top rows (current + recent + default, then the newest lines of the current stem). */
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
const isAlias = (id: string) => /-latest$/.test(id);

/** The name stem: letters before the first version number (gemini, gemma, claude-opus, gpt). */
export function stemOf(id: string): string {
  const m = /^(.*?)-?\d/.exec(lineOf(id));
  return (m?.[1] || lineOf(id).replace(/-latest$/, "").split("-")[0] || id).replace(/-$/, "");
}

/** The first version number in the id (4, 3.5, 2.0); null = none (keeps catalogue order). */
function versionOf(id: string): number | null {
  const m = /(?:^|-)(\d+(?:\.\d+)?)(?=-|$)/.exec(lineOf(id));
  return m ? Number(m[1]) : null;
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

export function modelMenu<T extends MenuModel>(listed: readonly T[], opts: { current: string | null; recent?: readonly string[]; pins?: readonly string[] }): ModelMenu<T> {
  // Hidden rows (Profile page) are not offered, except the current model.
  const models = listed.filter((m) => !m.hidden || m.model === opts.current);
  const byId = new Map(models.map((m) => [m.model, m]));
  const chat = models.filter((m) => !isSpecialised(m));
  const specialised = models.filter((m) => isSpecialised(m));

  let top: T[];
  let fillTop = false;
  let topSource: ModelMenu<T>["topSource"];
  if (opts.pins) {
    top = [...new Set(opts.pins)].map((p) => byId.get(p)).filter((m): m is T => !!m).slice(0, TOP_MAX);
    topSource = "pins";
  } else if (models.length <= SMALL) {
    top = [...models];
    topSource = "all";
  } else {
    const ids = [opts.current, ...(opts.recent ?? []), models.find((m) => m.isDefault)?.model].filter((x): x is string => !!x);
    top = [...new Set(ids)].map((id) => byId.get(id)).filter((m): m is T => !!m).slice(0, TOP_MAX);
    topSource = "auto";
    fillTop = true;
  }

  // Lines: one main row per line, its stamps / previews folded under it.
  const lines = new Map<string, T[]>();
  for (const m of chat) {
    const key = lineOf(m.model);
    lines.set(key, [...(lines.get(key) ?? []), m]);
  }
  const currentStem = opts.current ? stemOf(opts.current) : null;
  const groups = new Map<string, MenuLine<T>[]>();
  for (const [, members] of lines) {
    const sorted = [...members].sort((a, b) => Number(isStable(b.model)) - Number(isStable(a.model)) || stampRank(b.model) - stampRank(a.model));
    const [main, ...older] = sorted;
    const stem = stemOf(main!.model);
    groups.set(stem, [...(groups.get(stem) ?? []), { main: main!, older }]);
  }
  const lineOrder = (a: MenuLine<T>, b: MenuLine<T>) => {
    const aa = isAlias(a.main.model), ba = isAlias(b.main.model);
    if (aa !== ba) return aa ? -1 : 1;
    const av = versionOf(a.main.model), bv = versionOf(b.main.model);
    if (av !== null && bv !== null && av !== bv) return bv - av;
    if ((av === null) !== (bv === null)) return av === null ? 1 : -1;
    return 0; // same version: catalogue order (stable sort)
  };
  const ordered = [...groups.entries()]
    .map(([stem, ls]) => ({ stem, lines: [...ls].sort(lineOrder) }))
    // The current model's stem first; then bigger stems (the provider's main line) before one-offs.
    .sort((a, b) => Number(b.stem === currentStem) - Number(a.stem === currentStem) || b.lines.length - a.lines.length);

  // Auto top: fill up to TOP_AUTO with the newest stable lines of the current model's stem (gemini-4-pro, -flash …).
  // Too few there (the current model is an alias such as `sonnet`): one newest line from each other stem with a few lines.
  const fillable = (l: MenuLine<T>) => !isAlias(l.main.model) && isStable(l.main.model) && versionOf(l.main.model) !== null && !top.includes(l.main);
  if (fillTop && ordered[0]) {
    for (const l of ordered[0].lines) if (top.length < TOP_AUTO && fillable(l)) top.push(l.main);
    for (const g of ordered.slice(1)) {
      const first = g.lines.length >= 2 ? g.lines.find(fillable) : undefined;
      if (top.length < TOP_AUTO && first) top.push(first.main);
    }
  }
  const pinnedCount = topSource === "all" ? 0 : top.length;
  // A small list shows every row: the pinned ones first, the rest in catalogue order.
  if (models.length <= SMALL && topSource === "pins") top = [...top, ...models.filter((m) => !top.includes(m))];
  return { top, topSource, pinnedCount, groups: ordered, specialised, moreCount: models.filter((m) => !top.includes(m)).length };
}

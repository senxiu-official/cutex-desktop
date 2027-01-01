// 工作中提示 (owner 2026-12-15): what the module keeps and how it picks a line. Its settings are this device's module prefs
// (useModulePref); nothing goes to a host. Empty text = the built-in presets of the current language.
import { useEffect, useState } from "react";
import type { MessageKey } from "../../i18n";
import { useOwnerWindow } from "../../lib/ownerContext";
import { useModulePref } from "../react";

export const WORKING_INDICATOR_MODULE = "working-indicator";
export const WORKING_INDICATOR_PAGE = "working-indicator";

// 流光 first and the default (owner 2026-12-15); a style saved before keeps its choice.
export const INDICATOR_STYLES = ["shimmer", "dots", "blink", "spinner"] as const;
export type IndicatorStyle = (typeof INDICATOR_STYLES)[number];
/** When the line changes (owner 2026-12-15): one per turn, or the next at each step of the turn. */
export const INDICATOR_CHANGES = ["turn", "step"] as const;
export type IndicatorChange = (typeof INDICATOR_CHANGES)[number];
/** Which line comes next: at random, or the next in order. */
export const INDICATOR_ORDERS = ["random", "sequential"] as const;
export type IndicatorOrder = (typeof INDICATOR_ORDERS)[number];
/** Where the status goes: after the line (「星尘编织中… · 运行命令」) or before it. */
export const STATUS_POSITIONS = ["after", "before"] as const;
export type StatusPosition = (typeof STATUS_POSITIONS)[number];

export interface IndicatorSettings {
  /** The owner's lines, one per line; empty = the presets. */
  lines: string;
  change: IndicatorChange;
  order: IndicatorOrder;
  style: IndicatorStyle;
  /** Show the status beside the line (保留当前状态). */
  subtitle: boolean;
  position: StatusPosition;
  /** Also show the plain 工作中 / Working when nothing more specific is known (default off). */
  showGeneric: boolean;
}

export const DEFAULT_SETTINGS: IndicatorSettings = { lines: "", change: "turn", order: "random", style: "shimmer", subtitle: true, position: "after", showGeneric: false };
/** Lines change at most this often at each step (no flicker through quick tool calls). */
export const STEP_GAP_MS = 1500;
export const MAX_LINES = 50;
export const MAX_LINE_LENGTH = 40;
export const MAX_TEXT_LENGTH = 2000;

export const PRESET_KEYS: readonly MessageKey[] = [
  "working-indicator.preset.pray",
  "working-indicator.preset.scroll",
  "working-indicator.preset.gears",
  "working-indicator.preset.stars",
  "working-indicator.preset.tea",
  "working-indicator.preset.sprites",
] as MessageKey[];

/** The owner's lines: trimmed, empty ones left out, at most MAX_LINES of MAX_LINE_LENGTH characters. */
export function parseLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => [...line.trim()].slice(0, MAX_LINE_LENGTH).join(""))
    .filter(Boolean)
    .slice(0, MAX_LINES);
}

const TRAILING_ELLIPSIS = /(?:…+|\.{2,}|。{2,}|·{2,})\s*$/u;

/** A trailing ellipsis (…, ..., ......, 。。。) off the end. */
export function stripEllipsis(text: string): string {
  return text.replace(TRAILING_ELLIPSIS, "").trimEnd() || text;
}

/**
 * The line as shown: one ellipsis at most (owner 2026-12-15, 「正在搅拌星辉......」). 末尾点点 draws its own, so the line's
 * comes off; the other styles keep one 「…」 where the line had any.
 */
export function displayLine(text: string, style: IndicatorStyle): string {
  const base = stripEllipsis(text);
  if (base === text) return text;
  return style === "dots" ? base : `${base}…`;
}

export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
export const SPINNER_STILL = "⠿";

// In order carries on across turns: the next turn starts with the next line.
let sequenceNext = 0;
/** Where a turn's lines start: random, or the next in order. */
export function firstIndex(order: IndicatorOrder, count: number, random: () => number = Math.random): number {
  if (count <= 0) return 0;
  if (order === "random") return Math.floor(random() * count) % count;
  const i = sequenceNext % count;
  sequenceNext = i + 1;
  return i;
}

/** The line after `current` at a step: the next in order (carried into the next turn), or another one at random. */
export function nextIndex(order: IndicatorOrder, current: number, count: number, random: () => number = Math.random): number {
  if (count <= 1) return 0;
  if (order === "sequential") {
    const i = (current + 1) % count;
    sequenceNext = i + 1;
    return i;
  }
  const choice = Math.floor(random() * (count - 1)) % (count - 1);
  return choice >= current ? choice + 1 : choice;
}

/** The status beside the line: the specific one, else 工作中 only when asked for; none with 保留当前状态 off. */
export function statusText(settings: IndicatorSettings, phrase: string, detail: string | null | undefined): string | null {
  if (!settings.subtitle) return null;
  // No `detail` (an item rendered without it): the phrase, as before contract 1.39.
  if (detail === undefined) return phrase || null;
  return detail ?? (settings.showGeneric ? phrase || null : null);
}

const choose = <T extends string>(values: readonly T[], raw: unknown, fallback: T): T => ((values as readonly string[]).includes(raw as string) ? (raw as T) : fallback);

/**
 * Settings as saved (bad values read as the defaults). Before 2026-12-15 `order` was random / cycle (every 6 seconds): a
 * saved 轮换 reads as 每步换一条 · 顺序 until the owner picks again.
 */
export function readSettings(raw: { lines: unknown; change: unknown; order: unknown; style: unknown; subtitle: unknown; position: unknown; showGeneric: unknown }): IndicatorSettings {
  const legacyCycle = raw.order === "cycle";
  return {
    lines: typeof raw.lines === "string" ? raw.lines.slice(0, MAX_TEXT_LENGTH) : DEFAULT_SETTINGS.lines,
    change: choose(INDICATOR_CHANGES, raw.change, legacyCycle ? "step" : DEFAULT_SETTINGS.change),
    order: choose(INDICATOR_ORDERS, raw.order, legacyCycle ? "sequential" : DEFAULT_SETTINGS.order),
    style: choose(INDICATOR_STYLES, raw.style, DEFAULT_SETTINGS.style),
    subtitle: typeof raw.subtitle === "boolean" ? raw.subtitle : DEFAULT_SETTINGS.subtitle,
    position: choose(STATUS_POSITIONS, raw.position, DEFAULT_SETTINGS.position),
    showGeneric: typeof raw.showGeneric === "boolean" ? raw.showGeneric : DEFAULT_SETTINGS.showGeneric,
  };
}

/** This device's settings and a setter for some of them. */
export function useIndicatorSettings(): [IndicatorSettings, (patch: Partial<IndicatorSettings>) => void] {
  const [lines, setLines] = useModulePref<string>(WORKING_INDICATOR_MODULE, "lines", DEFAULT_SETTINGS.lines);
  const [change, setChange] = useModulePref<string | null>(WORKING_INDICATOR_MODULE, "change", null);
  const [order, setOrder] = useModulePref<string>(WORKING_INDICATOR_MODULE, "order", DEFAULT_SETTINGS.order);
  const [style, setStyle] = useModulePref<string>(WORKING_INDICATOR_MODULE, "style", DEFAULT_SETTINGS.style);
  const [subtitle, setSubtitle] = useModulePref<boolean>(WORKING_INDICATOR_MODULE, "subtitle", DEFAULT_SETTINGS.subtitle);
  const [position, setPosition] = useModulePref<string>(WORKING_INDICATOR_MODULE, "position", DEFAULT_SETTINGS.position);
  const [showGeneric, setShowGeneric] = useModulePref<boolean>(WORKING_INDICATOR_MODULE, "showGeneric", DEFAULT_SETTINGS.showGeneric);
  const settings = readSettings({ lines, change, order, style, subtitle, position, showGeneric });
  const set = (patch: Partial<IndicatorSettings>) => {
    if (patch.lines !== undefined) setLines(patch.lines.slice(0, MAX_TEXT_LENGTH));
    // Choosing either half of the old 轮换 saves both, so the legacy value never reads back.
    if (patch.change !== undefined || patch.order !== undefined) {
      setChange(patch.change ?? settings.change);
      setOrder(patch.order ?? settings.order);
    }
    if (patch.style !== undefined) setStyle(patch.style);
    if (patch.subtitle !== undefined) setSubtitle(patch.subtitle);
    if (patch.position !== undefined) setPosition(patch.position);
    if (patch.showGeneric !== undefined) setShowGeneric(patch.showGeneric);
  };
  return [settings, set];
}

const REDUCE = "(prefers-reduced-motion: reduce)";
/** The system's 减少动态效果 in the window this shows in (a popout too), followed live. */
export function useReducedMotion(): boolean {
  const win = useOwnerWindow() as Partial<Window>;
  const query = () => (typeof win.matchMedia === "function" ? win.matchMedia(REDUCE) : null);
  const [reduce, setReduce] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const q = query();
    if (!q) return;
    setReduce(q.matches);
    const on = () => setReduce(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the window is the dependency
  }, [win]);
  return reduce;
}

/** A counter that steps every `ms` while `active` (nothing runs otherwise). */
export function useTicker(ms: number, active: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(timer);
  }, [ms, active]);
  return tick;
}

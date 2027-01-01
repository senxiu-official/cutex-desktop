// Settings → 推理过程: how reasoning steps show in the timeline. Pure.
export const REASONING_VIEWS = ["expanded", "collapsed", "hidden"] as const;
export type ReasoningView = (typeof REASONING_VIEWS)[number];

/** Folded to their one-line row by default, also while streaming (owner, 2026-10-08). */
export const DEFAULT_REASONING_VIEW: ReasoningView = "collapsed";
/** Bumped when the default changed (prefs saved before rev 2 hold "expanded", the old default or a choice). */
export const REASONING_VIEW_REV = 2;

/**
 * Stored value → view: a missing or unknown value is the default; a stored one is kept. A pre-rev-2 "expanded" cannot
 * tell the old default from a choice, so it is not taken for either: upgrades keep it (public-release defaults audit,
 * 2026-12-21; until then it became the new default once).
 */
export function migrateReasoningView(v: unknown, _rev: unknown): ReasoningView {
  if (!(REASONING_VIEWS as readonly unknown[]).includes(v)) return DEFAULT_REASONING_VIEW;
  return v as ReasoningView;
}

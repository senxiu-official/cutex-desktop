// Runtime cards (redesign proposal, owner 2026-12-10): one identical model per runtime (Codex, Claude, Gemini, Kimi, DSH)
// from what cutex already reports (runtimes-view, components, runtime-prune plan, runtime-packages). Pure helpers; the
// hook that gathers the stores is useRuntimeCard.ts.
import type { InstalledRuntime, PinnedAgent, RuntimePruneVersion } from "../../../../shared/runtimes";

export type RuntimeId = "native" | "claude" | "antigravity" | "kimi" | "dsh";
export const RUNTIME_IDS: readonly RuntimeId[] = ["native", "claude", "antigravity", "kimi", "dsh"];

/** One version agents use: active agents only (archived ones never mix in; they are cleanup's business). */
export interface VersionUse {
  key: string;
  /** The short round (`r76`), the same for every runtime; the full version is `full`. */
  short: string;
  full: string;
  current: boolean;
  missing: boolean;
  active: number;
  archived: number;
  agents: readonly PinnedAgent[];
}

/** `0.172.0-r76`, `2.1.337-r70`, `claude-r64`, `dsh-r6` → `r76` / `r70` / `r64` / `r6`; anything else as it is. */
export function shortRound(label: string): string {
  const m = /(?:^|[-.])r(\d+)$/.exec(label.trim());
  return m ? `r${m[1]}` : label;
}

const roundOf = (label: string) => Number(/r(\d+)$/.exec(label)?.[1] ?? NaN);

/**
 * The 「在用」 line: the current version first (also with 0 agents), then older versions active agents still use, newest
 * first. A version whose files are gone stays (it needs attention). Versions only archived agents pin are left out.
 */
export function versionUses(list: readonly (InstalledRuntime & { activeCount: number; archivedCount: number; activeAgents: readonly PinnedAgent[] })[], label: (r: InstalledRuntime) => string): VersionUse[] {
  const rows = list
    .filter((r) => r.selected || r.activeCount > 0 || (r.missing && r.agentCount > 0))
    .map((r) => {
      const full = label(r);
      return { key: `${r.release}:${r.sha256Prefix ?? ""}`, short: shortRound(full), full, current: r.selected, missing: r.missing, active: r.activeCount, archived: r.archivedCount, agents: r.activeAgents };
    });
  return rows.sort((a, b) => Number(b.current) - Number(a.current) || (roundOf(b.full) || 0) - (roundOf(a.full) || 0));
}

/** The 「旧版本与清理」 row: what can go now and what stays (with cutex's reasons). */
export interface CleanupView {
  candidates: RuntimePruneVersion[];
  kept: RuntimePruneVersion[];
  bytes: number;
  /** A candidate's size is an estimate or unknown: the total reads 「至少」. */
  estimated: boolean;
}

export function cleanupView(versions: readonly RuntimePruneVersion[]): CleanupView {
  const candidates = versions.filter((v) => v.canPrune).slice(0, 100);
  const kept = versions.filter((v) => !v.canPrune);
  return { candidates, kept, bytes: candidates.reduce((n, v) => n + (v.bytes > 0 ? v.bytes : 0), 0), estimated: candidates.some((v) => v.bytesEstimated || !(v.bytes > 0)) };
}

/** What the card's one button does. */
export type PrimaryAction =
  | { kind: "check"; running: boolean }
  | { kind: "update"; version: string }
  | { kind: "useSafe"; version: string }
  | { kind: "install" }
  | { kind: "busy" }
  | { kind: "view" }
  | { kind: "backend" }
  | { kind: "none" };

export type StatusKey = "ready" | "needsDeps" | "notInstalled" | "installing" | "needsUser" | "updateCutex" | "error" | "waiting" | "yanked" | "unknown";
export interface CardStatus {
  key: StatusKey;
  tone: "accent" | "attention" | "danger" | "neutral";
  /** A code cutex reported (shown raw next to the words). */
  code?: string | null;
}

// Runtime cards (redesign proposal, owner 2026-12-10): one identical model per runtime (Codex, Claude, Gemini, Kimi, DSH)
// from what cutex already reports (runtimes-view, components, runtime-prune plan, runtime-packages). Pure helpers; the
// hook that gathers the stores is useRuntimeCard.ts.
import { isOperationRunning, type ComponentsList, type ComponentStatus } from "../../../../shared/components";
import type { InstalledRuntime, PinnedAgent, RuntimePruneReference, RuntimePruneVersion } from "../../../../shared/runtimes";
import type { HostSetup } from "../../lib/runtimeSetupStore";
import type { RuntimeUpgradeOutcome } from "../../lib/runtimePackageStore";
import type { MessageKey } from "../../i18n";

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
  // A source build (`antigravity-r10-source-ac32c847bd87`) reads by its round too (owner 2026-12-26: the whole label
  // overran the row), unless another chip already reads that round (the chips must differ; the full label is the tooltip).
  const taken = new Set(rows.map((r) => r.short));
  for (const r of rows) {
    const round = shortRound(roundOfBuild(r.full));
    if (r.short === r.full && round !== roundOfBuild(r.full) && !taken.has(round)) { taken.add(round); r.short = round; }
  }
  return rows.sort((a, b) => Number(b.current) - Number(a.current) || (roundOf(b.full) || 0) - (roundOf(a.full) || 0));
}

/** The 「旧版本与清理」 row: what can go now and what stays (with cutex's reasons). */
export interface CleanupView {
  /** At most 100 (one cleanup request's limit): the first of the versions that can go; `rest` more come after a re-read. */
  candidates: RuntimePruneVersion[];
  rest: number;
  kept: RuntimePruneVersion[];
  bytes: number;
  /** A candidate's size is an estimate or unknown: the total reads 「至少」. */
  estimated: boolean;
}

export function cleanupView(versions: readonly RuntimePruneVersion[]): CleanupView {
  const all = versions.filter((v) => v.canPrune);
  const candidates = all.slice(0, 100);
  const kept = versions.filter((v) => !v.canPrune);
  return { candidates, rest: all.length - candidates.length, kept, bytes: candidates.reduce((n, v) => n + (v.bytes > 0 ? v.bytes : 0), 0), estimated: candidates.some((v) => v.bytesEstimated || !(v.bytes > 0)) };
}

/** What the card's one button does. */
export type PrimaryAction =
  | { kind: "check"; running: boolean }
  | { kind: "update"; version: string }
  | { kind: "useSafe"; version: string }
  | { kind: "install" }
  | { kind: "setupInstall"; version: string }
  | { kind: "setupRefresh" }
  | { kind: "setupRead" }
  | { kind: "busy" }
  | { kind: "view" }
  | { kind: "backend" }
  | { kind: "none" };

/** The release manifest remains the default. A private policy stays on its own install path. */
export function canUseRuntimeSetup(list: ComponentsList | null | undefined, component: ComponentStatus | undefined): boolean {
  return !!component && list?.managed === true && list.installFrom === "release" && !component.available && !component.selected
    && component.index?.source !== "privateKit" && (!component.index?.channel || component.index.channel === "public-stable");
}

export type SetupDecision = {
  action: Extract<PrimaryAction, { kind: "setupInstall" | "setupRefresh" | "setupRead" | "busy" | "backend" | "view" | "none" }>;
  reason?: { code: string; message?: string | null };
};

export function runtimeSetupDecision(entry: HostSetup, name: string): SetupDecision {
  const { setup, error, refusal, pending } = entry;
  if (error) return { action: { kind: "setupRead" }, reason: { code: "runtime_setup_read_failed", message: error } };
  if (setup === undefined || pending || isOperationRunning(setup?.operation ?? null) || isOperationRunning(setup?.indexOperation ?? null)) {
    return { action: { kind: "busy" } };
  }
  if (!setup) return { action: { kind: "view" }, reason: { code: "runtime_setup_unavailable" } };
  if (!setup.managed) return { action: { kind: "view" }, reason: { code: "unmanaged_install" } };
  const component = setup.components.find((item) => item.name === name);
  if (component && !component.supported) {
    return { action: { kind: "none" }, reason: { code: component.reasonCode ?? "runtime_platform_unsupported" } };
  }
  if (setup.index.status === "ready" && component?.installable && component.recommendedVersion && !component.selectedVersion) {
    return { action: { kind: "setupInstall", version: component.recommendedVersion } };
  }
  if (component?.reasonCode === "component_requires_cutex_update") {
    return { action: { kind: "backend" }, reason: { code: component.reasonCode } };
  }
  const indexOperation = setup.indexOperation;
  const refreshError = refusal?.action === "refresh" ? refusal.error
    : indexOperation?.state === "failed" ? { code: indexOperation.errorCode ?? "component_index_failed", message: indexOperation.error } : null;
  const code = component?.reasonCode ?? (setup.index.status === "ready" ? "component_not_offered" : setup.index.status);
  return { action: { kind: "setupRefresh" }, reason: refreshError ?? { code } };
}

export type StatusKey = "ready" | "needsDeps" | "notInstalled" | "installing" | "needsUser" | "updateCutex" | "error" | "waiting" | "yanked" | "unknown";
export interface CardStatus {
  key: StatusKey;
  tone: "ok" | "accent" | "attention" | "danger" | "neutral";
  /** A code cutex reported (shown raw next to the words). */
  code?: string | null;
}


/** `kimi-r15-source-78bff3909402` → `kimi-r15` (the round to compare with the channel's). */
export const roundOfBuild = (label: string | null | undefined) => (label ?? "").replace(/-source-[0-9a-f]+$/, "");

/**
 * With nothing the batch upgrade can move (no 升级这些{{agent}}（0）, owner 2026-12-26): how many agents still sit on older
 * versions it cannot move (0: none, nothing to say). `archivedToo` (cutex runtime-upgrade-archived-v1): archived ones count.
 */
export function upgradeHeld(upgradable: number | null, versions: readonly VersionUse[], archivedToo = false): number {
  if (upgradable) return 0;
  return versions.filter((v) => !v.current).reduce((n, v) => n + v.active + (archivedToo ? v.archived : 0), 0);
}

/** The cleanup panel's 「先升级」 line: archived agents left on older versions are not 在用 (review C P3-2). */
export function upgradeFirstKey(versions: readonly VersionUse[], archivedToo: boolean): "runtimes.card.keptUpgradeFirst" | "runtimes.card.keptUpgradeFirstWithArchived" | "runtimes.card.keptUpgradeFirstArchived" {
  const older = versions.filter((v) => !v.current);
  const archived = archivedToo ? older.reduce((n, v) => n + v.archived, 0) : 0;
  if (!archived) return "runtimes.card.keptUpgradeFirst";
  return older.some((v) => v.active > 0) ? "runtimes.card.keptUpgradeFirstWithArchived" : "runtimes.card.keptUpgradeFirstArchived";
}

/** Who keeps a protected version, for the cleanup panel (names only where cutex lists them). */
export type KeptWho =
  | { kind: "agents"; agents: readonly PinnedAgent[]; total: number }
  | { kind: "count"; n: number }
  | { kind: "archived"; agents: readonly PinnedAgent[]; total: number }
  | { kind: "archivedCount"; n: number }
  /** cutex says pinned, yet no agent pins it: a repin undo record or another reference (r350 does not say which). */
  | { kind: "reference" }
  | null;

/** Who keeps a version by cutex's own references (runtime-prune-undo-v1); null on older hosts (then `keptWho`). */
export interface KeptRefs { pins: PinnedAgent[]; archived: PinnedAgent[]; undo: PinnedAgent[]; more: number }
export function keptRefs(v: Pick<RuntimePruneVersion, "references" | "referenceCount">): KeptRefs | null {
  if (!v.references) return null;
  const agent = (r: RuntimePruneReference): PinnedAgent => ({ id: r.cutexSessionId, name: r.name ?? r.cutexSessionId });
  return {
    pins: v.references.filter((r) => r.via === "pin" && !r.archived).map(agent),
    archived: v.references.filter((r) => r.via === "pin" && r.archived).map(agent),
    undo: v.references.filter((r) => r.via === "undo").map(agent),
    more: Math.max(0, (v.referenceCount ?? v.references.length) - v.references.length),
  };
}

export function keptWho(reasons: readonly string[], pins: { active: number; archived: number; agents: readonly PinnedAgent[]; archivedAgents: readonly PinnedAgent[] } | undefined): KeptWho {
  const archived: KeptWho = pins?.archivedAgents.length ? { kind: "archived", agents: pins.archivedAgents, total: pins.archived }
    : pins?.archived ? { kind: "archivedCount", n: pins.archived } : null;
  if (reasons.includes("pinned_archived_only")) return archived;
  if (!reasons.includes("pinned")) return null;
  if (pins?.agents.length) return { kind: "agents", agents: pins.agents, total: pins.active };
  if (pins?.active) return { kind: "count", n: pins.active };
  return archived ?? { kind: "reference" };
}

/**
 * The toast for one settled upgrade click of this window (audit3 P1-01 / P2-10). A native run offers 撤销 only when cutex
 * still lists that run as revertable; a Claude batch has no batch revert and names the busy agents it skipped (it does not
 * wait for their turns). Null for a revert run (its own toast is the undo's).
 */
export function upgradeOutcomeToast(
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  outcome: Pick<RuntimeUpgradeOutcome, "native" | "claude">,
): { text: string; revertRunId: string | null; tone: "info" | "error" } | null {
  const run = outcome.native?.run ?? outcome.claude?.run;
  if (!run || run.kind !== "upgrade") return null;
  const { moved, skipped, failed } = run.counts;
  const busy = outcome.claude ? run.items.filter((i) => i.state === "skipped" && i.code === "busy").length : 0;
  const text = t("runtimes.card.toast.upgraded", { n: moved })
    + (busy ? t("runtimes.card.toast.busySkipped", { n: busy }) : "")
    + (skipped - busy ? t("runtimes.card.toast.skipped", { n: skipped - busy }) : "")
    + (failed ? t("runtimes.card.toast.failed", { n: failed }) : "")
    // It can share a toast with a native run's 撤销 (one toast at a time): say this part cannot be undone.
    + (outcome.claude ? t("runtimes.card.toast.claudeNoUndo") : "");
  const revertRunId = outcome.native?.revertable && moved > 0 ? run.runId : null;
  return { text, revertRunId, tone: failed && !revertRunId ? "error" : "info" };
}

/**
 * Where the cleanup plan read stands (audit3 P2-07): only a plan that was read says 「没有可清理的旧版本」. A read that
 * timed out or failed (cutex 503 `runtime_prune_unavailable`, an error) and a plan never read (the page opened while the
 * host was not connected) say so and offer 重试 instead.
 */
export type CleanupRead = "unread" | "loading" | "failed" | "read";

export function cleanupRead(entry: { loading: boolean; timedOut: boolean } | undefined, shownPlan: unknown): CleanupRead {
  if (shownPlan) return "read";
  if (entry?.loading) return "loading";
  return entry?.timedOut ? "failed" : "unread";
}

/** The words for a cleanup row with nothing listed: its summary, and why 清理… is unavailable. */
export function cleanupEmptyKeys(read: CleanupRead): { summary: MessageKey; reason: MessageKey } {
  switch (read) {
    case "read": return { summary: "runtimes.card.nothingToReclaim", reason: "runtimes.card.cleanupNothing" };
    case "loading": return { summary: "runtimes.card.cleanupReading", reason: "runtimes.card.cleanupReading" };
    case "failed": return { summary: "runtimes.prune.timeout", reason: "runtimes.prune.timeoutInfo" };
    default: return { summary: "runtimes.card.cleanupUnread", reason: "runtimes.card.cleanupUnread" };
  }
}

/**
 * 放弃撤销并删除 in batches of at most `max` (one cleanup request's limit, audit3 P2-09): the confirmation lists and counts
 * exactly the batch it sends; the rest are chosen again after the plan is read anew.
 */
export function discardUndoBatch<T>(undoOnlyVersions: readonly T[], max = 100): { batch: T[]; rest: number } {
  return { batch: undoOnlyVersions.slice(0, max), rest: Math.max(0, undoOnlyVersions.length - max) };
}

/**
 * The toast of an ACP 升级这些{{agent}} run (audit3 P2-11): moved, waiting, failed to move, and — kept from the preview through
 * the confirmation — agents whose view could not be read, which were not upgraded (not up to date, not skipped silently).
 */
export function acpRepinDoneText(
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  name: string,
  batch: { moved: readonly { outcome: string }[]; failed: readonly { code: string }[] },
  unreadable: readonly { code: string }[],
  changes: readonly string[],
  words: { fail: (code: string) => string; change: (code: string) => string },
): string {
  const waiting = batch.moved.filter((m) => m.outcome === "deferred").length;
  const codes = (list: readonly { code: string }[], word: (code: string) => string) => [...new Set(list.map((f) => word(f.code)))].join("、");
  return t("runtimes.acpRepin.done", { name, n: batch.moved.length })
    + (waiting ? t("runtimes.acpRepin.waiting", { n: waiting }) : "")
    + (batch.failed.length ? t("runtimes.acpRepin.failed", { n: batch.failed.length, codes: codes(batch.failed, words.fail) }) : "")
    + (unreadable.length ? t("runtimes.acpRepin.unchecked", { n: unreadable.length, codes: codes(unreadable, words.fail) }) : "")
    + (changes.length ? t("runtimes.acpRepin.changes", { changes: changes.map(words.change).join("、") }) : "");
}

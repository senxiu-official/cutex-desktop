// Managed Git worktrees in the app (cutex managed-worktrees-create-v1; pure contract helpers in cutex-client/worktrees):
// the base a new agent or fork would start from (the source's Git status through the daemon, never a local git), the
// fork's runtime support, the words for the error codes, and what this window recorded about the worktrees it made
// (the base is not on the session resource; the ownership listing is cutex's second phase).
import { useEffect, useState } from "react";
import { isKnownWorktreeError, managedWorktreeField, worktreeErrorCode, worktreeRetryable } from "@cutex-desktop/cutex-client/worktrees";
import type { GitStatus, WorkspaceScope } from "../../../shared/ipc";
import { apiFor } from "../bridge";
import type { MessageKey } from "../i18n";
import { agentFeaturesOf } from "./agentFeatures";
import { gitStatusFlight } from "./gitStatusFlight";
import { hostKey } from "./hostKeys";
import { scopeKey } from "./workspace";

export { MANAGED_WORKTREES_CREATE_FEATURE } from "@cutex-desktop/cutex-client/worktrees";

/** 原目录 (the existing cwd) or 独立工作树 (a new linked worktree). */
export type WorktreeChoice = "source" | "worktree";

/** The base a worktree would start from, read from the source's Git status. */
export type WorktreeBase =
  | { state: "loading" }
  | { state: "ready"; sha: string; branch: string | null; subject: string; dirty: boolean }
  /** Not a Git repository, or a HEAD without a full committed object ID (unborn branch): no worktree option. */
  | { state: "none" }
  | { state: "error"; error: unknown };

export function worktreeBaseOf(status: GitStatus): WorktreeBase {
  const field = status.isRepo ? managedWorktreeField(status.head?.sha) : null;
  if (!field || !status.head) return { state: "none" };
  return { state: "ready", sha: field.baseSha, branch: status.branch, subject: status.head.subject, dirty: status.files.length > 0 };
}

/** The source's base on its host: the shared Git status reader of that workspace (one read per workspace). Null scope: none. */
export function useWorktreeBase(hostId: string, scope: WorkspaceScope | null): WorktreeBase {
  const key = scope ? scopeKey(scope) : null;
  const [base, setBase] = useState<WorktreeBase>({ state: key ? "loading" : "none" });
  useEffect(() => {
    if (!scope || !key) { setBase({ state: "none" }); return; }
    setBase({ state: "loading" });
    const flight = gitStatusFlight(hostKey(hostId, key), () => apiFor(hostId).gitStatus(scope));
    const off = flight.subscribe((result) => setBase(result.ok ? worktreeBaseOf(result.status) : result.retrying ? { state: "loading" } : { state: "error", error: result.error }));
    flight.ensure();
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scope is its key
  }, [hostId, key]);
  return base;
}

/**
 * Shown while the source can be a Git repository: hidden for a folder that is not one (or a HEAD with no commit), and
 * while the base is still read with 原目录 chosen. `blocked`: the choice is off, with the reason under it.
 */
export function worktreeChoiceShown(base: WorktreeBase, value: WorktreeChoice): boolean {
  if (base.state === "ready") return true;
  return value === "worktree" && base.state !== "none";
}

/**
 * Can this source session fork into a worktree? ACP runtimes cannot (cutex answers worktree_runtime_unsupported);
 * Codex can; Claude depends on its adapter (known only to cutex: a refusal disables the choice then).
 */
export function forkWorktreeBlocked(session: Parameters<typeof agentFeaturesOf>[0]): "runtime" | null {
  const runtime = agentFeaturesOf(session).runtime;
  return runtime === "codex" || runtime === "claude" ? null : "runtime";
}

const ERROR_KEYS: Record<string, MessageKey> = {
  worktree_not_git: "worktree.error.worktree_not_git",
  worktree_invalid_base: "worktree.error.worktree_invalid_base",
  worktree_conflict: "worktree.error.worktree_conflict",
  worktree_create_failed: "worktree.error.worktree_create_failed",
  worktree_inspection_failed: "worktree.error.worktree_inspection_failed",
  worktree_runtime_unsupported: "worktree.error.worktree_runtime_unsupported",
};

/**
 * The owner's words for a worktree failure: a known code's sentence (with 「可以重试」 when cutex reported it retryable),
 * an unknown `worktree_*` code with the raw code. Null: not a worktree error (the caller's own handling applies).
 */
export function worktreeErrorWords(t: (key: MessageKey, vars?: Record<string, string | number>) => string, error: unknown): string | null {
  const code = worktreeErrorCode(error);
  if (!code) return null;
  if (!isKnownWorktreeError(code)) return t("worktree.error.other", { code });
  const words = t(ERROR_KEYS[code]!);
  // Chinese and Japanese sentences follow each other without a space.
  return worktreeRetryable(error) ? `${words}${/[。！？]$/.test(words) ? "" : " "}${t("worktree.error.retrySame")}` : words;
}

export { recordWorktree, worktreeRecord, type WorktreeRecord } from "./worktreeRecords";

/** cutex names a managed worktree's branch `cutex/<slug>-<id>` (managed_worktrees.rs). */
export function isManagedWorktreeBranch(branch: string | null | undefined): boolean {
  return typeof branch === "string" && branch.startsWith("cutex/");
}

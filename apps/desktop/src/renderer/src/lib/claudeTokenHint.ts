// One explanation wherever a Claude quota reads nothing because of the account's access token (owner 2026-12-17):
// the token expires and Claude Code refreshes it only when a session on the account runs, so the hint says that
// instead of cutex's English error; the code / original text stays in the tooltip (feedback-show-unknown-codes).
// Shown by: Settings › 账号 › Claude 账号 rows, the Profile cards, the composer's quota popover, 用量 (identity menu) and
// the new-agent auto-pick details. The places without the reason at hand read it here (one GET per host + profile,
// shared and rate limited: lib/quotaReads), only while they are shown and only for a Claude profile without a fresh reading.
import { useEffect } from "react";
import { claudeTokenProblem, claudeTokenRaw, type ClaudeTokenProblem } from "../../../shared/claudeAccounts";
import type { MessageKey } from "../i18n";
import { quotaReadKey, readProfileQuota, useQuotaReads } from "./quotaReads";

export interface ClaudeTokenHint {
  problem: ClaudeTokenProblem;
  /** cutex's code / words (tooltip). */
  raw: string;
}

/**
 * The hint's text key by what this host's last login check said (lib/claudeAccounts knownLoggedIn): logged in → 「已登录。」
 * and the refresh; not known → the refresh without guessing; known logged out → the login explanation only, since a
 * message cannot refresh an account that is not logged in (r49 review, 2026-12-17).
 */
export function claudeTokenHintKey(loggedIn: boolean | null): MessageKey {
  return loggedIn === true ? "claudeQuota.tokenHint.loggedIn" : loggedIn === false ? "claudeQuota.tokenHint.loggedOut" : "claudeQuota.tokenHint";
}

/** The hint of a quota reply's `nativeQuota` (null: not a token problem). */
export function claudeTokenHintOf(meta: Record<string, unknown> | null | undefined): ClaudeTokenHint | null {
  const problem = claudeTokenProblem(meta);
  return problem ? { problem, raw: claudeTokenRaw(meta) } : null;
}

/**
 * The token hints of `profiles` on `hostId` (profile name → hint), reading each profile's quota reason while `profiles`
 * lists it. Pass only Claude subscription profiles whose reading is missing or stale.
 */
export function useClaudeTokenHints(hostId: string, profiles: readonly string[]): Readonly<Record<string, ClaudeTokenHint>> {
  const reads = useQuotaReads();
  const key = profiles.join("\n");
  useEffect(() => {
    for (const profile of key ? key.split("\n") : []) void readProfileQuota(hostId, profile);
  }, [hostId, key]);
  const out: Record<string, ClaudeTokenHint> = {};
  for (const profile of profiles) {
    const detail = reads[quotaReadKey(hostId, profile)]?.detail;
    const hint = detail?.source === "claude" ? claudeTokenHintOf(detail.nativeQuota) : null;
    if (hint) out[profile] = hint;
  }
  return out;
}

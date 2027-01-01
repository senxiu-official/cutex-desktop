// Restore after an unclean stop (cutex `runtime-restore-candidates`): agents whose runtime was
// online when the host or cutex stopped uncleanly (power loss, crash). Wire shapes of
// `GET|DELETE /v2/runtimes/restore-candidates` (cutex schema export `runtime-restore`). Restoring is
// the ordinary `cutex/runtime/online` per agent. A deferred boot auto-start is still managed by cutex.

export const RUNTIME_RESTORE_FEATURE = "runtime-restore-candidates";

export interface RestoreCandidate {
  cutexSessionId: string;
  displayName: string;
  /** When its runtime last went online, RFC 3339; null when it never came online (r331: an automatic start at boot failed first). */
  lastOnlineAt: string | null;
  /** Why boot auto-online failed, or the older-compatible reason for a deferred start. */
  autoOnlineFailure?: string | null;
  /** The boot restore worker is still waiting for admission or maintenance to clear. */
  autoOnlineWaiting?: true;
}

export interface RestoreCandidates {
  hostId: string;
  /** When a cutex start found the runtimes gone; null when nothing is to restore. */
  uncleanSince: string | null;
  reason: "host_rebooted" | "runtimes_exited" | null;
  /** Still offline and not archived (an agent brought online again leaves the list). */
  items: RestoreCandidate[];
}

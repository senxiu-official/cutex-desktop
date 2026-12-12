// 升级这些智能体 for ACP agents (cutex r329 `acp-runtime-repin`; contract docs/acp-runtime-repin.md): move an
// Antigravity / Kimi / DSH agent to the host's selected component, or back to its previous one (撤销). Wire shapes of
// `GET /v2/sessions/{id}/acp-runtime` and `POST /v2/sessions/{id}/acp-runtime/repin`.
import type { CutexRefusal } from "./ipc";

export const ACP_REPIN_FEATURE = "acp-runtime-repin";

export type AcpRepinFlavor = "antigravity" | "kimi" | "dsh";

/** A component the agent could move to; `approvalChanges`: localizable codes of what changes under its permissions. */
export interface AcpRuntimeTarget {
  release: string;
  approvalChanges: string[];
}

export interface AcpRepinPending {
  requestId: string;
  release: string;
  requestedAt: string;
  /** waitingForIdle | restarting | rollingBack | failed | … (unknown values shown raw). */
  state: string;
  reason: string | null;
  error?: { code: string; message?: string | null; causeCode?: string | null; rollbackCode?: string | null } | null;
}

export interface AcpRuntimeView {
  cutexSessionId: string;
  flavor: AcpRepinFlavor;
  current: { release: string; missing: boolean };
  selected: AcpRuntimeTarget | null;
  previous: AcpRuntimeTarget | null;
  selectedError: string | null;
  upgradeAvailable: boolean;
  pending: AcpRepinPending | null;
}

/** applied: an offline agent moved; deferred: saved, waits for idle then restarts; unchanged: already there. */
export interface AcpRepinDone {
  result: { outcome: "applied" | "deferred" | "unchanged" | string; previous: string; target: string };
  runtime: AcpRuntimeView;
}

export type AcpRepinResult = { ok: true; done: AcpRepinDone } | { ok: false; error: CutexRefusal };

import { iso } from "./mock.fixtures";

// r295 terminal notices — preview mock of cutex r295 terminal notices (docs/r295-terminal-notices.md): who or what ended a delegation and why,
// on the ask detail (`terminalNotices`, `terminalCause`) and on delivered State items (`notice`). On by default (the
// current host); `?terminalnotices=off` = an older host without these fields (every surface as before).
// Scenes (Lead's delegations): ask-hf-stop — attempt 2 refused by the provider (hf@2), then you stopped it
// (terminal@9); ask-hf-retry — attempt 1 failed, attempt 2 queued and not started; ask-cancelled — cancelled by the
// cutex scheduler with a reason; ask-rejected — closed before r295 (actor not recorded); ask-abandoned — Lead itself
// abandoned it (self-caused, passive); ask-failed — failed attempt then the closure; ask-done — a normal answer's
// closure snapshot (never shown as an ending).
const TERMINAL_MODE = typeof location !== "undefined" ? new URLSearchParams(location.search).get("terminalnotices") : null;
const terminalNoticesOn = (): boolean => TERMINAL_MODE !== "off";

type Actor = { kind: "owner" } | { kind: "agent"; sessionId: string } | { kind: "system"; component: string } | { kind: "unknown" };
const notice = (refId: string, ago: number, revision: number, attempt: number | null, execution: string, closed: string | null, actor: Actor, reason: string) =>
  ({ refId, at: iso(ago), revision, attempt, execution, closed, reason, actor });

const RUNTIME = (name = "handlerRuntime") => ({ kind: "system" as const, component: name });

/** Notices by delegation (the detail's history, oldest first). */
function noticesOf(askId: string): Record<string, unknown>[] | null {
  switch (askId) {
    case "ask-hf-stop": return [
      notice("handlerTurnFailed@2", 1500, 8, 2, "interrupted", null, RUNTIME(), "misalignmentPolicyViolation"),
      notice("terminal@9", 1380, 9, 2, "interrupted", "stopped", { kind: "owner" }, "ownerStopped"),
    ];
    case "ask-hf-retry": return [notice("handlerTurnFailed@1", 700, 4, 1, "failed", null, RUNTIME(), "runtime exited: model quota exhausted (429 Too Many Requests)")];
    case "ask-cancelled": return [notice("terminal@5", 6900, 5, null, "cancelled", "cancelled", RUNTIME("scheduler"), "Mika was archived before this delegation started")];
    case "ask-rejected": return [notice("terminal@4", 5900, 4, null, "rejected", "cancelled", { kind: "unknown" }, "Historical terminal state; its initiating actor/reason was not recorded")];
    case "ask-abandoned": return [notice("terminal@7", 11700, 7, 1, "interrupted", "abandoned", { kind: "agent", sessionId: "lead" }, "abandoned")];
    case "ask-failed": return [
      notice("handlerTurnFailed@1", 3700, 5, 1, "failed", null, RUNTIME(), "runtime exited: electron-builder: ENOSPC (no space left on device)"),
      notice("terminal@6", 3690, 6, 1, "failed", "completed", RUNTIME("cutex"), "failed"),
    ];
    case "ask-done": return [notice("terminal@4", 2090, 4, 1, "answered", "completed", RUNTIME("cutex"), "answered")];
    case "ask-followup": return [notice("terminal@6", 7900, 6, 1, "interrupted", "stopped", { kind: "owner" }, "followUpEnded")];
    default: return null;
  }
}

/** The detail's additive fields (none on an older host; an empty history on a record that has none). */
export function mockTerminalDetail(askId: string): Record<string, unknown> {
  if (!terminalNoticesOn()) return {};
  const notices = noticesOf(askId) ?? [];
  const last = notices.at(-1) as { actor?: unknown; reason?: string } | undefined;
  return { terminalNotices: notices, ...(last ? { terminalCause: { actor: last.actor, reason: last.reason } } : {}) };
}

/** A delivered State item's own notice (by ref), or nothing on an older host. */
export function mockItemNotice(askId: string, ref: string): Record<string, unknown> | null {
  if (!terminalNoticesOn()) return null;
  return (noticesOf(askId) ?? []).find((n) => n.refId === ref) ?? null;
}

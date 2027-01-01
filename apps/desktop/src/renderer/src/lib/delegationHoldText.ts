import type { AskSummary } from "../../../shared/ipc";
import { QUOTA_CONTINUE_RUNTIMES } from "../../../shared/quotaContinue";
import { featuresOf, sidebarOf, useApp } from "../store";
import { runtimeOf } from "./agentList";
import { useQuotaContinue } from "./quotaContinue";

/** A peer target belongs to the peer's cache, never this record host's cache. */
export function useDelegationQuota(host: string, d: Pick<AskSummary, "target" | "remote">) {
  const applies = useApp((s) => {
    if (d.remote || !d.target) return false;
    const features = featuresOf(s, host);
    const sidebar = sidebarOf(s, host);
    const row = sidebar?.active.find((r) => r.cutexSessionId === d.target)
      ?? sidebar?.retired.find((r) => r.cutexSessionId === d.target);
    const known = row && (row.launchBinding?.runtime || row.runtime?.backend || row.effectiveNextLaunch?.source || row.native?.schema?.protocol);
    // The target's runtime decides which capability (Claude or Codex); unknown yet: any of them.
    if (!known) return Object.values(QUOTA_CONTINUE_RUNTIMES).some((feature) => features.has(feature));
    const feature = QUOTA_CONTINUE_RUNTIMES[runtimeOf(row!)];
    return !!feature && features.has(feature);
  });
  const view = useQuotaContinue(host, d.target, applies);
  return applies && view?.cutexSessionId === d.target ? view : null;
}

/** A closed runtime gate holds this delegation. Running counts too: cutex keeps a logical delegation running while
 *  its effect-free input is retained behind the gate, with the same explicit hold. */
export function gateClosed(d: AskSummary): boolean {
  return !d.closed && !d.remote && (d.execution === "queued" || d.execution === "admitted" || d.execution === "running")
    && d.hold?.reason === "heldByRuntime" && d.hold.native === "gate_closed";
}

/** Only the attached attempt error is evidence; a previous quota outcome is not a hold cause. */
export function gateClosedCause(d: AskSummary): "quota" | "server_error" | null {
  if (!gateClosed(d)) return null;
  const error = d.attempt?.lastError;
  if (!error) return null;
  if (/\bserver_error\b/i.test(error)) return "server_error";
  if (/\bquota\b/i.test(error)) return "quota";
  return null;
}

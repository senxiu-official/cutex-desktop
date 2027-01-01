// A delegation closed on a host (cutex/ask/closed): the approvals page hides that delegation's cards at once, also on a
// host that does not announce the review's own cancellation yet (routingApprovalChanged).
// Review 7dc3e66ea P3: the close is kept per host and delegation with its revision, so a read that was already under
// way (or a delegation record that could not be read) does not bring the card back; only the delegation read open at a
// newer revision (reopened) shows it again, and an older close event never hides a newer open record.
import { useCallback, useEffect, useState } from "react";
import type { AskDetail } from "../../../../shared/ipc";
import { bridge } from "../../bridge";
import { askIdOf } from "../../lib/alarmText";

const keyOf = (host: string, askId: string) => `${host}\u0000${askIdOf(askId)}`;

export function useClosedDelegations() {
  const [closed, setClosed] = useState<ReadonlyMap<string, number>>(() => new Map());
  useEffect(() => bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope.cutex?.method !== "cutex/ask/closed") return;
    const params = envelope.cutex.params as { askId?: unknown; revision?: unknown } | undefined;
    if (typeof params?.askId !== "string" || !params.askId) return;
    // Without a revision nothing read can be shown to be newer: hidden until that host is reset.
    const revision = typeof params.revision === "number" ? params.revision : Number.MAX_SAFE_INTEGER;
    const key = keyOf(hostId, params.askId);
    setClosed((prev) => ((prev.get(key) ?? -Infinity) >= revision && prev.has(key) ? prev : new Map(prev).set(key, revision)));
  }), []);
  /** Whether a card of this delegation is hidden: closed, unless its record (`ask`, as read) is open at a newer revision. */
  const hidden = useCallback((host: string, askId: string, ask: AskDetail | null) => {
    const at = closed.get(keyOf(host, askId));
    if (at === undefined) return false;
    return !(ask && !ask.closed && typeof ask.revision === "number" && ask.revision > at);
  }, [closed]);
  /** That host was reset: its closes are read again from its records. */
  const forgetHost = useCallback((host: string) => setClosed((prev) => {
    const next = new Map([...prev].filter(([key]) => !key.startsWith(`${host}\u0000`)));
    return next.size === prev.size ? prev : next;
  }), []);
  return { hidden, forgetHost };
}

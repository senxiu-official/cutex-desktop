// An agent tab's lease past the window's hold limit (lib/sideKeep trimPlan; owner 2026-12-10 「又在莫名其妙的限制我」):
// an agent's open never fails because the window already holds `sideKeepMounted` tabs; the window lets go of an idle
// agent lease instead. This tab says when its lease may go: an agent-pool tab (never the owner's own tabs, nor an
// owner identity's) whose lease is active, not on screen, not being operated and not used in its agent's running
// turn. Losing the hold ends the lease the usual way (hold.ts: the held true → false edge → releaseLease), so the
// agent hears lease_revoked and may open again.
import { useEffect, useRef } from "react";
import type { BrowserTabView } from "../../../../shared/browser";
import { registerHoldTrim, type HoldTrimInfo } from "../../lib/sideKeep";
import { sessionOn } from "../../lib/quickChatPromote";

/** When the lease was last used and in which of its agent's turns (null: no turn was running). */
export interface LeaseUse {
  lease: string | null;
  at: number;
  turn: string | null;
}

/** A new lease, or one being operated now, counts as used now in the agent's current turn. */
export function noteLeaseUse(prev: LeaseUse, leaseId: string | null, operating: boolean, turnNow: string | null, now: number): LeaseUse {
  if (leaseId !== prev.lease) return { lease: leaseId, at: now, turn: turnNow };
  if (leaseId && operating) return { lease: leaseId, at: now, turn: turnNow ?? prev.turn };
  return prev;
}

export function leaseTrimInfo(view: Pick<BrowserTabView, "pool" | "lease" | "control"> | undefined, visible: boolean, use: LeaseUse, hostId: string, turnNow: string | null): HoldTrimInfo | null {
  const lease = view?.lease;
  if (!view || view.pool !== "agent" || !lease || lease.leaseId !== use.lease) return null;
  const usedThisTurn = turnNow !== null && use.turn === turnNow;
  const inUse = visible || lease.state !== "active" || !!view.control?.operating || usedThisTurn;
  return { owner: `${hostId}\u0000${lease.sessionId}`, inUse, lastUsed: use.at };
}

const turnOf = (hostId: string, sessionId: string | undefined): string | null => (sessionId ? sessionOn(hostId, sessionId)?.runtime.activeTurnId ?? null : null);

/** Registers this tab's trim mark while mounted; tracks the lease's last use (its grant, each operation). */
export function useLeaseTrim(instanceId: string, hostId: string | null, view: BrowserTabView | undefined, visible: boolean): void {
  const use = useRef<LeaseUse>({ lease: null, at: 0, turn: null });
  const leaseId = view?.lease?.leaseId ?? null;
  const operating = !!view?.control?.operating;
  use.current = noteLeaseUse(use.current, leaseId, operating, hostId ? turnOf(hostId, view?.lease?.sessionId) : null, Date.now());
  const now = useRef({ view, visible });
  now.current = { view, visible };
  useEffect(() => (hostId ? registerHoldTrim(instanceId, () => leaseTrimInfo(now.current.view, now.current.visible, use.current, hostId, turnOf(hostId, now.current.view?.lease?.sessionId))) : undefined), [instanceId, hostId]);
}

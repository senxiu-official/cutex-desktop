// r308 cross-host request delivery (./RequestToolRow): a pa_request_prepare / pa_request_revise for a project on
// another host is saved on the assistant's host first; its progress is the owner overview's remote card with the
// same action id (remoteAwaitingOwner / remoteInProgress, cutex crosshost_outbox.rs). Settled requests leave those
// lists, so the row keeps the last state it saw.
import type { RemoteDelivery } from "./requestTool";
import { phase1, type FeatureSet } from "./phase1Api";
import type { PaRemoteCard } from "./phase1Contract";

export const REMOTE_DELIVERY_POLL_MS = 15_000;
/** The longest wait between two reads (the wait doubles while nothing changes). */
export const REMOTE_DELIVERY_MAX_POLL_MS = 300_000;
/** Reads in a row that do not find the card (or fail) before the row stops and says 查不到这次投递 (about 12 min). */
export const REMOTE_DELIVERY_MAX_MISSES = 6;

/**
 * The wait before the next read (timeline gallery 2026-12-05: the row read every 15 s for ever). `quiet`: reads in a
 * row that changed nothing (0 after a change); `misses`: reads in a row that did not find the card. Null: stop (the
 * owner retries by hand).
 */
export function nextRemoteDeliveryPoll(quiet: number, misses: number): number | null {
  if (misses >= REMOTE_DELIVERY_MAX_MISSES) return null;
  return Math.min(REMOTE_DELIVERY_POLL_MS * 2 ** Math.max(0, quiet), REMOTE_DELIVERY_MAX_POLL_MS);
}
/** Pages of each section read when looking for one card (20 cards a page). */
const MAX_PAGES = 5;

const DELIVERY = new Set(["reconciling", "expiredNeedsOwner", "directorChanged", "grantReplaced", "pendingDispatch"]);
const REQUEST = new Set(["awaitingOwner", "queued", "accepted", "clarification", "declined", "completed", "cancelled"]);
const DONE = new Set(["completed", "declined", "cancelled"]);

export const remoteDeliveryDone = (card: Pick<PaRemoteCard, "state">): boolean => DONE.has(card.state);

/** The words of a card's state: `saved` (not delivered yet), `notFound`, `lost` (stopped looking), `delivery.<state>`, `state.<state>`, or cutex's own code. */
export function remoteDeliveryKey(card: Pick<PaRemoteCard, "state"> | null, _delivery: RemoteDelivery, gone: boolean, lost = false): string {
  if (!card) return lost ? "lost" : gone ? "notFound" : "saved";
  if (card.state === "pendingDelivery") return "saved";
  if (DELIVERY.has(card.state)) return `delivery.${card.state}`;
  if (REQUEST.has(card.state)) return `state.${card.state}`;
  return card.state;
}

/** The owner overview's remote card of this action (any assistant of the host), or null when it is in neither list. */
export async function remoteCardOf(hostId: string, features: FeatureSet, actionId: string): Promise<PaRemoteCard | null> {
  let owner: number | null | undefined, progress: number | null | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const o = await phase1.remoteOverview(hostId, features, undefined, { remoteOwnerCursor: owner, remoteInProgressCursor: progress });
    if (!o) return null;
    const found = [...o.awaitingOwner.items, ...o.inProgress.items].find((c) => c.actionId === actionId);
    if (found) return found;
    owner = o.awaitingOwner.nextCursor;
    progress = o.inProgress.nextCursor;
    if (owner === null && progress === null) return null;
  }
  return null;
}

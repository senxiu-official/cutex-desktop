// r308 cross-host requests waiting for the owner (cutex crosshost_outbox.rs / crosshost_requests.rs; desktop contract
// 「Cross-host Director request and owner cards」). The assistant's host lists them in the owner overview's
// remoteAwaitingOwner section (own cursor remoteOwnerCursor):
//   · awaitingOwner — the destination admitted the request and it waits for the owner as a local one would: 发给主管 /
//     拒绝 go through the assistant's host (POST cross-host/request-decision with destinationInstanceId), which checks the
//     acknowledged scope and forwards it with its peer proof; the destination checks seat, role and request revision.
//   · expiredNeedsOwner — a delivery (or an edit, pendingRevision) not admitted within 24 h: 仍然发送 / 不发了
//     (POST cross-host/expired-decision, bound to the card's checkedAtMs). Dropping an edit keeps the admitted request.
// Hooks and pure helpers only; the cards are ./RemoteOwnerCards.
import { useCallback, useEffect, useRef, useState } from "react";
import { refKey, type PaProjectRef } from "../../lib/personalAssistants";
import { phase1 } from "./phase1Api";
import type { PaRemoteCard, PaRemoteExpiredDecision, PaRemoteRequestDecision } from "./phase1Contract";
import { usePaTick, useVisiblePoll, type PaHost } from "./paHooks";

export const REMOTE_OWNER_POLL_MS = 15_000;

/** What the owner decides on a card: a request to approve or decline, or a delivery / edit that waited 24 h. */
export type RemoteOwnerKind = "request" | "expired" | "expiredRevision";

export function remoteOwnerKind(card: Pick<PaRemoteCard, "state" | "pendingRevision">): RemoteOwnerKind | null {
  if (card.state === "awaitingOwner") return "request";
  if (card.state === "expiredNeedsOwner") return card.pendingRevision ? "expiredRevision" : "expired";
  return null;
}

/**
 * The request-decision body for a card, or null when it cannot be decided from here (no home instance, no admitted
 * request id or revision yet). Every field is the card's as shown: the destination refuses a decision on anything else.
 */
export function remoteDecisionBody(card: PaRemoteCard, homeInstanceId: string | null, approve: boolean, actionId: string): PaRemoteRequestDecision | null {
  const requestId = card.receipt?.requestId ?? null;
  const revision = card.receipt?.revision ?? null;
  if (!homeInstanceId || !requestId || revision === null) return null;
  return {
    destinationInstanceId: card.projectRef.instanceId, homeInstanceId, assistantId: card.assistantId, epoch: card.epoch,
    scopeRevision: card.scopeRevision, projectId: card.projectRef.projectId, requestId, expectedRevision: revision,
    director: card.director, actionId, approve,
  };
}

/** The expired-decision body (send again or drop), bound to the check time the owner saw. */
export function remoteExpiredBody(card: PaRemoteCard, send: boolean, decisionId: string): PaRemoteExpiredDecision {
  return { assistantId: card.assistantId, actionId: card.actionId, decisionId, expectedCheckMs: card.checkedAtMs ?? 0, send };
}

/** Refusals meaning the card changed under the owner: read it again and say so (cutex codes of both routes). */
export const REMOTE_OWNER_STALE = new Set(["revision_conflict", "scope_changed", "director_changed", "action_conflict", "request_not_found", "invalid_transition"]);

export interface RemoteOwnerCards {
  /** null while the first read runs (or on a host without the feature). */
  items: PaRemoteCard[] | null;
  nextCursor: number | null;
  /** Project names the assistant's host knows from its source rows (instance + project → name). */
  names: ReadonlyMap<string, string>;
  error: unknown;
  reload(): Promise<void>;
  more(): Promise<void>;
}

/** The assistant's remote cards waiting for the owner, read again every 15 s while visible and on request events. */
export function useRemoteOwnerCards(hostId: string, host: PaHost | undefined, assistantId: string): RemoteOwnerCards {
  const [items, setItems] = useState<PaRemoteCard[] | null>(null);
  const [nextCursor, setNext] = useState<number | null>(null);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<unknown>(null);
  const shown = useRef(1);
  const online = !!host?.online;
  const features = host?.featureSet;
  const reload = useCallback(async () => {
    if (!online) return;
    try {
      // Re-read as many pages as are shown (a decision elsewhere may move later cards up).
      let cursor: number | null | undefined, out: PaRemoteCard[] = [], next: number | null = null;
      const seen = new Map<string, string>();
      for (let i = 0; i < shown.current; i++) {
        const o = await phase1.remoteOverview(hostId, features, assistantId, { remoteOwnerCursor: cursor });
        if (!o) return void (setItems(null), setNext(null));
        if (i === 0 && o.sources && !o.sources.unavailable) for (const s of o.sources.sources) for (const p of s.projects) if (p.name) seen.set(refKey(p.projectRef), p.name);
        out = [...out, ...o.awaitingOwner.items];
        next = o.awaitingOwner.nextCursor;
        if (next === null) break;
        cursor = next;
      }
      setItems(out.filter((c) => c.assistantId === assistantId && remoteOwnerKind(c)));
      setNext(next);
      setNames((cur) => (seen.size ? seen : cur));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [hostId, features, assistantId, online]);
  const tick = usePaTick(hostId, assistantId, "requests");
  useEffect(() => {
    void reload();
  }, [reload, tick]);
  useVisiblePoll(() => void reload(), REMOTE_OWNER_POLL_MS, online && !!features);
  const more = useCallback(async () => {
    if (nextCursor === null) return;
    shown.current += 1;
    await reload();
  }, [nextCursor, reload]);
  return { items, nextCursor, names, error, reload, more };
}

/** A remote project's name: the target host's (connected here), else the assistant host's source rows, else its id. */
export function remoteProjectName(ref: PaProjectRef, hosts: readonly PaHost[], names: ReadonlyMap<string, string>): string {
  const target = hosts.find((h) => h.instanceId === ref.instanceId);
  return target?.projects.find((p) => p.project_id === ref.projectId)?.presentation.display_name ?? names.get(refKey(ref)) ?? ref.projectId;
}

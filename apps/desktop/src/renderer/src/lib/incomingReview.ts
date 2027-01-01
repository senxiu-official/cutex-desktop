import { useEffect } from "react";
import { create } from "zustand";
import { INCOMING_REVIEW, senderKey, type IncomingPage, type IncomingSender, type IncomingReviewApi, type IncomingQuery } from "../../../shared/incomingReview";
import { agentHost, featuresOf, hostApi, useApp, viewOf } from "../store";
import { isViewOf, viewKey } from "./viewKey";
import { captureHostAction, onHostReset } from "./hostSwitch";
import { useOwnerWindow } from "./ownerContext";
import { noteAgentPause } from "./agentPause";
import type { ItemId } from "../modules/types";
import { settle } from "./resumeGate";

export const INBOX_SIDE = "conversation.incomingReview" as ItemId;
type Intent = { id: string; edit?: boolean; rewindFiles?: boolean };
interface Entry {
  page?: IncomingPage;
  /** Retain only the time and count for this review, never the removed messages. */
  boundary?: { id: string; time?: number; count: number };
  senders?: IncomingSender[];
  intent?: Intent;
  error?: string;
  busy?: boolean;
  depth?: number;
  showHandled?: boolean;
  loadedHandled?: boolean;
}
const entries = create<{ byKey: Record<string, Entry> }>(() => ({ byKey: {} }));
const get = (key: string) => entries.getState().byKey[key];
function patch(key: string, change: Partial<Entry>) {
  entries.setState(({ byKey }) => ({ byKey: { ...byKey, [key]: { ...byKey[key], ...change } } }));
}
const watchers = new Map<string, number>();
const reads = new Map<string, Promise<void>>();
const pending = new Set<string>();
onHostReset(host => {
  const byKey = { ...entries.getState().byKey };
  for (const k of new Set([...Object.keys(byKey), ...reads.keys()])) if (isViewOf(k, host)) {
    delete byKey[k];
    reads.delete(k);
    pending.delete(k);
  }
  entries.setState({ byKey });
});

// Refresh each page from the start. Never append older rows to a different review/revision.
export async function readReview(api: IncomingReviewApi, session: string, depth: number, showHandled = false): Promise<IncomingPage> {
  const first = () => showHandled ? api.incomingReview(session, { status: "all" }) : api.incomingReview(session);
  const page = await first();
  for (let n = 1; n < depth; n++) {
    const preview = page.review?.preview;
    const query: IncomingQuery = {};
    if (page.nextCursor) query.cursor = page.nextCursor;
    if (preview?.nextHistoricalCursor) query.historicalCursor = preview.nextHistoricalCursor;
    if (preview?.nextOutboundCursor) query.outboundCursor = preview.nextOutboundCursor;
    if (preview?.memory?.nextCursor) query.memoryCursor = preview.memory.nextCursor;
    if (!Object.keys(query).length) break;
    if (showHandled) query.status = "all";
    if (page.review) query.revertReviewId = page.review.revertReviewId;
    const more = await api.incomingReview(session, query);
    if (more.review?.revision !== page.review?.revision || more.review?.revertReviewId !== page.review?.revertReviewId) return first();
    if (query.cursor) {
      page.items = page.items.concat(more.items);
      page.nextCursor = more.nextCursor;
    }
    const next = more.review?.preview;
    if (preview && next && query.historicalCursor) {
      preview.historicalInputs = preview.historicalInputs.concat(next.historicalInputs);
      preview.nextHistoricalCursor = next.nextHistoricalCursor;
    }
    if (preview && next && query.outboundCursor) {
      preview.outboundHistory = preview.outboundHistory.concat(next.outboundHistory);
      preview.nextOutboundCursor = next.nextOutboundCursor;
    }
    // Memory items of one plan only: another digest means the plan changed, so the page starts again.
    if (preview?.memory && query.memoryCursor) {
      if (next?.memory?.planDigest !== preview.memory.planDigest) return first();
      preview.memory = { ...preview.memory, items: preview.memory.items.concat(next.memory.items), nextCursor: next.memory.nextCursor };
    }
  }
  return page;
}

export function refreshIncoming(host: string, session: string, again = false): Promise<void> {
  const k = viewKey(host, session);
  const current = reads.get(k);
  if (current) {
    if (again) pending.add(k);
    return current;
  }
  const valid = captureHostAction(host);
  const job = (async () => {
    do {
      pending.delete(k);
      const showHandled = !!get(k)?.showHandled;
      try {
        const page = await readReview(hostApi(host), session, get(k)?.depth ?? 1, showHandled);
        if (!valid()) return;
        if (showHandled !== !!get(k)?.showHandled) continue;
        const intent = get(k)?.intent;
        // Keep the identities selectable after their last pending row leaves the list.
        const seen = new Map<string, IncomingSender>();
        for (const sender of [...(get(k)?.senders ?? []), ...page.items.map(i => i.sender)]) {
          if (sender) seen.set(senderKey(sender), sender);
        }
        const review = page.review;
        const old = get(k)?.boundary;
        let boundary = old && old.id === review?.revertReviewId ? old : undefined;
        if (review?.phase === "ready" && review.preview) {
          const time = viewOf(useApp.getState(), host, session)?.timeline?.turns.find(t => t.id === review.beforeTurnId)?.startedAt;
          boundary = { id: review.revertReviewId, time: time ?? boundary?.time, count: review.preview.removedTurnIds.length };
        }
        patch(k, { page, boundary, loadedHandled: showHandled, senders: [...seen.values()], error: undefined, intent: intent?.id === page.review?.revertReviewId ? intent : undefined });
      } catch (err) {
        if (!valid()) return;
        if (showHandled !== !!get(k)?.showHandled) continue;
        patch(k, { showHandled: get(k)?.loadedHandled, error: err instanceof Error ? err.message : String(err) });
      }
    } while (pending.has(k));
  })().finally(() => { if (valid()) reads.delete(k); });
  reads.set(k, job);
  return job;
}

export function reviewActive(host: string, session: string) {
  return !!get(viewKey(host, session))?.page?.review;
}

export function useReviewActive(host: string, session: string) {
  return entries(s => !!s.byKey[viewKey(host, session)]?.page?.review);
}

/** A review can borrow an existing pause. Only a pause it owns is explained as a revert pause. */
export function useRevertPause(host: string, session: string) {
  return entries(s => {
    const review = s.byKey[viewKey(host, session)]?.page?.review;
    return review?.ownsPause ? review.phase === "committed" ? "committed" : "pending" : null;
  });
}

export function incomingChanged(host: string, session: string) {
  if (watchers.has(viewKey(host, session))) void refreshIncoming(host, session, true);
}

export function moreIncoming(host: string, session: string) {
  const k = viewKey(host, session);
  patch(k, { depth: (get(k)?.depth ?? 1) + 1 });
  return refreshIncoming(host, session, true);
}

export function showHandledIncoming(host: string, session: string, showHandled: boolean) {
  patch(viewKey(host, session), { showHandled, depth: 1 });
  return refreshIncoming(host, session, true);
}

export function watchIncoming(host: string, session: string) {
  const k = viewKey(host, session);
  watchers.set(k, (watchers.get(k) ?? 0) + 1);
  void refreshIncoming(host, session);
  return () => {
    const remaining = (watchers.get(k) ?? 1) - 1;
    if (remaining) watchers.set(k, remaining);
    else {
      watchers.delete(k);
      patch(k, { page: undefined, senders: undefined, depth: 1, showHandled: false, loadedHandled: false });
    }
  };
}

export function useIncoming(host: string, session: string, visible = true) {
  const win = useOwnerWindow();
  const enabled = useApp(s => visible && featuresOf(s, host).has(INCOMING_REVIEW));
  const k = viewKey(host, session);
  const entry = entries(s => enabled ? s.byKey[k] : undefined);
  useEffect(() => {
    if (!enabled) return;
    const unwatch = watchIncoming(host, session);
    // After the first frame back (lib/resumeGate).
    const sync = () => settle(`incoming:${k}`, () => void refreshIncoming(host, session));
    win.addEventListener("focus", sync);
    return () => {
      win.removeEventListener("focus", sync);
      unwatch();
    };
  }, [enabled, host, session, win]);
  const phase = entry?.page?.review?.previewError ? undefined : entry?.page?.review?.phase;
  useEffect(() => {
    if (phase !== "pausing" && phase !== "committing") return;
    const timer = win.setInterval(() => void refreshIncoming(host, session), 1500);
    return () => win.clearInterval(timer);
  }, [host, session, phase, win]);
  return { enabled, ...entry };
}

export async function openIncoming(hostId: string, sessionId: string) {
  const [{ services }, { showRevert }] = await Promise.all([import("../modules/app"), import("../modules/conversation/revertNavigation")]);
  const state = useApp.getState();
  // Reuse the following page for the selected agent. A menu on another agent must bind to that agent instead.
  const follow = agentHost(state) === hostId && state.selectedId === sessionId;
  const opened = services.side.open("conversation.agentView" as ItemId, {}, {
    binding: follow ? { kind: "follow", hostId } : { kind: "agent", hostId, sessionId }, target: "page", reveal: true, focus: true,
  });
  if (opened.status !== "opened") throw new Error(opened.status);
  showRevert(hostId, sessionId);
}

// A failed write may already have landed. Always re-read the authoritative resources; never automatically repeat it.
export async function changeIncoming(host: string, session: string, fn: (api: IncomingReviewApi) => Promise<void>) {
  const k = viewKey(host, session);
  if (get(k)?.busy) return false;
  const valid = captureHostAction(host);
  patch(k, { busy: true });
  try {
    await fn(hostApi(host));
    return true;
  } finally {
    if (valid()) {
      try { await refreshIncoming(host, session, true); }
      finally { if (valid()) patch(k, { busy: false }); }
    }
  }
}

export async function startRevert(host: string, session: string, beforeTurnId: string, expectedRevision: number, options: { edit?: boolean; rewindFiles?: boolean }) {
  const k = viewKey(host, session);
  if (get(k)?.busy) return;
  const valid = captureHostAction(host);
  if (!get(k)?.page?.review) {
    await changeIncoming(host, session, async api => {
      const result = await api.prepareRevert(session, { beforeTurnId, expectedRevision, actionId: crypto.randomUUID() });
      if (!valid()) return;
      patch(k, { depth: 1, intent: { ...options, id: result.revertReviewId } });
      noteAgentPause(host, session, result.agentPause);
    });
  }
  if (valid()) await openIncoming(host, session);
}

import { create } from "zustand";
import { SIDE_FORK_BLOCKED, type SideChat, type SideOpenInput, type SideReply } from "../../../../shared/sideChat";
import { NOTE_BODY_LIMIT, type NoteAnchor, type NoteCreate } from "../../../../shared/notes";
import { useApp, viewOf } from "../../store";
import { timelineFromThreadRead } from "../../lib/timeline";
import { services } from "../app";
import { completedSummary, quotedMessage, sideTimeline, type SideQuote } from "./model";
import { isSideMessageValidationError, SideForkBlockedError } from "./errors";
import { translate } from "../../i18n";
import { noteUnfinishedCleanup } from "../../lib/closeCleanups";
import { archiveSide, carryBlock, clearSideArchive, sideArchived, type SideEndReason } from "./archive";

export interface SummaryJob {
  nonce: string; turnId: string | null; status: "requesting" | "generating" | "saving" | "saved" | "failed";
  noteId?: string; input?: NoteCreate; error?: string; prompt: string; anchorMode: string;
}
export interface SideView {
  chat: SideChat; draft: string; sending: boolean; error: string | null; summary: SummaryJob | null;
  /** The message being sent (a retry resends it as is) and the note / quote it was made from, so success clears only those. */
  pendingMessage: { text: string; clientMessageId: string; draft?: string; quote?: SideQuote | null; carry?: SideCarry | null } | null;
  /** 批注追问: the quoted passage sent with the draft (model.quotedMessage). */
  quote?: SideQuote | null;
  unread: boolean; parentThreadId?: string;
  /** The earlier side chat this one took over from after its host lost it (archive.ts), shown above it read-only. */
  previous?: string | null;
  /** 带上之前的内容: an earlier side chat sent along as background with the next message (archive.carryBlock). */
  carry?: SideCarry | null;
  /** Earlier side chats already sent along in this one (by chat id): not offered again. */
  carriedIds?: string[];
  /** Ended here (closeSideChat): archived once, cleared to a small tombstone; late reads of it are dropped. */
  retired?: boolean;
}
/** An archived side chat of the same agent, by its chat id. */
export interface SideCarry { chatId: string }
export const sideKey = (hostId: string, chatId: string) => `${hostId}\0${chatId}`;
export const useSides = create<{ views: Record<string, SideView> }>(() => ({ views: {} }));
let live = true, epoch = 0;
const visible = new Map<string, number>();
const watches = new Map<string, object>();
const opens = new Map<string, Promise<string>>();
/** The chat an instance's open answered with (the card closes it without waiting on the open). */
const opened = new Map<string, string>();
const closing = new Set<string>();
/** Instances whose in-flight open the owner gave up on (取消): the open's late result is closed, never shown. */
const abandoned = new Set<string>();
const leases = new Map<string, object>();
function lease(key: string) { const token = leases.get(key) ?? {}; leases.set(key, token); return token; }
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
export const isSideGone = (e: unknown) => /side_chat_not_found|side_chat_stale/.test(errorText(e));
/**
 * A request that did not reach the parent's runtime this time (owner 2026-12-02: 「先唤起这个 Maid」 mid-chat while
 * the agent was online). For a Claude parent cutex opens a fresh adapter connection per Side request (300 ms connect
 * plus a capabilities round trip) and reports any failure there as side_runtime_offline; a busy or restarting
 * adapter, or a daemon reconnect, fails it too. From r311 cutex says side_runtime_unreachable (503, retryable) when
 * the record has a running PID; a confirmed offline parent keeps side_runtime_offline. These are retried quietly;
 * nothing else is.
 */
export const isSideTransient = (e: unknown) => /\bside_runtime_(?:offline|unreachable)\b|management API unreachable/.test(errorText(e));
/** How long an open side chat keeps retrying before it says the parent is offline (it keeps trying after that). */
export const SIDE_QUIET_RETRY_MS = 20_000;
/** A send refused as offline is sent again once (same clientMessageId) after this pause. */
export const SIDE_SEND_RETRY_MS = 1_500;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/** `attempt` again while it fails transiently, up to SIDE_QUIET_RETRY_MS; `alive` false = stop and rethrow. */
async function quietly<T>(attempt: () => Promise<T>, alive: () => boolean): Promise<T> {
  const started = Date.now();
  for (let delay = 500; ; delay = Math.min(delay * 2, 4_000)) {
    try { return await attempt(); }
    catch (e) {
      if (!isSideTransient(e) || !alive() || Date.now() - started >= SIDE_QUIET_RETRY_MS) throw e;
      await pause(delay);
      if (!alive()) throw e;
    }
  }
}
function patch(key: string, fields: Partial<SideView>) {
  const prior = useSides.getState().views[key];
  if (prior && prior.chat.status !== "closed") useSides.setState(s => ({ views: { ...s.views, [key]: { ...prior, ...fields } } }));
}
/** A failed call: a chat the host no longer has (e.g. a Claude adapter restart) turns stale, else the error shows. */
function fail(key: string, e: unknown) {
  const view = useSides.getState().views[key];
  if (isSideGone(e) && view) patch(key, { chat: { ...view.chat, status: "stale" } });
  else patch(key, { error: errorText(e) });
}
export function sideModuleActive(active: boolean) { live = active; epoch++; watches.clear(); if (!active) clearSideArchive(); }
export function setSideDraft(hostId: string, chatId: string, draft: string) { patch(sideKey(hostId, chatId), { draft }); }
/** A new quote replaces the previous one (one passage per message); null removes it. Not while a message is pending. */
export function setSideQuote(hostId: string, chatId: string, quote: SideQuote | null) {
  const view = useSides.getState().views[sideKey(hostId, chatId)];
  if (view && !view.pendingMessage) patch(sideKey(hostId, chatId), { quote });
}
/** 带上之前的内容 (null: not any more). Not while a message is pending, like the quote. */
export function setSideCarry(hostId: string, chatId: string, carry: SideCarry | null) {
  const view = useSides.getState().views[sideKey(hostId, chatId)];
  // One earlier side chat goes along once per side chat, from any entry (review 1d81cf45b P2-1).
  if (view && !view.pendingMessage && !(carry && view.carriedIds?.includes(carry.chatId))) patch(sideKey(hostId, chatId), { carry, ...(view.error === SIDE_CARRY_GONE ? { error: null } : {}) });
}
/** The text the carried side chat no longer kept (dropped from the archive meanwhile): the send stops until it is removed. */
export const SIDE_CARRY_GONE = "side_chat_carry_gone";
/** The side chat this one took over from (shown above it, read-only). */
export function setSidePrevious(hostId: string, chatId: string, previous: string | null) { patch(sideKey(hostId, chatId), { previous }); }
export function receiveSide(hostId: string, chat: SideChat) {
  const key = sideKey(hostId, chat.id), old = useSides.getState().views[key];
  if (old?.retired || (old && chat.revision < old.chat.revision)) return;
  lease(key);
  const newReply = chat.events.some(e => e.seq > (old?.chat.events.at(-1)?.seq ?? 0) && ["item/agentMessage/delta", "item/completed"].includes(e.method));
  const app = useApp.getState();
  const parentThreadId = old?.parentThreadId ?? (viewOf(app, hostId, chat.sessionId)?.timeline.threadId ?? undefined);
  useSides.setState(s => ({ views: { ...s.views, [key]: { ...(old ?? { draft: "", sending: false, summary: null, pendingMessage: null }), chat, error: null, parentThreadId,
    unread: visible.has(key) ? false : !!old?.unread || newReply } } }));
  void saveSummary(hostId, chat.id);
}

/** Only visible cards start polls. An already-issued read can settle after hide and mark unread. */
export function watchSide(hostId: string, chatId: string) {
  const key = sideKey(hostId, chatId);
  if (watches.has(key) || !live || !visible.has(key)) return;
  const token = {}, generation = epoch; watches.set(key, token);
  const current = () => live && generation === epoch && visible.has(key) && watches.get(key) === token;
  void (async () => {
    // A transient failure (isSideTransient) keeps the poll going: quiet for SIDE_QUIET_RETRY_MS, then the offline
    // text shows while it keeps trying, and the next good read clears it. Any other error ends the poll as before.
    let failingSince: number | null = null, delay = 500;
    try {
      while (current()) {
        const view = useSides.getState().views[key];
        if (!view || view.chat.status === "closed" || view.chat.status === "stale") break;
        try {
          const { chat } = await services.daemonFor(hostId).sideRead(view.chat.sessionId, chatId, view.chat.revision, 25_000);
          if (!live || generation !== epoch || watches.get(key) !== token) break;
          failingSince = null; delay = 500;
          receiveSide(hostId, chat);
        } catch (e) {
          if (!isSideTransient(e) || !current()) throw e;
          failingSince ??= Date.now();
          if (Date.now() - failingSince >= SIDE_QUIET_RETRY_MS) fail(key, e);
          await pause(delay); delay = Math.min(delay * 2, 5_000);
        }
      }
    } catch (e) {
      if (generation === epoch) {
        fail(key, e);
      }
    } finally { if (watches.get(key) === token) watches.delete(key); }
  })();
}
export function showSide(hostId: string, chatId: string): () => void {
  const key = sideKey(hostId, chatId);
  visible.set(key, (visible.get(key) ?? 0) + 1); patch(key, { unread: false }); watchSide(hostId, chatId);
  return () => { const count = visible.get(key) ?? 1; if (count === 1) visible.delete(key); else visible.set(key, count - 1); };
}
/**
 * Reads a side chat and takes the answer. true only when this read's answer was taken (its lease still current) and the
 * chat lives (not stale, not closed): what confirms a take-over's replacement (SideChatCard, review dfb805ccb P1-2).
 */
export async function loadSide(hostId: string, sessionId: string, chatId: string): Promise<boolean> {
  const key = sideKey(hostId, chatId), token = lease(key);
  const { chat } = await quietly(() => services.daemonFor(hostId).sideRead(sessionId, chatId), () => leases.get(key) === token);
  if (leases.get(key) !== token) return false;
  receiveSide(hostId, chat);
  watchSide(hostId, chatId);
  return chat.id === chatId && chat.status !== "stale" && chat.status !== "closed" && useSides.getState().views[key]?.chat.revision === chat.revision;
}
/** The instance owns an in-flight open even if its Body unmounts. Close waits and reclaims it. */
export function openSideChat(instanceId: string, hostId: string, sessionId: string, input: SideOpenInput = {}, initialText = ""): Promise<string> {
  const existing = opens.get(instanceId); if (existing) return existing;
  const promise = (async () => {
    // An offline refusal opened nothing, so asking again is safe (a parent still starting, a busy adapter).
    const result = await quietly(() => services.daemonFor(hostId).sideOpen(sessionId, input), () => !abandoned.has(instanceId))
      .catch(e => { if (abandoned.delete(instanceId)) throw new Error(SIDE_OPEN_CANCELLED); throw e; });
    if (abandoned.delete(instanceId)) {
      // A chat this open created is closed; an already open one it would have reattached to is left as it is.
      if ("chat" in result) {
        // Not closed on its host: kept with the Shelf's unfinished clean-ups (lib/closeCleanups), 重试 there (review of a0c4df3cc P3-1).
        const chatId = result.chat.id, end = () => closeSideChat(hostId, sessionId, chatId);
        void end().then((ok) => { if (!ok) noteUnfinishedCleanup(translate("side-chat.title"), end); });
      }
      throw new Error(SIDE_OPEN_CANCELLED);
    }
    let chat: SideChat;
    if ("chat" in result) chat = result.chat;
    else if (result.error.code === SIDE_FORK_BLOCKED) throw new SideForkBlockedError(result.error.details.blockedBy);
    else chat = (await services.daemonFor(hostId).sideRead(sessionId, result.error.details.chatId)).chat;
    receiveSide(hostId, chat);
    opened.set(instanceId, chat.id);
    if (initialText.trim() && !closing.has(instanceId)) {
      setSideDraft(hostId, chat.id, initialText);
      // Reattaching never silently sends a question to a different existing discussion.
      if ("chat" in result) void sendSide(hostId, chat.id);
    }
    return chat.id;
  })();
  opens.set(instanceId, promise);
  void promise.catch(() => { if (opens.get(instanceId) === promise) opens.delete(instanceId); });
  return promise;
}
export const SIDE_OPEN_CANCELLED = "side_open_cancelled";
/**
 * 取消 while 正在打开侧边对话…: the open may never answer (owner 2026-11-28: a Claude agent's Side open waits on the
 * fork with no time limit, and the card had no control at all). The card stops waiting at once; if the open still
 * answers later, the chat it created is closed.
 */
export function abandonSideOpen(instanceId: string) {
  if (!opens.has(instanceId)) return;
  abandoned.add(instanceId);
  opens.delete(instanceId);
}
/**
 * The card's close (Shelf close audit 2026-12-21): it never waits on an open. One still opening is abandoned (the chat it
 * creates, if it ever answers, is closed then); an opened one is closed on the host. false: the host refused or failed —
 * the card is gone already, the shell's notice offers 重试 (this again; a chat gone meanwhile counts as closed).
 */
export async function closeSideInstance(instanceId: string, hostId: string, sessionId: string, chatId?: string, reason: SideEndReason = "ended"): Promise<boolean> {
  chatId ??= opened.get(instanceId);
  if (!chatId) {
    abandonSideOpen(instanceId);
    return true;
  }
  closing.add(instanceId);
  try {
    if (!await closeSideChat(hostId, sessionId, chatId, reason)) return false;
    opens.delete(instanceId);
    opened.delete(instanceId);
    return true;
  } finally { closing.delete(instanceId); }
}
export async function sendSide(hostId: string, chatId: string): Promise<void> {
  const key = sideKey(hostId, chatId), view = useSides.getState().views[key];
  if (!view || view.sending || (view.chat.status !== "ready" && !(view.pendingMessage && view.chat.status === "running")) || !(view.draft.trim() || view.quote)) return;
  // A carried side chat the archive dropped since it was picked: never sent without it as if it went (review P2-3).
  // A pending retry keeps its own text, so it is not affected.
  if (!view.pendingMessage && view.carry && !sideArchived(hostId, view.chat.sessionId, view.carry.chatId)) { patch(key, { error: SIDE_CARRY_GONE }); return; }
  // A retry resends the same message (the composer and the quote are locked while it is pending).
  const pendingMessage = view.pendingMessage ?? { text: sideMessageText(hostId, view), clientMessageId: crypto.randomUUID(), draft: view.draft, quote: view.quote ?? null, carry: view.carry ?? null };
  // What this message carried: only those are cleared after it went (a newer draft / quote stays).
  const draft = pendingMessage.draft ?? view.draft, quote = "quote" in pendingMessage ? pendingMessage.quote : view.quote;
  const carry = "carry" in pendingMessage ? pendingMessage.carry : view.carry;
  const token = lease(key);
  patch(key, { sending: true, error: null, pendingMessage });
  try {
    const request = () => services.daemonFor(hostId).sideSend(view.chat.sessionId, chatId, { text: pendingMessage.text, clientMessageId: pendingMessage.clientMessageId });
    let sent: Awaited<ReturnType<typeof request>>;
    try { sent = await request(); }
    catch (e) {
      // Once, with the same clientMessageId: a refusal before the runtime was reached sent nothing.
      if (!isSideTransient(e) || leases.get(key) !== token) throw e;
      await pause(SIDE_SEND_RETRY_MS);
      if (leases.get(key) !== token) return;
      sent = await request();
    }
    const { chat } = sent;
    if (leases.get(key) !== token) return;
    receiveSide(hostId, chat);
    patch(key, { pendingMessage: null });
    const now = useSides.getState().views[key];
    if (now?.draft === draft) patch(key, { draft: "" });
    if (quote && now?.quote === quote) patch(key, { quote: null });
    if (carry && now?.carry === carry) patch(key, { carry: null });
    if (carry && !now?.carriedIds?.includes(carry.chatId)) patch(key, { carriedIds: [...(now?.carriedIds ?? []), carry.chatId] });
    watchSide(hostId, chatId);
  } catch (e) {
    fail(key, e);
    if (leases.get(key) === token && isSideMessageValidationError(errorText(e))) patch(key, { pendingMessage: null });
  }
  finally { patch(key, { sending: false }); }
}
/** The text a send carries: the earlier side chat brought along (archive.carryBlock), then the quote and the note. */
export function sideMessageText(hostId: string, view: Pick<SideView, "chat" | "draft" | "quote" | "carry">): string {
  const message = quotedMessage(view.quote, view.draft);
  const earlier = view.carry ? sideArchived(hostId, view.chat.sessionId, view.carry.chatId) : undefined;
  return earlier ? `${carryBlock(earlier.chat)}

${message}` : message;
}
export async function interruptSide(hostId: string, chatId: string) {
  const key = sideKey(hostId, chatId), view = useSides.getState().views[key]; if (!view) return;
  const token = lease(key);
  try { const { chat } = await services.daemonFor(hostId).sideInterrupt(view.chat.sessionId, chatId); if (leases.get(key) === token) receiveSide(hostId, chat); }
  catch (e) { fail(key, e); }
}
export async function respondSide(hostId: string, chatId: string, requestId: string | number, reply: SideReply) {
  const key = sideKey(hostId, chatId), view = useSides.getState().views[key]; if (!view) return;
  const token = lease(key);
  try { const { chat } = await services.daemonFor(hostId).sideRespond(view.chat.sessionId, chatId, requestId, reply); if (leases.get(key) === token) receiveSide(hostId, chat); }
  catch (e) { fail(key, e); }
}
/**
 * Ends a side chat on its host. What it said is kept read-only for this run (archive.ts, direction B): the card offers it
 * again under 「之前的」 and can carry it into the next one. `reason`: why it ended (另开 / its host lost it / closed).
 */
export async function closeSideChat(hostId: string, sessionId: string, chatId: string, reason: SideEndReason = "ended"): Promise<boolean> {
  const key = sideKey(hostId, chatId), generation = epoch;
  try { await services.daemonFor(hostId).sideClose(sessionId, chatId); }
  catch (e) { if (!isSideGone(e)) { patch(key, { error: errorText(e) }); return false; } }
  watches.delete(key);
  leases.delete(key);
  // Once per chat, whatever arrived first: the host's own closed snapshot (a long poll woken by the close) still holds
  // the events, so the local finish never trusts its status (review 1d81cf45b P1-1). A module turned off (or on again)
  // meanwhile gets nothing back (P2-2); the view is cleared all the same.
  const view = useSides.getState().views[key];
  if (view && !view.retired && live && generation === epoch) archiveSide(hostId, view.chat, reason);
  if (view && !view.retired) useSides.setState(s => ({ views: { ...s.views, [key]: { ...view, chat: { ...view.chat, status: "closed", events: [], pendingRequests: [], activeTurnId: null }, draft: "", quote: null, pendingMessage: null, summary: null, error: null, unread: false, carry: null, previous: null, retired: true } } }));
  // A small bounded UI tombstone, never a retained transcript. In-flight leases above still reject
  // their late responses after the tombstone is evicted.
  useSides.setState(s => {
    const closed = Object.keys(s.views).filter(k => s.views[k]!.chat.status === "closed");
    const evicted = new Set(closed.slice(0, Math.max(0, closed.length - 128)));
    return evicted.size ? { views: Object.fromEntries(Object.entries(s.views).filter(([k]) => !evicted.has(k))) } : s;
  });
  return true;
}
export async function summarizeSide(hostId: string, chatId: string, prompt: string, anchorMode = "start") {
  const key = sideKey(hostId, chatId), view = useSides.getState().views[key];
  const retryRequest = view?.summary?.status === "failed" && !view.summary.turnId;
  if (!view || (view.chat.status !== "ready" && !(retryRequest && view.chat.status === "running")) || view.sending || view.pendingMessage) return;
  if (view.summary && ["requesting", "generating", "saving"].includes(view.summary.status)) return;
  if (view.summary?.status === "failed" && view.summary.turnId && !["no-summary", "note-too-long"].includes(view.summary.error ?? "")) { await saveSummary(hostId, chatId, true); return; }
  const nonce = retryRequest ? view.summary!.nonce : crypto.randomUUID();
  const job: SummaryJob = { nonce, prompt: retryRequest ? view.summary!.prompt : prompt, anchorMode: retryRequest ? view.summary!.anchorMode : anchorMode, turnId: null, status: "requesting" };
  const token = lease(key);
  patch(key, { summary: job });
  try {
    const { chat, turnId } = await services.daemonFor(hostId).sideSend(view.chat.sessionId, chatId, { text: job.prompt, clientMessageId: nonce });
    if (leases.get(key) !== token) return;
    patch(key, { summary: { ...job, turnId, status: "generating" } }); receiveSide(hostId, chat);
    // The completion can arrive before the acknowledgement, whose older revision is discarded.
    void saveSummary(hostId, chatId); watchSide(hostId, chatId);
  } catch (e) { patch(key, { summary: { ...job, status: "failed", error: errorText(e) } }); }
}
async function summaryAnchor(hostId: string, view: SideView, mode: string): Promise<NoteAnchor> {
  let threadId = view.parentThreadId, turnId = view.chat.anchorTurnId ?? view.chat.forkedThroughTurnId;
  if (!threadId || mode === "latest") {
    const history = await services.daemonFor(hostId).history(view.chat.sessionId, null, 1);
    if (!history) throw new Error("parent-history-unavailable");
    const timeline = timelineFromThreadRead(history.native.result);
    threadId ??= timeline.threadId ?? history.threadId;
    if (mode === "latest") { threadId = timeline.threadId ?? history.threadId; turnId = timeline.turns.at(-1)?.id ?? null; }
  }
  return { sessionId: view.chat.sessionId, ...(threadId ? { threadId } : {}), ...(turnId ? { turnId } : {}) };
}
async function saveSummary(hostId: string, chatId: string, retry = false) {
  const key = sideKey(hostId, chatId), view = useSides.getState().views[key], job = view?.summary;
  if (!view || !job || (!retry && job.status !== "generating")) return;
  let input = job.input;
  const result = !input && job.turnId ? completedSummary(view.chat, job.turnId) : null;
  if (!input && !result) {
    const turn = sideTimeline(view.chat).turns.find(t => t.id === job.turnId);
    if (turn && turn.status !== "inProgress") patch(key, { summary: { ...job, status: "failed", error: "no-summary" } });
    return;
  }
  if (result && result.body.length > NOTE_BODY_LIMIT) { patch(key, { summary: { ...job, status: "failed", error: "note-too-long" } }); return; }
  // Claim before the first await so duplicate reads/acks cannot issue concurrent note writes.
  patch(key, { summary: { ...job, status: "saving", error: undefined } });
  try {
    input ??= { ...result!, clientNonce: `side-note:${chatId}:${job.nonce}`, scope: { kind: "session", id: view.chat.sessionId }, pins: [], anchor: await summaryAnchor(hostId, view, job.anchorMode) };
    patch(key, { summary: { ...job, input, status: "saving" } });
    const note = await services.daemonFor(hostId).notesCreate(input);
    patch(key, { summary: { ...job, input, status: "saved", noteId: note.id } });
  } catch (e) { patch(key, { summary: { ...job, input, status: "failed", error: errorText(e) } }); }
}

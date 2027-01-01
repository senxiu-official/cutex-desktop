// 备忘 · answers chosen before they are sent (owner 2026-12-18: 「为什么 owner pin 不能批量选择一次发出」). Each open
// decision pin keeps its choice here (not in the form), so the 要处理 list can send every chosen answer with one
// 「发送 N 条回答」: one call per pin (cutex has no batch route: POST /v2/owner-pins/{id}/answer, r336), in the order shown.
// 「全部按推荐」 picks the first option where nothing is chosen yet (the owner_pin tool asks agents to put the recommended
// option first); nothing is chosen by default.
//
// What is sent is what the owner saw (review of 81afa7f9c, P1): a choice belongs to the revision it was made on; 发送 takes
// a snapshot of it (host, pin, revision, option or words, note) and sends exactly that, with that revision — a pin that
// changed meanwhile is not answered (cutex would take the old index against new options when the revisions matched). From
// 发送 until its reply a pin is locked: its choice cannot change, it cannot be sent again (list, detail, single 提交) and
// 完成 / 不用了 wait. A reply touches only the draft it was sent from.
//
// 完成 / 不用了 on a decision pin that has options and no answer waits for the 撤销 toast (a misclick would close the question
// unanswered; cutex then tells the agent "no answer"); the row is hidden meanwhile and comes back on 撤销. The change is sent
// by the toast's end as an ordinary host call, at most once with the revision the owner saw. Closing, reloading or quitting
// during the toast sends nothing: the pin stays open on the host and shows again (Director 2026-12-18: the safe way to fail).
//
// Choices and 完成 belong to the host connection they were made on (C-011, review d009af01a P1): the preload binds a call to
// the connection current when it is made, so a choice made before the host's connection was replaced is not sent over the
// new one — 发送 keeps it and says the connection changed (sending again sends it), and a 完成 still waiting is dropped.
import { create } from "zustand";
import type { OwnerPin } from "../../../../../shared/ownerPins";
import { translate } from "../../../i18n";
import { captureHostAction } from "../../../lib/hostSwitch";
import { showShelfToast, shelfToastUnloading } from "../../../lib/shelves";
import { answerPin, changePin, loadPins, pinOf, type AnswerOutcome } from "./store";

export interface Draft {
  choice: number | "custom" | null;
  text: string;
  note: string;
  outcome: AnswerOutcome | null;
  /** The pin changed (409) and could not be read again: no answer until it is (the form offers 重新读取). */
  stale?: boolean;
  /** False once the host's connection the choice was made on is replaced (lib/hostSwitch captureHostAction). */
  live?: () => boolean;
}
const EMPTY: Draft = { choice: null, text: "", note: "", outcome: null };

export const draftKey = (hostId: string, pinId: string): string => `${hostId}\n${pinId}`;

/** One 「发送 N 条回答」 (one at a time; another list says it waits). */
export interface Batch {
  /** The list it was sent from (PinBoard's scope): its summary shows only there. */
  scope: string;
  /** The pins actually sent. */
  keys: string[];
  total: number;
  done: number;
  sent: number;
  /** The pins that were not answered (their reason is under each). */
  failed: string[];
  running: boolean;
}

interface State {
  drafts: Record<string, Draft & { revision: number }>;
  /** From 发送 until the reply (queued or sending): locked. */
  inflight: Record<string, true>;
  /** Pins whose 完成 / 不用了 waits for its toast (hidden from the list meanwhile). */
  resolving: Record<string, true>;
  batch: Batch | null;
}
export const useAnswerDrafts = create<State>(() => ({ drafts: {}, inflight: {}, resolving: {}, batch: null }));

/** The pin's draft; one kept for another revision of the pin starts over (the question may have changed). */
export function draftOf(s: State, hostId: string, pin: Pick<OwnerPin, "pinId" | "revision">): Draft {
  const d = s.drafts[draftKey(hostId, pin.pinId)];
  return d && d.revision === pin.revision ? d : EMPTY;
}

/** Locked while it is being sent or its 完成 / 不用了 waits. */
export const lockedOf = (s: State, hostId: string, pinId: string): boolean => !!(s.inflight[draftKey(hostId, pinId)] || s.resolving[draftKey(hostId, pinId)]);

/** The owner changes a choice (ignored while the pin is locked). A finished batch's summary goes once its list changes. */
export function setDraft(hostId: string, pin: Pick<OwnerPin, "pinId" | "revision">, patch: Partial<Draft>): void {
  const key = draftKey(hostId, pin.pinId);
  const s = useAnswerDrafts.getState();
  if (lockedOf(s, hostId, pin.pinId)) return;
  const batch = s.batch && !s.batch.running && s.batch.failed.includes(key) ? null : s.batch;
  // The connection belongs to the answer: picking or writing it again takes the current one; a note alone keeps the old
  // (review d5091657d P2-1: a note typed after a reconnect must not turn the old choice into a fresh one).
  const prev = draftOf(s, hostId, pin);
  const live = "choice" in patch || "text" in patch || !prev.live ? captureHostAction(hostId) : prev.live;
  useAnswerDrafts.setState({ drafts: { ...s.drafts, [key]: { ...prev, ...patch, live, revision: pin.revision } }, batch });
}

export function clearDraft(hostId: string, pinId: string): void {
  const key = draftKey(hostId, pinId);
  const s = useAnswerDrafts.getState();
  if (!(key in s.drafts) || lockedOf(s, hostId, pinId)) return;
  const drafts = { ...s.drafts };
  delete drafts[key];
  useAnswerDrafts.setState({ drafts });
}

/** A draft that can be sent: an option, or own words that are not empty; not after an unread change. */
export const ready = (d: Draft): boolean => !d.stale && d.choice !== null && (d.choice !== "custom" || d.text.trim().length > 0);

/** A pin the list can answer: open, a decision, no answer yet. */
export const answerable = (pin: OwnerPin): boolean => pin.kind === "decide" && pin.state === "open" && !pin.answer;

export interface Answerable { hostId: string; pin: OwnerPin }

/** 全部按推荐: the first option for every pin with options and no choice yet; the rest stay as they are. Returns how many. */
export function recommendAll(rows: readonly Answerable[]): number {
  let n = 0;
  for (const { hostId, pin } of rows) {
    const s = useAnswerDrafts.getState();
    const d = draftOf(s, hostId, pin);
    if (!(pin.options?.length) || lockedOf(s, hostId, pin.pinId) || d.choice !== null || d.stale) continue;
    setDraft(hostId, pin, { choice: 0, outcome: null });
    n++;
  }
  return n;
}

/** On the send buttons: a held Enter's auto-repeat is not a second press (review d5091657d P2-2: after 「连接已更换」 the
 *  confirming 发送 must be a new key press or click). */
export function ignoreRepeat(e: { key: string; repeat: boolean; preventDefault(): void }): void {
  if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
}

/** What 发送 sends for one pin, fixed when it is pressed. */
interface Snapshot { hostId: string; pinId: string; key: string; revision: number; draft: Draft; live: () => boolean; answer: { optionIndex: number } | { text: string }; note: string }

function snapshot(s: State, hostId: string, pin: OwnerPin): Snapshot | null {
  const key = draftKey(hostId, pin.pinId);
  const stored = s.drafts[key];
  if (!stored || lockedOf(s, hostId, pin.pinId) || !ready(stored) || stored.choice === null) return null;
  // The revision the choice was made on, which must be the one shown.
  if (stored.revision !== pin.revision) return null;
  return { hostId, pinId: pin.pinId, key, revision: stored.revision, draft: stored, live: stored.live ?? (() => true), answer: stored.choice === "custom" ? { text: stored.text.trim() } : { optionIndex: stored.choice }, note: stored.note };
}

function release(key: string) {
  useAnswerDrafts.setState((s) => { const inflight = { ...s.inflight }; delete inflight[key]; return { inflight }; });
}

/** The reply goes to the draft it was sent from only (a draft for a newer revision stays). */
function settleDraft(snap: Snapshot, next: (Draft & { revision: number }) | null) {
  const s = useAnswerDrafts.getState();
  const stored = s.drafts[snap.key];
  if (stored && stored.revision !== snap.revision) return;
  const drafts = { ...s.drafts };
  if (next) drafts[snap.key] = next;
  else delete drafts[snap.key];
  useAnswerDrafts.setState({ drafts });
}

/** Not sent: the host's connection changed since the choice. It stays, says so, and counts from now (sending again sends it). */
function connectionChanged(snap: Snapshot) {
  settleDraft(snap, { ...snap.draft, outcome: { ok: false, tone: "info", text: translate("bookmarks.memo.answer.connectionChanged") }, live: captureHostAction(snap.hostId), revision: snap.revision });
}

async function sendSnapshot(snap: Snapshot): Promise<boolean> {
  try {
    if (!snap.live()) { connectionChanged(snap); return false; }
    // Still the question the owner answered? A pin edited, answered or closed meanwhile is not answered with the old choice.
    const now = pinOf(snap.hostId, snap.pinId);
    if (!now || now.revision !== snap.revision || !answerable(now)) {
      const text = translate(now ? "bookmarks.memo.answer.changed" : "bookmarks.memo.gone");
      settleDraft(snap, now ? { ...EMPTY, outcome: { ok: false, tone: "info", text }, revision: now.revision } : null);
      return false;
    }
    // The read above may have run over a replaced connection: check again right before the call.
    if (!snap.live()) { connectionChanged(snap); return false; }
    const r = await answerPin(snap.hostId, snap.pinId, snap.answer, snap.note, snap.revision);
    if (r.ok) settleDraft(snap, null);
    else if (r.refresh) {
      // The pin changed on the host (409): the old choice goes. Read again → the new revision starts empty with the reason;
      // not read → no answer until it is (stale), never the old choice against a question not seen.
      const fresh = pinOf(snap.hostId, snap.pinId);
      const outcome = { ok: false as const, tone: r.tone, text: r.text };
      settleDraft(snap, { ...EMPTY, outcome, ...(r.refresh === "failed" ? { stale: true } : {}), revision: fresh?.revision ?? snap.revision });
    }
    // Not sent (offline, refused): the choice stays for another 发送.
    else settleDraft(snap, { ...snap.draft, outcome: { ok: false, tone: r.tone, text: r.text }, revision: snap.revision });
    return r.ok;
  } finally {
    release(snap.key);
  }
}

/** The single 提交 (the detail, a list with one pin to answer). */
export async function sendDraft(hostId: string, pin: OwnerPin): Promise<boolean> {
  const snap = snapshot(useAnswerDrafts.getState(), hostId, pin);
  if (!snap) return false;
  useAnswerDrafts.setState((s) => ({ inflight: { ...s.inflight, [snap.key]: true } }));
  return sendSnapshot(snap);
}

/** 发送 N 条回答: every ready draft among `rows` (in the order shown), fixed now, one after another. `scope`: the list. */
export async function sendAll(rows: readonly Answerable[], scope = ""): Promise<{ sent: number; failed: number }> {
  const s = useAnswerDrafts.getState();
  if (s.batch?.running) return { sent: 0, failed: 0 };
  const snaps = rows.map(({ hostId, pin }) => snapshot(s, hostId, pin)).filter((x): x is Snapshot => !!x);
  if (!snaps.length) return { sent: 0, failed: 0 };
  const inflight = { ...s.inflight };
  for (const snap of snaps) inflight[snap.key] = true;
  useAnswerDrafts.setState({ inflight, batch: { scope, keys: snaps.map((x) => x.key), total: snaps.length, done: 0, sent: 0, failed: [], running: true } });
  for (const snap of snaps) {
    const ok = await sendSnapshot(snap);
    useAnswerDrafts.setState((x) => ({ batch: x.batch && { ...x.batch, done: x.batch.done + 1, sent: x.batch.sent + (ok ? 1 : 0), failed: ok ? x.batch.failed : [...x.batch.failed, snap.key] } }));
  }
  const b = useAnswerDrafts.getState().batch;
  useAnswerDrafts.setState({ batch: b && { ...b, running: false } });
  return { sent: b?.sent ?? 0, failed: b?.failed.length ?? 0 };
}

/** 重新读取 after a change that could not be read: a fresh list; read fine at the same revision lifts the stop. */
export async function rereadPin(hostId: string, pin: OwnerPin): Promise<void> {
  if (!(await loadPins(hostId, { fresh: true }))) return;
  const key = draftKey(hostId, pin.pinId);
  const stored = useAnswerDrafts.getState().drafts[key];
  if (stored?.stale && stored.revision === pinOf(hostId, pin.pinId)?.revision)
    useAnswerDrafts.setState((s) => ({ drafts: { ...s.drafts, [key]: { ...EMPTY, revision: stored.revision } } }));
}

/** Where focus goes back after 撤销: the button that started it (Board / Detail mark theirs `data-owner-pin-focus`). */
export const focusMark = (hostId: string, pinId: string, state: "done" | "dropped"): string => `${hostId}|${pinId}|${state}`;

/** The first element in `root` with this mark (compared as text: a host id needs no escaping). */
const marked = (root: ParentNode, mark: string): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>("[data-owner-pin-focus]")].find((el) => el.getAttribute("data-owner-pin-focus") === mark) ?? null;

/** 重新放回 (list, detail): not while the pin's own request is out (a host event may show it done before the reply). */
export function reopenPin(hostId: string, pinId: string): boolean {
  if (lockedOf(useAnswerDrafts.getState(), hostId, pinId)) return false;
  void changePin(hostId, pinId, { state: "open" });
  return true;
}

/** 删除 (list menu, detail): not while the pin is being sent or its 完成 / 不用了 waits (checked when it runs, so a menu
 *  opened before 发送 cannot slip one in). */
export function removePin(hostId: string, pinId: string): boolean {
  if (lockedOf(useAnswerDrafts.getState(), hostId, pinId)) return false;
  void changePin(hostId, pinId, { delete: true });
  return true;
}

/** 完成 / 不用了. On an open decision pin with options and no answer: hidden now, sent when its 撤销 toast goes. */
export function resolvePin(hostId: string, pin: OwnerPin, state: "done" | "dropped", from?: Element | null): void {
  if (lockedOf(useAnswerDrafts.getState(), hostId, pin.pinId)) return;
  if (!(answerable(pin) && pin.options?.length)) { void changePin(hostId, pin.pinId, { state }); return; }
  const key = draftKey(hostId, pin.pinId);
  // Where focus goes back: the button itself while it is still there (the detail), else the same mark inside the view it
  // was pressed in (the list rebuilds the row), else the window.
  const zone = from?.closest("[data-owner-pins-board],[data-owner-pin-detail]") ?? null;
  const doc = from?.ownerDocument ?? document;
  const unhide = () => useAnswerDrafts.setState((x) => { const resolving = { ...x.resolving }; delete resolving[key]; return { resolving }; });
  useAnswerDrafts.setState((x) => ({ resolving: { ...x.resolving, [key]: true } }));
  const live = captureHostAction(hostId);
  const text = translate(state === "done" ? "bookmarks.memo.answer.doneUnanswered" : "bookmarks.memo.answer.droppedUnanswered", { title: pin.title });
  const undo = () => {
    unhide();
    const mark = focusMark(hostId, pin.pinId, state);
    const win = doc.defaultView;
    const focus = () => {
      if (from instanceof (win?.HTMLElement ?? HTMLElement) && from.isConnected) return from.focus();
      marked(zone?.isConnected ? zone : doc, mark)?.focus();
    };
    if (win?.requestAnimationFrame) win.requestAnimationFrame(() => win.requestAnimationFrame(focus));
    else setTimeout(focus, 0);
  };
  // The toast's end sends it once; the lock stays until the reply (changePin reads the list again on a refusal). Not sent
  // when the window is going (it stays open on the host) or the host's connection changed (the pin comes back).
  showShelfToast(text, undo, () => {
    if (shelfToastUnloading()) return;
    if (!live()) return unhide();
    void changePin(hostId, pin.pinId, { state, expectedRevision: pin.revision }).finally(unhide);
  });
}

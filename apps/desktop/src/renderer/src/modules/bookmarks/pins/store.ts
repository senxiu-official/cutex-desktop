// 备忘 · 要处理: cache per host, memory only: `GET /v2/owner-pins?state=all` of every connected host with `owner-pins`.
// `cutex/ownerPin/changed` on a host's feed patches the pin it carries; a resync or a newly connected host
// reloads; a slow safety poll covers a missed event. cutex owns the pins; nothing here is stored.
import { create } from "zustand";
import { OWNER_PINS_FEATURE, ownerPinChangeOf, type OwnerPin, type OwnerPinChange, type OwnerPinUpdateResult } from "../../../../../shared/ownerPins";
import { LOCAL_HOST_ID } from "../../../../../shared/hosts";
import { bridge } from "../../../bridge";
import { translate, type MessageKey } from "../../../i18n";
import { featuresOf, useApp } from "../../../store";
import { services } from "../../app";
import type { ModuleContext } from "../../slots";
import { withPin } from "./model";
import { withCode } from "../../../lib/unknownCode";

interface Entry { pins: OwnerPin[]; loaded: boolean; error: string | null }
export const usePins = create<{ byHost: Record<string, Entry> }>(() => ({ byHost: {} }));

const POLL_MS = 120_000;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function daemonOf(hostId: string) {
  const s = useApp.getState();
  return hostId === (s.hosts?.active ?? LOCAL_HOST_ID) ? s.daemon : s.byHost[hostId]?.daemon;
}

/** Connected hosts whose cutex has the pins routes. */
function pinHosts(): string[] {
  const s = useApp.getState();
  const ids = (s.hosts?.hosts ?? [{ id: LOCAL_HOST_ID }]).map((h) => h.id);
  return ids.filter((id) => daemonOf(id)?.kind === "connected" && featuresOf(s, id).has(OWNER_PINS_FEATURE));
}

// A list read replaces the host's cache with cutex's answer, but an event or an update answer that arrived while it was
// on the way is newer than (or as new as) that answer: it is applied again on top (by revision; a delete stays
// deleted). Only the latest read of a host writes; `fresh` starts a new one even when one is on the way (after a 409,
// the one on the way may have been sent before the change).
let tick = 0;
// Deleted pins, per host, by id (cutex never reuses an id, and a delete event carries no revision): a PATCH answer or a
// list answer that left cutex before the delete (PATCH commits → delete event → PATCH answer) never brings one back.
// Bounded: kept TOMBSTONE_MS (a late answer arrives well within it) and at most TOMBSTONE_MAX per host, oldest dropped.
const TOMBSTONE_MS = 10 * 60_000;
const TOMBSTONE_MAX = 1000;
const deleted = new Map<string, Map<string, number>>();
function isDeleted(hostId: string, pinId: string): boolean {
  const at = deleted.get(hostId)?.get(pinId);
  return at !== undefined && Date.now() - at < TOMBSTONE_MS;
}
function bury(hostId: string, pinId: string): void {
  const ids = deleted.get(hostId) ?? new Map<string, number>();
  const now = Date.now();
  ids.delete(pinId);
  ids.set(pinId, now);
  // Insertion order is age order: drop expired entries, then the oldest beyond the cap.
  for (const [id, at] of ids) if (now - at >= TOMBSTONE_MS || ids.size > TOMBSTONE_MAX) ids.delete(id); else break;
  deleted.set(hostId, ids);
}
const alive = (hostId: string) => (p: OwnerPin) => !isDeleted(hostId, p.pinId);
const loads = new Map<string, { seq: number; promise: Promise<boolean> }>();
/** The newest finished read per host: whether it brought the list (a read overtaken by a newer one answers with that). */
const lastRead = new Map<string, { seq: number; ok: boolean }>();
const during = new Map<string, { at: number; pinId: string; pin: OwnerPin | null }[]>();
/** Read a host's pins. Resolves true when the cache now holds a list read at or after this call; a read overtaken by a newer
 *  one waits for that one (review 35296e66b P2-4: an overtaken read that failed must not count as read). */
export function loadPins(hostId: string, opts: { fresh?: boolean } = {}): Promise<boolean> {
  const running = loads.get(hostId);
  if (running && !opts.fresh) return running.promise;
  const seq = ++tick;
  if (!during.has(hostId)) during.set(hostId, []);
  const latest = () => loads.get(hostId)?.seq === seq;
  const newer = (): Promise<boolean> => {
    const now = loads.get(hostId);
    if (now && now.seq > seq) return now.promise;
    const done = lastRead.get(hostId);
    return Promise.resolve(!!done && done.seq > seq && done.ok);
  };
  const promise = Promise.resolve().then(async (): Promise<boolean> => {
    try {
      const list = await services.daemonFor(hostId).ownerPins({ state: "all" });
      if (!latest()) return newer();
      let pins = (list?.pins ?? []).filter(alive(hostId));
      for (const c of during.get(hostId) ?? []) if (c.at > seq) pins = withPin(pins, c.pinId, c.pin);
      usePins.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { pins, loaded: true, error: null } } }));
      lastRead.set(hostId, { seq, ok: true });
      return true;
    } catch (e) {
      if (!latest()) return newer();
      usePins.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { pins: s.byHost[hostId]?.pins ?? [], loaded: true, error: errorText(e) } } }));
      lastRead.set(hostId, { seq, ok: false });
      return false;
    } finally {
      if (latest()) { loads.delete(hostId); during.delete(hostId); }
    }
  });
  loads.set(hostId, { seq, promise });
  return promise;
}

/** Test hook: the number of tombstones kept for a host. */
export const tombstoneCount = (hostId: string): number => deleted.get(hostId)?.size ?? 0;

function patch(hostId: string, pinId: string, pin: OwnerPin | null) {
  if (pin && isDeleted(hostId, pinId)) return;
  if (!pin) bury(hostId, pinId);
  during.get(hostId)?.push({ at: ++tick, pinId, pin });
  usePins.setState((s) => {
    const entry = s.byHost[hostId];
    if (!entry) return s;
    return { byHost: { ...s.byHost, [hostId]: { ...entry, pins: withPin(entry.pins, pinId, pin) } } };
  });
}

/** The pin as this host's cache holds it now (the detail view and the actions read it here). */
export function pinOf(hostId: string, pinId: string): OwnerPin | null {
  return usePins.getState().byHost[hostId]?.pins.find((p) => p.pinId === pinId) ?? null;
}

/** The owner's 完成 / 不用了 / 重新钉上 / 删除. A state change carries the revision the owner saw: a pin that changed
 *  since (cutex 409) is not overwritten; the list is read again and the owner sees the new state. */
export async function changePin(hostId: string, pinId: string, change: OwnerPinChange): Promise<void> {
  const seen = "state" in change && change.expectedRevision === undefined ? pinOf(hostId, pinId)?.revision : undefined;
  const sent: OwnerPinChange = "state" in change && seen !== undefined ? { ...change, expectedRevision: seen } : change;
  try {
    applyPinUpdate(hostId, pinId, await services.daemonFor(hostId).ownerPinUpdate(pinId, sent));
  } catch (e) {
    services.ui.notice(translate("bookmarks.memo.failed", { error: errorText(e), board: translate("bookmarks.memo.title") }), "error");
  }
}


/** A state change's reply (changePin): the new pin, or read again and say why. */
function applyPinUpdate(hostId: string, pinId: string, r: OwnerPinUpdateResult): void {
  if (r.ok) return patch(hostId, pinId, r.pin);
  void loadPins(hostId, { fresh: true });
  const conflict = r.error.code === "pin_revision_conflict" || r.error.code === "revision_conflict";
  services.ui.notice(conflict ? translate("bookmarks.memo.conflict", { board: translate("bookmarks.memo.title") }) : translate("bookmarks.memo.failed", { error: r.error.message, board: translate("bookmarks.memo.title") }), conflict ? "info" : "error");
}

/** How an answer went: shown inline by the answer form (pins/Answer), never as a pop-up. */
export type AnswerOutcome = { ok: true } | { ok: false; tone: "info" | "error"; text: string };
/** answerPin's result: a refusal for a changed pin says whether it was read again ("failed": the old state still shows). */
export type AnswerResult = { ok: true } | { ok: false; tone: "info" | "error"; text: string; refresh?: "read" | "failed" };

// cutex's codes for POST /v2/owner-pins/{id}/answer (owner-pin-choices contract 2026-12-14). A changed pin or one already
// answered is read again and shows its current state; the rest say what to do. An unknown code is shown as it is.
const REFRESH: Record<string, MessageKey> = {
  revision_conflict: "bookmarks.memo.answer.changed",
  pin_revision_conflict: "bookmarks.memo.answer.changed",
  pin_answer_conflict: "bookmarks.memo.answer.already",
  pin_not_open: "bookmarks.memo.answer.already",
  pin_not_found: "bookmarks.memo.gone",
};
const REFUSED: Record<string, MessageKey> = {
  pin_custom_answer_disabled: "bookmarks.memo.answer.optionsOnly",
  invalid_arguments: "bookmarks.memo.answer.invalid",
  invalid_request: "bookmarks.memo.answer.invalid",
  pin_not_decision: "bookmarks.memo.answer.notDecision",
  owner_pin_owner_required: "bookmarks.memo.answer.ownerOnly",
  owner_pins_unavailable: "bookmarks.memo.answer.unavailable",
};

/** The owner answers a decision pin (r336 owner-pin-answers) with the revision they saw (`seen`, fixed when they chose: never
 *  the cache's current one, review 81afa7f9c P1-1): an option, or own text. */
export async function answerPin(hostId: string, pinId: string, answer: { optionIndex: number } | { text: string }, note: string | undefined, seen: number): Promise<AnswerResult> {
  if (!pinOf(hostId, pinId)) return { ok: false, tone: "info", text: translate("bookmarks.memo.gone") };
  try {
    const r = await services.daemonFor(hostId).ownerPinAnswer(pinId, { expectedRevision: seen, ...answer, ...(note?.trim() ? { note: note.trim() } : {}) });
    if (r.ok) {
      // An answer never deletes: a pin the main process could not read is read again, not buried.
      if (r.pin) patch(hostId, pinId, r.pin);
      else await loadPins(hostId, { fresh: true });
      return { ok: true };
    }
    const code = r.error.code;
    if (REFRESH[code]) {
      // Not read again (this read failed, or the read that overtook it did): the old state still shows, so say so instead
      // of 「已显示最新内容」.
      if (!(await loadPins(hostId, { fresh: true }))) return { ok: false, tone: "error", text: translate("bookmarks.memo.answer.rereadFailed"), refresh: "failed" };
      return { ok: false, tone: "info", text: translate(REFRESH[code]), refresh: "read" };
    }
    return { ok: false, tone: "error", text: REFUSED[code] ? translate(REFUSED[code]) : withCode(translate, translate("bookmarks.memo.answer.notSent"), code) };
  } catch (e) {
    return { ok: false, tone: "error", text: translate("bookmarks.memo.answer.failed", { error: errorText(e) }) };
  }
}

/** Module activation: load each pin host once it connects, follow its events, poll slowly. */
export function startPinSync(ctx: ModuleContext): void {
  let known = new Set<string>();
  const sync = () => {
    const now = pinHosts();
    for (const id of now) if (!known.has(id)) void loadPins(id);
    const gone = [...known].filter((id) => !now.includes(id));
    if (gone.length) usePins.setState((s) => { const byHost = { ...s.byHost }; for (const id of gone) delete byHost[id]; return { byHost }; });
    known = new Set(now);
  };
  sync();
  const offStore = useApp.subscribe(sync);
  const offEvent = bridge?.on?.("hostEvent", ({ hostId, envelope }) => {
    const change = ownerPinChangeOf(envelope);
    if (change) patch(hostId, change.pinId, change.pin);
  });
  const offResync = bridge?.on?.("hostResync", ({ hostId }) => { if (known.has(hostId)) void loadPins(hostId); });
  const timer = setInterval(() => { if (!document.hidden) for (const id of known) void loadPins(id); }, POLL_MS);
  ctx.signal.addEventListener("abort", () => {
    offStore();
    offEvent?.();
    offResync?.();
    clearInterval(timer);
    usePins.setState({ byHost: {} });
    deleted.clear();
  }, { once: true });
}

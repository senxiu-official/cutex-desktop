import type { InputInterruptSendManyParams, InputRecord, OwnerJoinDelegation, SessionDelivery, SubmitStrategy } from "@cutex-desktop/protocol";
import { isInputSettled } from "@cutex-desktop/protocol";
import type { ExtraInput } from "../../../../shared/ipc";
import { messageImages, messageSkills } from "../../../../shared/input";
import type { TimelineEntry, TurnView } from "../timeline";

/** O0 only: no delivery inference. D5 persists this until cutex acknowledges its id. */
export interface LedgerOwnerOutbox {
  inputId: string;
  sessionId: string;
  hostId: string;
  text: string;
  extra: ExtraInput[];
  strategy: SubmitStrategy;
  joinDelegation?: OwnerJoinDelegation;
  /** interrupt-send-many-v1: the unread 插话 this interrupt takes along before the draft (kept so a retry names the
   *  same batch; the host answers a replay from its durable batch mark, never interrupting again). */
  interruptSend?: InputInterruptSendManyParams;
  /** mention-grants-v1: the grants this message carries; a retry sends the same ones under the same id. */
  mentionGrants?: import("@cutex-desktop/cutex-client/mentions").MentionGrantsSubmit;
  /** First-request prediction, kept until cutex supplies a record. Never recomputed on a connection change. */
  predictedSurface?: "timeline" | "nextUp";
  createdAt: string;
  phase: "sending" | "unconfirmed";
  /** Verified POST receipt, kept until an authoritative record takes over the row. */
  ingressSequence?: number;
  error?: string;
}

/** The only permitted prediction: decision 8 overrides 054's older offline paragraph. */
export function predictedOwnerSurface(entry: Pick<LedgerOwnerOutbox, "strategy" | "predictedSurface">, delivery: SessionDelivery | null | undefined, idleBusyTimeline = false): "timeline" | "nextUp" {
  if (entry.predictedSurface) return entry.predictedSurface;
  return entry.strategy === "queue" || delivery?.state === "offline" || delivery?.state === "starting"
    || (delivery?.state === "held" && (delivery.reason === "paused" || delivery.reason === "stopHold"
      || (delivery.reason === "hostBusy" && (!idleBusyTimeline || delivery.turn != null)))) ? "nextUp" : "timeline";
}

export function ownerTimelineEntry(record: InputRecord, outbox?: LedgerOwnerOutbox): Extract<TimelineEntry, { kind: "user" }> {
  return {
    kind: "user", id: record.timelineItemId ?? record.inputId, clientId: record.inputId,
    turnId: record.turnId ?? "", text: outbox?.text ?? record.preview ?? "",
    images: messageImages(outbox?.extra ?? []),
    skills: messageSkills(outbox?.extra ?? []),
  };
}

export interface TimelineRecordIndex {
  byItemId: ReadonlyMap<string, readonly InputRecord[]>;
  byInputId: ReadonlyMap<string, InputRecord>;
  /** The owner's timeline records by the turn cutex says carried them. */
  ownerByTurn?: ReadonlyMap<string, readonly InputRecord[]>;
}

// Keep a received row's memo props stable when an unrelated input changes.
// Weak keys follow the immutable records' lifetime; this stores no delivery state.
const itemGroups = new WeakMap<InputRecord, Map<string, InputRecord[]>>();

export function timelineRecordIndex(records: ReadonlyMap<string, InputRecord> | undefined): TimelineRecordIndex {
  const byItemId = new Map<string, InputRecord[]>();
  const byInputId = new Map<string, InputRecord>();
  const ownerByTurn = new Map<string, InputRecord[]>();
  const addItem = (itemId: string, record: InputRecord) => {
    const linked = byItemId.get(itemId);
    if (linked) linked.push(record); else byItemId.set(itemId, [record]);
  };
  for (const record of records?.values() ?? []) {
    if (record.surface !== "timeline") continue;
    byInputId.set(record.inputId, record);
    if (record.kind === "owner" && record.turnId) { const list = ownerByTurn.get(record.turnId); if (list) list.push(record); else ownerByTurn.set(record.turnId, [record]); }
    if (record.timelineItemId) addItem(record.timelineItemId, record);
    if (record.kind !== "owner" && record.inputId !== record.timelineItemId) addItem(record.inputId, record);
  }
  for (const [itemId, group] of byItemId) {
    const cached = itemGroups.get(group[0]!) ?? new Map<string, InputRecord[]>();
    const previous = cached.get(itemId);
    if (previous?.length === group.length && previous.every((record, index) => record === group[index])) byItemId.set(itemId, previous);
    else cached.set(itemId, group);
    itemGroups.set(group[0]!, cached);
  }
  return { byItemId, byInputId, ownerByTurn };
}

/**
 * An owner message item without the client id (an ACP adapter that did not keep it, owner 2026-12-10: the message
 * showed twice, once as 「未进入记录」): the one owner record cutex bound to that same turn. Ids only — never text;
 * nothing when the turn carried more than one owner record.
 */
function ownerOfTurn(index: TimelineRecordIndex, entry: TimelineEntry): InputRecord | undefined {
  if (entry.kind !== "user" || entry.clientId || !entry.turnId) return undefined;
  const list = index.ownerByTurn?.get(entry.turnId);
  return list?.length === 1 ? list[0] : undefined;
}

/** The ids a received item answers to: its own, and the bus message id an ACP item carries (`cutexMessageId`). */
export function receivedIds(entry: Extract<TimelineEntry, { kind: "received" }>): readonly string[] {
  return entry.messageId ? [entry.id, entry.messageId] : [entry.id];
}

/** The records a received item shows (by item id, else by the bus message id it carries; owner 2026-12-10: one
 *  operation notice showed twice on an ACP agent, as 「未进入记录」 and as the native 系统通知). */
export function receivedRecords(index: TimelineRecordIndex, entry: Extract<TimelineEntry, { kind: "received" }>): readonly InputRecord[] | undefined {
  for (const id of receivedIds(entry)) {
    const linked = index.byItemId.get(id) ?? (index.byInputId.has(id) ? [index.byInputId.get(id)!] : undefined);
    if (linked) return linked;
  }
  return undefined;
}

export function ownerRecordFor(records: ReadonlyMap<string, InputRecord> | undefined, entry: TimelineEntry, index?: TimelineRecordIndex): InputRecord | undefined {
  if (index) return entry.kind === "received" ? receivedRecords(index, entry)?.[0] : index.byItemId.get(entry.id)?.[0] ?? (entry.kind === "user" && entry.clientId ? index.byInputId.get(entry.clientId) : ownerOfTurn(index, entry));
  if (!records) return undefined;
  // Common owner echo is O(1), including callers that have no memoized index.
  if (entry.kind === "user" && entry.clientId) {
    const record = records.get(entry.clientId);
    if (record?.surface === "timeline") return record;
  }
  // External-input items explicitly use the bus message id. Join that identity without
  // inferring delivery from its presence, turn activity or message text.
  if (entry.kind === "received") {
    for (const id of receivedIds(entry)) {
      const record = records.get(id);
      if (record?.surface === "timeline") return record;
    }
  }
  const ids = entry.kind === "received" ? receivedIds(entry) : [entry.id];
  for (const record of records.values()) if (record.surface === "timeline" && record.timelineItemId && ids.includes(record.timelineItemId)) return record;
  return undefined;
}

const WAIT_FOR_HISTORY: ReadonlySet<InputRecord["state"]> = new Set(["inContext", "discarded", "superseded"]);

export interface TimelineHistoryWindow {
  /** Incremental loaded-turn membership supplied by native Timeline views. */
  hasTurn?: (turnId: string) => boolean;
  hasOlder: boolean;
  turns: readonly Pick<TurnView, "id" | "startedAt">[];
  /** The history is still being read (opening an agent): records done with no action left (read in, discarded,
   *  superseded) wait for it, else each shows as a placeholder until its native item lands (owner 2026-11-13: a
   *  screen of them). In-flight and action-needing ones (uncertain / failed / rejected) still show: the history read
   *  has no timeout, so hiding those could hide their retry / dismiss for as long as it hangs. */
  loading?: boolean;
}

/** Join by ids only; text, native turn activity and elapsed time never prove delivery.
 * A bound, in-context record before the loaded history window belongs behind the older-page
 * control, not after the newest turn. This only scopes presentation; it never settles a record.
 * Turn startedAt is whole seconds and a note read into an older turn can enter context at that
 * turn's end, inside the second the next turn starts; the boundary is the end of that second.
 */
export function missingTimelineRecords(records: ReadonlyMap<string, InputRecord> | undefined, entries: readonly TimelineEntry[], index = timelineRecordIndex(records), history?: TimelineHistoryWindow): InputRecord[] {
  if (!records) return [];
  const joined = new Set<string>();
  for (const entry of entries) {
    for (const id of entry.kind === "received" ? receivedIds(entry) : [entry.id]) for (const record of index.byItemId.get(id) ?? []) joined.add(record.inputId);
    const record = ownerRecordFor(records, entry, index);
    if (record) joined.add(record.inputId);
  }
  const oldestStart = history?.hasOlder ? history.turns[0]?.startedAt : null;
  const loadedTurns = oldestStart != null && !history?.hasTurn ? new Set(history!.turns.map(turn => turn.id)) : null;
  const hasTurn = history?.hasTurn ?? (loadedTurns ? (id: string) => loadedTurns.has(id) : null);
  return [...index.byInputId.values()].filter(record => !joined.has(record.inputId))
    .filter(record => !(history?.loading && WAIT_FOR_HISTORY.has(record.state)))
    .filter(record => !(hasTurn && oldestStart != null && Number.isFinite(oldestStart)
      && record.state === "inContext" && record.timelineItemId && record.turnId
      && !hasTurn(record.turnId) && Date.parse(record.since) < (oldestStart! + 1) * 1000))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.inputId.localeCompare(b.inputId));
}

type PlacedTurn = Pick<TurnView, "id" | "status" | "startedAt">;

/** Where the records without a native item go (owner 2026-11-10: 「这个规则就不该存在吧」 — no default bottom row). */
export interface MissingPlacement {
  /** Inline, before rendered segment i (send order). */
  before: Map<number, InputRecord[]>;
  /** Inline, after the last segment (their turn or send time comes after every rendered row). */
  end: InputRecord[];
  /** The only bottom rows: records still on their way — not settled and their turn not finished. */
  trailing: InputRecord[];
}

const finished = (turn: PlacedTurn | undefined) => !!turn && turn.status !== "inProgress";

/**
 * The record's turn is over although it is not among `turns` (older than the loaded page, or reverted): an agent runs
 * one turn at a time, so a turn that started after the record entered its state has replaced it. Owner 2026-12-29:
 * three delegation results stayed 「accepted」 when the runtime exited right after reading them, and sat below every
 * new message. startedAt is whole seconds; a start within the same second proves nothing.
 */
const turnReplaced = (record: InputRecord, turns: readonly PlacedTurn[]) => {
  const since = Date.parse(record.since);
  return !!record.turnId && turns.some(turn => turn.id !== record.turnId && turn.startedAt !== null && turn.startedAt * 1000 > since);
};

/**
 * Places `missing` (missingTimelineRecords) against the rendered segments (`segmentTurnIds[i]` = segment i's turn).
 * Trailing: received / held / waiting / sending / accepted, while their turn (if any) is not over (finished, or not
 * loaded and replaced by a later one). Every other
 * record is inline: before the first segment of its own turn or a later one (a turn that ended with no items has no
 * segments of its own), else — no loaded turn — before the first segment of a turn that started after it was sent.
 * `hidden`: inline records whose place is in history not shown now (never applied to trailing ones).
 */
export function placeMissingRecords(missing: readonly InputRecord[], segmentTurnIds: readonly (string | null | undefined)[], turns: readonly PlacedTurn[], hidden?: (record: InputRecord) => boolean): MissingPlacement {
  const order = new Map(turns.map((turn, index) => [turn.id, index]));
  const byId = new Map(turns.map(turn => [turn.id, turn]));
  const placed: MissingPlacement = { before: new Map(), end: [], trailing: [] };
  const segOrder = segmentTurnIds.map(id => (id ? order.get(id) : undefined));
  for (const record of missing) {
    const own = record.turnId ? byId.get(record.turnId) : undefined;
    if (!isInputSettled(record.state) && !(own ? finished(own) : turnReplaced(record, turns))) { placed.trailing.push(record); continue; }
    // Inline in history that is not on screen (behind 显示更早 / the older page): it shows when that history does.
    if (hidden?.(record)) continue;
    let at = -1;
    if (own) {
      const index = order.get(own.id)!;
      at = segOrder.findIndex(o => o !== undefined && o >= index);
    } else {
      const sent = Date.parse(record.createdAt);
      at = segOrder.findIndex(o => o !== undefined && (turns[o]!.startedAt ?? Infinity) * 1000 > sent);
    }
    if (at < 0) placed.end.push(record);
    else placed.before.set(at, [...(placed.before.get(at) ?? []), record]);
  }
  const bySent = (a: InputRecord, b: InputRecord) => a.createdAt.localeCompare(b.createdAt) || a.inputId.localeCompare(b.inputId);
  for (const list of placed.before.values()) list.sort(bySent);
  placed.end.sort(bySent);
  return placed;
}

/** The muted line under an in-context record whose turn ended without its item, with its real send time (unix s). */
export function strandedNote(record: InputRecord, turns: readonly PlacedTurn[]): { key: "inputLedger.stranded.interrupted" | "inputLedger.stranded.failed" | "inputLedger.stranded.missing"; sentAt: number } | null {
  if (record.state !== "inContext" || !record.turnId) return null;
  const turn = turns.find(t => t.id === record.turnId);
  if (!finished(turn)) return null;
  const key = turn!.status === "interrupted" ? "inputLedger.stranded.interrupted" : turn!.status === "failed" ? "inputLedger.stranded.failed" : "inputLedger.stranded.missing";
  return { key, sentAt: Math.floor(Date.parse(record.createdAt) / 1000) };
}

export function ownerOutboxTimelineEntry(entry: LedgerOwnerOutbox): Extract<TimelineEntry, { kind: "user" }> {
  return { kind: "user", id: entry.inputId, clientId: entry.inputId, turnId: "", text: entry.text, images: messageImages(entry.extra), skills: messageSkills(entry.extra) };
}

/**
 * `cutex/input/retry` answers normally when the resend itself was refused: `redelivery.ok` is false.
 * `nothingSent`: cutex says so (`user_input_in_progress` says it on a host before that flag). `null`: it went on.
 * `offline`: the runtime is away, the request never left this host.
 * `onlyDismiss`: cutex says no later resend can change this (`retryCannotHelp`).
 */
export function retryRefusal(result: unknown): { code: string; nothingSent: boolean; offline: boolean; onlyDismiss: boolean; notRetryable: boolean } | null {
  const redelivery = (result as { redelivery?: { ok?: unknown; error?: { code?: unknown; retryable?: unknown; details?: { retryCannotHelp?: unknown; nothingSent?: unknown } } | null } } | null | undefined)?.redelivery;
  if (redelivery?.ok !== false) return null;
  const code = typeof redelivery.error?.code === "string" ? redelivery.error.code : "unknown";
  const offline = code === "app_server_unavailable" || code === "session_offline";
  // `notRetryable`: the host says asking again cannot help (attachment_message_conflict, or retryable: false).
  return { code, nothingSent: offline || redelivery.error?.details?.nothingSent === true || code === "user_input_in_progress", offline, onlyDismiss: redelivery.error?.details?.retryCannotHelp === true,
    notRetryable: code === "attachment_message_conflict" || redelivery.error?.retryable === false };
}

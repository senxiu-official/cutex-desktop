// Final R4 captured replay. Historical C2 files require explicit trace selection.
import type { InputDisposeResult, InputRecord, InputLease, InputListParams, InputListResult, SessionDelivery, SubmitStrategy, QueueItem, UserInputQueueMergeParams, InputInterruptSendParams, InputInterruptSendResult, InputSkipWaitParams, InputSkipWaitResult } from "@cutex-desktop/protocol";
import { NOTE_DELIVERY_SCENE, noteDeliveryRecords } from "./mockNoteDelivery";
import { INTERRUPT_MANY_SCENE, interruptManyRecords } from "./mockInterruptMany";
import { SKIP_WAIT_FAIL, SKIP_WAIT_SCENE, skipWaitRecords } from "./mockSkipWait";
import { CARRIED_WAKE_SCENE, carriedWakeRecords } from "./mockCarriedWake";
import { SYSTEM_INPUTS_SCENE, systemInputRecords } from "./mockSystemInputs";
import { IDLE_STALL_SCENE, idleStallRecords } from "./mockIdleStall";
import { NOTICE_DEDUPE_SCENE, NOTICE_DEDUPE_START, noticeDedupeRecords } from "./mockNoticeDedupe";
import { STUCK_RESULTS_SCENE, STUCK_TURN, stuckResultRecords } from "./mockStuckResults";
import { SERVICE_NOTICES_SCENE, serviceNoticeRecords } from "./mockServiceNotices";
import { capturedOperations, parseCapturedTrace, replayCapturedTrace } from "../lib/inputLedger/capturedTraces";
import { emptyInputLedgerSession } from "../lib/inputLedger/alignment";
import { mergeQueueInputs } from "../../../shared/queueMerge";

export const INPUT_LEDGER_FIXTURE_NOTICE = "Public anonymized derivative of controlled-native backend E2E captures; preview session remapping; actual captured delivery when present. Interactive mutation responses and absent-delivery overlays are SYNTHETIC, not provider acceptance evidence.";
const traces = import.meta.glob<string>("./inputLedgerFixtures/**/*.jsonl", { query: "?raw", import: "default", eager: true });
export const CAPTURED_LEDGER_TRACES = Object.keys(traces).map(path => path.replace("./inputLedgerFixtures/", ""));
export const DEFAULT_LEDGER_TRACES: Readonly<Record<LedgerScene, string>> = { idle: "r4-final-8be40c64/s01-codex.jsonl", turn: "r4-final-8be40c64/s26-codex.jsonl", offline: "r4-final-8be40c64/s13-codex.jsonl", starting: "r4-final-8be40c64/s13-codex.jsonl", held: "r4-final-8be40c64/s07-codex.jsonl", bus: "r4-final-8be40c64/s11-codex.jsonl", uncertain: "r4-final-8be40c64/s12-codex.jsonl", lease: "r4-final-8be40c64/s16-codex.jsonl" };
export const R4_CAPTURE_SET = { directory: "r4-final-8be40c64", sourceCommit: "withheld-public-projection", manifestSha256: "3df886d14fcd4c5a0ba44b532b606aedcec977c91dd0a3d96870b4c1d47be6c2", run: "One coherent backend E2E controlled-native run: 82 pass, 0 fail, 3 ignored; run 1; 2026-11-03T03:39:20Z" } as const;
export const LEDGER_CAPTURE_DIAGNOSTICS = { ignoredAbsent: [] as readonly string[], historicalDirectories: ["r4-final-f7e1725a/", "r4-final-d8ca82a5/"], supersededDirectories: ["r4-final/", "r4-final-SUPERSEDED/"] } as const;
/** Project only captured operations up to this line. No inferred native states or invented read responses. */
export function capturedPreview(trace: string, line?: number, sourceSessionId?: string) {
  const raw = traces[`./inputLedgerFixtures/${trace}`];
  if (!raw) throw new Error(`unknown captured ledger trace: ${trace}`);
  const entries = parseCapturedTrace(raw);
  let items: QueueItem[] = [], queueRevision = 0;
  const selected = entries.filter(entry => line === undefined || entry.line <= line);
  const operations = capturedOperations(selected);
  // Multi-session bus traces can start with the sender's idle delivery. Choose the first
  // explicit record's session for the whole file, including prefixes before that record.
  const all = capturedOperations(entries);
  if (sourceSessionId !== undefined && !all.some(operation => operation.type !== "ignored" && operation.sessionId === sourceSessionId)) throw new Error(`unknown captured ledger session: ${sourceSessionId}`);
  const primary = all.find(operation => operation.type === "event" && !!operation.params.record
    || operation.type === "snapshot" && operation.snapshot.records.length > 0 || operation.type === "response" && operation.records.length > 0)
    ?? all.find(operation => operation.type !== "ignored" && operation.sessionId !== "cutex.host");
  const sessionId = sourceSessionId ?? (primary && primary.type !== "ignored" ? primary.sessionId : "");
  const first = operations.find(operation => operation.type !== "ignored" && operation.sessionId === sessionId && (operation.type === "event" ? typeof operation.params.ledgerEpoch === "string" : operation.type === "snapshot"));
  // Preview-only epoch anchor permits checkpoints before the first recorded read. It supplies NO
  // records, read replies or delivery. All merge/hydration/epoch/revision rules remain D1's.
  const anchorEpoch = first?.type === "event" ? first.params.ledgerEpoch as string : first?.type === "snapshot" ? first.snapshot.ledgerEpoch : null;
  const initialSessions = anchorEpoch ? new Map([[sessionId, { ...emptyInputLedgerSession(), epoch: anchorEpoch }]]) : undefined;
  const replay = replayCapturedTrace(selected, { initialSessions });
  const session = replay.sessions.get(sessionId) ?? emptyInputLedgerSession();
  for (const operation of operations) {
    if (operation.type === "ignored" || operation.sessionId !== sessionId) continue;
    if (operation.entry.kind === "queueList") { items = structuredClone(operation.entry.payload.items as QueueItem[] ?? []); queueRevision = operation.entry.payload.revision as number; }
  }
  return { trace, line: selected.at(-1)?.line ?? 0, sourceSessionId: sessionId, epoch: session.epoch ?? "", revision: session.rev, queueRevision, records: [...session.records.values()], delivery: structuredClone(session.delivery), items, raw,
    epochAnchor: "SYNTHETIC preview initial epoch only; no fabricated read reply", fetches: replay.fetches };
}
export function inputLedgerMockEnabled(search: string): boolean {
  const q = new URLSearchParams(search);
  return q.has("inputLedger") && !q.has("legacy");
}
export type LedgerScene = "idle" | "turn" | "offline" | "starting" | "held" | "bus" | "uncertain" | "lease";
export const LEDGER_SCENES: readonly LedgerScene[] = ["idle", "turn", "offline", "starting", "held", "bus", "uncertain", "lease"];
const EPOCH = "synthetic-preview-r274";
type Emit = (session: string, method: string, params: Record<string, unknown>) => void;
interface Session { epoch: string; revision: number; queueRevision: number; records: Map<string, InputRecord>; delivery: SessionDelivery; items: QueueItem[] }

export function createMockInputLedger(scene: LedgerScene = "turn", emit: Emit = () => {}, clock = Date.now, capture?: { trace?: string; line?: number; sourceSessionId?: string }) {
  const sessions = new Map<string, Session>();
  const provenance = new Map<string, unknown>();
  /** input-disposal-v1 (SYNTHETIC): durable receipts by session + input id. */
  const dispositions = new Map<string, InputDisposeResult>();
  const iso = () => new Date(clock()).toISOString();
  const baseDelivery = (state: SessionDelivery["state"], revision: number): SessionDelivery => ({ state, reason: null, turn: null, lease: null, runtimeConnected: state !== "offline" && state !== "starting", runtimeGeneration: 1, heldCount: 0, heldUntil: null, stateRevision: revision, observedAt: iso() });
  function syntheticDelivery() {
    const state = ["idle", "turn", "offline", "starting", "held"].includes(scene) ? scene as SessionDelivery["state"] : scene === "lease" ? "held" : "idle";
    const delivery = baseDelivery(state, 0);
    if (state === "turn") delivery.turn = { turnId: "synthetic-preview-turn", kind: "owner", askId: null, startedAt: iso(), inputIds: [] };
    if (state === "held") Object.assign(delivery, { reason: scene === "lease" ? "eventLease" : "hostBusy", heldCount: 1 });
    if (scene === "lease") delivery.lease = { holder: "event", turnId: "synthetic-ended-turn", since: iso(), runtimeGeneration: 1, inputIds: [], reconcile: { state: "stale", lastCheckedAt: iso(), nextCheckAt: null, lastResult: "turnNotFound" } };
    return delivery;
  }
  function get(id: string): Session {
    let s = sessions.get(id);
    if (s) return s;
    s = { epoch: EPOCH, revision: 0, queueRevision: 0, records: new Map(), delivery: baseDelivery("idle", 0), items: [] };
    sessions.set(id, s);
    s.delivery = syntheticDelivery();
    try { loadCapture(id, capture?.trace ?? DEFAULT_LEDGER_TRACES[scene], capture?.line, capture?.sourceSessionId); }
    catch (error) { sessions.delete(id); provenance.delete(id); throw error; }
    // ?noteDelivery: SYNTHETIC note-delivery rows over the capture (dev/mockNoteDelivery; marked in details.fixture).
    if (NOTE_DELIVERY_SCENE) for (const record of noteDeliveryRecords(id, clock(), s.revision)) s.records.set(record.inputId, record);
    // ?interruptMany: three SYNTHETIC unread 插话 in the running turn (dev/mockInterruptMany).
    if (INTERRUPT_MANY_SCENE) for (const record of interruptManyRecords(id, s.delivery, clock(), s.revision)) s.records.set(record.inputId, record);
    // ?skipWait: one SYNTHETIC wake counting down on the busy agent (dev/mockSkipWait).
    if (SKIP_WAIT_SCENE) for (const record of skipWaitRecords(id, s.delivery, clock(), s.revision)) s.records.set(record.inputId, record);
    // ?carriedWake: one SYNTHETIC wake carried with the owner's queued message (dev/mockCarriedWake).
    if (CARRIED_WAKE_SCENE) for (const record of carriedWakeRecords(id, s.delivery, clock(), s.revision)) s.records.set(record.inputId, record);
    // ?noticeDedupe: kai's ACP-shaped turn read in (dev/mockNoticeDedupe).
    if (NOTICE_DEDUPE_SCENE && id === "kai") for (const record of noticeDedupeRecords(id, NOTICE_DEDUPE_START, s.revision)) s.records.set(record.inputId, record);
    // ?serviceNotices: five SYNTHETIC SERVICE_CHANGED pending notes for Kai (dev/mockServiceNotices).
    if (SERVICE_NOTICES_SCENE && id === "kai") for (const record of serviceNoticeRecords(id, s.revision)) s.records.set(record.inputId, record);
    // ?systemInputs: SYNTHETIC 「Cutex 系统」 inputs waiting for Lead (dev/mockSystemInputs).
    if (SYSTEM_INPUTS_SCENE && id === "lead") for (const record of systemInputRecords(id, clock(), s.revision)) s.records.set(record.inputId, record);
    // ?stuckResults: Wave-Director's three results left `accepted` in an old turn (dev/mockStuckResults).
    if (STUCK_RESULTS_SCENE && id === "wave") {
      s.delivery = baseDelivery("idle", s.revision);
      s.records = new Map(stuckResultRecords(id, { id: `wave-t${STUCK_TURN + 1}`, startedAt: clock() / 1000 - (240 - STUCK_TURN) * 600 }, s.revision).map(record => [record.inputId, record]));
    }
    // ?idleStall: the 12-28 idle priority stall in Lead's 接下来 (dev/mockIdleStall).
    if (IDLE_STALL_SCENE && id === "lead") for (const record of idleStallRecords(id, clock(), s.revision)) s.records.set(record.inputId, record);
    // A SYNTHETIC delegation status notice (ask-hf-stop was stopped) waiting for Lead; r295 hosts add who ended it (modules/delegations/mock.ts terminal notices).
    if (id === "lead" && typeof location !== "undefined") { const record = terminalNoticeRecord(id, clock(), s.revision); s.records.set(record.inputId, record); }
    // ?ledgerAskTurn=<occurrence>: Helper's running delegation turn (ask-run, helper-t2) as a delegation turn, its askId the
    // lease's input id the way cutex r327 reports it — `ask-run` for occurrence 0, `ask-run::input-N` after a re-admission,
    // `null` = the lease not bound to the turn yet (lib/delegationTurn deliveryTurnIsAsk); `ghost` = a delegation whose ASK row
    // and record are not loaded (as after a compaction): the composer says 「正在确认它是否在处理委托…」 (SYNTHETIC).
    const askTurn = typeof location !== "undefined" ? new URLSearchParams(location.search).get("ledgerAskTurn") : null;
    if (id === "helper" && askTurn !== null) {
      const askId = askTurn === "null" ? null : askTurn === "ghost" ? "ask-ghost::input-1" : Number(askTurn) > 0 ? `ask-run::input-${Number(askTurn)}` : "ask-run";
      s.delivery = { ...baseDelivery("turn", s.revision), turn: { turnId: "helper-t2", kind: "ask", askId, startedAt: iso(), inputIds: askId ? [askId] : [] } };
    }
    return s;
  }
  function loadCapture(id: string, trace: string, requestedLine?: number, sourceSessionId?: string) {
    const raw = traces[`./inputLedgerFixtures/${trace}`];
    if (!raw) throw new Error(`unknown captured ledger trace: ${trace}`);
    const entries = parseCapturedTrace(raw);
    const checkpoints = sourceSessionId === undefined ? entries : entries.filter(entry => entry.cutexSessionId === sourceSessionId);
    // Useful captured checkpoints, never rewriting the captured states/surfaces.
    const isR4 = trace.startsWith("r4-final-8be40c64/");
    const offered = checkpoints.find(entry => entry.source === "session" && entry.kind === "stateChanged" && (entry.payload.record as InputRecord)?.actions?.includes("interruptSend"));
    // Prefer the later actual binding checkpoint for the default S26 scene. Earlier
    // interruptible checkpoints remain selectable by line; never fill missing ids.
    const bound = offered && checkpoints.find(entry => entry.line > offered.line && entry.source === "session" && entry.kind === "stateChanged"
      && (entry.payload.record as InputRecord)?.inputId === (offered.payload.record as InputRecord).inputId
      && !!(entry.payload.record as InputRecord)?.timelineItemId);
    const realCheckpoint = isR4 ? scene === "turn" && offered
      ? bound ?? checkpoints.find(entry => entry.line > offered.line && entry.source === "session" && entry.kind === "deliveryChanged" && (entry.payload.delivery as SessionDelivery)?.state === "turn") ?? offered
      : checkpoints.find(entry => entry.source === "session" && entry.kind === "deliveryChanged" && (scene === "lease" ? !!(entry.payload.delivery as SessionDelivery)?.lease : (entry.payload.delivery as SessionDelivery)?.state === scene)) : undefined;
    const checkpoint = realCheckpoint ?? checkpoints.find(entry => entry.source === "snapshot" && entry.kind === "queueList" && (entry.payload.items as unknown[])?.length >= 2)
      ?? checkpoints.find(entry => entry.source === "session" && entry.kind === "stateChanged" && (entry.payload.record as InputRecord)?.reason === (scene === "held" ? "hostBusy" : scene === "bus" ? "passive" : "nativeConflict"));
    const projection = capturedPreview(trace, requestedLine ?? checkpoint?.line, sourceSessionId);
    const s = sessions.get(id)!;
    s.epoch = projection.epoch || EPOCH;
    s.revision = projection.revision;
    s.records = new Map(projection.records.map(record => [record.inputId, { ...record, cutexSessionId: id }]));
    s.items = projection.items;
    s.queueRevision = projection.queueRevision;
    s.delivery = projection.delivery ? structuredClone(projection.delivery) : { ...syntheticDelivery(), stateRevision: s.revision };
    const evidence = { ...projection, raw: undefined, remappedSessionId: id, deliverySource: projection.delivery ? "ACTUAL captured SessionDelivery via D1 replay" : "SYNTHETIC absent-delivery overlay", interactiveMutations: "SYNTHETIC", captureSet: isR4 ? R4_CAPTURE_SET : null, captureClass: isR4 ? "Public anonymized derivative of R4 backend E2E controlled-native capture" : trace.startsWith("r4-final-f7e1725a/") ? "Explicit historical immutable R4 f7e1725a archive; not current acceptance evidence" : trace.startsWith("r4-final-d8ca82a5/") ? "Explicit historical immutable R4 d8ca82a5 archive; not current acceptance evidence" : trace.startsWith("r4-final") ? "SUPERSEDED mixed R4 archive; not acceptance evidence" : "Explicit historical C2 archive; raw old policy preserved" };
    provenance.set(id, evidence);
    return evidence;
  }
  function replay(id: string, trace: string, line?: number, sourceSessionId?: string) {
    get(id);
    const provenance = loadCapture(id, trace, line, sourceSessionId);
    emit(id, "cutex/stream/reset", { cutexSessionId: id });
    return provenance;
  }
  function put(id: string, inputId: string, patch: Partial<InputRecord>, notify = true): InputRecord {
    const s = get(id), prev = s.records.get(inputId), at = iso();
    const record: InputRecord = { inputId, cutexSessionId: id, kind: "owner", sender: { kind: "owner", id: "owner", name: "Owner", host: null, cutexSessionId: null }, intent: { strategy: "auto", deliveryMode: null, timing: "afterTurn" }, preview: inputId, createdAt: at, state: "received", reason: null, since: at, deadline: null, stage: null, surface: "timeline", order: null, turnId: null, timelineItemId: null, runtimeGeneration: 1, attempt: 1, supersededBy: null, batchId: null, askId: null, remote: null, stalled: null, actions: [], error: null, evidence: null, details: { fixture: INPUT_LEDGER_FIXTURE_NOTICE }, ...prev, ...patch, rev: (prev?.rev ?? 0) + 1, stateRevision: ++s.revision, updatedAt: at };
    s.records.set(inputId, record);
    if (notify) emit(id, "cutex/input/stateChanged", { cutexSessionId: id, ledgerEpoch: s.epoch, stateRevision: s.revision, record: structuredClone(record) });
    return structuredClone(record);
  }
  function setDelivery(id: string, state: SessionDelivery["state"], patch: Partial<SessionDelivery> = {}) {
    const s = get(id);
    s.delivery = { ...baseDelivery(state, 0), ...patch, stateRevision: ++s.revision };
    const evidence = provenance.get(id) as Record<string, unknown> | undefined;
    if (evidence) provenance.set(id, { ...evidence, deliverySource: "SYNTHETIC explicit interactive delivery overlay", delivery: structuredClone(s.delivery) });
    emit(id, "cutex/session/deliveryChanged", { cutexSessionId: id, ledgerEpoch: s.epoch, stateRevision: s.revision, delivery: structuredClone(s.delivery) });
  }
  function snapshot(id: string) {
    const s = get(id);
    return structuredClone({ ledgerEpoch: s.epoch, stateRevision: s.revision, inputs: [...s.records.values()], delivery: s.delivery });
  }
  function cas(id: string, inputId: string, rev: number) {
    const r = get(id).records.get(inputId);
    if (!r) throw new Error("input_not_found");
    if (r.rev !== rev) throw new Error("input_revision_conflict");
    return r;
  }
  const api = {
    async inputInterruptSend(id: string, params: InputInterruptSendParams): Promise<InputInterruptSendResult> {
      // interrupt-send-many-v1 (SYNTHETIC): one interrupt for the ordered set; the last unread one carries the rest.
      if ("inputIds" in params) {
        const s = get(id);
        const keys = Object.keys(params.expectedRevs);
        if (!params.inputIds.length || keys.length !== params.inputIds.length || keys.some(key => !params.inputIds.includes(key))) throw new Error("invalid_request: expectedRevs");
        const records = params.inputIds.map(inputId => cas(id, inputId, params.expectedRevs[inputId]!));
        if (records.some(record => record.kind !== "owner" || !record.actions?.includes("interruptSend"))) throw new Error("input_not_interruptible");
        if (s.delivery.turn?.turnId !== params.expectedTurnId || s.delivery.runtimeGeneration !== params.expectedRuntimeGeneration) throw new Error("revision_conflict");
        const sent = params.inputIds.map(inputId => put(id, inputId, { state: "sending", reason: "interruptSend", surface: "timeline", actions: [], details: { ...s.records.get(inputId)!.details, simulation: "SYNTHETIC interactive interruptSend batch", interruptedTurnId: params.expectedTurnId } }));
        return { ledgerEpoch: s.epoch, stateRevision: s.revision, outcome: "interrupted", interruptedTurnId: params.expectedTurnId, inputIds: [...params.inputIds], records: sent, carrierInputId: params.inputIds.at(-1) ?? null, alreadyInContext: [], submitted: [...params.inputIds] };
      }
      const s = get(id), record = cas(id, params.inputId, params.expectedRev);
      if (!record.actions?.includes("interruptSend")) throw new Error("input_not_interruptible");
      if (s.delivery.turn?.turnId !== params.expectedTurnId || s.delivery.runtimeGeneration !== params.expectedRuntimeGeneration) throw new Error("revision_conflict");
      // Interactive mock authority only; real captured control results are replayed by line.
      const input = put(id, params.inputId, { state: "sending", reason: "interruptSend", surface: "timeline", actions: [], details: { ...record.details, simulation: "SYNTHETIC interactive interruptSend", interruptedTurnId: params.expectedTurnId } });
      return { ledgerEpoch: s.epoch, stateRevision: s.revision, outcome: "interrupted", interruptedTurnId: params.expectedTurnId, record: input };
    },
    /** input-skip-wait-v1 (SYNTHETIC): the wake's busy wait ends now; a replay answers alreadyNextStep. */
    async inputSkipWait(id: string, params: InputSkipWaitParams): Promise<InputSkipWaitResult> {
      const s = get(id), record = cas(id, params.inputId, params.expectedRev);
      if (SKIP_WAIT_FAIL) throw new Error(`${SKIP_WAIT_FAIL}: refused by the mock host (?skipWaitFail)`);
      if (record.kind === "owner" || record.state !== "waiting" || !record.wakeSchedule) throw new Error("input_not_waiting");
      if (record.wakeSchedule.timing === "nextStep") return { ledgerEpoch: s.epoch, stateRevision: s.revision, outcome: "alreadyNextStep", record: structuredClone(record) };
      const input = put(id, params.inputId, { wakeSchedule: { ...record.wakeSchedule, timing: "nextStep", nextStepAt: iso() }, details: { ...record.details, simulation: "SYNTHETIC interactive skipWait" } });
      return { ledgerEpoch: s.epoch, stateRevision: s.revision, outcome: "nextStep", record: input };
    },
    async queueMerge(id: string, params: UserInputQueueMergeParams) {
      const s = get(id);
      if (params.items.length < 2 || params.items.length > 20 || new Set(params.items.map(item => item.queueId)).size !== params.items.length) throw new Error("queue_merge_failed:changed");
      const selected = params.items.map(request => s.items.find(item => item.queueId === request.queueId && item.revision === request.expectedRevision));
      if (selected.some(item => !item || item.state !== "queued" || s.records.get(item.clientUserMessageId)?.state !== "waiting" || !s.records.get(item.clientUserMessageId)?.actions?.includes("sendNow"))) throw new Error("queue_merge_failed:changed");
      const items = selected as QueueItem[];
      const carrier = items[0]!;
      const input = params.input ?? mergeQueueInputs(items.map(item => item.input));
      // Synthetic atomic authority: all CAS checks finish before changing any queue/ledger value.
      const item = { ...carrier, input, revision: ++s.queueRevision, updatedAt: iso() };
      const affectedQueueIds = items.map(item => item.queueId);
      s.items = s.items.flatMap(old => old.queueId === carrier.queueId ? [item] : affectedQueueIds.includes(old.queueId) ? [] : [old]);
      const inputs = items.map((old, index) => put(id, old.clientUserMessageId, index === 0
        ? { preview: input.filter(part => (part as { type?: string }).type === "text").map(part => (part as { text?: string }).text ?? "").join("\n").slice(0, 80) }
        : { state: "superseded", reason: "mergedInsert", surface: "none", supersededBy: carrier.clientUserMessageId, actions: [], order: null }));
      return structuredClone({ revision: s.queueRevision, affectedQueueIds, item, inputs });
    },
    async inputGet(id: string, ids: readonly string[]) {
      if (ids.length < 1 || ids.length > 100) throw new RangeError("input/get takes 1..100 ids");
      const s = get(id);
      return structuredClone({ ledgerEpoch: s.epoch, stateRevision: s.revision, records: ids.flatMap(key => s.records.has(key) ? [s.records.get(key)!] : []), missing: ids.filter(key => !s.records.has(key)) });
    },
    async inputList(id: string, query: InputListParams = {}): Promise<InputListResult> {
      const s = get(id), ahead = query.sinceRevision !== undefined && query.sinceRevision > s.revision;
      const records = [...s.records.values()].filter(r => query.sinceRevision === undefined || r.stateRevision > query.sinceRevision);
      return structuredClone({ ledgerEpoch: s.epoch, stateRevision: s.revision, records: ahead ? [] : records, complete: query.sinceRevision === undefined, ...(ahead ? { resyncRequired: true } : {}), delivery: s.delivery });
    },
    async inputDismiss(id: string, inputId: string, rev: number) {
      const r = cas(id, inputId, rev);
      if (!r.actions?.includes("dismiss")) throw new Error("input_dismiss_refused");
      const record = put(id, inputId, { state: "discarded", reason: "ownerDiscarded", surface: "none", deadline: null, actions: [], since: iso() });
      return { ledgerEpoch: get(id).epoch, stateRevision: get(id).revision, records: [record], failed: [] };
    },
    /**
     * input-disposal-v1 (SYNTHETIC, ?inputDisposal): id-only, any state / kind, idempotent. The first call is accepted but
     * not applied (appliedAt null, as when the host is busy); the record becomes discarded ~3 s later and a repeated call
     * then returns the same receipt with appliedAt. A finished or unknown id is applied at once.
     */
    async inputDispose(id: string, inputId: string): Promise<InputDisposeResult> {
      const key = JSON.stringify([id, inputId]);
      const known = dispositions.get(key);
      if (known) return structuredClone(known);
      const record = get(id).records.get(inputId);
      const finished = !record || ["inContext", "discarded", "rejected", "superseded"].includes(record.state);
      const receipt: InputDisposeResult = { inputId, cutexSessionId: id, dispositionId: `mock-disposition-${dispositions.size + 1}`, requestedAt: iso(), appliedAt: finished ? iso() : null,
        effect: "Stop waiting and prevent further delivery or resend; content already in flight may still be read." };
      dispositions.set(key, receipt);
      if (!finished) setTimeout(() => {
        put(id, inputId, { state: "discarded", reason: "ownerDiscarded", surface: "none", deadline: null, actions: [], stalled: null, stage: null, order: null, since: receipt.requestedAt,
          details: { ...get(id).records.get(inputId)?.details, ownerDisposition: { dispositionId: receipt.dispositionId, requestedAt: receipt.requestedAt, effect: receipt.effect } } });
        receipt.appliedAt = iso();
      }, 3000);
      return structuredClone(receipt);
    },
    async inputRetry(id: string, inputId: string, rev: number) {
      const r = cas(id, inputId, rev);
      if (!r.actions?.includes("retry")) throw new Error("input_retry_refused");
      return put(id, inputId, { state: "waiting", reason: "ownerRetry", surface: r.kind === "owner" && r.state === "failed" && r.surface === "timeline" && r.turnId === null ? "timeline" : "nextUp", attempt: r.attempt + 1, stage: null, actions: ["dismiss"], since: iso() });
    },
    async inputLeaseRelease(id: string, lease: InputLease) {
      const s = get(id);
      if (JSON.stringify(s.delivery.lease) !== JSON.stringify(lease)) throw new Error("input_lease_conflict");
      if (lease.reconcile.state !== "stale") throw new Error("input_lease_not_stale");
      setDelivery(id, "idle");
      return { released: true };
    },
  };
  function queueSnapshot(id: string) { const s = get(id); return { revision: s.queueRevision, items: structuredClone(s.items), paused: false, pause: null, ...snapshot(id) }; }
  function promote(id: string, queueId: string, expectedRevision: number) {
    const s = get(id), item = s.items.find(item => item.queueId === queueId);
    if (!item || item.revision !== expectedRevision) throw new Error("queue item changed or already sent");
    s.items = s.items.filter(old => old.queueId !== queueId);
    const input = advance(id, item.clientUserMessageId, "accepted");
    return { result: { disposition: "steered" as const, turnId: s.delivery.turn?.turnId ?? null, input }, clientUserMessageId: item.clientUserMessageId, input: item.input };
  }
  function remove(id: string, queueId: string, expectedRevision?: number) {
    const s = get(id), item = s.items.find(item => item.queueId === queueId);
    if (!item || expectedRevision !== undefined && item.revision !== expectedRevision) throw new Error("queue item changed or already sent");
    s.items = s.items.filter(old => old.queueId !== queueId);
    put(id, item.clientUserMessageId, { state: "discarded", reason: "ownerDiscarded", surface: "none", actions: [] });
  }
  /** `extra`: the message's other input items (images, skills) after its text, as cutex keeps them on the queue item. */
  function submit(id: string, text: string, strategy: SubmitStrategy, inputId: string, extra: readonly { type: string }[] = []) {
    const s = get(id), previous = s.records.get(inputId);
    if (previous) return { disposition: "deduplicated" as const, turnId: previous.turnId, input: structuredClone(previous) };
    const offline = s.delivery.state === "offline" || s.delivery.state === "starting";
    const queued = strategy === "queue" || offline;
    const held = !queued && s.delivery.state === "held";
    const heldNextUp = held && (s.delivery.reason !== "hostBusy" || s.delivery.turn !== null);
    const input = put(id, inputId, { preview: text.slice(0, 80), intent: { strategy, deliveryMode: null, timing: "afterTurn" }, state: queued ? "waiting" : held ? "held" : "accepted", reason: offline ? "agentOffline" : queued ? "explicitQueue" : held ? "hostBusy" : null, surface: queued || heldNextUp ? "nextUp" : "timeline", order: queued ? { admissionKey: inputId, position: s.records.size } : null, deadline: queued || held ? null : new Date(clock() + 60000).toISOString(), actions: strategy === "queue" ? ["cancel", "sendNow", "edit"] : queued ? ["dismiss"] : [] });
    if (strategy === "queue") s.items.push({ queueId: `synthetic-${inputId}`, clientUserMessageId: inputId, origin: { kind: "other", clientId: "preview-simulation" }, input: [{ type: "text", text }, ...structuredClone(extra)] as never, position: s.items.length, revision: 1, state: "queued", createdAt: iso(), updatedAt: iso() });
    if (offline) setDelivery(id, "starting");
    return { disposition: queued ? "queued" as const : held ? "held" as const : s.delivery.state === "turn" ? "steered" as const : "started" as const, turnId: s.delivery.turn?.turnId ?? null, input };
  }
  // Browser console / tests advance the mock authority explicitly, then observe the real renderer.
  function advance(id: string, inputId: string, state: "accepted" | "inContext" | "uncertain") {
    const r = get(id).records.get(inputId);
    if (!r) throw new Error("input_not_found");
    return put(id, inputId, { state, reason: state === "uncertain" ? "outcomeUnknown" : null, surface: state === "uncertain" ? r.surface : "timeline", order: state === "uncertain" ? r.order : null, since: iso(), deadline: state === "accepted" ? new Date(clock() + 60000).toISOString() : null, actions: state === "uncertain" ? ["retry", "dismiss"] : [], evidence: state === "inContext" ? "contextPersisted" : null, turnId: state === "inContext" ? get(id).delivery.turn?.turnId ?? r.turnId ?? "synthetic-preview-turn" : r.turnId });
  }
  return { notice: INPUT_LEDGER_FIXTURE_NOTICE, scene, api, snapshot, queueSnapshot, promote, remove, submit, advance, put, setDelivery, replay, provenance: (id: string) => { get(id); return structuredClone(provenance.get(id)); } };
}

/** A SYNTHETIC `delegationStatus` record (cutex r295 terminal notice of ask-hf-stop) for the 接下来 preview. */
function terminalNoticeRecord(id: string, now: number, revision: number): InputRecord {
  const at = (ago: number) => new Date(now - ago).toISOString();
  return { inputId: "status-ask-hf-stop", cutexSessionId: id, kind: "delegationStatus", sender: { kind: "cutex", id: "cutex-asks", name: "cutex", host: null, cutexSessionId: null },
    intent: { strategy: null, deliveryMode: null, timing: "afterTurn" }, preview: "terminal@9: 跑一遍 provider 回归测试", createdAt: at(1380_000), state: "waiting", reason: "afterTurn", since: at(1380_000), deadline: null, stage: null,
    surface: "nextUp", order: null, turnId: null, timelineItemId: null, runtimeGeneration: 1, attempt: 1, supersededBy: null, batchId: null, askId: "ask-hf-stop", remote: null, stalled: null,
    actions: ["dismiss"], error: null, evidence: null, details: { fixture: "SYNTHETIC preview row (r295 terminal notice), not a capture" }, rev: 1, stateRevision: revision, updatedAt: at(1380_000) };
}

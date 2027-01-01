// 备忘 · 要处理 (cutex `owner-pins`): things an agent pinned for the owner with the `owner_pin` tool — something
// the owner should do or decide, or a note worth keeping — kept by cutex until the agent or the owner resolves
// them. Wire shapes of `GET /v2/owner-pins`, `PATCH|DELETE /v2/owner-pins/{id}` and the host event
// `cutex/ownerPin/changed`, and (r336 `owner-pin-answers`) `POST /v2/owner-pins/{id}/answer` with a decision pin's
// options and answer. cutex validates again; the main process only passes well-formed ids.

export const OWNER_PINS_FEATURE = "owner-pins";
export const OWNER_PIN_CHANGED_EVENT = "cutex/ownerPin/changed";
export const OWNER_PIN_TOOL = "owner_pin";
export const OWNER_PIN_ID = /^pin-[A-Za-z0-9-]{1,64}$/;

/** r336 `owner-pin-answers`: a decision pin may list options and takes the owner's answer (`POST /v2/owner-pins/{id}/answer`). */
export const OWNER_PIN_ANSWERS_FEATURE = "owner-pin-answers";
export const OWNER_PIN_ANSWER_TEXT_MAX = 2000;
export const OWNER_PIN_ANSWER_NOTE_MAX = 500;

/** One choice of a decision pin; the agent puts the one it recommends first. */
export interface OwnerPinOption {
  label: string;
  description: string | null;
}

/** A decision pin answer: an option with its original label, free text, or none if marked done without an answer. */
export type OwnerPinAnswer =
  | { kind: "option"; optionIndex: number; label: string; note: string | null; answeredAt: string }
  | { kind: "custom"; text: string; note: string | null; answeredAt: string }
  | { kind: "none"; answeredAt: string };

/** The answer request: the revision the owner saw, then an option index (from 0) or own text, and an optional note. */
export type OwnerPinAnswerRequest = { expectedRevision: number; note?: string } & ({ optionIndex: number } | { text: string });

/** todo = the owner should do something; decide = the owner should decide or answer; note = keep for later. */
export type OwnerPinKind = "todo" | "decide" | "note";
/** done = finished; dropped = no longer needed (the agent withdrew it, or the owner set it aside). */
export type OwnerPinState = "open" | "done" | "dropped";

export interface OwnerPinLink {
  /** `cutex:artifact/…`, an absolute file path, or an http(s) URL. */
  target: string;
  label: string | null;
}

export interface OwnerPin {
  pinId: string;
  /** The agent's own handle for it (same key = the same open pin); null when it gave none. */
  key: string | null;
  author: "agent" | "owner";
  agentId: string;
  agentName: string | null;
  kind: OwnerPinKind;
  title: string;
  detail: string | null;
  links: OwnerPinLink[];
  /** Where it was pinned: the agent's turn at the call (jump target). */
  turnId: string | null;
  state: OwnerPinState;
  resolvedBy: "agent" | "owner" | "personalAssistant" | null;
  /** The agent's closing word (owner_pin state done / dropped + note). */
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  revision: number;
  /** Decision pins on a cutex with `owner-pin-answers` (optional: older cutex and other kinds leave them out). [] = a free-text question. */
  options?: OwnerPinOption[];
  /** Whether the owner may answer in own words besides the options (always true without options). */
  allowCustom?: boolean;
  /** The answer, once given. */
  answer?: OwnerPinAnswer | null;
  /** Null means the host sent an answerer this client does not recognize. */
  answeredBy?: "owner" | "personalAssistant" | null;
  answeredBySessionId?: string;
}

export interface OwnerPinList {
  hostId: string;
  pins: OwnerPin[];
  /** Open pins on the host (all agents), whatever the filter. */
  openCount: number;
}

/** `expectedRevision`: the revision the owner saw; cutex answers 409 when the pin changed since (the list is read again). */
export type OwnerPinChange = { state: OwnerPinState; expectedRevision?: number } | { delete: true };
/** cutex's cap (and default) for resolved pins in one `GET /v2/owner-pins`; it refuses more with 400. */
export const OWNER_PINS_MAX_LIMIT = 200;

const KINDS: readonly string[] = ["todo", "decide", "note"];
const STATES: readonly string[] = ["open", "done", "dropped"];
const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const opt = (v: unknown, max: number): string | null => (str(v, max) ? v : null);


function asOptions(v: unknown): OwnerPinOption[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((o) => (o && typeof o === "object" && str((o as Record<string, unknown>).label, 200) ? [{ label: (o as { label: string }).label, description: opt((o as Record<string, unknown>).description, 600) }] : [])).slice(0, 6);
}

/** An answer from the wire, or null when there is none or it is malformed. */
export function asOwnerPinAnswer(v: unknown): OwnerPinAnswer | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const answeredAt = opt(r.answeredAt, 40) ?? "";
  const note = opt(r.note, OWNER_PIN_ANSWER_NOTE_MAX * 2);
  if (r.kind === "option" && typeof r.optionIndex === "number" && Number.isSafeInteger(r.optionIndex) && r.optionIndex >= 0 && str(r.label, 200)) return { kind: "option", optionIndex: r.optionIndex, label: r.label, note, answeredAt };
  if (r.kind === "custom" && str(r.text, OWNER_PIN_ANSWER_TEXT_MAX * 2)) return { kind: "custom", text: r.text, note, answeredAt };
  if (r.kind === "none") return { kind: "none", answeredAt };
  return null;
}

/** Early hosts marked the assistant session or the resolver. An unmarked legacy answer came from the owner. */
export function ownerPinAnswerSource(pin: Pick<OwnerPin, "answer" | "answeredBy" | "answeredBySessionId" | "resolvedBy">) {
  if (!pin.answer || pin.answer.kind === "none") return null;
  if (pin.answeredBy === "owner" || pin.answeredBy === "personalAssistant") return pin.answeredBy;
  if (opt(pin.answeredBySessionId, 200) || pin.resolvedBy === "personalAssistant") return "personalAssistant";
  return pin.answeredBy === undefined ? "owner" : null;
}

/** A pin from the wire, or null when it is malformed (dropped, never repaired). */
export function asOwnerPin(raw: unknown): OwnerPin | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.pinId, 80) || !OWNER_PIN_ID.test(r.pinId) || !str(r.agentId, 200) || !str(r.title, 200) || !str(r.createdAt, 40)) return null;
  if (typeof r.kind !== "string" || !KINDS.includes(r.kind) || typeof r.state !== "string" || !STATES.includes(r.state)) return null;
  const links = Array.isArray(r.links)
    ? r.links.flatMap((l) => (l && typeof l === "object" && str((l as Record<string, unknown>).target, 2000) ? [{ target: (l as { target: string }).target, label: opt((l as Record<string, unknown>).label, 120) }] : [])).slice(0, 5)
    : [];
  const resolvedBy = r.resolvedBy === "agent" || r.resolvedBy === "owner" || r.resolvedBy === "personalAssistant" ? r.resolvedBy : null;
  const answer = r.kind === "decide" ? asOwnerPinAnswer(r.answer) : null;
  const hasAnswer = answer !== null && answer.kind !== "none";
  const answeredBy = r.answeredBy === "owner" || r.answeredBy === "personalAssistant" ? r.answeredBy : null;
  const answeredBySessionId = hasAnswer && answeredBy !== "owner" ? opt(r.answeredBySessionId, 200) : null;
  return {
    pinId: r.pinId,
    key: opt(r.key, 64),
    author: r.author === "owner" ? "owner" : "agent",
    agentId: r.agentId,
    agentName: opt(r.agentName, 200),
    kind: r.kind as OwnerPinKind,
    title: r.title,
    detail: opt(r.detail, 4000),
    links,
    turnId: opt(r.turnId, 200),
    state: r.state as OwnerPinState,
    resolvedBy,
    resolution: opt(r.resolution, 1000),
    createdAt: r.createdAt,
    updatedAt: opt(r.updatedAt, 40) ?? r.createdAt,
    resolvedAt: opt(r.resolvedAt, 40),
    revision: typeof r.revision === "number" ? r.revision : 1,
    // owner-pin-answers: only decision pins carry them; an older cutex sends none (a free-text question, no answer).
    ...(r.kind === "decide" ? { options: asOptions(r.options), allowCustom: r.allowCustom !== false || !Array.isArray(r.options) || r.options.length === 0, answer } : {}),
    ...(hasAnswer && r.answeredBy !== undefined ? { answeredBy } : {}),
    ...(answeredBySessionId ? { answeredBySessionId } : {}),
  };
}

/** `cutex/ownerPin/changed` → the pin it carries (a delete carries `{pinId, deleted: true}`). */
export function ownerPinChangeOf(envelope: { cutex?: { method?: string; params?: unknown } | null } | null | undefined): { pin: OwnerPin | null; pinId: string } | null {
  if (envelope?.cutex?.method !== OWNER_PIN_CHANGED_EVENT || !envelope.cutex.params || typeof envelope.cutex.params !== "object") return null;
  const p = envelope.cutex.params as Record<string, unknown>;
  const pin = asOwnerPin(p.pin);
  const pinId = pin?.pinId ?? (str(p.pinId, 80) ? p.pinId : null);
  return pinId ? { pin, pinId } : null;
}

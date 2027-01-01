// A personal assistant's request as the Director receives it (cutex r303+ `cutex.personal-assistant-request.v1`) and
// the update the assistant receives (r306 `cutex.personal-assistant-request-update.v1`). Only these system views are
// read: cutex projects them from its own authenticated request alarms, never from an agent's message, so an ordinary
// message whose text looks like a request is never shown as one.
import type { ExternalMessage } from "./timeline";

export const PA_REQUEST_VIEW = "cutex.personal-assistant-request.v1";
export const PA_REQUEST_UPDATE_VIEW = "cutex.personal-assistant-request-update.v1";

/** Who sent the request on to the Director: the owner (a button or a reply in the assistant's conversation) or a rule. */
export type PaConfirmedVia = "owner" | "rule";

export interface PaRequestSections {
  outcome: string;
  constraints: string;
  acceptanceCriteria: string;
  evidenceToReturn: string;
}

export interface PaRequestNotice {
  requestId: string;
  revision: number;
  assistantId: string;
  /** As the view names it (cutex's copy of the configured name); null when absent. */
  assistantName: string | null;
  /** The assistant's agent (its avatar). */
  senderSessionId: string | null;
  projectId: string | null;
  sourceRef: string;
  confirmedVia: PaConfirmedVia | null;
  confirmedAt: string | null;
  /** This revision asks the Director to stop the request. */
  stopRequested: boolean;
  sections: PaRequestSections;
  /** cutex shortened the body or a section to fit the notice. */
  truncated: boolean;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The system view's own message: projected by cutex, never an agent's (an agent's message has its own view). */
const systemView = (message: ExternalMessage, schema: string) => message.schema === schema && message.sourceKind !== "agent";

// r303–r305 freeze the body as one text (personal_assistants/request_notice.rs `freeze`): the outcome, then each
// non-empty section after its label, all after the stop preamble when a stop was asked.
const STOP_MARK = "STOP REQUESTED";
const STOP_END = "\n\nOriginal request:\n";
const LABELS = [
  ["constraints", "\n\nConstraints:\n"],
  ["acceptanceCriteria", "\n\nAcceptance criteria:\n"],
  ["evidenceToReturn", "\n\nEvidence to return:\n"],
] as const;

/** The sections of an r303–r305 body (labels in their fixed order; a later label is looked for after the earlier ones). */
export function splitRequestBody(body: string, stopRequested: boolean): PaRequestSections {
  let rest = body;
  if (stopRequested && rest.startsWith(STOP_MARK)) {
    const end = rest.indexOf(STOP_END);
    if (end >= 0) rest = rest.slice(end + STOP_END.length);
  }
  const found: { key: (typeof LABELS)[number][0]; at: number; label: string }[] = [];
  let from = 0;
  for (const [key, label] of LABELS) {
    const at = rest.indexOf(label, from);
    if (at < 0) continue;
    found.push({ key, at, label });
    from = at + label.length;
  }
  const out: PaRequestSections = { outcome: rest.slice(0, found[0]?.at ?? rest.length), constraints: "", acceptanceCriteria: "", evidenceToReturn: "" };
  found.forEach((f, i) => (out[f.key] = rest.slice(f.at + f.label.length, found[i + 1]?.at ?? rest.length)));
  return out;
}

/** The request a Director received, or null when the message is not cutex's request view (or is malformed). */
export function paRequestNotice(message: ExternalMessage): PaRequestNotice | null {
  if (!systemView(message, PA_REQUEST_VIEW)) return null;
  const d = message.data;
  const requestId = str(d.requestId);
  const assistantId = str(d.assistantId);
  const revision = num(d.requestRevision);
  if (!requestId || !assistantId || revision === null) return null;
  const stopRequested = !!d.stopRequested && typeof d.stopRequested === "object";
  // r306 carries the sections beside the body (null = empty); older hosts only the body.
  const separate = d.outcome !== undefined;
  const sections = separate
    ? { outcome: text(d.outcome), constraints: text(d.constraints), acceptanceCriteria: text(d.acceptanceCriteria), evidenceToReturn: text(d.evidenceToReturn) }
    : splitRequestBody(text(d.body), stopRequested);
  const by = d.confirmedBy;
  return {
    requestId,
    revision,
    assistantId,
    assistantName: str(d.assistantName),
    senderSessionId: str(d.senderSessionId),
    projectId: str(d.projectId),
    sourceRef: text(d.sourceRef),
    confirmedVia: by === "rule" ? "rule" : by === "owner" || by === "ownerMessage" ? "owner" : null,
    confirmedAt: str(d.confirmedAt),
    stopRequested,
    sections,
    truncated: d.bodyTruncated === true || d.sectionsTruncated === true,
  };
}

/** What the Director did with one of the assistant's requests (r306 update view). */
export interface PaRequestUpdate {
  requestId: string;
  revision: number;
  title: string;
  state: string;
  /** accept / clarify / decline / progress / report; `withdrawal` (a stop settled); `directorChanged`. */
  kind: string;
  /** A settled stop: `stopped` / `partiallyOccurred`. */
  stopOutcome: string | null;
  reportOutcome: string | null;
  senderId: string | null;
  senderName: string;
  /** The Director wrote it (not cutex on its behalf). */
  directorAuthored: boolean;
  detail: string;
  detailTruncated: boolean;
}

/** The cutex service that sends request updates on the Director's behalf (cutex personal_assistants REQUEST_SERVICE). */
const PA_REQUEST_SERVICE = "cutex-pa-requests";

export function paRequestUpdate(message: ExternalMessage): PaRequestUpdate | null {
  const d = message.data;
  // A Director's own answer comes with the Director as its source (cutex bus_bridge_external: `directorAuthored` →
  // source kind agent, owner 2026-12-05 「看起来像 kivo-chief 发来的一条普通消息」); the view is still cutex's, projected
  // from its request alarm (an agent's message always carries the agent-message view), so it reads as the update.
  // Hosts before cutex 60739284 (11-30) sent every update as the Director's (source agent, no `directorAuthored`, the
  // answer in a top-level `response`): those are the Director's too (timeline gallery 2026-12-05: they fell back to
  // plain message rows). Only an explicit `directorAuthored: false` from an agent source is not an update.
  const authored = typeof d.directorAuthored === "boolean" ? d.directorAuthored : str(d.senderId) !== PA_REQUEST_SERVICE;
  if (message.schema !== PA_REQUEST_UPDATE_VIEW || (message.sourceKind === "agent" && !authored)) return null;
  const requestId = str(d.requestId);
  const revision = num(d.requestRevision) ?? num(d.revision);
  const state = str(d.state);
  if (!requestId || revision === null || !state) return null;
  const update = d.update && typeof d.update === "object" ? (d.update as Record<string, unknown>) : {};
  const kind = update.kind === "response" ? str(update.response) ?? "response" : str(update.kind) ?? str(d.response) ?? "response";
  return {
    requestId,
    revision,
    title: text(d.title),
    state,
    kind,
    stopOutcome: str(update.stopOutcome),
    reportOutcome: str(d.reportOutcome),
    senderId: str(d.senderId),
    senderName: text(d.senderName),
    directorAuthored: authored,
    detail: text(d.detail),
    detailTruncated: d.detailTruncated === true,
  };
}

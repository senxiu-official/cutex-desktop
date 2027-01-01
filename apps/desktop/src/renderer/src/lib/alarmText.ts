// Received alarms as the owner reads them (owner 2026-12-02 screenshot: a 来自 闹钟 row showed
// `Message Type: ALARM Payload: [Project routing approval requested] {…json…}` and English prose).
// Pure: a plain alarm loses the model-facing envelope; a routing-approval alarm becomes a typed record the
// timeline shows as one compact row (components/RoutingApprovalAlarm). Anything unreadable stays as it was.
import { splitEnvelopeText } from "./legacyDelivery/agentMessages";

/** Envelope types whose header is model-facing only: the owner reads the payload. */
const PAYLOAD_ONLY = new Set(["ALARM", "PERSONAL_ASSISTANT_REQUEST", "PERSONAL_ASSISTANT_REQUEST_UPDATE"]);

/** The payload of an alarm (or a personal-assistant request seen without its view); other text unchanged. */
export function ownerAlarmText(text: string): string {
  const split = splitEnvelopeText(text);
  return split && PAYLOAD_ONLY.has(split.type) ? split.payload : text;
}

export interface RoutingApprovalAlarm {
  approvalId: string;
  delegationId: string;
  projectId: string;
  revision: number | null;
  briefPreview: string;
  requester: { hostId: string | null; id: string };
  target: { hostId: string | null; id: string };
  /** The prose after the record (model-facing guidance), for the expanded view. */
  note: string;
}

const MARKER = "[Project routing approval requested]";

/** The JSON object starting at `from` (balanced braces outside strings), or null. */
function objectAt(text: string, from: number): { json: string; end: number } | null {
  if (text[from] !== "{") return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === "\"") quoted = false;
      continue;
    }
    if (c === "\"") quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return { json: text.slice(from, i + 1), end: i + 1 };
  }
  return null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
function party(v: unknown): { hostId: string | null; id: string } | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const id = str(r.id);
  return id ? { hostId: str(r.hostId), id } : null;
}

/** A routing-approval alarm (`[Project routing approval requested] {…}`), else null (the text stays as is). */
export function routingApprovalAlarm(text: string): RoutingApprovalAlarm | null {
  const body = ownerAlarmText(text).trimStart();
  if (!body.startsWith(MARKER)) return null;
  const start = body.indexOf("{", MARKER.length);
  if (start < 0 || body.slice(MARKER.length, start).trim()) return null;
  const found = objectAt(body, start);
  if (!found) return null;
  let raw: unknown;
  try { raw = JSON.parse(found.json); } catch { return null; }
  return routingApprovalFromFields(raw, body.slice(found.end).trim());
}

/** The same review from its fields (the cutex.alarm.v1 view / ledger `details.notice`, kind routingApprovalRequest), else null. */
export function routingApprovalFromFields(value: unknown, note = ""): RoutingApprovalAlarm | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const approvalId = str(raw.approvalId), delegationId = str(raw.delegationId), projectId = str(raw.projectId);
  const requester = party(raw.requester), target = party(raw.target);
  if (!approvalId || !delegationId || !projectId || !requester || !target) return null;
  return {
    approvalId, delegationId, projectId, requester, target,
    revision: typeof raw.revision === "number" && Number.isSafeInteger(raw.revision) ? raw.revision : null,
    briefPreview: typeof raw.briefPreview === "string" ? raw.briefPreview.trim() : "",
    note,
  };
}

/** The first sentence (or line) of a brief preview, for the one-line row. */
export function firstSentence(text: string): string {
  const line = text.split("\n").find((l) => l.trim())?.trim() ?? "";
  const m = /^(.+?[。！？!?]|.+?\.(?=\s|$))/.exec(line);
  return (m ? m[1]! : line).trim();
}

/** A delegation id as the desktop's ask id (`ask-…` and `delegation-…` name the same record). */
export const askIdOf = (delegationId: string): string => delegationId.replace(/^delegation-/, "ask-");

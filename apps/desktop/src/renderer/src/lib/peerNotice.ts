// Old PA deliveries were plain alarm bodies. A body can suppress its own JSON but cannot
// authenticate anyone, name a project, provide a link or claim an action on a request.
import { INSTANCE_ID } from "../../../shared/crossHost";
import type { InputRecord } from "@cutex-desktop/protocol";
import type { MessageKey } from "../i18n";
import { ownerAlarmText } from "./alarmText";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
type Fields = Readonly<Record<string, unknown>>;
export type PeerNoticeKind = "crossHostDirectorRequest" | "remoteDirectorResponse" | "remoteRevisionResult";

function knownKind(value: unknown): PeerNoticeKind | null {
  return value === "crossHostDirectorRequest" || value === "remoteDirectorResponse" || value === "remoteRevisionResult" ? value : null;
}

export function legacyPeerNotice(text: string): PeerNoticeKind | null {
  const body = ownerAlarmText(text).trimStart();
  if (!body.startsWith("{")) return null;
  try {
    const fields = JSON.parse(body) as Fields;
    return knownKind(fields.kind) ?? knownKind(fields.type);
  } catch {
    // The ledger may have just the first 80 characters. Only fixed discriminators,
    // never a supplied code, are displayed even for a broken/truncated record.
    return knownKind(/"(?:kind|type)"\s*:\s*"(crossHostDirectorRequest|remoteDirectorResponse|remoteRevisionResult)"/.exec(body)?.[1]);
  }
}

const SCHEMA = "cutex.personal-assistant-cross-host-notice.v1";
const CODE = "personal_assistant_cross_host_notice";
const SERVICE = "cutex-personal-assistants";

export interface PeerNotice {
  kind: PeerNoticeKind | null;
  source: { instanceId: string | null; hostLabel: string | null; sessionId: string | null; displayName: string | null } | null;
  body: string;
  truncated: boolean;
  action?: MessageKey;
  documentId?: string;
}

const label = (v: unknown) => typeof v === "string" && v.trim() && !/[\u0000-\u001f\u007f]/.test(v) ? v.trim() : null;
const generic = (kind: PeerNoticeKind | null): PeerNotice => ({ kind, source: null, body: "", truncated: false });

/** Bind the same projection to the daemon's system row, not an ordinary sender or a copied body. */
export function isPeerServiceRecord(record: InputRecord): boolean {
  return record.kind === "systemNotice" && record.sender.kind === "cutex" && record.sender.id === SERVICE;
}

function responseWord(data: Fields): MessageKey | undefined {
  if (data.kind === "remoteRevisionResult" && data.state === "applied") return "taskrow.memberChange.applied";
  if (data.kind !== "remoteDirectorResponse") return undefined;
  switch (data.response) {
    case "report": return "personal-assistants.notice.update.report";
    case "accept": return "personal-assistants.notice.update.accept";
    case "decline": return "personal-assistants.notice.update.decline";
    case "clarify": return "personal-assistants.notice.update.clarify";
    case "progress": return "personal-assistants.notice.update.progress";
  }
}

/** Only verified ledger details.notice or the exact external view below can supply identity.
 * Old or mismatched projections never fall through to the raw text renderer. */
export function projectedPeerNotice(data: Fields | null | undefined): PeerNotice | null {
  if (data?.code !== CODE) return null;
  const kind = knownKind(data.kind);
  if (!kind || !data.source || typeof data.source !== "object" || Array.isArray(data.source)) return generic(kind);
  const { role, instanceId, hostLabel, sessionId, displayName } = data.source as Fields;
  const instance = typeof instanceId === "string" && INSTANCE_ID.test(instanceId) ? instanceId : null;
  if (role !== "service" && !instance) return generic(kind);
  const member = (kind === "crossHostDirectorRequest" && role === "personalAssistant")
    || (kind === "remoteDirectorResponse" && role === "director");
  const id = member && typeof sessionId === "string" && /^cutex\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sessionId) ? sessionId : null;
  if (role !== "service" && !id) return generic(kind);
  // Only the service projection can assert storage. The body may itself quote a notice.
  const marker = data.overlength;
  const doc = marker && typeof marker === "object" && !Array.isArray(marker) ? (marker as Fields).documentId : null;
  return {
    documentId: typeof doc === "string" && /^doc-[0-9a-f]{6,32}$/i.test(doc) ? doc : undefined,
    kind, action: responseWord(data), source: { instanceId: instance, hostLabel: instance ? label(hostLabel) : null, sessionId: id, displayName: id ? label(displayName) : null },
    body: typeof data.body === "string" ? data.body.trim() : "", truncated: data.bodyTruncated === true,
  };
}

export function legacyPeerAlarm(text: string): PeerNotice | null {
  const kind = legacyPeerNotice(text);
  return kind ? generic(kind) : null;
}

export function receivedPeerNotice(source: { kind?: unknown; id?: string }, eventType: string | null,
  schema: string | undefined, fields: Fields, text: string, delivered: string): PeerNotice | null {
  if (source.kind !== "service") return null;
  if (source.id === SERVICE && eventType === CODE) {
    return (schema === SCHEMA ? projectedPeerNotice(fields) : null) ?? generic(null);
  }
  if (schema === SCHEMA || eventType === CODE) return generic(null);
  if (source.id !== "Cutex Alarm" || (eventType && eventType.toLowerCase() !== "alarm")) return null;
  return legacyPeerAlarm(text) ?? (text !== delivered ? legacyPeerAlarm(delivered) : null);
}

export function legacyPeerLine(t: T, kind: PeerNoticeKind): string {
  return t("unknownCode.with", { words: t(kind === "crossHostDirectorRequest" ? "systemNotice.paRequest" : "systemNotice.paRequestUpdate"), code: kind });
}

export function peerNoticeLine(t: T, notice: PeerNotice): string {
  if (!notice.kind) return t("unknownCode.with", { words: t("systemTip.notice"), code: CODE });
  if (!notice.source) return legacyPeerLine(t, notice.kind);
  const what = t(notice.kind === "crossHostDirectorRequest" ? "systemNotice.paRequest" : "systemNotice.paRequestUpdate");
  return [what, notice.action ? t(notice.action) : null, notice.body, notice.truncated ? t("personal-assistants.notice.truncated") : null].filter(Boolean).join(" · ");
}

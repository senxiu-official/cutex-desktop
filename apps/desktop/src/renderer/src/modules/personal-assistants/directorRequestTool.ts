// A Director's answer to a personal assistant's request, in the Director's own conversation (owner 2026-12-05: request
// traffic should read as the request's status, not as tool calls / messages): its `director_request_respond` call is
// the same compact status line the assistant receives (./RequestUpdateRow) — #request vN · what it did · the state
// cutex returned · the note. A running, refused or unreadable call keeps the ordinary tool row.
import type { RawItem } from "../../lib/timeline";
import { cutexToolName } from "../../lib/interactionTools";
import { toolResultObject } from "../../lib/taskRows";
import type { PaRequestUpdate } from "../../lib/paRequestNotice";

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The answer a finished `director_request_respond` call recorded (cutex returns the request after it). */
export function directorRespondOfTool(item: RawItem): PaRequestUpdate | null {
  if (cutexToolName(item) !== "director_request_respond" || item.status !== "completed" || item.isError === true) return null;
  const args = (item.arguments && typeof item.arguments === "object" ? item.arguments : {}) as Record<string, unknown>;
  const r = toolResultObject(item);
  const requestId = str(r?.id) ?? str(args.requestId);
  const state = str(r?.state);
  const response = str(args.response);
  if (!r || !requestId || !state || !response) return null;
  return {
    requestId,
    revision: num(r.revision) ?? num(args.expectedRevision) ?? 0,
    title: str(r.outcome)?.split("\n")[0] ?? "",
    state,
    kind: response,
    stopOutcome: null,
    reportOutcome: str(r.reportOutcome) ?? str(args.reportOutcome),
    senderId: null,
    senderName: "",
    directorAuthored: true,
    detail: str(args.detail) ?? "",
    detailTruncated: false,
  };
}

export const directorRespondMatches = (item: RawItem): boolean => directorRespondOfTool(item) !== null;

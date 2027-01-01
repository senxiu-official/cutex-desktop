import type { InputInterruptSendParams, InputInterruptStatus, InputRecord } from "@cutex-desktop/protocol";
import { errorCode, isTransientError } from "../transientError";

/** IPC keeps the message but drops error subclasses. A refusal code wins over its diagnostic text. */
export function interruptOutcomeUnknown(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const prefix = errorCode(error);
  const code = prefix ?? (error as { code?: string } | null)?.code ?? message;
  if (code === "request_in_progress" || (typeof code === "string" && code.endsWith("_outcome_unknown")) || code === "request_timeout"
    || code === "request_timed_out" || code === "http_408" || code === "http_504") return true;
  if (prefix || /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(code)) return false;
  if (isTransientError(error) || (error instanceof Error && error.name === "AbortError")) return true;
  return /^(?:cutex management API unreachable|lost response|connection (?:lost|reset|closed)|network ?(?:error|failure|interrupted|disconnected))\b/i.test(message)
    || /^(?:fetch failed|failed to fetch|terminated|(?:request |the operation )?timed? ?out|TimeoutError)\b/i.test(message);
}

type Outcome =
  | { state: "handedOff"; ledgerEpoch: string; stateRevision: number; records: InputRecord[] }
  | { state: "failed" | "uncertain" };

/** Status never repeats the action. A temporarily missing row may race the original write. */
export async function followInterrupt(
  sessionId: string, params: InputInterruptSendParams, requestId: string, sequence: number | undefined,
  current: () => boolean, read: () => Promise<InputInterruptStatus>,
): Promise<Outcome | null> {
  const ids = "inputIds" in params ? params.inputIds : [params.inputId];
  for (let attempt = 0; attempt < 12 && current(); attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, Math.min(5000, 250 * 2 ** (attempt - 1))));
    if (!current()) return null;
    const status = await read().catch(() => null);
    if (!current()) return null;
    if (!status) continue;
    if (status.requestId !== requestId || !Number.isSafeInteger(status.sequence) || status.sequence <= 0
      || (sequence !== undefined && status.sequence !== sequence)) return { state: "uncertain" };
    sequence = status.sequence;
    if ((status.state === "received" || status.state === "dispatching") && status.outcome === null) continue;
    if (status.state === "failed" && status.outcome?.outcomeUnknown === false
      && typeof status.outcome.code === "string" && typeof status.outcome.message === "string") return { state: "failed" };
    if (status.state !== "handedOff" || !status.outcome || typeof status.outcome !== "object") return { state: "uncertain" };
    const result = status.outcome;
    const records = "records" in result ? result.records : [result.record];
    if (("records" in result) !== ("inputIds" in params) || typeof result.ledgerEpoch !== "string" || !result.ledgerEpoch
      || !Number.isSafeInteger(result.stateRevision) || result.stateRevision < 0
      || !["interrupted", "alreadyInContext", "held", "agentOffline"].includes(result.outcome)
      || !Array.isArray(records) || records.length !== ids.length
      || !ids.every(id => records.some(row => row?.inputId === id && row.kind === "owner" && row.cutexSessionId === sessionId
        && Number.isSafeInteger(row.rev) && Number.isSafeInteger(row.stateRevision) && typeof row.state === "string"
        && typeof row.surface === "string" && row.details != null))) return { state: "uncertain" };
    return { state: "handedOff", records, ledgerEpoch: result.ledgerEpoch, stateRevision: result.stateRevision };
  }
  return { state: "uncertain" };
}

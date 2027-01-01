export const REPLAY_SCHEMA = "cutex.incoming-review-replay.v1";

export function record(raw: unknown): Record<string, unknown> | undefined {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
}

export function replayPayload(text: string) {
  const prefix = "Message Type: INCOMING_REVIEW_REPLAY\n";
  if (!text.startsWith(prefix)) return;
  try { return record(JSON.parse(text.slice(prefix.length))); } catch { return; }
}

// DSH and Kimi keep the authenticated external_event but no externalInputView.
// Require the bus source, never a Sender line inside an agent-supplied string.
export function replayView(body: { source?: { id?: string; kind?: unknown }; type?: unknown; eventType?: unknown; text?: string }) {
  if ((body.type ?? body.eventType) !== "incoming_review_replay" || body.source?.kind !== "service" ||
      body.source.id !== "Cutex incoming review" || typeof body.text !== "string") return;
  const data = replayPayload(body.text);
  if (data && typeof data.originalInputId === "string") return { schema: REPLAY_SCHEMA, data };
}

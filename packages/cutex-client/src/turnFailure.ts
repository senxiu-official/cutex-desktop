// Terminal native error and activity.lastTurnError share this optional field.
// A new or malformed classification is never actionable as an authentication error.
const kinds = [
  "auth_invalid", "insufficient_balance", "quota", "provider_refused", "region_blocked",
  "rate_limited", "provider_busy", "network", "model_not_found", "runtime_error",
] as const;
export type TurnFailureKind = typeof kinds[number] | "unknown";

export function readTurnFailureKind(error: unknown): TurnFailureKind | null {
  if (!error || typeof error !== "object" || Array.isArray(error)) return null;
  const kind = (error as { failureKind?: unknown }).failureKind;
  if (kind == null) return null;
  return kinds.find(value => value === kind) ?? "unknown";
}

/** Exact legacy provider signals only. Arbitrary numbers in a message are not status codes. */
export function legacyTurnAccessFailure(message: unknown): "provider_refused" | "auth_invalid" | null {
  if (typeof message !== "string") return null;
  const status = /^(?:unexpected status|API Error:) (401|403)\b/i.exec(message)?.[1];
  if (status === "403") return "provider_refused";
  return status === "401" || /\bINVALID_API_KEY\b/i.test(message) ? "auth_invalid" : null;
}

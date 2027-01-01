import { writeOnlyApiKey } from "../shared/claudeAccounts";
import { domesticPresets, gatewayAddress, keyFailures, type KeyCheck, type KeyCheckRequest, type LoginHints } from "../shared/firstChat";

export function loginHintsOf(value: unknown): LoginHints | null {
  const v = value as Partial<LoginHints> | null;
  if (!v || typeof v !== "object") return null;
  return {
    codexAuthPresent: v.codexAuthPresent === true,
    claudeCredentialsPresent: v.claudeCredentialsPresent === true,
    openaiApiKeyPresent: v.openaiApiKeyPresent === true,
    anthropicApiKeyPresent: v.anthropicApiKeyPresent === true,
  };
}

export function checkBody(input: KeyCheckRequest): KeyCheckRequest & { publicGatewayOnly?: true } {
  const { preset, apiKey, baseUrl, confirmSend } = input;
  if (confirmSend !== true || ![...domesticPresets, "openai", "anthropic", "custom"].includes(preset)) throw new Error("invalid key check");
  const url = typeof baseUrl === "string" && gatewayAddress(baseUrl);
  if (preset === "custom" ? !url : baseUrl !== undefined) throw new Error("invalid key check address");
  // Earlier v2 daemons reject unknown fields before contacting a provider.
  // Require that behavior for custom checks. Never retry without the guard.
  return { preset, apiKey: writeOnlyApiKey(apiKey), confirmSend, ...(url ? { baseUrl: url, publicGatewayOnly: true as const } : {}) };
}

export function checkResult(value: unknown): KeyCheck {
  const v = value as Partial<KeyCheck> | null;
  const b = v?.balance;
  const amount = typeof b?.amount === "string" && /^-?\d{1,24}(?:\.\d{1,16})?$/.test(b.amount) ? b.amount : undefined;
  const currency = typeof b?.currency === "string" && /^[A-Z]{3}$/.test(b.currency) ? b.currency : undefined;
  return {
    status: v?.status === "ok" || v?.status === "failed" ? v.status : "unknown",
    failureKind: v?.failureKind === null ? null : keyFailures.find(f => f === v?.failureKind) ?? "unknown",
    connection: v?.connection === "verified" || v?.connection === "rejected" ? v.connection : "unknown",
    responses: v?.responses === "supported" || v?.responses === "unsupported" || v?.responses === "not_applicable" ? v.responses : "unknown",
    balance: b?.status === "available" && amount ? { status: "available", amount, ...(currency ? { currency } : {}) }
      : { status: b?.status === "unavailable" ? "unavailable" : "unknown" },
    retryable: v?.retryable === true,
  };
}

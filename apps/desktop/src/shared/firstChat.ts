/** Owner-only first-run probes. No secret or backend prose in either response. */
export const LOGIN_HINTS = "profile-login-hints";
export const CHECK_KEY = "profile-key-check-v2";
export interface LoginHints {
  codexAuthPresent: boolean;
  claudeCredentialsPresent: boolean;
  openaiApiKeyPresent: boolean;
  anthropicApiKeyPresent: boolean;
}

export const domesticPresets = ["deepseek", "moonshot-cn", "zhipu-api", "qwen"] as const;
export type DomesticPreset = typeof domesticPresets[number];
export type KeyPreset = DomesticPreset | "openai" | "anthropic" | "custom";
export interface KeyCheckRequest {
  preset: KeyPreset;
  apiKey: string;
  baseUrl?: string;
  confirmSend: true;
}

export const keyFailures = ["key_invalid", "permission_denied", "insufficient_balance", "region_blocked",
  "quota_exceeded", "rate_limited", "provider_busy", "network_unreachable", "timeout", "gateway_not_responses_compatible", "unknown"] as const;
export type KeyFailure = typeof keyFailures[number];
export interface KeyCheck {
  status: "ok" | "failed" | "unknown";
  failureKind: KeyFailure | null;
  connection: "verified" | "rejected" | "unknown";
  responses: "supported" | "unsupported" | "unknown" | "not_applicable";
  balance: { status: "available" | "unavailable" | "unknown"; amount?: string; currency?: string };
  retryable: boolean;
  /** The host could not enforce a public destination on this connection. */
  gatewayRestricted?: true;
  /** An older backend rejected the field that requires the public-only check. */
  gatewayUpgradeRequired?: true;
}

// WHATWG URL canonicalizes decimal/octal IPv4 and compressed IPv6 first.
// This is an early UI/IPC check. Only the host can validate and pin DNS.
function publicHost(hostname: string): boolean {
  if (hostname.startsWith("[")) {
    const parts = hostname.slice(1, -1).split(":");
    const a = parseInt(parts[0] || "0", 16);
    const b = parseInt(parts[1] || "0", 16);
    return a >= 0x2000 && a < 0x4000 && a !== 0x2002 &&
      !(a === 0x2001 && (b < 0x200 || b === 0xdb8)) && !(a === 0x3fff && b < 0x1000);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    const [a = 0, b = 0, c = 0] = hostname.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  const host = hostname.replace(/\.$/, "");
  return host.includes(".") && host.split(".").every(Boolean) &&
    !/(^|\.)(localhost|local|lan|internal|localdomain|home\.arpa|onion)$/.test(host);
}

/** First-run gateway verification only. Explicit local profiles use Settings. */
export function gatewayAddress(input: string): string | null {
  if (input.length > 2048 || !/^https:\/\/[^/]/i.test(input) || /[?#@\s\\]/.test(input) ||
      Array.from(input).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(input);
    if (url.username || url.password || url.port === "0" || !publicHost(url.hostname)) return null;
    return url.href.replace(/\/+$/, "");
  } catch { return null; }
}

export function candidateModels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string" &&
    item.length > 0 && item.length <= 256 && !/[\s\u0000-\u001f\u007f]/.test(item)))].slice(0, 100);
}

import type { MessageKey } from "../i18n";

export function credentialFailureKey(error: unknown): MessageKey | null {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  const raw = error instanceof Error ? error.message : error;
  const message = typeof raw === "string" ? raw.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, "") : raw;
  if (code === "claude_account_kind_mismatch" || message === "claude_account_kind_mismatch") return "claude-accounts.refusal.kindMismatch";
  return code === "credential_request_failed" || message === "credential_request_failed" || message === "credential request failed"
    ? "credential.error.requestFailed" : null;
}

export function credentialFailureText(error: unknown, t: (key: MessageKey) => string): string | null {
  const key = credentialFailureKey(error);
  return key ? t(key) : null;
}

/** Instructions for the desktop that tried to store the credential. */
export function keyringUnavailableKey(platform: string | undefined): MessageKey {
  switch (platform) {
    case "linux": return "credential.keyringUnavailable.linux";
    case "darwin": return "credential.keyringUnavailable.mac";
    case "win32": return "credential.keyringUnavailable.windows";
    default: return "credential.keyringUnavailable";
  }
}

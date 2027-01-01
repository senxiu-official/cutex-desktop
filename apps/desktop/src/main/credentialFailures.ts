import { CutexApiError } from "@cutex-desktop/cutex-client";
import type { CutexRefusal, InvokeMethod, ProfileLogin } from "../shared/ipc";

const FAILURE = "credential request failed";
const FAILURE_CODE = "credential_request_failed";
const FEATURE_CODES = [
  "invalid_feature_profile", "feature_profile_limit", "feature_profile_not_found",
  "feature_profiles_unavailable", "feature_profile_control_port",
] as const;
export const CLAUDE_CREATE_CODES = ["claude_account_label_taken"] as const;
export const CLAUDE_KEY_CODES = ["claude_account_not_found", "claude_account_is_default", "claude_account_kind_mismatch"] as const;

export function credentialErrorCode(error: unknown, allowed: readonly string[]): string {
  return error instanceof CutexApiError && allowed.includes(error.code) ? error.code : FAILURE_CODE;
}

export function credentialRefusal(error: unknown, allowed: readonly string[]): CutexRefusal | null {
  if (!(error instanceof CutexApiError) || error.status >= 500) return null;
  return { code: credentialErrorCode(error, allowed), message: FAILURE };
}

/** A backend error may contain request or provider credential data anywhere in its text or details. */
export function safeCredentialInvokeError(method: InvokeMethod, args: readonly unknown[], error: unknown): Error | null {
  const first = args[0] as { apiKey?: unknown } | null | undefined;
  const second = args[1] as { apiKey?: unknown; type?: unknown } | null | undefined;
  switch (method) {
    case "checkProfileKey":
    case "setClaudeAccountKey":
      return new Error(FAILURE);
    case "createProfile":
    case "createClaudeAccount":
      return first?.apiKey !== undefined ? new Error(FAILURE) : null;
    case "patchProfile":
      return second?.apiKey !== undefined ? new Error(FAILURE) : null;
    case "profileLogin":
      return second?.type === "apiKey" || second?.apiKey !== undefined ? new Error(FAILURE) : null;
    case "createFeatureProfile":
    case "patchFeatureProfile":
    case "testFeatureProfile": {
      if (method === "patchFeatureProfile" && second?.apiKey === undefined) return null;
      const code = credentialErrorCode(error, FEATURE_CODES);
      return new Error(code === FAILURE_CODE ? FAILURE : `${code}: ${FAILURE}`);
    }
    default:
      return null;
  }
}

/** API-key login records can be fetched again after the write has completed. */
export function publicProfileLogin(login: ProfileLogin, apiKeyRequest = false): ProfileLogin {
  if (!apiKeyRequest && login.type !== "apiKey") return login;
  const { loginId, profileId, status, startedAt, expiresAt, finishedAt } = login;
  return { loginId, profileId, type: "apiKey", status, startedAt, expiresAt, finishedAt, authUrl: null, error: null, warning: null };
}

// Copy a profile to another host (cutex `profile-transfer`): host A's `POST /v2/profiles/{p}/export`,
// then host B's `POST /v2/profiles/import`, both from main. The bundle (which may hold an API key) only
// lives in this function's locals: it is never logged, never put in an error, never sent to the
// renderer. The result and the error log use the same fixed descriptions for known failures.
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { credentialErrorCode } from "./credentialFailures";
import {
  parseTransferWarnings,
  type ProfileCredentialKind,
  type ProfileTransferRequest,
  type ProfileTransferResult,
  type ProfileTransferStage,
} from "../shared/profileTransfer";

export interface ExportReply {
  bundle?: unknown;
  credentialsIncluded?: boolean;
  credentialKind?: string;
}

export interface ImportReply {
  profile?: { id?: unknown; name?: unknown };
  credentialsCopied?: boolean;
  credentialKind?: string;
  warnings?: unknown;
}

export interface TransferEndpoints {
  exportBundle(profile: string, includeCredentials: boolean): Promise<ExportReply>;
  importBundle(bundle: unknown, name: string): Promise<ImportReply>;
}

export type TransferLog = (record: { source: string; message: string; [key: string]: unknown }) => void;

const KINDS: readonly ProfileCredentialKind[] = ["apiKey", "chatgpt", "claude", "none"];
const kindOf = (value: unknown): ProfileCredentialKind => (KINDS.includes(value as ProfileCredentialKind) ? (value as ProfileCredentialKind) : "none");

const TRANSFER_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  invalid_request: "The host rejected the profile copy request.",
  unsupported_bundle: "The target host does not support this profile bundle.",
  profile_name_conflict: "A profile with this name already exists on the target host.",
  profile_not_found: "The source profile is no longer available.",
  profile_store_unavailable: "The host could not open its profile store.",
  credentials_loopback_only: "Copy credentials using a local or SSH connection.",
};
const TRANSFER_FAILURE_CODES = Object.keys(TRANSFER_FAILURE_MESSAGES);

function reduce(error: unknown): { code: string; message: string; status?: number } {
  if (error instanceof CutexApiError) {
    const code = credentialErrorCode(error, TRANSFER_FAILURE_CODES);
    return { code, message: TRANSFER_FAILURE_MESSAGES[code] ?? "The host could not copy the profile.", status: error.status };
  }
  if (error instanceof Error && error.name === "CutexUnreachableError") return { code: "unreachable", message: "The host could not be reached." };
  return { code: "error", message: "The host could not copy the profile." };
}

export async function transferProfile(
  request: ProfileTransferRequest,
  source: Pick<TransferEndpoints, "exportBundle">,
  target: Pick<TransferEndpoints, "importBundle">,
  log: TransferLog,
): Promise<ProfileTransferResult> {
  const fail = (stage: ProfileTransferStage, error: { code: string; message: string; status?: number }): ProfileTransferResult => {
    log({ source: "profile-transfer", stage, sourceHostId: request.sourceHostId, targetHostId: request.targetHostId, code: error.code, status: error.status, message: error.message });
    return { ok: false, stage, error };
  };
  let exported: ExportReply | null = null;
  try {
    exported = await source.exportBundle(request.profile, request.includeApiKey === true);
  } catch (error) {
    return fail("export", reduce(error));
  }
  let bundle: unknown = exported?.bundle;
  exported = null;
  if (!bundle || typeof bundle !== "object") return fail("export", { code: "bad_bundle", message: "the source host answered without a profile bundle" });
  try {
    const reply = await target.importBundle(bundle, request.name.trim());
    bundle = null;
    const id = typeof reply?.profile?.id === "string" ? reply.profile.id : "";
    const name = typeof reply?.profile?.name === "string" ? reply.profile.name : request.name.trim();
    return {
      ok: true,
      profile: { id, name },
      credentialKind: kindOf(reply?.credentialKind),
      credentialsCopied: reply?.credentialsCopied === true,
      warnings: parseTransferWarnings(reply?.warnings),
    };
  } catch (error) {
    return fail("import", reduce(error));
  } finally {
    bundle = null;
  }
}

/** Request shape check (IPC input: untrusted renderer). */
export function checkTransferRequest(request: unknown): ProfileTransferRequest | string {
  const r = request as Partial<ProfileTransferRequest> | null;
  if (!r || typeof r !== "object") return "bad request";
  for (const key of ["sourceHostId", "profile", "targetHostId", "name"] as const) {
    const v = r[key];
    if (typeof v !== "string" || !v.trim() || v.length > 256) return `bad ${key}`;
  }
  if (r.sourceHostId === r.targetHostId) return "source and target are the same host";
  return { sourceHostId: r.sourceHostId!, profile: r.profile!, targetHostId: r.targetHostId!, name: r.name!.trim(), includeApiKey: r.includeApiKey === true };
}

import { CutexApiError } from "@cutex-desktop/cutex-client";
import type { CutexRefusal, ProfileDetail, ProfileItem } from "../shared/ipc";
import { accessRefusalDetailsOf } from "../shared/users";
import { withProfileIsolation } from "./profileIsolation";

/**
 * A 4xx cutex error as a refusal the renderer can explain. Thrown errors lose their code and
 * details over IPC, so mutations whose refusals the UI shows return this instead.
 */
export function refusalOf(error: unknown): CutexRefusal | null {
  if (!(error instanceof CutexApiError) || error.status >= 500) return null;
  const details = error.details as { sessions?: unknown } | unknown[] | null | undefined;
  const raw = Array.isArray(details) ? details : Array.isArray(details?.sessions) ? (details.sessions as unknown[]) : null;
  const sessions = raw?.map((x): NonNullable<CutexRefusal["sessions"]>[number] => {
    // variant_in_use lists bare ids.
    if (typeof x === "string") return { cutexSessionId: x, displayName: x };
    const r = x as Record<string, unknown>;
    const id = String(r.cutexSessionId ?? r.cutex_session_id ?? r.id ?? "");
    const ref = { cutexSessionId: id, displayName: String(r.displayName ?? r.display_name ?? id) };
    // profile_in_use also counts archived agents (`lifecycle: "retired"`).
    return r.lifecycle === "active" || r.lifecycle === "retired" ? { ...ref, lifecycle: r.lifecycle } : ref;
  });
  const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
  const forkReferences = !Array.isArray(details) && (details as { nativeForkReferences?: unknown } | null | undefined)?.nativeForkReferences === true;
  // owner_local_only / device_scope_denied / …: the action / scope the UI explains.
  const access = accessRefusalDetailsOf(error.code, error.details);
  const count = !Array.isArray(details) && typeof (details as { count?: unknown } | null | undefined)?.count === "number" ? (details as { count: number }).count : undefined;
  return { code: error.code, message, ...(sessions ? { sessions } : {}), ...(forkReferences ? { forkReferences } : {}), ...(access ? { access } : {}), ...(count !== undefined ? { count } : {}) };
}

/**
 * A publish refusal: the 4xx refusals, and the full store — cutex answers `507 artifact_quota_exceeded` (Insufficient
 * Storage), which the general 5xx rule would throw, losing the code the publish form explains (成果库已满 + 调整成果库上限).
 * Any other 5xx still throws.
 */
export function artifactPublishRefusalOf(error: unknown): CutexRefusal | null {
  if (error instanceof CutexApiError && error.status === 507 && error.code === "artifact_quota_exceeded") {
    const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
    return { code: error.code, message };
  }
  return refusalOf(error);
}

/** `cutex/access/changed` data → its `changedAt` (null when absent / malformed). */
export function changedAtOf(detail: unknown): string | null {
  const at = (detail as { changedAt?: unknown } | null | undefined)?.changedAt;
  return typeof at === "string" && at.length <= 64 ? at : null;
}

export function changedOf(v: unknown): { changed: number } {
  const n = (v as { changed?: unknown } | null)?.changed;
  return { changed: typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0 };
}

/** Older hosts can return saved endpoints with credentials embedded in the URL. */
function publicProfileUrl(value: string | null): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname) return null;
    if (!url.username && !url.password && !value.includes("?") && !value.includes("#")) return value;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

export function publicProfileItem<T extends ProfileItem>(profile: T): T {
  const result = { ...profile };
  if (result.baseUrl !== undefined) result.baseUrl = publicProfileUrl(result.baseUrl);
  if (Array.isArray(result.providerInterfaces)) {
    result.providerInterfaces = result.providerInterfaces.map(row => ({
      ...row,
      baseUrl: publicProfileUrl(row.baseUrl),
      ...(row.baseUrlDefault !== undefined ? { baseUrlDefault: publicProfileUrl(row.baseUrlDefault) } : {}),
    }));
  }
  return result;
}

/** Profile routes answer `{ profile }`; tolerate a bare ProfileDetail too. */
export function profileOf(r: { profile?: ProfileDetail } | ProfileDetail): ProfileDetail {
  const wrapped = (r as { profile?: ProfileDetail }).profile;
  const profile = wrapped && typeof wrapped === "object" ? wrapped : (r as ProfileDetail);
  const result = publicProfileItem(profile);
  const config = profile.detail?.config;
  if (config?.providerBaseUrl !== undefined) {
    result.detail = { ...profile.detail, config: { ...config, providerBaseUrl: publicProfileUrl(config.providerBaseUrl) } };
  }
  return withProfileIsolation(result);
}

/** `GET /v2/peers` answered by cutex itself that the route does not exist (404 / 405 `route_not_found`,
 *  405 `method_not_allowed`): a host without cross-host (older cutex). Any other 404 / 405 (a proxy's page, an empty body, a
 *  gateway's own code) proves nothing about the host: a failed read. */
export function peersApiAbsent(error: unknown): boolean {
  if (!(error instanceof CutexApiError) || error.proxyLike) return false;
  return (error.status === 404 || error.status === 405) && (error.code === "route_not_found" || (error.status === 405 && error.code === "method_not_allowed"));
}

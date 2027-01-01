// 项目可用 Profile (cutex `project-profile-scope-v1`, owner 2026-12-15; contract
// .claude/reports/project-profile-scope-contract-20261215.md): a project keeps a list of Profile IDs its members may use
// (empty: no limit) and an optional default. Owner only, on the project's host: GET / PUT
// /v2/projects/{projectId}/profile-scope (the whole setting, revision-checked). The owner may still pick a Profile outside
// the list for one member (create, replace, cutex/session/profile/switch); such members are listed in
// `outOfScopeMemberSessionIds` and the desktop tags them. IDs resolve against the host's own Profile list; an ID no
// longer there stays visible by its ID and can be removed. Pure.

export const PROJECT_PROFILE_SCOPE_FEATURE = "project-profile-scope-v1";
/** A Director's / operator's create or replace with a Profile outside the list. */
export const PROFILE_OUT_OF_SCOPE_CODE = "project_profile_out_of_scope";
/** The setting changed on the host since it was read: read again, then save. */
export const PROFILE_SCOPE_CONFLICT_CODE = "project_profile_scope_revision_conflict";

// 极速 by account (cutex `project-profile-ultrafast-policy-v1`, wire name projectProfileUltrafastPolicyV1, owner
// 2026-12-21): the same GET / PUT carries `ultrafastPolicies`, profile ID → policy. A missing key follows the project's
// `allow_director_ultrafast` (false: never, true: director_optional). A write sends the whole map (omitted: kept, `{}`:
// cleared); only accounts the list allows (all of them without a limit). `always` turns 极速 on for the account's members
// where the model offers it, and the Director cannot turn it off.
export const PROJECT_PROFILE_ULTRAFAST_FEATURE = "project-profile-ultrafast-policy-v1";
export const ULTRAFAST_POLICIES = ["never", "director_optional", "always"] as const;
export type UltrafastPolicy = (typeof ULTRAFAST_POLICIES)[number];
export const isUltrafastPolicy = (v: unknown): v is UltrafastPolicy => typeof v === "string" && (ULTRAFAST_POLICIES as readonly string[]).includes(v);
/** The policy an account without its own follows (the project's 允许 Chief Maid 开极速). */
export const projectUltrafastPolicy = (allowDirectorUltrafast: boolean): UltrafastPolicy => (allowDirectorUltrafast ? "director_optional" : "never");

/**
 * A member create / replace / settings / start receipt's top-level `ultrafastPolicy` (sent when the account's policy is
 * `always`): whether 极速 was turned on, and why not (`service_tier_unavailable`: the model does not offer it;
 * `service_tier_unverified`: its tiers could not be read; `service_tier_update_unconfirmed`: the thread's update was not
 * confirmed; any other code is shown as it came).
 */
export interface UltrafastReceipt {
  /** A policy cutex may add later stays its raw text. */
  policy: string;
  source: "project" | "profile" | string;
  applied: boolean;
  reason: string | null;
}
export function readUltrafastReceipt(v: unknown): UltrafastReceipt | null {
  if (!isRecord(v) || typeof v.policy !== "string" || typeof v.applied !== "boolean") return null;
  return { policy: v.policy, source: typeof v.source === "string" ? v.source : "project", applied: v.applied, reason: typeof v.reason === "string" && v.reason ? v.reason : null };
}

const ACTION_RECEIPT_SCHEMA = "cutex.tool-action-receipt.v1";
/**
 * The receipt a cutex tool call's result carries: on the result itself (a call answered at once), or inside the call's
 * own action receipt (`cutex.tool-action-receipt.v1`, completed: an agent_create answered later, or action_status asked
 * about a call) — only when the envelope is for this call (its tool and action_id; action_status: the ones it asked about).
 */
export function ultrafastReceiptOfCall(tool: string, args: Record<string, unknown>, result: Record<string, unknown> | null | undefined): UltrafastReceipt | null {
  if (!result) return null;
  const direct = readUltrafastReceipt(result.ultrafastPolicy);
  if (direct) return direct;
  if (result.schema !== ACTION_RECEIPT_SCHEMA || result.ok !== true || result.status !== "completed" || !isRecord(result.result)) return null;
  const wantTool = tool === "action_status" ? args.tool : tool;
  if (typeof wantTool !== "string" || result.tool !== wantTool || typeof result.action_id !== "string" || !result.action_id) return null;
  const wantId = args.action_id;
  if (typeof wantId === "string" && wantId) {
    if (result.action_id !== wantId) return null;
  } else {
    // agent_create may leave action_id out and cutex fills it in: the call's own envelope, whose result carries the same id.
    // action_status always names the call it asks about.
    if (tool !== "agent_create" || result.result.action_id !== result.action_id) return null;
  }
  return readUltrafastReceipt(result.result.ultrafastPolicy);
}

export interface ProjectProfileScope {
  revision: number;
  /** Empty: every Profile of the host may be used. */
  allowedProfileIds: string[];
  defaultProfileId: string | null;
  /** Members whose current Profile is outside the list (only while the list is not empty). */
  outOfScopeMemberSessionIds: string[];
  /** Profile ID → its 极速 policy (a policy cutex may add later stays its raw text); missing: the project's. Empty without the capability. */
  ultrafastPolicies?: Record<string, string>;
}

export interface ProjectProfileScopeWrite {
  expectedRevision: number;
  allowedProfileIds: string[];
  defaultProfileId: string | null;
  /** The whole map (only to a host with the ultrafast capability); left out: the host keeps its own. */
  ultrafastPolicies?: Record<string, UltrafastPolicy>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const ids = (v: unknown): string[] | null => (v === undefined || v === null ? [] : Array.isArray(v) && v.every((x) => typeof x === "string") ? [...new Set(v as string[])] : null);

/** The host's view (missing fields: their defaults); null when it cannot be read. */
export function readProjectProfileScope(v: unknown): ProjectProfileScope | null {
  if (!isRecord(v)) return null;
  const revision = v.revision === undefined ? 0 : v.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) return null;
  const allowed = ids(v.allowedProfileIds);
  const out = ids(v.outOfScopeMemberSessionIds);
  const def = v.defaultProfileId === undefined || v.defaultProfileId === null ? null : typeof v.defaultProfileId === "string" ? v.defaultProfileId : undefined;
  const policies = v.ultrafastPolicies === undefined || v.ultrafastPolicies === null ? {} : isRecord(v.ultrafastPolicies) && Object.values(v.ultrafastPolicies).every((x) => typeof x === "string") ? { ...(v.ultrafastPolicies as Record<string, string>) } : null;
  if (!allowed || !out || def === undefined || !policies) return null;
  return { revision, allowedProfileIds: allowed, defaultProfileId: def, outOfScopeMemberSessionIds: out, ultrafastPolicies: policies };
}

/** A write as main sends it (checked values only), or null. */
export function checkProjectProfileScopeWrite(v: unknown): ProjectProfileScopeWrite | null {
  if (!isRecord(v)) return null;
  const rev = v.expectedRevision;
  if (typeof rev !== "number" || !Number.isInteger(rev) || rev < 0) return null;
  const allowed = ids(v.allowedProfileIds);
  if (!allowed || allowed.length > 500 || allowed.some((id) => !id || id.length > 200)) return null;
  const def = v.defaultProfileId ?? null;
  if (def !== null && (typeof def !== "string" || !def || def.length > 200)) return null;
  const write: ProjectProfileScopeWrite = { expectedRevision: rev, allowedProfileIds: allowed, defaultProfileId: def };
  if (v.ultrafastPolicies !== undefined) {
    const map = v.ultrafastPolicies;
    if (!isRecord(map)) return null;
    const entries = Object.entries(map);
    if (entries.length > 500 || entries.some(([id, p]) => !id || id.length > 200 || !isUltrafastPolicy(p))) return null;
    write.ultrafastPolicies = Object.fromEntries(entries) as Record<string, UltrafastPolicy>;
  }
  return write;
}

/** Whether a Profile may be used in the project by the list (the owner may still pick it for one member). */
export function profileInScope(scope: Pick<ProjectProfileScope, "allowedProfileIds"> | null | undefined, profileId: string | null | undefined): boolean {
  if (!scope || scope.allowedProfileIds.length === 0) return true;
  return !!profileId && scope.allowedProfileIds.includes(profileId);
}

/** The save is allowed: a default must come from a non-empty list. */
export function scopeDefaultValid(allowedProfileIds: readonly string[], defaultProfileId: string | null): boolean {
  return defaultProfileId === null || allowedProfileIds.length === 0 || allowedProfileIds.includes(defaultProfileId);
}

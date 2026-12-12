// Mention grants v1 (owner-approved design 2026-11-28; contract `.claude/reports/mention-grants-contract-20261128.md`):
// when the owner @-mentions (or pastes, on its own, a cutex link to) an agent or an artifact the recipient cannot
// reach, the message carries a grant. Wire types, bounds and the checks main applies to what the renderer sends and to
// what a host answers. Everything here is behind the management feature `mention-grants-v1`; without it nothing of this
// is ever sent and the composer behaves as before. Pure (no I/O); tested in test/mentionGrantsWire.test.ts.

/** The management feature a host advertises when submit, read enforcement, list / revoke and durable receipts work. */
export const MENTION_GRANTS_FEATURE = "mention-grants-v1";
/** At most this many intents in one message. */
export const MENTION_GRANTS_MAX_INTENTS = 32;
/** A list page holds at most this many rows. */
export const MENTION_GRANTS_PAGE = 100;

export interface GrantAgent { hostId: string; sessionId: string }
export type GrantResource =
  | { kind: "agent"; agent: GrantAgent }
  | { kind: "artifact"; hostId: string; artifactId: string; version: number };
export type GrantRight = "see" | "read" | "message" | "delegate";
export type GrantDuration = "untilRevoked" | "24h" | "7d" | "30d";
export const GRANT_DURATIONS: readonly GrantDuration[] = ["24h", "7d", "30d", "untilRevoked"];
const RIGHT_ORDER: readonly GrantRight[] = ["see", "read", "message", "delegate"];

export interface GrantIntent { chipId: string; recipient: GrantAgent; resource: GrantResource; rights: GrantRight[]; duration: GrantDuration }
export interface MentionGrantsSubmit { version: 1; items: { intent: GrantIntent; preparationId?: string }[] }
export type GrantIssuer = { kind: "owner"; hostId: string } | { kind: "agent"; agent: GrantAgent; projectId: string };
export type GrantState = "pending" | "active" | "expired" | "revoked";
export interface Grant {
  grantId: string; parentId: string | null; depth: 0 | 1; revision: number;
  recipient: GrantAgent; resource: GrantResource; rights: GrantRight[];
  issuer: GrantIssuer; createdAt: string; expiresAt: string | null; revokedAt: string | null;
  originMessageId: string; state: GrantState; sync: "confirmed" | "pending"; childCount: number;
}
export interface GrantPage { items: Grant[]; nextCursor: string | null }
/** `POST /v2/mention-grants/resolve`: a pure preview of one chip. */
export interface GrantPreview {
  recipient: GrantAgent; resource: GrantResource; label: string;
  existingRights: GrantRight[]; allowedRights: GrantRight[];
  state: "ready" | "offline" | "unsupported" | "denied";
  needsOwnerConnection: boolean;
}
export interface GrantPreparation { preparationId: string; digest: string; expiresAt: string }
export interface GrantReceipt { messageId: string; state: "pending" | "accepted" | "failed"; grantIds: string[]; errors?: MentionGrantError[] }
export interface GrantRevokeResult { grant: Grant; pendingPeers: number }

export const MENTION_GRANT_ERROR_CODES = [
  "ownerRequired", "roleChanged", "targetOutsideManagement", "peerPolicyDenied", "scopeEscalation",
  "resourceNotFound", "grantNotFound", "invalidIntent", "unsupportedSendShape",
  "staleRevision", "actionConflict", "grantRevoked", "grantExpired", "featureUnsupported",
  "peerUnavailable", "receiptPending",
  // r305 hosts: a prepared remote check expired / the send was cut off before delivery (409); the host could not record
  // the grant (503, retryable).
  "preparationExpired", "dispatchInterrupted", "persistenceUnavailable",
] as const;
export type MentionGrantErrorCode = typeof MENTION_GRANT_ERROR_CODES[number];
/** `{code, retryable, chipId?, messageId?}`; `code` outside the list stays as the host sent it (shown as a generic failure). */
/** `reasonCode`: why an invalidIntent (cutex error.details.reasonCode — invalidFields / targetHostMismatch /
 *  invalidArtifactLocator; absent on older hosts). */
/** r323+: `cause` the host's underlying code (peer_unreachable, sqlite:14 …), `peerHostId` the other host, `remoteStatus` its HTTP status. */
export interface MentionGrantError { code: string; retryable: boolean; status?: number; chipId?: string; messageId?: string; reasonCode?: string; cause?: string; peerHostId?: string; remoteStatus?: number }
export type MentionGrantAnswer<T> = { ok: true; value: T } | { ok: false; error: MentionGrantError };

/** A send the host refused for a mention grant: main throws `Error(MENTION_GRANT_FAILURE + JSON)`, the renderer reads it back. */
export const MENTION_GRANT_FAILURE = "mention_grant_failed:";

// ---------- checks ----------

// eslint-disable-next-line no-control-regex -- ids: no whitespace or control characters
const ID = /^[^\s\u0000-\u001f\u007f]{1,200}$/;
const str = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === "string" && v.length <= 64 && !Number.isNaN(Date.parse(v));

export function asGrantAgent(v: unknown): GrantAgent | null {
  return isObj(v) && str(v.hostId) && ID.test(v.hostId) && str(v.sessionId) && ID.test(v.sessionId) ? { hostId: v.hostId, sessionId: v.sessionId } : null;
}
export function asGrantResource(v: unknown): GrantResource | null {
  if (!isObj(v)) return null;
  if (v.kind === "agent") { const agent = asGrantAgent(v.agent); return agent ? { kind: "agent", agent } : null; }
  if (v.kind === "artifact" && str(v.hostId) && ID.test(v.hostId) && str(v.artifactId) && /^af-[0-9a-f]{32}$/.test(v.artifactId)
    && Number.isSafeInteger(v.version) && (v.version as number) > 0) return { kind: "artifact", hostId: v.hostId, artifactId: v.artifactId, version: v.version as number };
  return null;
}
const isRight = (v: unknown): v is GrantRight => typeof v === "string" && (RIGHT_ORDER as readonly string[]).includes(v);
const isDuration = (v: unknown): v is GrantDuration => typeof v === "string" && (GRANT_DURATIONS as readonly string[]).includes(v);

/**
 * The rights a chip of this kind may carry: an artifact exactly `read`; an agent `see` plus optionally `message` and /
 * or `delegate` — deduplicated and sorted, as the host normalises them. null = not a valid set for that resource.
 */
export function normalizeRights(kind: GrantResource["kind"], rights: readonly unknown[]): GrantRight[] | null {
  if (!rights.every(isRight)) return null;
  const set = new Set(rights as GrantRight[]);
  if (kind === "artifact") return set.size === 1 && set.has("read") ? ["read"] : null;
  if (set.has("read") || !set.has("see")) return null;
  return RIGHT_ORDER.filter(right => set.has(right));
}

export function asGrantIntent(v: unknown): GrantIntent | null {
  if (!isObj(v) || !str(v.chipId, 128) || !Array.isArray(v.rights) || !isDuration(v.duration)) return null;
  const recipient = asGrantAgent(v.recipient), resource = asGrantResource(v.resource);
  const rights = resource ? normalizeRights(resource.kind, v.rights) : null;
  if (!recipient || !resource || !rights) return null;
  // Granting an agent access to itself is not a grant.
  if (resource.kind === "agent" && resource.agent.hostId === recipient.hostId && resource.agent.sessionId === recipient.sessionId) return null;
  return { chipId: v.chipId, recipient, resource, rights, duration: v.duration };
}

/** Main's check of what the renderer asks to send (bounded, each intent valid, chip ids distinct). */
export function asMentionGrantsSubmit(v: unknown): MentionGrantsSubmit | null {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.items) || v.items.length === 0 || v.items.length > MENTION_GRANTS_MAX_INTENTS) return null;
  const items: MentionGrantsSubmit["items"] = [];
  const chips = new Set<string>();
  for (const raw of v.items) {
    if (!isObj(raw)) return null;
    const intent = asGrantIntent(raw.intent);
    if (!intent || chips.has(intent.chipId)) return null;
    if (raw.preparationId !== undefined && !str(raw.preparationId, 200)) return null;
    chips.add(intent.chipId);
    items.push(raw.preparationId === undefined ? { intent } : { intent, preparationId: raw.preparationId as string });
  }
  return { version: 1, items };
}

function asIssuer(v: unknown): GrantIssuer | null {
  if (!isObj(v)) return null;
  if (v.kind === "owner" && str(v.hostId)) return { kind: "owner", hostId: v.hostId };
  const agent = v.kind === "agent" ? asGrantAgent(v.agent) : null;
  return agent && str(v.projectId) ? { kind: "agent", agent, projectId: v.projectId } : null;
}

export function asGrant(v: unknown): Grant | null {
  if (!isObj(v) || !str(v.grantId) || (v.parentId !== null && !str(v.parentId)) || (v.depth !== 0 && v.depth !== 1)
    || !Number.isSafeInteger(v.revision) || !Array.isArray(v.rights) || !isTime(v.createdAt)
    || (v.expiresAt !== null && !isTime(v.expiresAt)) || (v.revokedAt !== null && !isTime(v.revokedAt))
    || !str(v.originMessageId) || !["pending", "active", "expired", "revoked"].includes(v.state as string)
    || (v.sync !== "confirmed" && v.sync !== "pending") || !Number.isSafeInteger(v.childCount) || (v.childCount as number) < 0) return null;
  const recipient = asGrantAgent(v.recipient), resource = asGrantResource(v.resource), issuer = asIssuer(v.issuer);
  const rights = v.rights.every(isRight) ? RIGHT_ORDER.filter(r => (v.rights as unknown[]).includes(r)) : null;
  if (!recipient || !resource || !issuer || !rights?.length) return null;
  return {
    grantId: v.grantId, parentId: v.parentId as string | null, depth: v.depth, revision: v.revision as number,
    recipient, resource, rights, issuer, createdAt: v.createdAt, expiresAt: v.expiresAt as string | null,
    revokedAt: v.revokedAt as string | null, originMessageId: v.originMessageId, state: v.state as GrantState,
    sync: v.sync, childCount: v.childCount as number,
  };
}

export function asGrantPage(v: unknown): GrantPage | null {
  if (!isObj(v) || !Array.isArray(v.items) || v.items.length > MENTION_GRANTS_PAGE || (v.nextCursor !== null && v.nextCursor !== undefined && !str(v.nextCursor, 1000))) return null;
  const items = v.items.map(asGrant);
  return items.every((g): g is Grant => !!g) ? { items, nextCursor: (v.nextCursor as string | undefined) ?? null } : null;
}

export function asGrantPreview(v: unknown): GrantPreview | null {
  if (!isObj(v) || !Array.isArray(v.existingRights) || !Array.isArray(v.allowedRights) || typeof v.label !== "string"
    || !["ready", "offline", "unsupported", "denied"].includes(v.state as string)) return null;
  const recipient = asGrantAgent(v.recipient), resource = asGrantResource(v.resource);
  if (!recipient || !resource || !v.existingRights.every(isRight) || !v.allowedRights.every(isRight)) return null;
  return {
    recipient, resource, label: v.label.slice(0, 200),
    existingRights: RIGHT_ORDER.filter(r => (v.existingRights as unknown[]).includes(r)),
    allowedRights: RIGHT_ORDER.filter(r => (v.allowedRights as unknown[]).includes(r)),
    state: v.state as GrantPreview["state"], needsOwnerConnection: v.needsOwnerConnection === true,
  };
}

export function asGrantPreparation(v: unknown): GrantPreparation | null {
  return isObj(v) && str(v.preparationId) && str(v.digest, 512) && isTime(v.expiresAt) ? { preparationId: v.preparationId, digest: v.digest, expiresAt: v.expiresAt } : null;
}

export function asMentionGrantError(v: unknown, status?: number): MentionGrantError | null {
  if (!isObj(v) || !str(v.code, 64) || !/^[A-Za-z][\w]{0,63}$/.test(v.code)) return null;
  return {
    code: v.code, retryable: v.retryable === true,
    ...(status !== undefined ? { status } : {}),
    ...(str(v.chipId, 128) ? { chipId: v.chipId } : {}),
    ...(str(v.messageId, 200) ? { messageId: v.messageId } : {}),
    ...(str(v.reasonCode, 64) && /^[A-Za-z][\w]{0,63}$/.test(v.reasonCode) ? { reasonCode: v.reasonCode } : {}),
    ...(str(v.cause, 64) && /^[A-Za-z][\w:.-]{0,63}$/.test(v.cause) ? { cause: v.cause } : {}),
    ...(str(v.peerHostId) && ID.test(v.peerHostId) ? { peerHostId: v.peerHostId } : {}),
    ...(Number.isSafeInteger(v.remoteStatus) && (v.remoteStatus as number) >= 100 && (v.remoteStatus as number) < 600 ? { remoteStatus: v.remoteStatus as number } : {}),
  };
}

export function asGrantReceipt(v: unknown): GrantReceipt | null {
  if (!isObj(v) || !str(v.messageId) || !["pending", "accepted", "failed"].includes(v.state as string) || !Array.isArray(v.grantIds)
    || v.grantIds.length > MENTION_GRANTS_MAX_INTENTS * 2 || !v.grantIds.every(id => str(id))) return null;
  const errors = Array.isArray(v.errors) ? v.errors.slice(0, MENTION_GRANTS_MAX_INTENTS).map(e => asMentionGrantError(e)).filter((e): e is MentionGrantError => !!e) : [];
  return { messageId: v.messageId, state: v.state as GrantReceipt["state"], grantIds: v.grantIds as string[], ...(errors.length ? { errors } : {}) };
}

export function asGrantRevokeResult(v: unknown): GrantRevokeResult | null {
  const grant = isObj(v) ? asGrant(v.grant) : null;
  return grant && isObj(v) && Number.isSafeInteger(v.pendingPeers) && (v.pendingPeers as number) >= 0 ? { grant, pendingPeers: v.pendingPeers as number } : null;
}

/** Reads a send refusal back from a thrown error's message (see MENTION_GRANT_FAILURE). */
export function mentionGrantFailureOf(error: unknown): MentionGrantError | null {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const at = message.indexOf(MENTION_GRANT_FAILURE);
  if (at < 0) return null;
  try { return asMentionGrantError(JSON.parse(message.slice(at + MENTION_GRANT_FAILURE.length))); } catch { return null; }
}

/** A stable key of the resource (one chip per resource in a draft). */
export function grantResourceKey(resource: GrantResource): string {
  return resource.kind === "agent" ? `agent:${resource.agent.hostId}/${resource.agent.sessionId}` : `artifact:${resource.hostId}/${resource.artifactId}@${resource.version}`;
}

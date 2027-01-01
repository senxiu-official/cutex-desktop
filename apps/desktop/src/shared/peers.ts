// Cross-host peers (cutex `peers-v2`, P0.1; cutex docs/PEERS.md, schema export `peers`): paired
// cutex instances delegate to `name@label`. Wire shapes of `/v2/peers*`, the `/v2/settings` `peers`
// section and the host event `cutex/peers/changed`, plus the body builders main uses so only known
// fields reach cutex (cutex validates again and rejects unknown keys). Root credential only; writes
// are loopback-only on the daemon side (403 `loopback_only`). No credential ever passes here: the
// invite code is a one-time pairing code, peer tokens never leave cutex.
//
// P1 (docs/handoff/gpt-accounts.md) will bind each peer to a local user and move exports / accept /
// review onto that user's grant; `userId` is carried through untouched for that.

import type { CutexRefusal } from "./ipc";

export const PEERS_FEATURE = "peers-v2";
export const PEER_AGENT_AVATAR_FEATURE = "peer-agent-avatar-pictures";
export const PEERS_CHANGED_EVENT = "cutex/peers/changed";
/**
 * cutex `cross-host-tell-wake` (c9fa3bc; cutex docs/PEERS.md "Cross-host wake"): a peer's
 * `agent_tell wake:true` may start a turn here when that peer's `inbound.tellWake` is on (default
 * off), capped by `inbound.tellWakesPerHour` (beyond it the wake arrives as a note). Only send these
 * policy fields to a host with the capability (an older cutex rejects unknown keys).
 */
export const CROSS_HOST_TELL_WAKE_FEATURE = "cross-host-tell-wake";
/** Same-owner pairing of a new peer (invite / add with `sameOwnerInstanceId`, then confirm-owner-pair on both hosts):
 *  cutex ships it with the cross-host assistant scope and gates it on that Management capability. */
export const OWNER_PAIR_FEATURE = "personal-assistants-cross-host-scope-v1";
/** Upgrading an existing ordinary peer to same-owner (cutex r337 `POST /v2/peers/{id}/upgrade-owner-pair`, prepare on
 *  one host, commit on the other): a peer feature, gated per side on the record's negotiated features. */
export const OWNER_PAIR_UPGRADE_PEER_FEATURE = "peer.owner-pair-upgrade.v1";

/** `upgrade-owner-pair` body: prepare (on B, naming A) or commit (on A, naming B, with B's token). */
export type OwnerPairUpgradeBody = { phase: "prepare"; epoch: string } | { phase: "commit"; epoch: string; upgradeToken: string };
export function ownerPairUpgradeBody(body: unknown): OwnerPairUpgradeBody {
  if (!isObj(body)) throw new Error("bad upgrade");
  const { epoch } = ownerPairEpochBody(body.epoch);
  if (body.phase === "prepare") return { phase: "prepare", epoch };
  if (body.phase === "commit" && typeof body.upgradeToken === "string" && body.upgradeToken.length > 0 && body.upgradeToken.length <= 512) return { phase: "commit", epoch, upgradeToken: body.upgradeToken };
  throw new Error("bad upgrade");
}
/** `POST /v2/peers/{id}/own-host` (and `ownHost` on add): the owner-to-owner policy preset (cutex r290 P10 c). */
export const PEER_OWN_HOST_FEATURE = "peer-own-host-preset";
/** cutex r338 `POST /v2/peers/{id}/revert-own-host`: the host keeps what its own-host preset replaced and puts it back
 *  (contract .claude/reports/owner-pair-host-undo-contract-20261217.md). A Management capability; no peer negotiation. */
export const PEER_OWN_HOST_REVERT_FEATURE = "peer-own-host-revert";
/** The preset fields a host keeps for the restore (view names). */
export const OWN_HOST_FIELDS = ["exports", "accept", "review", "assumedCaps", "tellWake", "visibility"] as const;
export type OwnHostField = (typeof OWN_HOST_FIELDS)[number];
/** `PeerView.ownHostUndo`: this host kept the preset's replaced values (`fields`) under `undoId` for `epoch` ("" on an ordinary pairing). */
export interface OwnHostUndo {
  epoch: string;
  undoId: string;
  fields: string[];
  appliedAt?: string;
}
/** `PeerView.ownHostLastRevert`: the last restore this host committed for `epoch` (cleared with the epoch or the pairing;
 *  a later preset may sit beside it, so it proves only the record `undoId` it consumed). `complete`: no field kept. */
export interface OwnHostLastRevert {
  epoch: string;
  undoId: string;
  complete: boolean;
  restoredAt?: string;
}
/** One field's outcome of a restore: put back, kept (changed by hand since), or already the old value. */
export type OwnHostRevertOutcome = "restored" | "kept" | "already";
export interface OwnHostRevert {
  epoch: string;
  fields: Record<string, OwnHostRevertOutcome | string>;
  /** No field kept: this host is back as it was. */
  complete: boolean;
}
/** `revert-own-host` body: copied from one `ownHostUndo`, plus a client action id reused when the same restore is retried. */
export interface OwnHostRevertBody {
  epoch: string;
  undoId: string;
  actionId: string;
}
export const OWN_HOST_ACTION_ID = /^[A-Za-z0-9_-]{1,128}$/;
export function ownHostRevertBody(body: unknown): OwnHostRevertBody {
  if (!isObj(body)) throw new Error("bad revert");
  const { epoch, undoId, actionId } = body;
  if (typeof epoch !== "string" || (epoch !== "" && !OWNER_PAIR_EPOCH.test(epoch))) throw new Error("bad revert epoch");
  if (typeof undoId !== "string" || !OWNER_PAIR_EPOCH.test(undoId)) throw new Error("bad revert undoId");
  if (typeof actionId !== "string" || !OWN_HOST_ACTION_ID.test(actionId)) throw new Error("bad revert actionId");
  return { epoch, undoId, actionId };
}
/** A peer's id = the remote durable instance id. */
export const PEER_ID = /^ci-[a-fA-F0-9]{32}$/;
/** cutex peer label (`^[a-z0-9-]{1,32}$`). */
export const PEER_LABEL = /^[a-z0-9-]{1,32}$/;
export const PEER_URLS_MAX = 8;

export type PeerState = "pending" | "online" | "unreachable" | "credentialRejected" | "identityChanged" | "versionMismatch" | "disabled" | "removedByPeer";
export const PEER_STATES: readonly PeerState[] = ["pending", "online", "unreachable", "credentialRejected", "identityChanged", "versionMismatch", "disabled", "removedByPeer"];

export type PeerExport = { all: true } | { agent: string } | { project: string };
export type PeerReview = "always" | "ifTargetWider" | "never";
export const PEER_REVIEWS: readonly PeerReview[] = ["always", "ifTargetWider", "never"];
export type PeerVisibility = "none" | "all";

export interface PeerCaps {
  /** Sandbox name (read-only / workspace-write / danger-full-access …); null = unknown. */
  sandbox: string | null;
  networkAccess: boolean;
  unrestrictedServices: boolean;
}

export interface PeerPolicy {
  inbound: {
    exports: PeerExport[];
    accept: boolean;
    review: PeerReview;
    assumedCaps: PeerCaps;
    maxOpenAsks: number;
    asksPerHour: number;
    /** cross-host-tell-wake: this peer's tells may wake agents here (absent: older host = off). */
    tellWake?: boolean;
    /** cross-host-tell-wake: wakes per hour from this peer (absent: older host). */
    tellWakesPerHour?: number;
  };
  outbound: { visibility: PeerVisibility };
}

export const PEER_POLICY_DEFAULT: PeerPolicy = {
  inbound: { exports: [], accept: true, review: "always", assumedCaps: { sandbox: "read-only", networkAccess: false, unrestrictedServices: false }, maxOpenAsks: 20, asksPerHour: 60, tellWake: false, tellWakesPerHour: 60 },
  outbound: { visibility: "none" },
};
export const PEER_LIMITS = { maxOpenAsks: [1, 10_000], asksPerHour: [1, 100_000], tellWakesPerHour: [1, 100_000] } as const;
export const PEER_TELL_WAKE_DEFAULT = { tellWake: false, tellWakesPerHour: 60 } as const;

/** A peer policy's wake settings with cutex's defaults for absent fields (off, 60 / hour). */
export function peerTellWakeOf(policy: Pick<PeerPolicy, "inbound"> | null | undefined): { tellWake: boolean; tellWakesPerHour: number } {
  const i = policy?.inbound;
  const perHour = i?.tellWakesPerHour;
  return {
    tellWake: i?.tellWake === true,
    tellWakesPerHour: typeof perHour === "number" && Number.isInteger(perHour) && perHour >= PEER_LIMITS.tellWakesPerHour[0] && perHour <= PEER_LIMITS.tellWakesPerHour[1] ? perHour : PEER_TELL_WAKE_DEFAULT.tellWakesPerHour,
  };
}

export interface PeerError {
  code: string;
  message?: string | null;
  details?: Record<string, unknown> | null;
}

/**
 * cutex R6 (desktop contract R6-contract-257639547): where the review mode in force comes from. `explicit`: the owner chose
 * it (or a manual preset, or a value from before R6); `sameOwnerDefault`: the two hosts are confirmed as one owner's and
 * nothing was chosen, so cutex uses `never`; `pairingDefault`: an ordinary pairing's default.
 */
export type EffectiveReviewSource = "explicit" | "sameOwnerDefault" | "pairingDefault";
export const EFFECTIVE_REVIEW_SOURCES: readonly EffectiveReviewSource[] = ["explicit", "sameOwnerDefault", "pairingDefault"];
export interface EffectiveReview {
  review: PeerReview;
  source: EffectiveReviewSource | (string & {});
}

/**
 * The review mode in force for a peer and where it comes from: cutex's `effectiveReview` when the host has R6, else the
 * stored `policy.inbound.review` with no source (an older host stores what it uses). An unknown review value is not
 * trusted: the stored one shows.
 */
export function effectiveReviewOf(peer: Pick<PeerView, "policy" | "effectiveReview">): { review: PeerReview; source: EffectiveReview["source"] | null } {
  const e = peer.effectiveReview;
  if (e && typeof e === "object" && PEER_REVIEWS.includes(e.review as PeerReview) && typeof e.source === "string") return { review: e.review as PeerReview, source: e.source };
  return { review: peer.policy.inbound.review, source: null };
}
/** The host reports R6's effective review for this record (a one-gesture link may run without the manual preset). */
export const hasEffectiveReview = (peer: Pick<PeerView, "effectiveReview"> | null | undefined): boolean => {
  const e = peer?.effectiveReview;
  return !!e && typeof e === "object" && typeof e.review === "string" && typeof e.source === "string";
};

/** `POST /v2/peers/{id}/own-host` source: only `ownerPair` (the one-gesture link) is sent; omitted = the manual preset. */
export type OwnHostSource = "ownerPair";
/** The answer's `ownHost` (R6 adds `source`: `ownerPair` or `manual`; absent on an older host). */
export interface OwnHostApplied {
  applied: boolean;
  verified?: boolean;
  source?: "ownerPair" | "manual" | (string & {});
}

/** One `GET /v2/peers` item (fields the desktop reads; unknown ones pass through). */
export interface PeerView {
  id: string;
  label: string;
  hostId: string;
  platform: string;
  urls: string[];
  enabled: boolean;
  protocol?: number;
  state: PeerState | (string & {});
  createdAt?: string;
  lastSeenAt?: string | null;
  lastError?: PeerError | null;
  nextProbeAt?: string | null;
  features?: { declared: string[]; negotiated: string[] };
  outboxPending?: number;
  /** Stable time of the oldest queued operation / event; the age is computed locally. */
  outboxOldestAt?: string | null;
  deadLetterCount?: number;
  inflight?: { outbound: number; inbound: number };
  policy: PeerPolicy;
  policyRevision?: number;
  /** P1: the local user this peer is bound to (P0.1: always "owner"). */
  userId?: string;
  /** Same-owner enrollment (cutex personal-assistants-v1 "Owner-pair transport"): the pairing epoch, absent on an ordinary peer. */
  ownerPairEpoch?: string | null;
  /** This side confirmed the enrollment of `ownerPairEpoch` (`POST /v2/peers/{id}/confirm-owner-pair`). */
  ownerPairConfirmed?: boolean;
  /** cutex r337: the upgrade epoch this side saved at commit and is still waiting on (cleared when the upgrade completes,
   *  when the other host refuses it, or when this record is turned off). Absent or null otherwise. */
  ownerPairUpgradePendingEpoch?: string | null;
  /** cutex r338: what this host's own-host preset replaced, kept for 恢复原来的互联设置 (absent: nothing to restore). */
  ownHostUndo?: OwnHostUndo | null;
  /** cutex r338: the last restore this host committed in the current pairing round (absent: none). */
  ownHostLastRevert?: OwnHostLastRevert | null;
  /** cutex R6: the review mode in force and its source (absent on an older host: `policy.inbound.review` is it). */
  effectiveReview?: EffectiveReview | null;
  [key: string]: unknown;
}

export interface PeerList {
  peers: PeerView[];
}

/** `POST /v2/peers/invites` reply: hand `code` + one of `urls` to the other host. */
export interface PeerInvite {
  code: string;
  expiresAt: string;
  instanceId: string;
  hostId: string;
  urls: string[];
}

const PEER_PRESENTATION_PROVIDERS = ["kimi", "glm", "zai", "claude", "deepseek", "codex", "other"] as const;

/** Display-only fields of an agent exported to this peer. Older directories can omit them. */
export interface PeerAgentPresentation {
  accountDisplayName?: string;
  badgeColor?: string;
  providerCategory?: (typeof PEER_PRESENTATION_PROVIDERS)[number];
}

const ACCOUNT_ID = /^(?:[0-9a-f]{32}|(?:urn:uuid:|\{)?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\}?)$/i;

/** Older receiving daemons can relay unknown fields. Read only the bounded display values we know. */
export function readPeerAgentPresentation(value: unknown): PeerAgentPresentation | null {
  if (!isObj(value)) return null;
  const out: PeerAgentPresentation = {};
  const name = typeof value.accountDisplayName === "string"
    ? value.accountDisplayName.replace(/\s+/gu, " ").replace(/[\p{Cc}\p{Bidi_Control}]/gu, "").trim() : "";
  if (name && !/[@/\\]/u.test(name) && !ACCOUNT_ID.test(name) && new TextEncoder().encode(name).length <= 128) {
    out.accountDisplayName = name;
  }
  const color = value.badgeColor;
  if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) out.badgeColor = color.toUpperCase();
  const category = value.providerCategory === "chatgpt" ? "codex" : value.providerCategory;
  const provider = PEER_PRESENTATION_PROVIDERS.find(known => known === category);
  if (provider) out.providerCategory = provider;
  return out.accountDisplayName || out.badgeColor || out.providerCategory ? out : null;
}

export interface PeerRemoteAgent {
  cutexSessionId: string;
  name: string | null;
  short: string;
  status: "idle" | "busy" | "offline" | (string & {});
  runtime: "codex" | "claude" | (string & {});
  /** The legacy avatar (session-avatar-pictures keeps a picture apart, in avatarPicture). */
  avatar?: import("@cutex-desktop/protocol").SessionAvatar | null;
  /** peer-agent-avatar-pictures: the picture, read with its version through this host (null clears it). */
  avatarPicture?: import("@cutex-desktop/protocol").SessionAvatar | null;
  presentation?: PeerAgentPresentation;
}

/** GET /v2/peers/{id}/tell-rate-limit reads a single sender or a page of usage. */
export type PeerUsageQuery = { senderSessionId: string; cursor?: never } | { cursor: string; senderSessionId?: never };
export interface PeerRateLimit {
  kind: "asksPerHour" | "tellWakesPerHour";
  scope: "peerSender";
  peerId: string;
  senderSessionId: string;
  limit: number;
  count: number;
  resetAt: string | null;
}
export interface PeerOpenLimit {
  kind: "maxOpenAsks";
  scope: "peer";
  peerId: string;
  limit: number;
  count: number;
  resetAt?: null;
}
export interface PeerUsage {
  rateLimit: PeerRateLimit;
  wakeRateLimit?: PeerRateLimit;
}
export interface PeerUsagePage {
  rateLimits: (PeerUsage & { senderSessionId: string; senderName: string | null })[];
  truncated: boolean;
  nextCursor?: string;
}

/** Build only the fixed GET's two mutually exclusive filters. */
export function peerUsageQuery(query?: PeerUsageQuery): Record<string, string> {
  if (query === undefined) return {};
  if (query && typeof query === "object" && Object.keys(query).length === 1) {
    const { senderSessionId, cursor } = query;
    if (typeof senderSessionId === "string" && senderSessionId.trim() && new TextEncoder().encode(senderSessionId).length <= 128 && !/\p{Cc}/u.test(senderSessionId))
      return { senderSessionId };
    if (typeof cursor === "string" && cursor.length > 0 && cursor.length <= 1024 && !/\p{Cc}/u.test(cursor)) return { cursor };
  }
  throw new Error("bad peer usage query");
}

/** `GET /v2/peers/{id}/agents`: the refreshed directory, or the last cached one on failure. */
export interface PeerAgents {
  fetchedAt: string | null;
  /** The refresh failed and these rows came from the receiving host's cache. */
  stale?: boolean;
  agents: PeerRemoteAgent[];
}

export interface PeerAuditEntry {
  ts: string;
  direction: string;
  peerId?: string | null;
  label?: string | null;
  route: string;
  askId?: string | null;
  opId?: string | null;
  eventIds?: string[];
  status: number;
  code?: string | null;
  bytes: number;
  actingUser?: string | null;
}

/** `/v2/settings` → `peers`. */
export interface PeersSettings {
  enabled: boolean;
  outboxMaxAgeHours: number;
  maxHops: number;
  refreshAgentsSecs: number;
  connectTimeoutSecs: number;
  readTimeoutSecs: number;
}
export type PeersSettingsPatch = Partial<PeersSettings>;
export const PEERS_SETTINGS_RANGE: Record<Exclude<keyof PeersSettings, "enabled">, readonly [number, number]> = {
  outboxMaxAgeHours: [1, 720],
  maxHops: [1, 8],
  refreshAgentsSecs: [10, 3600],
  connectTimeoutSecs: [1, 60],
  readTimeoutSecs: [1, 300],
};
export const PEERS_SETTINGS_DEFAULT: PeersSettings = { enabled: false, outboxMaxAgeHours: 24, maxHops: 3, refreshAgentsSecs: 60, connectTimeoutSecs: 5, readTimeoutSecs: 30 };

/** `PATCH /v2/peers/{id}`: `policy` merges per field; `inbound.exports` and `assumedCaps` replace whole. */
export interface PeerPatch {
  label?: string;
  urls?: string[];
  enabled?: boolean;
  policy?: { inbound?: Partial<PeerPolicy["inbound"]>; outbound?: Partial<PeerPolicy["outbound"]> };
}

export type PeerResult<T> = { ok: true; value: T } | { ok: false; error: CutexRefusal };

// ---------- body builders (main): only known fields, well-typed values ----------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const shortStr = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

function exportsBody(v: unknown): PeerExport[] | null {
  if (!Array.isArray(v) || v.length > 1000) return null;
  const out: PeerExport[] = [];
  for (const e of v) {
    if (!isObj(e)) return null;
    if (e.all === true) out.push({ all: true });
    else if (shortStr(e.agent, 200)) out.push({ agent: e.agent as string });
    else if (shortStr(e.project, 200)) out.push({ project: e.project as string });
    else return null;
  }
  return out;
}

function capsBody(v: unknown): PeerCaps | null {
  if (!isObj(v)) return null;
  const sandbox = v.sandbox === null ? null : shortStr(v.sandbox, 64);
  if (sandbox === null && v.sandbox !== null) return null;
  if (typeof v.networkAccess !== "boolean" || typeof v.unrestrictedServices !== "boolean") return null;
  return { sandbox, networkAccess: v.networkAccess, unrestrictedServices: v.unrestrictedServices };
}

const intIn = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** The PATCH body with only known, well-typed fields (throws on a malformed value instead of dropping it). */
export function peerPatchBody(patch: unknown): PeerPatch {
  if (!isObj(patch)) throw new Error("bad peer patch");
  const body: PeerPatch = {};
  if ("label" in patch) {
    if (typeof patch.label !== "string" || !PEER_LABEL.test(patch.label)) throw new Error("bad peer label");
    body.label = patch.label;
  }
  if ("urls" in patch) {
    const urls = patch.urls;
    if (!Array.isArray(urls) || urls.length < 1 || urls.length > PEER_URLS_MAX || urls.some((u) => !shortStr(u, 300))) throw new Error("bad peer urls");
    body.urls = urls as string[];
  }
  if ("enabled" in patch) {
    if (typeof patch.enabled !== "boolean") throw new Error("bad peer enabled");
    body.enabled = patch.enabled;
  }
  if ("policy" in patch) {
    const p = patch.policy;
    if (!isObj(p)) throw new Error("bad peer policy");
    const policy: NonNullable<PeerPatch["policy"]> = {};
    if ("inbound" in p) {
      const i = p.inbound;
      if (!isObj(i)) throw new Error("bad peer policy");
      const inbound: Partial<PeerPolicy["inbound"]> = {};
      if ("exports" in i) {
        const e = exportsBody(i.exports);
        if (!e) throw new Error("bad peer exports");
        inbound.exports = e;
      }
      if ("accept" in i) {
        if (typeof i.accept !== "boolean") throw new Error("bad peer accept");
        inbound.accept = i.accept;
      }
      if ("review" in i) {
        if (!PEER_REVIEWS.includes(i.review as PeerReview)) throw new Error("bad peer review");
        inbound.review = i.review as PeerReview;
      }
      if ("assumedCaps" in i) {
        const c = capsBody(i.assumedCaps);
        if (!c) throw new Error("bad peer caps");
        inbound.assumedCaps = c;
      }
      if ("maxOpenAsks" in i) {
        if (!intIn(i.maxOpenAsks, PEER_LIMITS.maxOpenAsks)) throw new Error("bad maxOpenAsks");
        inbound.maxOpenAsks = i.maxOpenAsks;
      }
      if ("asksPerHour" in i) {
        if (!intIn(i.asksPerHour, PEER_LIMITS.asksPerHour)) throw new Error("bad asksPerHour");
        inbound.asksPerHour = i.asksPerHour;
      }
      if ("tellWake" in i) {
        if (typeof i.tellWake !== "boolean") throw new Error("bad peer tellWake");
        inbound.tellWake = i.tellWake;
      }
      if ("tellWakesPerHour" in i) {
        if (!intIn(i.tellWakesPerHour, PEER_LIMITS.tellWakesPerHour)) throw new Error("bad tellWakesPerHour");
        inbound.tellWakesPerHour = i.tellWakesPerHour;
      }
      policy.inbound = inbound;
    }
    if ("outbound" in p) {
      const o = p.outbound;
      if (!isObj(o) || (o.visibility !== "none" && o.visibility !== "all")) throw new Error("bad peer visibility");
      policy.outbound = { visibility: o.visibility };
    }
    body.policy = policy;
  }
  return body;
}

/** `PATCH /v2/settings {peers}` body: known keys within range only. */
export function peersSettingsBody(patch: unknown): PeersSettingsPatch {
  if (!isObj(patch)) throw new Error("bad peers settings");
  const body: PeersSettingsPatch = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "enabled") {
      if (typeof value !== "boolean") throw new Error("bad peers.enabled");
      body.enabled = value;
    } else if (key in PEERS_SETTINGS_RANGE) {
      const k = key as keyof typeof PEERS_SETTINGS_RANGE;
      if (!intIn(value, PEERS_SETTINGS_RANGE[k])) throw new Error(`bad peers.${key}`);
      body[k] = value;
    } else throw new Error(`unknown peers setting: ${key}`);
  }
  return body;
}

/** `POST /v2/peers/invites` body. */
export function peerInviteBody(request: unknown): { label?: string; sameOwnerInstanceId?: string } {
  if (request === undefined || request === null) return {};
  if (!isObj(request)) throw new Error("bad invite");
  const same = sameOwnerOf(request);
  if (request.label === undefined || request.label === null || request.label === "") return same;
  if (typeof request.label !== "string" || !PEER_LABEL.test(request.label)) throw new Error("bad peer label");
  return { label: request.label, ...same };
}

/** `sameOwnerInstanceId` of an invite / add (the other host's instance id): absent, or a well-formed id. */
function sameOwnerOf(request: Record<string, unknown>): { sameOwnerInstanceId?: string } {
  const id = request.sameOwnerInstanceId;
  if (id === undefined || id === null) return {};
  if (typeof id !== "string" || !PEER_ID.test(id)) throw new Error("bad instance id");
  return { sameOwnerInstanceId: id };
}

/** A same-owner pairing epoch (a UUID). */
export const OWNER_PAIR_EPOCH = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** `{epoch}` body of confirm-owner-pair / owner-pair/accept. */
export function ownerPairEpochBody(epoch: unknown): { epoch: string } {
  if (typeof epoch !== "string" || !OWNER_PAIR_EPOCH.test(epoch)) throw new Error("bad epoch");
  return { epoch };
}

/** `POST /v2/peers` body (the URL / code are checked by cutex; here only shape and size). */
export function peerAddBody(request: unknown): { url: string; code: string; label?: string; sameOwnerInstanceId?: string } {
  if (!isObj(request)) throw new Error("bad peer request");
  const url = shortStr(typeof request.url === "string" ? request.url.trim() : null, 300);
  const code = shortStr(typeof request.code === "string" ? request.code.trim() : null, 64);
  if (!url || !code) throw new Error("url and code are required");
  const label = typeof request.label === "string" && request.label.trim() ? request.label.trim() : null;
  if (label !== null && !PEER_LABEL.test(label)) throw new Error("bad peer label");
  return { url, code, ...(label ? { label } : {}), ...sameOwnerOf(request) };
}

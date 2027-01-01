// 联络 of a personal assistant (owner 2026-12-02; contract .claude/reports/pa-communications-contract-20261202.md, v1):
// assistants message each other under a long-lived rule per direction (same-owner assistants default to both ways on;
// an explicit off / revoke stays), a Director the assistant wrote to may reply until revoked or timed out (default 7
// days, 1–365 days or until revoked), owner-only Management routes on the assistant's home host. `recent` is the
// desktop's proposed addition (summary + receipt only; asked of pa-gap-study 2026-12-02) and `label` / `projectLabel`
// on refs are proposed name snapshots; both are optional.

export const PA_COMMUNICATIONS_FEATURE = "personal-assistants-communications-v1";
/** cutex r337 (personal_assistants/message_wake.rs): messages to an assistant wake it, per sender; the fields below. */
export const PA_MESSAGE_WAKE_FEATURE = "pa-message-wake-v1";

/** How a message to the assistant wakes it: at once, once per sender per window (until it reads them), or never. */
export type PaWake = { mode: "always" } | { mode: "coalesce"; minutes: number } | { mode: "never" };
/** Where a row's wake comes from (r337 a42e18b2): its own setting (grant), its project's, the default; `off`: the global switch. */
export type PaWakeSource = "default" | "project" | "grant" | "off" | (string & {});

/** r337 a42e18b2 on every wake row: the effective value and its source, and the saved one (the global switch aside). */
export interface PaWakeView {
  wake: PaWake;
  wakeSource?: PaWakeSource;
  configuredWake?: PaWake;
  configuredWakeSource?: PaWakeSource;
}
export const WAKE_MINUTES_MAX = 1440;

export type PaCommOperation = "note" | "request" | "reply";
export type PaCommRef =
  | { kind: "assistant"; instanceId: string; assistantId: string; label?: string | null }
  | { kind: "director"; instanceId: string; projectId: string; sessionId: string; authorityEpoch: number; label?: string | null; projectLabel?: string | null };

export type PaCommGrantState = "active" | "disabled" | "revoked" | "expired" | "suspended";

/** One grant row, relative to the assistant whose page it is. */
export interface PaCommGrant {
  id: string;
  direction: "outbound" | "inbound";
  from: PaCommRef;
  to: PaCommRef;
  /** `owner`: an assistant pair (default or set by the owner); `autoDirectorReply`: a Director the assistant wrote to. */
  source: "owner" | "autoDirectorReply" | (string & {});
  ownerMode?: "default" | "explicit";
  operations: PaCommOperation[];
  state: PaCommGrantState;
  expiresAt: string | null;
  lastUsedAt: string | null;
  /** r337, inbound rows: the preference in effect (its own, else its local project's, else the default; global switch aside). */
  wake?: PaWake;
  wakeSource?: PaWakeSource;
  configuredWake?: PaWake;
  configuredWakeSource?: PaWakeSource;
}

/** r337: a member the owner's @ grant lets message the assistant (`wake`: its own preference, else the default). */
export interface PaMentionWake extends PaWakeView {
  grantId: string;
  senderHostId: string;
  senderSessionId: string;
}

export interface PaProjectWake extends PaWakeView {
  projectId: string;
}

export interface PaDirectorReplyPolicy {
  /** 1–365, or null: until revoked. */
  ttlDays: number | null;
}

export interface PaCommPage {
  revision: number;
  directorReplyPolicy: PaDirectorReplyPolicy;
  items: PaCommGrant[];
  nextCursor: string | null;
  /** r337 (absent on an older host): the global switch, the default, per-project rules and the @-granted members. */
  wakeOnMessage?: boolean;
  defaultWake?: PaWake;
  projectWake?: PaProjectWake[];
  mentionWake?: PaMentionWake[];
  /** r337: more @-granted members behind this cursor (`mentionWakeCursor`); null: none. */
  mentionWakeNextCursor?: string | null;
}

export type PaCommChange =
  | { kind: "setPeer"; target: { instanceId: string; assistantId: string }; operations: PaCommOperation[]; enabled: boolean }
  | { kind: "revoke"; grantId: string }
  | { kind: "setDirectorReplyPolicy"; ttlDays: number | null }
  | { kind: "resumeDirectorAutoGrant"; grantId: string }
  | { kind: "setWakeOnMessage"; enabled: boolean }
  /** `wake: null` (r337 a42e18b2): clear the own setting, back to the project's or the default. */
  | { kind: "setContactWake"; grantId: string; wake: PaWake | null }
  | { kind: "setProjectWake"; projectId: string; wake: PaWake | null }
  /**
   * R2 (.claude/reports/R2-contract-rush.md): let a remote Director's active inbound grant send requests (on: note, reply and
   * request, ownerMode explicit, no expiry; off: back to the automatic note / reply right and its timeout). No wake right.
   */
  | { kind: "setDirectorRequest"; grantId: string; enabled: boolean };

export interface PaCommPatch {
  actionId: string;
  expectedRevision: number;
  change: PaCommChange;
}

export interface PaCommPatchResult {
  revision: number;
  /** R2: the change was already in place (nothing written; the expiry and pairing epoch are not refreshed). */
  unchanged?: boolean;
  directorReplyPolicy: PaDirectorReplyPolicy;
  entry: PaCommGrant | null;
  wakeOnMessage?: boolean;
  defaultWake?: PaWake;
  projectWake?: PaProjectWake[];
}

export type PaCommReceipt = "queued" | "delivered" | "accepted" | "declined" | "replied" | "reported" | "blocked";

/** Proposed: one recent message, summary and receipt only (never the body). */
export interface PaCommRecent {
  communicationId: string;
  direction: "outbound" | "inbound";
  peer: PaCommRef;
  kind: "note" | "request" | "reply" | "report";
  summary: string;
  state: PaCommReceipt;
  updatedAt: string;
}

/** The host calls (main/daemon.ts; only hosts with the capability are asked). */
export interface PaContactsApi {
  /** `mentionWakeCursor` (r337): the next page of `mentionWake`, apart from the grants' `cursor`. */
  paCommunications(assistantId: string, query?: { cursor?: string; mentionWakeCursor?: string; limit?: number }): Promise<PaCommPage>;
  paCommunicationsPatch(assistantId: string, patch: PaCommPatch): Promise<PaCommPatchResult>;
  paCommunicationsRecent(assistantId: string, query?: { limit?: number }): Promise<{ items: PaCommRecent[] }>;
}

/** Timeout choices (days; null: until revoked). */
export const REPLY_TTL_CHOICES: (number | null)[] = [1, 7, 30, 90, 365, null];
export const DEFAULT_REPLY_TTL_DAYS = 7;

// ---------- main's checks of what the renderer sends ----------

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const OPS: readonly PaCommOperation[] = ["note", "request", "reply"];

export function paCommId(raw: unknown): string {
  if (typeof raw !== "string" || !ID.test(raw)) throw new Error("invalid_request: bad id");
  return raw;
}

export function paCommQuery(raw: unknown, maxLimit: number): Record<string, string | number> {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string | number> = {};
  if (typeof r.cursor === "string" && r.cursor.length > 0 && r.cursor.length <= 512) out.cursor = r.cursor;
  if (typeof r.mentionWakeCursor === "string" && r.mentionWakeCursor.length > 0 && r.mentionWakeCursor.length <= 512) out.mentionWakeCursor = r.mentionWakeCursor;
  if (typeof r.limit === "number" && Number.isInteger(r.limit) && r.limit > 0) out.limit = Math.min(r.limit, maxLimit);
  return out;
}

/** A wake preference exactly as the contract has it, or null. */
export function paWakeBody(raw: unknown): PaWake | null {
  const w = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (w?.mode === "always" || w?.mode === "never") return { mode: w.mode };
  const m = w?.minutes;
  if (w?.mode === "coalesce" && typeof m === "number" && Number.isInteger(m) && m >= 1 && m <= WAKE_MINUTES_MAX) return { mode: "coalesce", minutes: m };
  return null;
}

/** Exactly the contract's PATCH body, or a thrown invalid_request. */
export function paCommPatchBody(raw: unknown): PaCommPatch {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!r || typeof r.actionId !== "string" || !ID.test(r.actionId) || !Number.isSafeInteger(r.expectedRevision) || (r.expectedRevision as number) < 0) throw new Error("invalid_request: bad communications patch");
  const c = r.change && typeof r.change === "object" ? (r.change as Record<string, unknown>) : null;
  const base = { actionId: r.actionId, expectedRevision: r.expectedRevision as number };
  switch (c?.kind) {
    case "setPeer": {
      const target = c.target && typeof c.target === "object" ? (c.target as Record<string, unknown>) : null;
      const ops = Array.isArray(c.operations) ? c.operations : null;
      if (!target || typeof c.enabled !== "boolean" || !ops || ops.length === 0 || !ops.every((o) => OPS.includes(o as PaCommOperation))) break;
      return { ...base, change: { kind: "setPeer", target: { instanceId: paCommId(target.instanceId), assistantId: paCommId(target.assistantId) }, operations: [...new Set(ops as PaCommOperation[])], enabled: c.enabled } };
    }
    case "revoke":
    case "resumeDirectorAutoGrant":
      return { ...base, change: { kind: c.kind, grantId: paCommId(c.grantId) } };
    case "setDirectorReplyPolicy": {
      const d = c.ttlDays;
      if (d !== null && !(Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 365)) break;
      return { ...base, change: { kind: "setDirectorReplyPolicy", ttlDays: d as number | null } };
    }
    case "setDirectorRequest":
      if (typeof c.enabled !== "boolean") break;
      return { ...base, change: { kind: "setDirectorRequest", grantId: paCommId(c.grantId), enabled: c.enabled } };
    case "setWakeOnMessage":
      if (typeof c.enabled !== "boolean") break;
      return { ...base, change: { kind: "setWakeOnMessage", enabled: c.enabled } };
    case "setContactWake":
    case "setProjectWake": {
      const wake = c.wake === null ? null : paWakeBody(c.wake);
      if (wake === null && c.wake !== null) break;
      return c.kind === "setContactWake"
        ? { ...base, change: { kind: "setContactWake", grantId: paCommId(c.grantId), wake } }
        : { ...base, change: { kind: "setProjectWake", projectId: paCommId(c.projectId), wake } };
    }
  }
  throw new Error("invalid_request: bad communications change");
}

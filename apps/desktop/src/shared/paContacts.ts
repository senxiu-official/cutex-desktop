// 联络 of a personal assistant (owner 2026-12-02; contract .claude/reports/pa-communications-contract-20261202.md, v1):
// assistants message each other under a long-lived rule per direction (same-owner assistants default to both ways on;
// an explicit off / revoke stays), a Director the assistant wrote to may reply until revoked or timed out (default 7
// days, 1–365 days or until revoked), owner-only Management routes on the assistant's home host. `recent` is the
// desktop's proposed addition (summary + receipt only; asked of pa-gap-study 2026-12-02) and `label` / `projectLabel`
// on refs are proposed name snapshots; both are optional.

export const PA_COMMUNICATIONS_FEATURE = "personal-assistants-communications-v1";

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
}

export type PaCommChange =
  | { kind: "setPeer"; target: { instanceId: string; assistantId: string }; operations: PaCommOperation[]; enabled: boolean }
  | { kind: "revoke"; grantId: string }
  | { kind: "setDirectorReplyPolicy"; ttlDays: number | null }
  | { kind: "resumeDirectorAutoGrant"; grantId: string };

export interface PaCommPatch {
  actionId: string;
  expectedRevision: number;
  change: PaCommChange;
}

export interface PaCommPatchResult {
  revision: number;
  directorReplyPolicy: PaDirectorReplyPolicy;
  entry: PaCommGrant | null;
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
  paCommunications(assistantId: string, query?: { cursor?: string; limit?: number }): Promise<PaCommPage>;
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
  if (typeof r.limit === "number" && Number.isInteger(r.limit) && r.limit > 0) out.limit = Math.min(r.limit, maxLimit);
  return out;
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
  }
  throw new Error("invalid_request: bad communications change");
}

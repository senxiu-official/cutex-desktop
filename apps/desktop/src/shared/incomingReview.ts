import type { AgentPause } from "./agentPause";
import type { MemoryPreview, MemoryReceipt } from "./memoryRevert";

export const INCOMING_REVIEW = "incoming-review-v1";
export const INCOMING_CHANGED = "cutex/input/incomingReviewChanged";

export type IncomingSender = { hostId: string; subjectId: string; displayName: string };
export const senderKey = (s: Pick<IncomingSender, "hostId" | "subjectId">) => JSON.stringify([s.hostId, s.subjectId]);
export interface IncomingHold {
  mode: string;
  sender?: Omit<IncomingSender, "displayName"> | null;
  revision: string;
}
export interface IncomingAction { allowed: boolean; reason?: string | null }
export interface IncomingItem {
  inputId: string;
  revision: string;
  origin: string;
  kind: string;
  status: string;
  sender?: IncomingSender | null;
  receivedAt: string;
  summary: string;
  contentAvailable: boolean;
  source?: { title?: string; brief?: string; deliveryId?: string; answerId?: string; messageId?: string; delegationId?: string; turnId?: string } | null;
  readEvidence: string;
  actions: { release: IncomingAction; abandon: IncomingAction; retain: IncomingAction };
  releasedInputId?: string | null;
}
export interface RevertPreview {
  removedTurnIds: string[];
  historicalInputs: IncomingItem[];
  outboundHistory: { turnId: string; kind: string; targetLabel?: string | null; summary: string }[];
  nextHistoricalCursor?: string | null;
  nextOutboundCursor?: string | null;
  /** memory-revert-v1, owner only: the project memory these turns changed (cutex pages it by `memoryCursor`). */
  memory?: MemoryPreview | null;
}
export interface RevertSession {
  revertReviewId: string;
  phase: string;
  ownsPause: boolean;
  agentPause: AgentPause | null;
}
export interface RevertReview extends RevertSession {
  beforeTurnId: string;
  revision: string;
  preview?: RevertPreview | null;
  previewError?: { code: string } | null;
  /** cutex's receipt; on memory-revert-v1 it carries `memory` (what the selected restorations did). */
  receipt?: { memory?: MemoryReceipt | null; [key: string]: unknown } | null;
}
export interface IncomingPage {
  items: IncomingItem[];
  nextCursor?: string | null;
  pendingCount: number;
  localSenderHostId: string;
  hold: IncomingHold;
  review?: RevertReview | null;
  permissions: { manage: boolean; noteAuthor?: { kind: string; displayName: string } | null };
}
export interface IncomingQuery {
  revertReviewId?: string;
  cursor?: string;
  historicalCursor?: string;
  outboundCursor?: string;
  memoryCursor?: string;
  status?: "waiting" | "all" | "pending" | "possiblyRead" | "released" | "abandoned";
  limit?: number;
}
export interface PrepareRevert { expectedRevision: number; actionId: string; beforeTurnId: string }
type Versioned = { expectedRevision: string; actionId: string };
export type CloseReview = Versioned & { revertReviewId: string };
/** `restoreMemoryIds` and `memoryPlanDigest` go together (memory-revert-v1); both left out = no memory restored. */
export type ConfirmRevert = CloseReview & { retainInputIds: string[]; rewindFiles?: boolean; restoreMemoryIds?: string[]; memoryPlanDigest?: string };
export type ReviewIncoming = Versioned & { inputId: string; decision: "release" | "abandon"; ownerNote?: string };
export type SetIncomingHold = Versioned & ({ mode: "off" | "all" } | { mode: "sender"; sender: Pick<IncomingSender, "hostId" | "subjectId"> });
export interface IncomingReviewApi {
  incomingReview(sessionId: string, query?: IncomingQuery): Promise<IncomingPage>;
  prepareRevert(sessionId: string, params: PrepareRevert): Promise<RevertSession>;
  /** Claude: `native.result` may carry memoryProtection / rewindFilesBlockedReason and warnings (memory contract v4; shared/memoryRevert rewindMemoryReceipt). */
  confirmRevert(sessionId: string, params: ConfirmRevert): Promise<{ revertReviewId: string; retainedInputIds: string[]; recovered?: boolean; memory?: MemoryReceipt | null; native?: unknown; warnings?: unknown[] }>;
  closeRevertReview(sessionId: string, params: CloseReview): Promise<{ agentPause: AgentPause | null; resumed: boolean; outcomeUnknown?: boolean }>;
  reviewIncoming(sessionId: string, params: ReviewIncoming): Promise<{ item: IncomingItem }>;
  setIncomingHold(sessionId: string, params: SetIncomingHold): Promise<{ hold: IncomingHold }>;
}

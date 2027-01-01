// Agent alarms (cutex `alarms-api`, r225): `alarm_set` reminders an agent set or that will wake it.
// Wire shapes of `GET /v2/alarms`, `DELETE /v2/alarms/{id}` and the host event
// `cutex/alarms/changed` (cutex schema export `alarms`). cutex validates again; the main process
// only passes well-formed ids.

import type { CutexRefusal } from "./ipc";

export const ALARMS_FEATURE = "alarms-api";
export const ALARMS_CHANGED_EVENT = "cutex/alarms/changed";
/** An alarm's unique id (its delivery message id, `alarm-<uuid>`). */
export const ALARM_ID = /^alarm-[A-Za-z0-9-]{1,94}$/;

/**
 * scheduled = waiting for its time; queued = handed to the Agent Bus (delivered after the target's turn);
 * retired_lost = a queued alarm whose Bus record was lost, retired by the owner or a Director (`cutex alarms
 * retire-lost`, cutex r47 fix/alarm-retire-lost). A later host may send states not listed here: the renderer shows them
 * with a neutral label (modules/alarms/model alarmStateKey), never the raw key.
 */
export type AlarmState = "scheduled" | "queued" | "cancelled" | "retired_lost";

/** Who retired a lost alarm, when and why (`retired_lost` only). `actor`: "owner" or the Director's cutex session id. */
export interface AlarmRetirement {
  at: string;
  actor: string;
  /** "queued_without_durable_bus_record" today. */
  reason: string;
}
/** Seen from the agent asked about: it set the alarm (outgoing), it is woken by it (incoming), or both. */
export type AlarmRelation = "outgoing" | "incoming" | "self";

export interface AlarmView {
  id: string;
  /** The creator's own name for it (unique per creator only). */
  alarmId: string;
  ownerKind: "agent" | "human";
  ownerCutexSessionId: string | null;
  ownerName: string | null;
  targetCutexSessionId: string;
  targetName: string | null;
  /**
   * An alarm for 「the project's Director」 (alarm_set `to: "director"`): resolved when it fires. targetCutexSessionId is then
   * that project's current Director, or cutex's all-zero placeholder while none is known; targetName is the literal "Director".
   */
  targetRef?: { kind: "projectDirector"; projectId: string | null } | null;
  /** Due time, RFC 3339. */
  at: string;
  delaySeconds: number | null;
  state: AlarmState;
  attempts: number;
  lastAttemptAt: string | null;
  /** The last failed send attempt (retried every 30 s while scheduled). */
  lastError: string | null;
  messagePreview: string;
  messageChars: number;
  messageTruncated: boolean;
  relation?: AlarmRelation;
  /** Set on a `retired_lost` alarm (hosts with fix/alarm-retire-lost). */
  retirement?: AlarmRetirement | null;
  /** Full text (single-alarm read only). */
  message?: string;
}

export interface AlarmList {
  hostId: string;
  alarms: AlarmView[];
  /** Earliest scheduled `at` of the filtered set. */
  nextAt: string | null;
}

export type AlarmChangeReason = "created" | "scheduled" | "queued" | "cancelled" | "retired_lost" | "retrying" | "removed";

export interface AlarmChange {
  reason: AlarmChangeReason;
  id: string;
  alarm: AlarmView | null;
  ownerCutexSessionId: string | null;
  targetCutexSessionId: string;
  hostId: string;
}

/** A `cutex/alarms/changed` envelope's params, or null for any other event / a malformed one. */
export function alarmChangeOf(envelope: { cutex?: { method?: string; params?: unknown } | null } | null | undefined): AlarmChange | null {
  if (envelope?.cutex?.method !== ALARMS_CHANGED_EVENT) return null;
  const p = envelope.cutex.params as Partial<AlarmChange> | undefined;
  if (!p || typeof p.id !== "string" || typeof p.targetCutexSessionId !== "string") return null;
  return p as AlarmChange;
}

export type AlarmCancelResult = { ok: true; alarm: AlarmView } | { ok: false; error: CutexRefusal };

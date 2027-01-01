// Rows of what reached an agent from outside (owner 2026-12-05, 「来自 Cutex 系统」 redesign): ONE layout for every
// sender — the kind icon, the sender's avatar and name, the text. No 「来自」 (the avatar and name say it; screen readers
// get it from the row's label). The kind comes from the event's fields, never its text:
// - an agent's message: the view's `deliveryKind` (cutex agent-messages-v2; `deliveryMode` on older ones) — 留言 (note,
//   does not wake) or 消息 (wake);
// - cutex itself (lib/systemSenders, by source id / kind): 闹钟, 委托系统, 作业, else a 系统通知;
// - a passive notice nothing needs to act on (by source id + event type): one grey summary line, the original on demand.
import type { EventIconKind } from "@cutex-desktop/ui-icons/table";
import type { DeliveryKind } from "./legacyDelivery/agentMessages";
import type { SystemSender } from "./systemSenders";
import type { MessageKey } from "../i18n";

export interface InboundKind {
  icon: EventIconKind;
  /** The kind's name for its tooltip / label. */
  label: MessageKey;
  /** A 留言: drawn quieter than a message that wakes. */
  quiet: boolean;
}

const SYSTEM_KIND: Readonly<Record<SystemSender, InboundKind>> = {
  alarm: { icon: "alarm", label: "system.alarm", quiet: false },
  delegation: { icon: "delegationState", label: "system.delegation", quiet: false },
  job: { icon: "task", label: "system.job", quiet: false },
  cutex: { icon: "systemNotice", label: "inbound.kind.systemNotice", quiet: false },
};

/** The kind of an incoming row: a system sender's kind, else note / wake from the delivery kind (null = not stated). */
export function inboundKind(system: SystemSender | null, delivery: DeliveryKind | null): InboundKind {
  if (system) return SYSTEM_KIND[system];
  if (delivery === "note") return { icon: "messageNote", label: "inbound.kind.note", quiet: true };
  if (delivery === "wake") return { icon: "message", label: "inbound.kind.wake", quiet: false };
  return { icon: "message", label: "inbound.kind.message", quiet: false };
}

/** A notice cutex sends for information only: no one needs to act on it. */
export type PassiveNotice = { kind: "memoryIndex"; changes: number };

/** Passive notices, by the event's source id and type (cutex memory: `cutex-memory` / `memory_index_changed`). */
const PASSIVE: ReadonlyArray<{ sourceId: string; eventType: string; kind: PassiveNotice["kind"] }> = [
  { sourceId: "cutex-memory", eventType: "memory_index_changed", kind: "memoryIndex" },
];

export function passiveNotice(message: { senderId: string | null; eventType: string | null; text: string }): PassiveNotice | null {
  const type = message.eventType?.toLowerCase() ?? null;
  const hit = PASSIVE.find((p) => p.sourceId === message.senderId && p.eventType === type);
  if (!hit) return null;
  // The changed index lines it lists (`- [name](file) — …`), for the count in the summary.
  const changes = message.text.split("\n").filter((line) => /^\s*- \[/.test(line)).length;
  return { kind: hit.kind, changes };
}

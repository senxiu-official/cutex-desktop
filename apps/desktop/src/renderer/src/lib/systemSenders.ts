// Senders that are cutex itself, not an agent: the delegation service (`cutex-delegations`, or `cutex-asks` from
// an older host / to a runtime without the new name / in older history) shows as
// 委托系统 / Delegation System, alarms (`Cutex Alarm`) as 闹钟 / Alarm, the Job Service
// (`cutex-job-service`) as 作业 / Job, every other cutex service (task service, agent management,
// owner-notify system notices …) as Cutex 系统 / Cutex System, all with the square
// logo (components/SystemAvatar). Agent session ids are `cutex.<id>` (dot), so the `cutex-` (dash)
// service ids never collide with them.
import type { MessageKey } from "../i18n";
import type { EventIconKind } from "@cutex-desktop/ui-icons/table";

export type SystemSender = "delegation" | "alarm" | "job" | "cutex";

/** Service ids with a sender name of their own (cutex src: agent_bus/alarms.rs, job service). */
const NAMED_SERVICES: Readonly<Record<string, SystemSender>> = {
  "cutex-delegations": "delegation",
  "cutex-asks": "delegation",
  "Cutex Alarm": "alarm",
  "cutex-job-service": "job",
  // The Job Service as an admission ride-along names it (protocol AdmissionNextStep.from).
  "Cutex Job Service": "job",
};

/** Service ids cutex uses that do not follow the `cutex-…` pattern (cutex src: alarms.rs, agent_management). */
const CUTEX_SERVICE_IDS = new Set(["Cutex Alarm", "AgentManagementSystem"]);

/**
 * Which system sender an external input / bus message came from, or null for an agent (or the
 * owner). `sourceKind` is the event body's `source.kind` when known ("service" = cutex).
 */
export function systemSender(id: string | null | undefined, sourceKind?: string | null): SystemSender | null {
  const named = id ? NAMED_SERVICES[id] : undefined;
  if (named) return named;
  if (sourceKind === "service") return "cutex";
  if (!id) return null;
  // cutex services also send under a display name (`Cutex Operation Service`, `Cutex Name Service`, …; cutex src:
  // agent_bus/operation_notice_delivery.rs). Agents send as `cutex.<id>`, never `Cutex <Name>` (owner 2026-12-12).
  if (CUTEX_SERVICE_IDS.has(id) || /^cutex-[a-z0-9-]+$/.test(id) || /^Cutex(?: [A-Z][A-Za-z]*)+$/.test(id)) return "cutex";
  return null;
}

/**
 * The icon a system sender's row shows where an agent's message shows 留言 (owner 2026-12-05: 「Cutex Alarm 为什么用信封，
 * 不是系统 App 图标或闹钟图标」): 闹钟 the alarm clock, 委托系统 the delegation-state icon, 作业 the task icon; null =
 * the app logo (Cutex 系统). ONE rule for 接下来, 历史 and 待读留言 (components/SystemAvatar SystemSenderMark).
 */
export const SYSTEM_SENDER_EVENT: Readonly<Record<SystemSender, EventIconKind | null>> = {
  alarm: "alarm",
  delegation: "delegationState",
  job: "task",
  cutex: null,
};

/**
 * The system sender of an Input Ledger record (cutex input-ledger `sender.kind`, then its id), or null for an agent /
 * peer / the owner. A record whose sender kind this desktop does not know yet falls back to the record's own kind
 * (an alarm, a system notice), never to an agent's 留言.
 */
export function ledgerSystemSender(sender: { kind: string; id?: string | null }, recordKind: string): SystemSender | null {
  switch (sender.kind) {
    case "owner": case "agent": case "peer": return null;
    case "alarm": return "alarm";
    case "jobService": return "job";
    case "management": case "cutex": case "approval": return "cutex";
  }
  const byId = systemSender(sender.id ?? null, null);
  if (byId) return byId;
  if (recordKind === "alarm") return "alarm";
  if (recordKind === "systemNotice") return "cutex";
  return null;
}

export const SYSTEM_SENDER_NAME: Record<SystemSender, MessageKey> = {
  delegation: "system.delegation",
  alarm: "system.alarm",
  job: "system.job",
  cutex: "system.cutex",
};

/** The name to show for a sender: the system sender's name, else the given name. */
export function senderLabel(t: (key: MessageKey) => string, id: string | null | undefined, sourceKind: string | null | undefined, name: string): string {
  const system = systemSender(id, sourceKind);
  return system ? t(SYSTEM_SENDER_NAME[system]) : name;
}

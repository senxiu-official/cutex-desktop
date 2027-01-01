// 构筑's words for the policy's enums, as fixed key tables (no key built from a host value: a value this version does
// not know reads as its raw code through lib/unknownCode withCode).
import type { MessageKey } from "../../i18n";
import { withCode } from "../../lib/unknownCode";
import {
  WORK_MODE_CHANNEL_FAMILIES, type Actions, type Address, type Availability, type ChannelFamily, type Conditions, type Delivery,
  type Direction, type Effect, type Gate, type Join, type KnownChannel, type NodeState, type Relation, type Role, type Wake,
} from "../../../../shared/workModes";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export const PHASE_KEY: Record<string, MessageKey> = {
  disabled: "work-modes.phase.disabled", active: "work-modes.phase.active", isolating: "work-modes.phase.isolating",
  isolated: "work-modes.phase.isolated", blocked: "work-modes.phase.blocked",
};
/** A phase in words; an unknown one as 「其他状态（code）」. */
export const phaseText = (t: T, phase: string): string => (Object.hasOwn(PHASE_KEY, phase) ? t(PHASE_KEY[phase]!) : withCode(t, t("work-modes.phase.other"), phase));

export const DIRECTION_KEY: Record<Direction, MessageKey> = { send: "work-modes.dir.send", receive: "work-modes.dir.receive", both: "work-modes.dir.both" };
export const NODE_STATE_KEY: Record<NodeState, MessageKey> = { focus: "work-modes.node.focus", externalIsolation: "work-modes.node.externalIsolation", isolation: "work-modes.node.isolation" };
export const DELIVERY_KEY: Record<Delivery, MessageKey> = { normal: "work-modes.delivery.normal", hold: "work-modes.delivery.hold", reject: "work-modes.delivery.reject" };
export const WAKE_KEY: Record<Wake, MessageKey> = { normal: "work-modes.wake.normal", quiet: "work-modes.wake.quiet", defer: "work-modes.wake.defer" };
export const JOIN_KEY: Record<Join, MessageKey> = { normal: "work-modes.join.normal", offer: "work-modes.join.offer", never: "work-modes.join.never" };
export const ROLE_KEY: Record<Role, MessageKey> = { member: "work-modes.sel.role.member", deputy: "work-modes.sel.role.deputy", director: "work-modes.sel.role.director" };
export const RELATION_KEY: Record<Relation, MessageKey> = {
  sameProject: "work-modes.sel.relation.sameProject", otherProject: "work-modes.sel.relation.otherProject",
  remote: "work-modes.sel.relation.remote", unaffiliated: "work-modes.sel.relation.unaffiliated",
};
export const ADDRESS_KEY: Record<Address, MessageKey> = { explicit: "work-modes.addr.explicit", automatic: "work-modes.addr.automatic", coordinator: "work-modes.addr.coordinator" };
export const AVAILABILITY_KEY: Record<Availability, MessageKey> = { idle: "work-modes.avail.idle", busy: "work-modes.avail.busy", offline: "work-modes.avail.offline", paused: "work-modes.avail.paused" };
export const FAMILY_KEY: Record<ChannelFamily, MessageKey> = {
  work: "work-modes.family.work", contact: "work-modes.family.contact", reminder: "work-modes.family.reminder", return: "work-modes.family.return",
  request: "work-modes.family.request", assistant: "work-modes.family.assistant", management: "work-modes.family.management", projection: "work-modes.family.projection",
};
export const CHANNEL_KEY: Record<KnownChannel, MessageKey> = {
  delegate: "work-modes.channel.delegate", followUp: "work-modes.channel.followUp", reopen: "work-modes.channel.reopen", retry: "work-modes.channel.retry",
  coordinate: "work-modes.channel.coordinate", join: "work-modes.channel.join", reassign: "work-modes.channel.reassign",
  tell: "work-modes.channel.tell", wakeTell: "work-modes.channel.wakeTell", revision: "work-modes.channel.revision", attachment: "work-modes.channel.attachment",
  alarmSet: "work-modes.channel.alarmSet", alarmFire: "work-modes.channel.alarmFire", continuation: "work-modes.channel.continuation",
  result: "work-modes.channel.result", progress: "work-modes.channel.progress", question: "work-modes.channel.question", answer: "work-modes.channel.answer",
  review: "work-modes.channel.review", notice: "work-modes.channel.notice",
  requestSubmit: "work-modes.channel.requestSubmit", requestRespond: "work-modes.channel.requestRespond", requestSupplement: "work-modes.channel.requestSupplement",
  requestList: "work-modes.channel.requestList", requestSummary: "work-modes.channel.requestSummary", requestReply: "work-modes.channel.requestReply",
  assistantRequest: "work-modes.channel.assistantRequest", assistantReply: "work-modes.channel.assistantReply", assistantStatus: "work-modes.channel.assistantStatus",
  assistantContact: "work-modes.channel.assistantContact", assistantStart: "work-modes.channel.assistantStart",
  routingReview: "work-modes.channel.routingReview", directorHandoff: "work-modes.channel.directorHandoff", manageMember: "work-modes.channel.manageMember",
  spawn: "work-modes.channel.spawn", start: "work-modes.channel.start", escalate: "work-modes.channel.escalate",
  directory: "work-modes.channel.directory", queue: "work-modes.channel.queue", artifact: "work-modes.channel.artifact", activity: "work-modes.channel.activity",
  unread: "work-modes.channel.unread", receipt: "work-modes.channel.receipt", legacyRead: "work-modes.channel.legacyRead",
};

export const EFFECT_KEY: Record<Effect, MessageKey> = {
  unchanged: "work-modes.effect.unchanged", quiet: "work-modes.effect.quiet", recheck: "work-modes.effect.recheck",
  hold: "work-modes.effect.hold", reject: "work-modes.effect.reject", seal: "work-modes.effect.seal",
};
export const GATE_KEY: Record<Gate, MessageKey> = {
  eligible: "work-modes.gate.eligible", pendingReview: "work-modes.gate.pendingReview", waiting: "work-modes.gate.waiting",
  denied: "work-modes.gate.denied", unverified: "work-modes.gate.unverified",
};
/** A preview's effect in words; one this version does not know as 「其他结果（code）」. */
export const effectText = (t: T, effect: string): string => (Object.hasOwn(EFFECT_KEY, effect) ? t(EFFECT_KEY[effect as Effect]) : withCode(t, t("work-modes.effect.other"), effect));
/** The original gate in words; an unknown one with its raw code. */
export const gateText = (t: T, gate: string): string => (Object.hasOwn(GATE_KEY, gate) ? t(GATE_KEY[gate as Gate]) : withCode(t, t("work-modes.gate.other"), gate));

/** A channel in words; one this version does not know as its raw code. */
export const channelText = (t: T, channel: string): string => (Object.hasOwn(CHANNEL_KEY, channel) ? t(CHANNEL_KEY[channel as KnownChannel]) : channel);

/** Channels in words, a whole family folded into 「全部工作类」. */
export function channelsText(t: T, channels: readonly string[] | undefined): string {
  if (!channels?.length) return t("work-modes.rules.anyChannel");
  const left = new Set(channels);
  const parts: string[] = [];
  for (const [family, members] of Object.entries(WORK_MODE_CHANNEL_FAMILIES) as [ChannelFamily, readonly string[]][]) {
    if (members.every((c) => left.has(c))) {
      parts.push(t("work-modes.family.all", { family: t(FAMILY_KEY[family]) }));
      for (const c of members) left.delete(c);
    }
  }
  return [...parts, ...[...left].map((c) => channelText(t, c))].join(" · ");
}

/** The other conditions (addresses, states, queue, categories, tags) in words; empty when there are none. */
export function conditionsText(t: T, c: Conditions): string[] {
  const out: string[] = [];
  if (c.addresses?.length) out.push(c.addresses.map((a) => t(ADDRESS_KEY[a])).join("/"));
  if (c.availability?.length) out.push(c.availability.map((a) => t(AVAILABILITY_KEY[a])).join("/"));
  const min = c.minQueue ?? null, max = c.maxQueue ?? null;
  if (min !== null && max !== null) out.push(t("work-modes.cond.queue", { min, max }));
  else if (min !== null) out.push(t("work-modes.cond.queueMin", { min }));
  else if (max !== null) out.push(t("work-modes.cond.queueMax", { max }));
  if (c.categories?.length) out.push(t("work-modes.cond.categories", { list: c.categories.join(", ") }));
  if (c.tagsAll?.length) out.push(t("work-modes.cond.tagsAll", { list: c.tagsAll.join(", ") }));
  if (c.tagsAny?.length) out.push(t("work-modes.cond.tagsAny", { list: c.tagsAny.join(", ") }));
  if (c.tagsNone?.length) out.push(t("work-modes.cond.tagsNone", { list: c.tagsNone.join(", ") }));
  return out;
}

/** The set dimensions in words (an unset one inherits and is left out); 「继承」 when none would show. */
export function actionsText(t: T, a: Actions): string[] {
  const out: string[] = [];
  if (a.delivery) out.push(t(DELIVERY_KEY[a.delivery]));
  if (a.wake) out.push(t(WAKE_KEY[a.wake]));
  if (a.destination) out.push(a.destination === "normal" ? t("work-modes.destination.normal") : t("work-modes.destination.pool", { id: a.destination.pool.id, revision: a.destination.pool.revision }));
  if (a.join) out.push(t(JOIN_KEY[a.join]));
  if (a.escalation) out.push(a.escalation === "normal" ? t("work-modes.escalation.normal") : a.escalation === "never" ? t("work-modes.escalation.never") : t("work-modes.escalation.plan", { id: a.escalation.plan.id, revision: a.escalation.plan.revision }));
  return out.length ? out : [t("work-modes.rules.inherit")];
}

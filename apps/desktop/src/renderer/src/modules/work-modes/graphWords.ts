// 构筑 › 图's words: a line's answer, a member's state and symbols, the channels shown. Pure (the caller's `t`).
import type { MessageKey } from "../../i18n";
import { signalLabel } from "../../lib/attentionView";
import { WORK_MODE_CHANNEL_FAMILIES, type ChannelFamily, type NodeState, type Policy } from "../../../../shared/workModes";
import { memberState, type FoldedLine, type Line, type NodeSymbol, type Outcome } from "./graph";
import type { MemberLook } from "./graphLook";
import { FAMILY_KEY, NODE_STATE_KEY, channelText, effectText, gateText } from "./labels";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export const STATE_HINT: Record<"normal" | NodeState, MessageKey> = {
  normal: "work-modes.graph.hint.normal", focus: "work-modes.graph.hint.focus",
  externalIsolation: "work-modes.graph.hint.externalIsolation", isolation: "work-modes.graph.hint.isolation",
};
export const SYMBOL_KEY: Record<NodeSymbol, MessageKey> = {
  blocked: "work-modes.graph.sym.blocked", isolation: "work-modes.node.isolation", externalIsolation: "work-modes.node.externalIsolation",
  paused: "work-modes.graph.sym.paused", pending: "work-modes.graph.sym.pending", focus: "work-modes.node.focus",
};

export const ruleNames = (t: T, policy: Policy | null, ids: readonly string[]): string => ids.map((id) => policy?.rules.find((r) => r.id === id)?.name ?? id).join(t("work-modes.graph.listSep"));

/** One answer in words: 待确认, the original permission when it refuses (what the loadout would do does not matter), else the effect (· 待审批). */
export function outcomeWords(t: T, o: Outcome): string {
  if (o.uncertain) return t("work-modes.graph.uncertain");
  if (o.gate === "denied") return gateText(t, o.gate);
  return o.gate === "eligible" ? effectText(t, o.effect) : `${effectText(t, o.effect)} · ${gateText(t, o.gate)}`;
}

/** What the lines are asked for: 「工作类」 or one channel. */
export function filterText(t: T, filter: string): string {
  if (filter.startsWith("family:")) {
    const f = filter.slice(7);
    return Object.hasOwn(WORK_MODE_CHANNEL_FAMILIES, f) ? t("work-modes.graph.familyShort", { family: t(FAMILY_KEY[f as ChannelFamily]) }) : f;
  }
  return channelText(t, filter.slice(8));
}

const edgeWords = (t: T, e: Line["worst"]): string => {
  const now = outcomeWords(t, e);
  return e.before ? t("work-modes.graph.changed", { before: outcomeWords(t, e.before), after: now }) : now;
};
/**
 * A line's words: 「工作类 · 暂存 3/7」 — the weightiest answer and how many of the channels asked answer with its colour;
 * when those say different things, each with its count (「不允许 1 · 拒绝 6」, review r49 P3-1); when it differs from the
 * version in use, 「照常 → 暂存」; and 「待确认 N」 when other channels are unsettled (review r49 P3-2: never hidden under
 * 暂存 or 拒绝). `filter` null: without the channel part (the list's column).
 */
export function lineWords(t: T, line: Line, filter: string | null): string {
  const w = line.worst;
  const groups = new Map<string, number>();
  for (const e of line.per) if (e.tone === w.tone) { const k = edgeWords(t, e); groups.set(k, (groups.get(k) ?? 0) + 1); }
  if (!groups.size) groups.set(edgeWords(t, w), line.count);
  const share = line.total > 1 && line.count < line.total ? ` ${line.count}/${line.total}` : "";
  const what = groups.size === 1 ? `${[...groups.keys()][0]}${share}` : `${[...groups].map(([k, n]) => `${k} ${n}`).join(" · ")}${line.count < line.total ? t("work-modes.graph.ofChannels", { total: line.total }) : ""}`;
  const unsettled = w.tone === "muted" ? 0 : line.per.filter((e) => e.tone === "muted").length;
  return `${filter === null ? "" : `${filterText(t, filter)} · `}${what}${unsettled ? ` · ${t("work-modes.graph.unconfirmedN", { n: unsettled })}` : ""}`;
}

/** 其余 N 人's words (null: all 照常, nothing unsettled). */
export function foldedWords(t: T, f: FoldedLine): string | null {
  if (f.tone === "ok" && !f.unconfirmed) return null;
  if (!f.worst) return `${t("work-modes.graph.uncertain")} ${f.count}/${f.total}`;
  return `${outcomeWords(t, f.worst)} ${f.count}/${f.total}${f.unconfirmed ? ` · ${t("work-modes.graph.unconfirmedN", { n: f.unconfirmed })}` : ""}`;
}

/** Each channel's answer, for the line's tip and inspector, channels with the same answer together: 「委托、跟进：暂存」. */
export function perChannelWords(t: T, line: Line): string[] {
  const by = new Map<string, string[]>();
  for (const e of line.per) {
    const words = e.before ? t("work-modes.graph.changed", { before: outcomeWords(t, e.before), after: outcomeWords(t, e) }) : outcomeWords(t, e);
    by.set(words, [...(by.get(words) ?? []), channelText(t, e.channel)]);
  }
  return [...by].map(([words, channels]) => t("work-modes.graph.channelAnswer", { channels: channels.join(t("work-modes.graph.listSep")), words }));
}

/** The member's status as the app says it (需要你 / 出错 / 运行中 / 在线 / 离线 / 连接中). */
export function statusWord(t: T, look: MemberLook | undefined): string | null {
  if (!look?.signal) return null;
  const s = look.signal;
  return signalLabel(t, s, look.needs ?? undefined) ?? (s === "running" ? t("status.running") : s === "offline" ? t("status.offline") : s === "unknown" ? t("status.unknown") : t("status.idle"));
}

/** Under the name: the member's state in the loadout and what else the symbols say. */
export function nodeWords(t: T, policy: Policy | null, id: string, director: boolean, symbols: readonly NodeSymbol[], pending: number | null): string {
  const { state, seat } = memberState(policy, id, director);
  const words = [state ? t(NODE_STATE_KEY[state]) + (seat ? t("work-modes.graph.bySeat") : "") : t("work-modes.node.normal")];
  for (const s of symbols) {
    if (s === "paused" || s === "blocked") words.push(t(SYMBOL_KEY[s]));
    if (s === "pending") words.push(t("work-modes.graph.sym.pendingCount", { count: pending ?? 0 }));
  }
  return words.join(" · ");
}

export function nodeLabel(t: T, name: string, look: MemberLook | undefined, words: string): string {
  return [name, statusWord(t, look), words].filter(Boolean).join(" · ");
}

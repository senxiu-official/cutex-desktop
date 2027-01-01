// 构筑 › 图's pure parts (design §3.1, G3): where the members sit (a ring around the Director; positions the owner drags
// are kept on this device per host and project, nothing is sent), the batch of samples asked of the host for the
// selected member, how each answer is drawn, and the status symbols around an avatar (owner 2026-12-18). The lines come
// from the host's preview only; nothing here decides an outcome.
import { create } from "zustand";
import { ownerWindowOf } from "../../lib/ownerWindow";
import type { IconName } from "@cutex-desktop/ui-icons";
import { WORK_MODE_CHANNEL_FAMILIES, type Candidate, type Channel, type ChannelFamily, type Explanation, type NodeState, type Policy, type PreviewItem, type Ref, type Relation, type Rule, type Sample, type Subject } from "../../../../shared/workModes";
import { newRuleId } from "./edit";
import { isNodeDefault, nodeOf } from "./model";

// ── Layout ──

/** A position in the canvas, 0–1 on each axis (the canvas keeps its shape when the window is resized). */
export interface Spot { x: number; y: number }
export type Layout = Record<string, Spot>;

const MARGIN = 0.1;
const clamp = (v: number) => Math.min(1 - MARGIN, Math.max(MARGIN, v));
export const clampSpot = (s: Spot): Spot => ({ x: clamp(s.x), y: clamp(s.y) });

/** Members on one ring before a second, inner ring is used. */
const ONE_RING = 10;

/**
 * The automatic layout (整理位置): the Director in the middle, the others round it from the top, clockwise in the given
 * order; more than ONE_RING take turns on an outer and an inner ring (the inner one turned half a step) so names do not
 * touch.
 */
export function autoLayout(ids: readonly string[], director: string | null): Layout {
  const ring = ids.filter((id) => id !== director);
  const out: Layout = {};
  const centre = director !== null && ids.includes(director);
  if (centre) out[director!] = { x: 0.5, y: 0.5 };
  if (!centre && ring.length === 1) { out[ring[0]!] = { x: 0.5, y: 0.5 }; return out; }
  const two = ring.length > ONE_RING;
  const outer = two ? ring.filter((_, i) => i % 2 === 0) : ring;
  const inner = two ? ring.filter((_, i) => i % 2 === 1) : [];
  const put = (list: readonly string[], rx: number, ry: number, turn: number) => list.forEach((id, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * (i + turn)) / list.length;
    out[id] = clampSpot({ x: 0.5 + rx * Math.cos(a), y: 0.5 + ry * Math.sin(a) });
  });
  put(outer, 0.4, 0.38, 0);
  put(inner, 0.23, 0.22, 0.5);
  return out;
}

/** Each member's spot: where the owner put it, else the automatic one (members added later join the ring). */
export function placed(ids: readonly string[], director: string | null, kept: Layout | undefined): Layout {
  const auto = autoLayout(ids, director);
  const out: Layout = {};
  for (const id of ids) out[id] = kept?.[id] ? clampSpot(kept[id]!) : auto[id]!;
  return out;
}

const PREFIX = "cutex.workModes.layout.v1:";
const lkey = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);

/** A stored layout as this version reads it (anything else is dropped: the automatic spots are used). */
export function readLayout(raw: string | null): Layout | undefined {
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const out: Layout = {};
    for (const [id, s] of Object.entries(v as Record<string, unknown>)) {
      const p = s as { x?: unknown; y?: unknown } | null;
      if (p && typeof p.x === "number" && typeof p.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) out[id] = clampSpot({ x: p.x, y: p.y });
    }
    return out;
  } catch {
    return undefined;
  }
}

function loadAll(): Record<string, Layout> {
  const out: Record<string, Layout> = {};
  const s = storage();
  if (!s) return out;
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      const l = readLayout(s.getItem(k));
      if (l) out[k.slice(PREFIX.length)] = l;
    }
  } catch {
    // Storage unavailable: the automatic layout.
  }
  return out;
}

export const useLayoutStore = create<{ layouts: Record<string, Layout> }>(() => ({ layouts: loadAll() }));
export const useLayout = (hostId: string, projectId: string): Layout | undefined => useLayoutStore((s) => s.layouts[lkey(hostId, projectId)]);
export const layoutOf = (hostId: string, projectId: string): Layout | undefined => useLayoutStore.getState().layouts[lkey(hostId, projectId)];

/** Keep the owner's spots (undefined: back to the automatic layout). Only this device; nothing is sent. */
export function setLayout(hostId: string, projectId: string, layout: Layout | undefined): void {
  const k = lkey(hostId, projectId);
  const layouts = { ...useLayoutStore.getState().layouts };
  if (layout && Object.keys(layout).length) layouts[k] = layout; else delete layouts[k];
  useLayoutStore.setState({ layouts });
  try {
    if (layouts[k]) storage()?.setItem(PREFIX + k, JSON.stringify(layouts[k])); else storage()?.removeItem(PREFIX + k);
  } catch {
    // Storage full or unavailable: kept for this session.
  }
}
export const moveSpot = (hostId: string, projectId: string, id: string, spot: Spot): void => setLayout(hostId, projectId, { ...layoutOf(hostId, projectId), [id]: clampSpot(spot) });

if (typeof window !== "undefined") {
  ownerWindowOf(null).addEventListener("storage", (e) => {
    if (!e.key?.startsWith(PREFIX)) return;
    const k = e.key.slice(PREFIX.length);
    const layouts = { ...useLayoutStore.getState().layouts };
    const l = readLayout(e.newValue);
    if (l) layouts[k] = l; else delete layouts[k];
    useLayoutStore.setState({ layouts });
  });
}

// ── Lines: the samples asked and how each answer is drawn ──

export type Way = "out" | "in";
/** The host's limit on samples per preview (G §3). */
export const SAMPLE_LIMIT = 256;

/** What the lines are asked for: a whole channel group (default: 工作类) or one channel. */
export type Filter = `family:${ChannelFamily}` | `channel:${string}`;
export const DEFAULT_FILTER: Filter = "family:work";
export function channelsOf(filter: string): Channel[] {
  if (filter.startsWith("family:")) {
    const f = filter.slice(7) as ChannelFamily;
    return Object.hasOwn(WORK_MODE_CHANNEL_FAMILIES, f) ? [...WORK_MODE_CHANNEL_FAMILIES[f]] : [];
  }
  return filter.startsWith("channel:") ? [filter.slice(8)] : [];
}

const sampleKey = (channel: number, id: string) => `n:${channel}:${id}`;
/** A sample key back to its channel's place in the list asked and the other member. */
export function keyOf(key: string): { channel: number; other: string } | null {
  const m = /^n:(\d+):(.+)$/s.exec(key);
  return m ? { channel: Number(m[1]), other: m[2]! } : null;
}

/**
 * The selected member against the other members, for each channel asked, addressed explicitly. At most SAMPLE_LIMIT
 * samples: when the channels times the members would pass it, the members past it are left out (`left`).
 */
export function edgeSamples(selected: string, others: readonly string[], way: Way, channels: readonly Channel[], host: string): { samples: Sample[]; left: string[] } {
  const ref = (session: string): Ref => ({ host, session });
  const all = others.filter((o) => o !== selected);
  const fit = channels.length ? Math.floor(SAMPLE_LIMIT / channels.length) : 0;
  const asked = all.slice(0, fit);
  const samples = asked.flatMap((o) => channels.map((channel, ci) => ({
    key: sampleKey(ci, o),
    source: ref(way === "out" ? selected : o),
    target: ref(way === "out" ? o : selected),
    channel,
    address: "explicit" as const,
  })));
  return { samples, left: all.slice(fit) };
}

export type EdgeTone = "ok" | "warn" | "danger" | "muted";
/** What one explanation says, as drawn. */
export interface Outcome {
  /** The host's effect (raw when this version does not know it). */
  effect: string;
  /** The original permission's gate (eligible, pendingReview, denied …; raw when unknown). */
  gate: string;
  /** The host could not settle it (`uncertain` named something): 待确认, never drawn as 照常. */
  uncertain: boolean;
  tone: EdgeTone;
}
/** One channel's answer between the selected member and another. */
export interface Edge extends Outcome {
  other: string;
  channel: Channel;
  dash: "solid" | "dashed" | "dotted";
  /** The rules that decided it (the host's hits). */
  rules: string[];
  /** What the version in use says, when it says something else (对照). */
  before: Outcome | null;
}
const KNOWN_EFFECT_TONE: Record<string, EdgeTone> = { unchanged: "ok", quiet: "warn", recheck: "warn", hold: "warn", reject: "danger", seal: "danger" };
const DASH: Record<EdgeTone, Edge["dash"]> = { ok: "solid", warn: "dashed", danger: "dotted", muted: "dashed" };
const RANK: Record<EdgeTone, number> = { ok: 0, muted: 1, warn: 2, danger: 3 };

function outcome(exp: Explanation | null, uncertainNamed: boolean): Outcome {
  const effect = exp?.effect ?? "unknown";
  const gate = exp?.original.gate ?? "unknown";
  const uncertain = uncertainNamed || !exp;
  let tone: EdgeTone = uncertain ? "muted" : (KNOWN_EFFECT_TONE[effect] ?? "muted");
  // The original permission refuses it anyway: drawn as refused whatever the loadout says.
  if (!uncertain && gate === "denied") tone = "danger";
  else if (!uncertain && tone === "ok" && gate !== "eligible") tone = "warn";
  return { effect, gate, uncertain, tone };
}
const sameOutcome = (a: Outcome, b: Outcome) => a.effect === b.effect && a.gate === b.gate && a.uncertain === b.uncertain;

/**
 * One answer as a line: the explanation for what was asked, and the one in use when it says something else (对照). Only
 * when the version in use was asked (`"current"`) may its own explanation stand in; for a draft, another version or
 * turning off, a missing one is 待确认 — never what the version in use says (it could read 照常 for a draft that holds it).
 */
export function edgeOf(item: PreviewItem, asked: Candidate, channels: readonly Channel[] = []): Edge {
  const k = keyOf(item.key);
  const exp = item.candidate ?? (asked === "current" ? item.current : null);
  const now = outcome(exp, item.uncertain.length > 0);
  // `uncertain` is about the compared answer; the one in use is shown only when the host gave one.
  const was = item.candidate && item.current ? outcome(item.current, false) : null;
  return {
    ...now,
    other: k?.other ?? item.key,
    channel: k ? (channels[k.channel] ?? "") : "",
    dash: DASH[now.tone],
    rules: [...new Set((exp?.hits ?? []).map((h) => h.rule))],
    before: was && !sameOutcome(was, now) ? was : null,
  };
}

/** The selected member's line to another: every channel asked, drawn as the weightiest answer. */
export interface Line {
  other: string;
  /** The weightiest answer (refused over held over 待确认 over 照常; the first channel among equals). */
  worst: Edge;
  /** How many of the channels asked answer with the weightiest one's colour (review r49 P3-1: not only its exact words), of how many. */
  count: number;
  total: number;
  /** Any channel's answer differs from the version in use. */
  changed: boolean;
  per: Edge[];
  rules: string[];
}
export function linesOf(items: readonly PreviewItem[], asked: Candidate, channels: readonly Channel[]): Map<string, Line> {
  const by = new Map<string, Edge[]>();
  for (const item of items) {
    const e = edgeOf(item, asked, channels);
    by.set(e.other, [...(by.get(e.other) ?? []), e]);
  }
  const out = new Map<string, Line>();
  for (const [other, per] of by) {
    const worst = per.reduce((a, b) => (RANK[b.tone] > RANK[a.tone] ? b : a));
    out.set(other, {
      other, worst, per, total: per.length,
      count: per.filter((e) => e.tone === worst.tone).length,
      changed: per.some((e) => e.before !== null),
      rules: [...new Set(per.flatMap((e) => e.rules))],
    });
  }
  return out;
}

/** Whether the loadout refuses it (reject / seal: a rule or a member's state in it), not the original permission. */
export const refusedByLoadout = (e: Outcome): boolean => !e.uncertain && (e.effect === "reject" || e.effect === "seal");

// ── Status symbols (owner 2026-12-18): what the avatar itself does not say ──
// The avatar keeps the app's own status look (components/Avatar via StatusAvatar: online dot, running ring, the
// 需要你 / 出错 corner badge, offline faded). The loadout adds one symbol in the free top-left corner — the most
// pressing of these — and the rest in words; icons from the shared table (@cutex-desktop/ui-icons).

export type NodeSymbol = "blocked" | "isolation" | "externalIsolation" | "paused" | "pending" | "focus";
// The member's own isolation first: 被构筑拒绝 depends on who is selected and must not cover it.
export const SYMBOL_ORDER: readonly NodeSymbol[] = ["isolation", "externalIsolation", "blocked", "paused", "pending", "focus"];
export const SYMBOL_ICON: Record<NodeSymbol, IconName> = {
  blocked: "denied", isolation: "lock", externalIsolation: "offline", paused: "paused", pending: "waiting", focus: "muted",
};
export const SYMBOL_TONE: Record<NodeSymbol, "danger" | "warn"> = {
  blocked: "danger", isolation: "danger", externalIsolation: "warn", paused: "warn", pending: "warn", focus: "warn",
};

export function nodeSymbols(input: { state: NodeState | (string & {}) | null; paused: boolean; pending: number | null; blocked: boolean }): NodeSymbol[] {
  const on = new Set<NodeSymbol>();
  if (input.blocked) on.add("blocked");
  if (input.state === "isolation") on.add("isolation");
  if (input.state === "externalIsolation") on.add("externalIsolation");
  if (input.state === "focus") on.add("focus");
  if (input.paused) on.add("paused");
  if ((input.pending ?? 0) > 0) on.add("pending");
  return SYMBOL_ORDER.filter((s) => on.has(s));
}

/**
 * A member's state in the loadout: its own entry, else (the Director) the Director seat's. `seat`: the state comes from
 * the seat, not the member.
 */
export function memberState(policy: Policy | null, id: string, director: boolean): { state: NodeState | null; seat: boolean } {
  if (!policy) return { state: null, seat: false };
  const own = nodeOf(policy, { session: id });
  if (own) return { state: own.state, seat: false };
  const seat = director ? nodeOf(policy, "director" as Subject) : undefined;
  return seat ? { state: seat.state, seat: true } : { state: null, seat: false };
}

/** The rules that name this member on either side (its receive default as this desktop writes it is not one of them). */
export function memberRules(policy: Policy, host: string, id: string): Rule[] {
  const names = (s: Rule["source"]) => typeof s === "object" && "session" in s && s.session.id === id && s.session.host === host;
  return policy.rules.filter((r) => (names(r.source) || names(r.target)) && !isNodeDefault(r, host, id));
}

/** 其余 N 人's one line: the weightiest answer of the folded members, 待确认 counted for every one without an answer. */
export interface FoldedLine {
  tone: EdgeTone;
  /** The weightiest answer (null: 待确认 is the weightiest). */
  worst: Edge | null;
  /** How many folded members answer with that colour, of how many. */
  count: number;
  total: number;
  /** Folded members with no answer (not asked: past the host's limit) or an unsettled one. */
  unconfirmed: number;
}
/**
 * A member the host gave no answer for (left out past the sample limit) is 待确认, never 照常 (review r49 G3b P2-1): a
 * group of members answering 照常 with some not asked is drawn as 待确认.
 */
export function foldedLine(folded: readonly string[], lines: ReadonlyMap<string, Line>): FoldedLine | null {
  if (!folded.length) return null;
  const got = folded.map((id) => lines.get(id)).filter((l): l is Line => !!l);
  const unconfirmed = folded.length - got.length + got.filter((l) => l.worst.tone === "muted").length;
  const top = got.length ? got.reduce((a, b) => (RANK[b.worst.tone] > RANK[a.worst.tone] ? b : a)).worst : null;
  const tone: EdgeTone = !top || (unconfirmed > 0 && RANK.muted > RANK[top.tone]) ? "muted" : top.tone;
  return { tone, worst: tone === "muted" ? null : top, count: tone === "muted" ? unconfirmed : got.filter((l) => l.worst.tone === tone).length, total: folded.length, unconfirmed };
}
/** The order of weight of the colours (照常 < 待确认 < 暂存类 < 拒绝). */
export const toneRank = (tone: EdgeTone): number => RANK[tone];

// ── Rules for one line (连线, 选中线) ──

const names = (s: Rule["source"], host: string, id: string) => typeof s === "object" && "session" in s && s.session.host === host && s.session.id === id;
/** The rules made for exactly this pair: from `from`, to `to` (both concrete sessions), in the policy's order. */
export const pairRules = (policy: Policy, host: string, from: string, to: string): Rule[] =>
  policy.rules.filter((r) => names(r.source, host, from) && names(r.target, host, to));

/**
 * A new rule for one line: received by `to` from `from`, for the channels the graph is showing, after the other rules;
 * it starts with one effect (waking quietly) as the host requires one, to be changed in the line's inspector.
 */
export function pairRule(policy: Policy, host: string, from: string, to: string, name: string, channels: readonly Channel[]): Rule {
  const order = policy.rules.reduce((m, r) => Math.max(m, r.order + 1), 0);
  return {
    id: newRuleId(policy), name, enabled: true, direction: "receive",
    source: { session: { host, id: from } }, target: { session: { host, id: to } },
    priority: 0, order, when: channels.length ? { channels: [...channels] } : {}, then: { wake: "quiet" },
  };
}

// ── 其他项目 / 远端主机 (aggregate nodes) ──
// No concrete member stands behind them, so nothing can be asked of the host: their lines follow only the selected
// member's own state in the loadout (the two isolations refuse them, contract A §nodes), and say so.

export type Aggregate = "otherProject" | "remote";
export const AGGREGATES: readonly Aggregate[] = ["otherProject", "remote"];
/** The line to an aggregate node: refused by the selected member's isolation, else none (not computed). */
export const aggregateRefused = (state: NodeState | null): boolean => state === "isolation" || state === "externalIsolation";
/** The rules naming this relation on either side (shown, never resolved here). */
export const relationRules = (policy: Policy, relation: Relation): Rule[] =>
  policy.rules.filter((r) => [r.source, r.target].some((s) => typeof s === "object" && "relation" in s && s.relation === relation));

// ── Many members (more than FOLD) ──

/** Past this many members the graph folds the members nothing sets into one node, and opens on 列表. */
export const FOLD = 24;
/** The members drawn on their own: every one up to FOLD; past it, those in `keep` (set, selected, needing attention). */
export function foldMembers(ids: readonly string[], keep: ReadonlySet<string>, open: boolean): { shown: string[]; folded: string[] } {
  if (open || ids.length <= FOLD) return { shown: [...ids], folded: [] };
  return { shown: ids.filter((id) => keep.has(id)), folded: ids.filter((id) => !keep.has(id)) };
}

// ── Where the lines' words go (review r49 P3-4: many lines' words pressed on one another) ──

/** A label's rough width in px at the caption size: CJK and full-width characters wider, plus the pill's padding. */
export const labelWidth = (text: string): number => [...text].reduce((w, c) => w + (/[\u2E80-\uFFEF]/.test(c) ? 12 : 6.5), 14);
const LABEL_H = 20;
/** Places tried along a line, from the selected member's end (the first is the usual one). */
const ALONG = [0.6, 0.75, 0.45, 0.85, 0.35, 0.5];
/**
 * Each label's place along its line: in the given order (the weightiest first), the first place whose box does not
 * cover a label already placed; when every one does, the place covering least. Pixel spots; nothing is hidden.
 */
export function placeLabels(items: readonly { key: string; a: Spot; b: Spot; width: number }[], gap: number): Map<string, Spot> {
  const boxes: { x: number; y: number; w: number }[] = [];
  const out = new Map<string, Spot>();
  const cover = (x: number, y: number, w: number) => boxes.reduce((s, b) => s + Math.max(0, Math.min(x + w / 2, b.x + b.w / 2) - Math.max(x - w / 2, b.x - b.w / 2)) * Math.max(0, LABEL_H - Math.abs(y - b.y)), 0);
  for (const it of items) {
    const len = Math.hypot(it.b.x - it.a.x, it.b.y - it.a.y);
    const at = (f: number): Spot => {
      if (len <= gap * 2) return { x: (it.a.x + it.b.x) / 2, y: (it.a.y + it.b.y) / 2 };
      const along = gap + (len - gap * 2) * f;
      return { x: it.a.x + ((it.b.x - it.a.x) / len) * along, y: it.a.y + ((it.b.y - it.a.y) / len) * along };
    };
    let best = at(ALONG[0]!), least = cover(best.x, best.y, it.width);
    for (const f of ALONG.slice(1)) {
      if (least === 0) break;
      const p = at(f), c = cover(p.x, p.y, it.width);
      if (c < least) { best = p; least = c; }
    }
    boxes.push({ x: best.x, y: best.y, w: it.width });
    out.set(it.key, best);
  }
  return out;
}

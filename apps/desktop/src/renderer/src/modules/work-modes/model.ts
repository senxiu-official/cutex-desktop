// 构筑's pure helpers: how a head and a command read, the rule order the host decides in (for display only), the
// desktop's starting templates, the difference between two versions, and the change that undoes a switch. Nothing here
// decides an outcome: that is the host's (preview / traffic).
import type { TagTone } from "../../components/Tag";
import { formatWhen } from "../../lib/time";
import type { Change, Command, Head, Policy, PolicyNode, Receipt, Rule, Saved, Selector, Subject } from "../../../../shared/workModes";

export const KNOWN_PHASES = ["disabled", "active", "isolating", "isolated", "blocked"] as const;
const PHASE_TONE: Record<string, TagTone> = { disabled: "neutral", active: "ok", isolating: "attention", isolated: "danger", blocked: "danger" };
export const phaseTone = (phase: string): TagTone => PHASE_TONE[phase] ?? "neutral";

/** What a command did: save / activate / disable, or unknown (a version this build could not read). */
export type ChangeKind = "save" | "activate" | "disable" | "unknown";
export function changeKind(command: Command | null): ChangeKind {
  if (!command) return "unknown";
  const c = command.change;
  if (c === "disable") return "disable";
  return "save" in c ? "save" : "activate" in c ? "activate" : "unknown";
}
export const savedPolicy = (command: Command | null): Policy | null => (command && typeof command.change === "object" && "save" in command.change ? command.change.save : null);

/**
 * The change that puts back what was in use before a switch: the earlier active revision again, or off. Null when
 * nothing changes (it was already that).
 */
export function undoChange(before: number | null, after: number | null): Change | null {
  if (before === after) return null;
  return before === null ? "disable" : { activate: { version: before } };
}

/** Whether the project may be changed from here: a current binding and a phase the host could vouch for. */
export const writable = (head: Head): boolean => head.binding === "current";

// ── Rule order (batch A §4, work-mode-study 2026-12-18): four layers, then priority ↓, order ↑ ──

const isSession = (s: Selector) => typeof s === "object" && "session" in s;
export function ruleLayer(r: Rule): 1 | 2 | 3 | 4 {
  if (isSession(r.source) && isSession(r.target)) return 4;
  if (r.source === "any" && r.target === "any") return 1;
  if (r.source === "any" || r.target === "any") return 2;
  return 3;
}
/** The rules in the order the host weighs them (display only; the host decides). Stable for equal ranks. */
export function ruleOrder(rules: readonly Rule[]): Rule[] {
  return rules.map((r, i) => ({ r, i })).sort((a, b) => ruleLayer(b.r) - ruleLayer(a.r) || b.r.priority - a.r.priority || a.r.order - b.r.order || a.i - b.i).map((x) => x.r);
}

// ── Node defaults (design §3.1; work-mode-study 2026-12-18) ──

/** The desktop's id for a member's 「收到时默认」 rule. */
export const nodeRuleId = (sessionId: string): string => `node.${sessionId}.receive`;
/**
 * Whether a rule is exactly a member's receive default as this desktop writes it: receive, from anyone, to that session,
 * no conditions, only delivery / wake / join. Anything else under that id is an ordinary rule (edited in the table).
 */
export function isNodeDefault(r: Rule, host: string, sessionId: string): boolean {
  const t = r.target;
  const when = Object.values(r.when).every((v) => v === undefined || v === null || (Array.isArray(v) && v.length === 0));
  const then = Object.keys(r.then).every((k) => k === "delivery" || k === "wake" || k === "join");
  return r.id === nodeRuleId(sessionId) && r.direction === "receive" && r.source === "any" && typeof t === "object" && "session" in t && t.session.host === host && t.session.id === sessionId && when && then;
}

export const subjectKey = (s: Subject): string => (s === "director" ? "director" : `session:${s.session}`);
export const nodeOf = (p: Policy, s: Subject): PolicyNode | undefined => p.nodes.find((n) => subjectKey(n.subject) === subjectKey(s));

// ── Templates (owner-approved design §10.6: three desktop starting points; a copy is an ordinary loadout) ──

export type Template = "blank" | "focus" | "release";
export const TEMPLATES: readonly Template[] = ["blank", "focus", "release"];

/** A fresh policy id: stable, within the host's text rules. */
export const newPolicyId = (): string => `wm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A starting policy. Rule names are the caller's words (translated); the rules only narrow: quiet / defer wakes, hold
 * new work while the recipient is busy.
 */
export function templatePolicy(kind: Template, id: string, name: string, words: { quietNotes: string; deferAlarms: string; holdBusy: string }): Policy {
  const rules: Rule[] = [];
  if (kind === "focus" || kind === "release") {
    rules.push({ id: "quiet-notes", name: words.quietNotes, enabled: true, direction: "receive", source: "any", target: "any", priority: 0, order: 0, when: { channels: ["wakeTell"] }, then: { wake: "quiet" } });
  }
  if (kind === "focus") {
    rules.push({ id: "defer-alarms", name: words.deferAlarms, enabled: true, direction: "receive", source: "any", target: "any", priority: 0, order: 1, when: { channels: ["alarmFire"] }, then: { wake: "defer" } });
  }
  if (kind === "release") {
    rules.push({ id: "hold-busy", name: words.holdBusy, enabled: true, direction: "receive", source: "any", target: "any", priority: 0, order: 1, when: { channels: ["delegate", "followUp", "reopen"], availability: ["busy"] }, then: { delivery: "hold" } });
  }
  return { schema: 1, id, name, nodes: [], rules };
}

// ── Comparing two versions ──

export interface PolicyDiff {
  renamed: { from: string; to: string } | null;
  added: Rule[];
  removed: Rule[];
  changed: { before: Rule; after: Rule }[];
  nodes: { subject: Subject; before: PolicyNode["state"] | null; after: PolicyNode["state"] | null }[];
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function diffPolicies(before: Policy, after: Policy): PolicyDiff {
  const old = new Map(before.rules.map((r) => [r.id, r]));
  const now = new Map(after.rules.map((r) => [r.id, r]));
  const nodes = new Map<string, PolicyDiff["nodes"][number]>();
  for (const n of before.nodes) nodes.set(subjectKey(n.subject), { subject: n.subject, before: n.state, after: null });
  for (const n of after.nodes) {
    const k = subjectKey(n.subject), cur = nodes.get(k);
    nodes.set(k, { subject: n.subject, before: cur?.before ?? null, after: n.state });
  }
  return {
    renamed: before.name === after.name ? null : { from: before.name, to: after.name },
    added: after.rules.filter((r) => !old.has(r.id)),
    removed: before.rules.filter((r) => !now.has(r.id)),
    changed: after.rules.filter((r) => old.has(r.id) && !same(old.get(r.id), r)).map((r) => ({ before: old.get(r.id)!, after: r })),
    nodes: [...nodes.values()].filter((n) => n.before !== n.after),
  };
}
export const emptyDiff = (d: PolicyDiff): boolean => !d.renamed && !d.added.length && !d.removed.length && !d.changed.length && !d.nodes.length;

/** The receipt of the revision a loadout's head names (the save the active revision points at). */
export const receiptOf = (items: readonly Receipt[], revision: number | null): Receipt | undefined => (revision === null ? undefined : items.find((r) => r.revision === revision));

/** An RFC 3339 time as the app writes times (「12 分钟前」, 「11:02」, 「昨天 18:40」…). */
export const whenText = (iso: string, locale: Parameters<typeof formatWhen>[2]): string => formatWhen(Date.parse(iso) / 1000, Date.now(), locale);

/**
 * The receipt that put the current state in place: walking back from the newest receipt while `active` stays the same,
 * the oldest of that run (saves in between leave `active` unchanged). Undefined when the run reaches past the loaded
 * page (not known yet) or there is no history.
 */
export function switchedBy(items: readonly Receipt[], active: number | null, complete: boolean): Receipt | undefined {
  let found: Receipt | undefined;
  for (const r of items) {
    if (r.active !== active) return found;
    found = r;
  }
  return complete ? found : undefined;
}

/** The versions to show: the one in use first (even an older save of its loadout), then each loadout's newest save. */
export function versionsOf(head: Head, saved: readonly Saved[]): { version: number; name: string; inUse: boolean }[] {
  const out: { version: number; name: string; inUse: boolean }[] = [];
  if (head.active !== null) out.push({ version: head.active, name: head.activeName ?? saved.find((s) => s.active)?.name ?? "", inUse: true });
  for (const s of saved) if (s.version !== head.active) out.push({ version: s.version, name: s.name, inUse: false });
  return out;
}

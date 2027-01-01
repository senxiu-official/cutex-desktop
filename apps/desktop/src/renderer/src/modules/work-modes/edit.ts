// 构筑 › 规则 editing helpers (G2): pure changes to a draft policy, the checks this desktop can make before the host
// does (the host's validation stays the authority), and the host's refusal read back onto rows and fields.
import {
  isWorkModeText, WORK_MODE_LIMITS, type Actions, type Conditions, type Delivery, type Join, type NodeState, type Policy, type Rule, type Subject, type Wake,
} from "../../../../shared/workModes";
import { diffPolicies, isNodeDefault, nodeRuleId, subjectKey } from "./model";

/** Changes of a draft against the version it started from: each added / removed / changed rule, member state and the name count once. */
export function changeCount(base: Policy | null, draft: Policy): number {
  if (!base) return draft.rules.length + draft.nodes.length + 1;
  const d = diffPolicies(base, draft);
  return (d.renamed ? 1 : 0) + d.added.length + d.removed.length + d.changed.length + d.nodes.length;
}

const utf8 = (s: string) => new TextEncoder().encode(s).length;

/** A rule id made here: unique in the policy, within the host's text rules. */
export function newRuleId(policy: Policy): string {
  const taken = new Set(policy.rules.map((r) => r.id));
  for (;;) {
    const id = `r-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    if (!taken.has(id)) return id;
  }
}

/** A new rule at the end of its layer: anyone → anyone, received, waking quietly (one dimension set, as the host requires). */
export function blankRule(policy: Policy, name: string): Rule {
  const order = policy.rules.reduce((m, r) => Math.max(m, r.order + 1), 0);
  return { id: newRuleId(policy), name, enabled: true, direction: "receive", source: "any", target: "any", priority: 0, order, when: {}, then: { wake: "quiet" } };
}

export function putRule(policy: Policy, rule: Rule): Policy {
  const i = policy.rules.findIndex((r) => r.id === rule.id);
  return { ...policy, rules: i < 0 ? [...policy.rules, rule] : policy.rules.map((r, j) => (j === i ? rule : r)) };
}
export const dropRule = (policy: Policy, id: string): Policy => ({ ...policy, rules: policy.rules.filter((r) => r.id !== id) });

/** A member's state in the loadout: null = 正常 (no entry). */
export function setNodeState(policy: Policy, subject: Subject, state: NodeState | null): Policy {
  const k = subjectKey(subject);
  const rest = policy.nodes.filter((n) => subjectKey(n.subject) !== k);
  return { ...policy, nodes: state === null ? rest : [...rest, { subject, state }] };
}

// ── 收到时默认: the member's receive rule (work-mode-study 2026-12-18 convention) ──

export type NodeDefault = { kind: "none" } | { kind: "ok"; rule: Rule } | { kind: "custom"; rule: Rule };
/** The member's receive default: none yet, one written by the convention, or a rule under that id this desktop does not rewrite. */
export function nodeDefaultOf(policy: Policy, host: string, sessionId: string): NodeDefault {
  const rule = policy.rules.find((r) => r.id === nodeRuleId(sessionId));
  if (!rule) return { kind: "none" };
  return isNodeDefault(rule, host, sessionId) ? { kind: "ok", rule } : { kind: "custom", rule };
}
export type DefaultDim = "delivery" | "wake" | "join";
export type DefaultValue = Delivery | Wake | Join;
/**
 * Set one dimension of a member's receive default (null = 继承). The rule is created on the first value and removed
 * when every dimension inherits again. A rule under the id that is not the convention's is left untouched (null).
 */
export function setNodeDefault(policy: Policy, host: string, sessionId: string, dim: DefaultDim, value: DefaultValue | null, name: string): Policy | null {
  const cur = nodeDefaultOf(policy, host, sessionId);
  if (cur.kind === "custom") return null;
  const then: Actions = { ...(cur.kind === "ok" ? cur.rule.then : {}) };
  if (value === null) delete then[dim]; else (then as Record<DefaultDim, DefaultValue>)[dim] = value;
  const id = nodeRuleId(sessionId);
  if (!Object.values(then).some((v) => v !== undefined && v !== null)) return dropRule(policy, id);
  if (utf8(id) > WORK_MODE_LIMITS.text) return null;
  const rule: Rule = cur.kind === "ok"
    ? { ...cur.rule, then }
    : { id, name, enabled: true, direction: "receive", source: "any", target: { session: { host, id: sessionId } }, priority: 0, order: 0, when: {}, then };
  return putRule(policy, rule);
}

// ── Checks before sending (the host's validation stays the authority) ──

export type Problem = "name" | "then" | "queue" | "list" | "id";
const set = (v: unknown) => v !== undefined && v !== null;
/** What this desktop can tell is wrong with a rule (empty: nothing it can see). */
export function ruleProblems(r: Rule, policy: Policy): Problem[] {
  const out: Problem[] = [];
  if (!isWorkModeText(r.name)) out.push("name");
  if (!isWorkModeText(r.id) || policy.rules.filter((x) => x.id === r.id).length > 1) out.push("id");
  if (!Object.values(r.then).some(set)) out.push("then");
  const min = r.when.minQueue ?? null, max = r.when.maxQueue ?? null;
  if (min !== null && max !== null && min > max) out.push("queue");
  const lists = [r.when.categories, r.when.tagsAll, r.when.tagsAny, r.when.tagsNone];
  if (lists.some((l) => l && (l.length > WORK_MODE_LIMITS.set || !l.every(isWorkModeText)))) out.push("list");
  return out;
}

/** Words typed as a list (comma, 、, ；, new line) → trimmed, unique, non-empty. */
export function splitList(text: string): string[] {
  return [...new Set(text.split(/[,，、;；\n]/).map((s) => s.trim()).filter(Boolean))];
}

/** Conditions without empty lists and unset numbers (the host reads an empty list as "any" too; the saved body stays small). */
export function tidyWhen(c: Conditions): Conditions {
  const out: Conditions = {};
  for (const [k, v] of Object.entries(c) as [keyof Conditions, unknown][]) {
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

// ── The host's refusal on rows and fields ──

export interface Invalid {
  code: string;
  message: string;
  /** Rule ids the host named (each unique in what was submitted). */
  rules: Set<string>;
  /** Field paths the host named, per rule id ("" = the policy itself). */
  fields: Map<string, string[]>;
}
const VALIDATION = new Set(["invalid_work_mode", "ambiguous_rules"]);

/** Whether `path` ("when.channels", "nodes[2].state") names something present in `value`. */
function present(value: unknown, path: string): boolean {
  if (path === "") return true;
  let cur: unknown = value;
  for (const part of path.split(".")) {
    const m = /^([A-Za-z_$][\w$]*)(?:\[(\d+)\])?$/.exec(part);
    if (!m || !cur || typeof cur !== "object" || !Object.hasOwn(cur, m[1]!)) return false;
    cur = (cur as Record<string, unknown>)[m[1]!];
    if (m[2] !== undefined) {
      if (!Array.isArray(cur) || Number(m[2]) >= cur.length) return false;
      cur = cur[Number(m[2])];
    }
  }
  return true;
}

/**
 * Read `details` of a validation refusal (G v4 §2, work-mode-study 2026-12-19): optional `rules` (ids of the submitted
 * policy, one id also as an array) and `path` (relative to the submitted policy, 0-based: "rules[3].when.channels").
 * Only places that map onto what was submitted count: an id that is not there or not unique, a path to nothing, or a
 * path to another rule than the ids name leaves no marks at all — the raw code and the host's message stay at the top.
 * Null for other refusals.
 */
export function invalidOf(code: string, message: string, details: unknown, policy: Policy): Invalid | null {
  if (!VALIDATION.has(code)) return null;
  const none: Invalid = { code, message, rules: new Set(), fields: new Map() };
  const d = details && typeof details === "object" ? (details as Record<string, unknown>) : {};
  const count = (id: string) => policy.rules.filter((r) => r.id === id).length;
  const rules = new Set<string>();
  if (d.rules !== undefined) {
    if (!Array.isArray(d.rules) || !d.rules.every((id) => typeof id === "string" && count(id) === 1)) return none;
    for (const id of d.rules as string[]) rules.add(id);
  }
  const fields = new Map<string, string[]>();
  if (d.path !== undefined) {
    if (typeof d.path !== "string") return none;
    const m = /^rules\[(\d+)\](?:\.(.+))?$/.exec(d.path);
    if (m) {
      const rule = policy.rules[Number(m[1])];
      const field = m[2] ?? "";
      if (!rule || count(rule.id) !== 1 || !present(rule, field)) return none;
      // The ids and the path must point at the same rule.
      if (rules.size && !rules.has(rule.id)) return none;
      rules.add(rule.id);
      fields.set(rule.id, [field]);
    } else {
      if (!present(policy, d.path) || d.path.startsWith("rules")) return none;
      fields.set("", [d.path]);
    }
  }
  return { code, message, rules, fields };
}

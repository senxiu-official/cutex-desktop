// Approvals of a workflow's hidden steps (cutex r349): a step runs in a session the sidebar does not list, and its native
// approval waits on the owner. The host's attention snapshot files it under that session with `workflowStep` (run, step)
// and `activityLink` (the native request). The 需要你 list shows one item per workflow run — its name, and the
// steps waiting — and opening it shows those requests (components/WorkflowStepApprovals), answered through the existing
// reply path (store.respond). Hosts without these fields: nothing here, the list is as before. Pure; no React.
import type { AttentionNativeRequestLink, AttentionNeed, AttentionWorkflowStep } from "../../../shared/attention";
import type { AttentionChip } from "./agentAttention";
import type { HostAttention } from "./hostAttention";
import { hostKey } from "./hostKeys";
import { needsYouOf, type NeedItem } from "./needItems";

/** The chip id prefix of a workflow run's item (agent ids never start with it). */
export const WORKFLOW_NEED_PREFIX = "wf:";

/** One hidden step's approval: its session (`agentId`), the run / step, and the request to answer. */
export interface WorkflowStepNeed {
  agentId: string;
  itemKey: string;
  step: AttentionWorkflowStep;
  link: AttentionNativeRequestLink;
  /** The host's title: the workflow, the step and the native approval's own title. */
  title: string;
  at: string | null;
}

/** A workflow run's waiting approvals (in the host's order). */
export interface WorkflowNeedGroup {
  runId: string;
  name: string;
  steps: WorkflowStepNeed[];
}

/** A step's approval as cutex files it: a native approval with its run / step, linked to that same step session. */
export function workflowStepNeed(agentId: string, need: AttentionNeed): WorkflowStepNeed | null {
  if (need.kind !== "approval" || !need.workflowStep || !need.activityLink) return null;
  // The link names the step's own session; one pointing elsewhere (the author) is not this item's.
  if (need.activityLink.sessionId !== agentId) return null;
  return { agentId, itemKey: need.itemKey, step: need.workflowStep, link: need.activityLink, title: need.title, at: need.at };
}

/**
 * The host's hidden-step approvals grouped by run. `listed`: agents the sidebar shows — their needs stay on their own
 * row (a step session the owner can see is an agent there). `keep`: the owner's to handle (lib/ownerNeedFilter).
 */
export function workflowNeedGroups(state: HostAttention, listed: (agentId: string) => boolean, keep: (need: AttentionNeed) => boolean = () => true): WorkflowNeedGroup[] {
  const groups = new Map<string, WorkflowNeedGroup>();
  for (const [agentId, agent] of state.agents) {
    if (listed(agentId)) continue;
    for (const n of agent.needs) {
      const step = workflowStepNeed(agentId, n);
      if (!step || !keep(n)) continue;
      const g = groups.get(step.step.runId) ?? { runId: step.step.runId, name: step.step.name, steps: [] };
      g.steps.push(step);
      groups.set(step.step.runId, g);
    }
  }
  return [...groups.values()];
}

export interface WorkflowNeedItemsInput {
  /** The hosts in view. */
  hosts: readonly string[];
  stateOf: (hostId: string) => HostAttention | null;
  /** The sidebar lists this agent of the host. */
  listed: (hostId: string, agentId: string) => boolean;
  ownerNeed?: (hostId: string, need: AttentionNeed) => boolean;
}

/** One 需要你 item per workflow run with hidden steps waiting (hosts with read state only). */
export function workflowNeedItems({ hosts, stateOf, listed, ownerNeed }: WorkflowNeedItemsInput): NeedItem[] {
  const out: NeedItem[] = [];
  for (const host of hosts) {
    const state = stateOf(host);
    if (!state) continue;
    for (const g of workflowNeedGroups(state, (id) => listed(host, id), ownerNeed ? (n) => ownerNeed(host, n) : undefined)) {
      const id = `${WORKFLOW_NEED_PREFIX}${g.runId}`;
      const key = hostKey(host, id);
      const need = needsYouOf(g.steps.map((s) => ({ kind: "approval", id: null, title: s.title, at: s.at, itemKey: s.itemKey })));
      const at = Math.max(0, ...g.steps.map((s) => (s.at ? Date.parse(s.at) : 0)).filter(Number.isFinite));
      const chip: AttentionChip = { id, key, hostId: host, name: g.name, signal: "needsYou", reason: "confirm", count: g.steps.length, askId: null, at };
      out.push({ chip, host, key, row: undefined, need, itemKeys: g.steps.map((s) => s.itemKey), workflow: g });
    }
  }
  return out;
}

/** The items a × on a run's item dismisses, by step session (the host dismisses per agent). */
export function dismissalsByAgent(group: WorkflowNeedGroup): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of group.steps) out.set(s.agentId, [...(out.get(s.agentId) ?? []), s.itemKey]);
  return out;
}

/** A step's words: its label, else 「第 N 步」 (callIndex from 0). */
export function stepWords(step: AttentionWorkflowStep, t: (key: "workflowNeeds.stepN", vars: { n: number }) => string): string {
  return step.label ?? t("workflowNeeds.stepN", { n: step.callIndex + 1 });
}

/** What a step's session view holds of the linked request (the fields of store SessionView this reads). */
export interface StepViewLike {
  loading: boolean;
  error: string | null;
  resyncing: boolean;
  runtimeGeneration: number;
  timeline: { pending: ReadonlyMap<string, { id: string | number }>; answering: ReadonlySet<string> };
}

/**
 * The linked request in the step's session: `loading` (not read yet), `failed` (the read failed), `answering` (a reply
 * is on its way), `open` (pending, same runtime generation: may be answered), `stale` (the view is being read again:
 * shown, not answered), or `gone` (answered elsewhere, expired, or of another runtime generation — never answered here;
 * the host's state is read again).
 */
export function stepRequestState(view: StepViewLike | undefined, step: WorkflowStepNeed): "loading" | "failed" | "answering" | "open" | "stale" | "gone" {
  if (!view || view.loading) return "loading";
  if (view.error) return "failed";
  const key = String(step.link.requestId);
  if (view.timeline.answering.has(key)) return "answering";
  // The map is keyed by the id as text; the request must be the linked one by type and value (7 is not "7").
  const here = view.runtimeGeneration === step.step.runtimeGeneration && view.timeline.pending.get(key)?.id === step.link.requestId;
  if (here) return view.resyncing ? "stale" : "open";
  return view.resyncing ? "loading" : "gone";
}

import { record, toolArgs } from "@cutex-desktop/cutex-client/toolRows";
import { runtimeComplete, runtimeFailure, runtimeResult, type PaRuntimeResult, type RuntimeItem } from "./paRuntimeResult";
import { cutexToolCall, type CutexToolCall } from "./cutexToolRows";

const NAME = "pa_director_runtime";
const PREFIXED = "mcp__cutex__pa_director_runtime";

export function isPaDirectorRuntimeTool(item: RuntimeItem): boolean {
  if (item.type === "mcpToolCall") {
    return (item.server === "cutex" && (item.tool === NAME || item.tool === PREFIXED))
      || (item.server === "claude" && item.tool === PREFIXED);
  }
  return item.type === "dynamicToolCall" && (item.namespace === "cutex" || item.namespace === "claude")
    && (item.tool === NAME || item.tool === PREFIXED);
}

type Obj = Record<string, unknown>;
export type DirectorRuntimeHistory = PaRuntimeResult & { call: CutexToolCall };

const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const knownChange = (change: unknown) => change === "online" || change === "offline" || change === "restart";

export function directorRuntimeCall(item: RuntimeItem): CutexToolCall {
  const args = toolArgs(item);
  const call = cutexToolCall(NAME, args, null)!;
  return knownChange(args.change) ? call : { ...call, fullKey: "taskrow.cutex.directorRuntime" };
}

// The core action id is derived from the requester and the PA action id. Only the
// management response and receipt share that id. Never infer today's Director.
function completed(args: Obj, management: Obj, outcome: Obj): boolean {
  const project = record(args.projectRef);
  const receipt = record(outcome.receipt);
  const result = record(receipt?.result);
  const observation = record(result?.observation);
  const subject = record(result?.agent)?.cutex_session_id;
  return nonempty(args.actionId) && nonempty(project?.instanceId) && nonempty(project?.projectId)
    && knownChange(args.change) && management.schema === "cutex/agent-management/v1"
    && typeof management.action_id === "string" && /^pa-director-runtime:[0-9a-f]{64}$/.test(management.action_id)
    && receipt?.schema === "cutex/agent-management-receipt/v1" && receipt.action_id === management.action_id
    && receipt.operation === args.change && receipt.project_id === project.projectId
    && result?.kind === "lifecycle" && nonempty(subject) && observation?.cutex_session_id === subject
    && (observation.active === undefined || observation.active === (args.change !== "offline"));
}

export function paDirectorRuntimeHistory(item: RuntimeItem): DirectorRuntimeHistory | null {
  if (!isPaDirectorRuntimeTool(item)) return null;
  const result = runtimeResult(item, (inner) => {
    if (inner.ok === false && inner.outcome == null) return runtimeFailure(inner);
    const outcome = record(inner.outcome);
    if (!outcome || inner.ok === false || inner.status != null || inner.error != null || inner.code != null
      || inner.outcomeUnknown === true) return { status: "unknown" };
    if (outcome.status !== "complete") return runtimeFailure(outcome);
    const args = toolArgs(item);
    if (outcome.failure != null || outcome.code != null || outcome.error != null || outcome.outcomeUnknown === true
      || !completed(args, inner, outcome)) return { status: "unknown" };
    return runtimeComplete(args.change);
  });
  return { ...result, call: directorRuntimeCall(item) };
}

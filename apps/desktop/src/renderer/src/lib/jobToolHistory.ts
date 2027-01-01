import { record } from "@cutex-desktop/cutex-client/toolRows";
import { taskRowOutcome, type TaskRowOutcome } from "./taskRows";
import type { RawItem } from "./timeline";

const titles = {
  submit: "jobs.tool.submit",
  query: "jobs.tool.query",
  read_output: "jobs.tool.readOutput",
  cancel: "jobs.tool.cancel",
  prepare_remote: "jobs.tool.prepareRemote",
  register_remote: "jobs.tool.registerRemote",
} as const;

type JobTool = keyof typeof titles;

export function isJobTool(item: RawItem): item is RawItem & { tool: JobTool } {
  return item.type === "mcpToolCall" && item.server === "cutex_job" &&
    typeof item.tool === "string" && Object.hasOwn(titles, item.tool);
}

export const jobToolTitle = (item: RawItem) => isJobTool(item) ? titles[item.tool] : null;

/** Older adapters report every JSON-RPC error as -32602. Only their stable request-error prefixes distinguish a refusal. */
function legacyJobFailureCode(message: unknown): string | null {
  if (typeof message !== "string") return null;
  const prefix = /^(?:MCP error -32602:\s*)?(unauthorized|invalid request):/i.exec(message.trimStart())?.[1]?.toLowerCase();
  if (prefix === "unauthorized") return "job_request_refused";
  if (prefix === "invalid request") return "invalid_request";
  return null;
}

export function jobToolFailure(item: RawItem): TaskRowOutcome | null {
  if (!isJobTool(item) || item.status === "inProgress" || item.status === "running") return null;
  const outcome = taskRowOutcome(item);
  if (outcome?.kind === "approval" || (!outcome && item.error == null)) return null;
  const code = outcome?.code ?? legacyJobFailureCode(record(item.error)?.message) ?? legacyJobFailureCode(outcome?.detail);
  return { kind: outcome?.kind ?? "failed", code, detail: null };
}

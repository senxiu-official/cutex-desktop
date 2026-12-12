// Why a workflow run was asked for (owner 2026-12-04: an agent may propose a workflow when it judges it fits; the owner
// may ask directly; the approval card decides). cutex (feat/workflow-agent-proposal) sends `reason` (≤ 300 chars,
// required for an agent's proposal) and `initiated` (`agent_proposal` | `owner_request`) on a workflow_run approval's
// `details` and on the run (`GET /v2/workflows/runs`). Not to be confused with the approval's top-level `reason`, the
// category `workflow_run`. An older host sends neither: null, and the cards draw as before. Pure; non-component file.

export type WorkflowInitiated = "agent_proposal" | "owner_request";

export interface WorkflowProposal {
  /** null: the host did not say (or said something this build does not know). */
  initiated: WorkflowInitiated | null;
  /** The reason, one line of plain text; null when absent or empty. */
  reason: string | null;
}

/** cutex caps the reason at 300 characters; a longer one from a misbehaving host is cut here too. */
export const WORKFLOW_REASON_MAX = 300;

/** The proposal fields of an approval's details or a run; null when neither is there (an older host). */
export function workflowProposal(source: { reason?: unknown; initiated?: unknown } | null | undefined): WorkflowProposal | null {
  if (!source || typeof source !== "object") return null;
  const initiated = source.initiated === "agent_proposal" || source.initiated === "owner_request" ? source.initiated : null;
  const text = typeof source.reason === "string" ? source.reason.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  const reason = text ? [...text].slice(0, WORKFLOW_REASON_MAX).join("") : null;
  return initiated || reason ? { initiated, reason } : null;
}

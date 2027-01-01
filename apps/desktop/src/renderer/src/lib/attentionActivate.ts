// Opening an agent that wants the owner where its need is handled — the 需要你 strip's chips and the sidebar's
// 「现在」 cards (layout B) do the same: owner approvals only → the 审批 page; a delegation waiting for your review only →
// the agent with that delegation's detail beside it (批准 / 拒绝 there); an agent → owner message → the agent at that
// message; a 个人助理 whose requests wait (lib/assistantNeeds) → its 请求 tab; else the agent.
import type { AttentionChip, NeedsYou } from "./agentAttention";
import { ASSISTANT_NEED_PREFIX } from "./assistantNeeds";
import { openDelegationDetail } from "./delegationOpen";
import { focusOwnerNote } from "./ownerNotifyStore";
import { services } from "../modules/app";
import { openPaSurface } from "./paOpen";
import { useApp } from "../store";
import { WORKFLOW_NEED_PREFIX } from "./workflowStepNeeds";
import { openWorkflowStepApprovals } from "./workflowStepDialog";

export function activateAttention(c: Pick<AttentionChip, "id" | "signal">, need: NeedsYou | undefined, host: string): void {
  const openAgent = useApp.getState().openAgent;
  const approvalsOnly = c.signal === "needsYou" && need?.reasons.length === 1 && need.reasons[0] === "approval";
  const note = c.signal === "needsYou" ? need?.notificationIds?.[0] : undefined;
  // A review or a paused auto-continue opens that delegation (its card decides: 批准 / 继续 / 停止).
  const review = c.signal === "needsYou" && need?.reasons.length === 1 && (need.reasons[0] === "review" || need.reasons[0] === "continuationPaused") ? (need.askIds[0] ?? null) : null;
  // An assistant's requests waiting for the owner: the 个人助理 surface on that assistant's 请求.
  // A workflow run's hidden steps (cutex r349): their approvals, answered in place (they have no conversation to open).
  if (c.id.startsWith(WORKFLOW_NEED_PREFIX)) openWorkflowStepApprovals(host, c.id.slice(WORKFLOW_NEED_PREFIX.length));
  else if (c.id.startsWith(ASSISTANT_NEED_PREFIX)) openPaSurface("shelf", { host, id: c.id.slice(ASSISTANT_NEED_PREFIX.length), tab: "requests" });
  else if (approvalsOnly) services.ui.openPage("approvals.page");
  else if (review) void openAgent(c.id, host).then(() => openDelegationDetail(host, review));
  else if (note) focusOwnerNote(c.id, note, host);
  else void openAgent(c.id, host);
}

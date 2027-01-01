// The line under a workflow run plan's title saying why it was asked for (lib/workflowProposal): an agent's proposal
// shows 「{{agent}}的理由」 and its reason as a short quote (3 lines at most; the full text in the tooltip, 展开 shows it
// all); an owner's request shows a small 「你要求的」 tag (and the reason only if there is one). Nothing for an older
// host. Shared by the approval card (modules/approvals) and the Workflow page's plan card (modules/workflows).
import { useState } from "react";
import { useI18n } from "../i18n";
import type { WorkflowProposal } from "../lib/workflowProposal";
import { Tag } from "./Tag";

/** About 3 lines of the card's caption text: shorter reasons need no 展开. */
const FOLD_CHARS = 120;

export function WorkflowProposalLine({ proposal, className = "" }: { proposal: WorkflowProposal | null; className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!proposal) return null;
  const { initiated, reason } = proposal;
  const long = !!reason && [...reason].length > FOLD_CHARS;
  return (
    <div className={`flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs ${className}`} data-workflow-proposal={initiated ?? "unknown"}>
      {initiated === "owner_request" && <Tag tone="accent" data-workflow-owner-request="">{t("workflows.proposal.ownerRequest")}</Tag>}
      {reason && (
        <>
          {initiated !== "owner_request" && <span className="shrink-0 text-subtle">{t(initiated === "agent_proposal" ? "workflows.proposal.agentReason" : "workflows.proposal.reason")}</span>}
          <q data-workflow-reason="" title={long && !open ? reason : undefined} className={`min-w-0 flex-1 basis-48 break-words text-muted ${long && !open ? "line-clamp-3" : ""}`}>
            {reason}
          </q>
          {long && (
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="shrink-0 rounded-sm text-accent hover:underline" data-workflow-reason-toggle="">
              {t(open ? "workflows.proposal.less" : "workflows.proposal.more")}
            </button>
          )}
        </>
      )}
    </div>
  );
}

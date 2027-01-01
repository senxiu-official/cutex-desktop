// Workflow run plans say why they were asked for (owner 2026-12-04: agents may propose a workflow, the owner may ask;
// the approval card decides). cutex feat/workflow-agent-proposal: `details.reason` / `details.initiated` on a
// workflow_run approval and `reason` / `initiated` on the run. An older host sends neither: the cards are as before.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }) }));

const { workflowProposal, WORKFLOW_REASON_MAX } = await import("../src/renderer/src/lib/workflowProposal");
const { WorkflowProposalLine } = await import("../src/renderer/src/components/WorkflowProposalLine");
const SRC = join(__dirname, "../src/renderer/src");
const html = (source: Parameters<typeof workflowProposal>[0]) => renderToStaticMarkup(h(WorkflowProposalLine, { proposal: workflowProposal(source) }));

describe("workflowProposal", () => {
  it("an older host (neither field): null — the approval's top-level reason (the category) is never read here", () => {
    expect(workflowProposal({ runId: "wr-1", name: "x" } as never)).toBeNull();
    expect(workflowProposal(null)).toBeNull();
    expect(workflowProposal({ reason: "  ", initiated: "something_new" })).toBeNull();
  });
  it("reads both kinds; an unknown initiated is null, the reason still shows", () => {
    expect(workflowProposal({ reason: "并行扫描更快", initiated: "agent_proposal" })).toEqual({ initiated: "agent_proposal", reason: "并行扫描更快" });
    expect(workflowProposal({ initiated: "owner_request" })).toEqual({ initiated: "owner_request", reason: null });
    expect(workflowProposal({ reason: "x", initiated: 3 })).toEqual({ initiated: null, reason: "x" });
  });
  it("one line of plain text, at most 300 characters", () => {
    expect(workflowProposal({ reason: "a\n\tb\u0007  c", initiated: "agent_proposal" })?.reason).toBe("a b c");
    expect([...workflowProposal({ reason: "理".repeat(400), initiated: "agent_proposal" })!.reason!]).toHaveLength(WORKFLOW_REASON_MAX);
  });
});

describe("WorkflowProposalLine", () => {
  it("older host: nothing at all (no empty label)", () => {
    expect(html({})).toBe("");
  });
  it("agent proposal: 「{{agent}}的理由」 and the reason as a quote; a long one clamps to 3 lines with the full text as its tooltip and 展开", () => {
    const short = html({ initiated: "agent_proposal", reason: "并行扫描更快" });
    expect(short).toContain("workflows.proposal.agentReason");
    expect(short).toMatch(/<q[^>]*data-workflow-reason[^>]*>并行扫描更快<\/q>/);
    expect(short).not.toContain("line-clamp-3");
    expect(short).not.toContain("workflows.proposal.ownerRequest");
    const reason = "很长的理由".repeat(40);
    const long = html({ initiated: "agent_proposal", reason });
    expect(long).toContain("line-clamp-3");
    expect(long).toContain(`title="${reason}"`);
    expect(long).toContain("workflows.proposal.more");
  });
  it("owner request: the 「你要求的」 tag, no reason label; the reason only when there is one", () => {
    const bare = html({ initiated: "owner_request" });
    expect(bare).toContain("workflows.proposal.ownerRequest");
    expect(bare).not.toContain("data-workflow-reason");
    const said = html({ initiated: "owner_request", reason: "接着迁移剩下的主机" });
    expect(said).toContain("接着迁移剩下的主机");
    expect(said).not.toContain("workflows.proposal.agentReason");
  });
});

describe("both cards show it", () => {
  it("the approval card (workflow_run only, from details) and the Workflow page's plan card (from the run)", () => {
    expect(readFileSync(join(SRC, "modules/approvals/PendingApprovalCard.tsx"), "utf8")).toContain('{record.kind === "workflow_run" && <WorkflowProposalLine proposal={workflowProposal(record.details)} className="mt-1" />}');
    expect(readFileSync(join(SRC, "modules/workflows/WorkflowsPage.tsx"), "utf8")).toContain("<WorkflowProposalLine proposal={workflowProposal(run)} className=\"mt-1\" />");
  });
  it("the plan's facts never list them as raw rows", async () => {
    const { approvalFacts } = await import("../src/renderer/src/lib/approvals");
    const facts = approvalFacts({ name: "x", reason: "并行扫描更快", initiated: "agent_proposal" }, "workflow_run").map((f) => f.key);
    expect(facts).not.toContain("reason");
    expect(facts).not.toContain("initiated");
  });
});

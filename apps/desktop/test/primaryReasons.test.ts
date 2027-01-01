// UI audit P1-7 (modules: primary / secondary and reasons). The decision groups below use the shared faces — no
// hand-built `bg-accent … text-on-accent` button, one primary last — and a step that cannot act says why
// (ReasonButton / the settings Button's `reason`) instead of only going grey. StopIdle and message search are covered
// by their own render tests (stopIdle, sessionSearchPage); these sites are checked in source.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src/renderer/src");
const src = (rel: string) => readFileSync(join(SRC, rel), "utf8");
/** A native button carrying the accent fill by hand (the shared faces come from btn()). */
const HAND_PRIMARY = /<button\b[^>]*className="[^"]*\bbg-accent\b[^"]*\btext-on-accent\b/;

describe("primary and reasons (UI audit P1-7)", () => {
  it.each([
    "modules/plan/PlanCard.tsx",
    "modules/plan/ClaudePlanChoices.tsx",
    "modules/projects/MemberPicker.tsx",
    "components/StopIdleDialog.tsx",
    "components/BatchModelDialog.tsx",
    "modules/session-search/SessionSearchPage.tsx",
  ])("%s: no hand-built primary button", (rel) => {
    expect(src(rel)).not.toMatch(HAND_PRIMARY);
  });

  it("plan card: 开始实施 is the small shared primary, after 继续计划; tips are app tips", () => {
    const card = src("modules/plan/PlanCard.tsx");
    expect(card).toMatch(/plan\.stay[\s\S]*className=\{btn\(\{ variant: "primary", size: "sm" \}\)\} data-tip=\{t\("plan\.implementHint"\)\}/);
    expect(card).not.toMatch(/title=\{t\("plan\./);
  });

  it("Claude plan choices: one face for Claude Code's numbered list (no leading primary); the feedback row ends on primary", () => {
    const choices = src("modules/plan/ClaudePlanChoices.tsx");
    expect(choices).not.toMatch(/\$\{button\} bg-accent/);
    expect(choices).toMatch(/variant: "ghost"[^\n]*feedbackCancel[\s\S]*variant: "primary"/);
  });

  it("project 归档与删除: archiving (recoverable, confirmed in its dialog) is not solid red", () => {
    const page = src("modules/projects/ProjectsPage.tsx");
    expect(page).toMatch(/onClick=\{\(\) => void archive\(\)\} className=\{btn\(\{ danger: true, size: "sm" \}\)\}/);
    expect(page).not.toMatch(/archive\(\)\}[^>]*bg-danger-solid/);
  });

  it.each([
    // The reason follows what blocks it (lib/projectMembers pickerBlock, lib/batchApplyBlock; blockReasons test).
    ["modules/projects/MemberPicker.tsx", /const block = pickerBlock\(mode, all, rows, chosen\.length\)[\s\S]*reason=\{blockText\}/],
    ["components/BatchModelDialog.tsx", /const applyBlock = batchApplyBlock\([\s\S]*reason=\{applyBlock && t\(/],
    ["modules/workflows/WorkflowsPage.tsx", /primary disabled=\{busy\} reason=\{!run\.approvalId \? t\("workflows\.noApprovalId"\)/],
    ["modules/agent-config/NewAgentPage.tsx", /reason=\{isClaudeProfile\(p\) && !claudeOk \? t\("agent-config\.newAgent\.claudeUnsupported"\)/],
  ])("%s: the blocked step says why", (rel, pattern) => {
    expect(src(rel)).toMatch(pattern);
  });
});

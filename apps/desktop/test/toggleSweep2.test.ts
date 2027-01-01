// Switch sweep, second pass (Director 2026-12-23, after r49-review of feat/single-toggles): the optional on/off choice
// under a confirm dialog (「同时归档主管」…) is a switch; 「不存在就创建」 after the project was made says why it is locked
// (reason, not a bare disabled); 「任该项目的主管」 shows one hint at a time and is not faded twice.
// Inventory of the check boxes that stay: .claude/reports/checkbox-inventory-20261223.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { zhCN } from "../src/renderer/src/modules/projects/i18n";
import { en } from "../src/renderer/src/modules/projects/i18n.en";

const src = (rel: string) => readFileSync(join(__dirname, "../src/renderer/src", rel), "utf8");
const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  return text.slice(start, text.indexOf(to, start + from.length));
};

describe("switch sweep, second pass", () => {
  it("the dialog's on/off choice is a Toggle, still written back into check.checked", () => {
    const body = between(src("components/Overlays.tsx"), "function DialogCheckbox", "\n}\n");
    expect(body).not.toContain('type="checkbox"');
    expect(body).toContain("<Toggle");
    expect(body).toContain("check.checked = v;");
  });

  it("「不存在就创建」 after the project is made: a reason, not disabled", () => {
    const text = src("modules/projects/ProjectsPage.tsx");
    expect(text).toContain('reason={projectMade ? t("projects.createMissing.made") : null} checked={createMissing}');
    expect(text).not.toMatch(/<Toggle[^>]*disabled=\{projectMade\}[^>]*checked=\{createMissing\}/);
    expect((zhCN as Record<string, string>)["projects.createMissing.made"]).toBeTruthy();
    expect((en as Record<string, string>)["projects.createMissing.made"]).toBeTruthy();
  });

  it("「任该项目的主管」: the row title only while the switch is usable; the row is not faded on top of the switch", () => {
    const text = src("modules/agent-config/NewAgentPage.tsx");
    expect(text).toContain('<label title={directorReason ? undefined : t("agent-config.newAgent.asDirectorHint")} className="launch-director">');
    expect(text).not.toContain('className={`launch-director ${!canDirect ? "opacity-50" : ""}`}');
  });
});

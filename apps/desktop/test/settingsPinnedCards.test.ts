// Which settings cards keep their title row pinned (owner 2026-12-19, 「设置页是不是第一个标题有吸附后面都没有」): only a
// card whose title row holds a button an edit needs before it takes effect — 保存, 放弃, 创建, 确认迁移 — says `pin`.
// One-off actions (测试通知 / 测试声音 / 测试提醒窗, 刷新, 添加, links) scroll with their card. A new pinned card is a
// decision: add it here with the button it keeps in reach.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../src/renderer/src");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []);

const PINNED: Record<string, number> = {
  "components/settings/GlobalSettings.tsx": 1, // 用户指令 · 保存
  "modules/personal-assistants/AssistantForm.tsx": 2, // 创建助理 · 创建 / 重试; 设置 · 保存
  "modules/personal-assistants/CreationPolicyCard.tsx": 1, // 保存
  "modules/personal-assistants/GrantsCard.tsx": 1, // 保存
  "modules/personal-assistants/ProjectRulesCard.tsx": 1, // 保存 (and 恢复旧规则)
  "modules/personal-assistants/ProjectRulesMigration.tsx": 1, // 重新预览 / 确认迁移
  "modules/personal-assistants/ProjectScopeCard.tsx": 1, // 保存
  "modules/personal-assistants/RuntimeCard.tsx": 1, // 保存
  "modules/personal-assistants/ScopeRulesCard.tsx": 1, // 保存
  "modules/profile-scope/Editor.tsx": 1, // 放弃 / 保存
  "modules/projects/ProjectsPage.tsx": 2, // 新建项目 · 创建; 基本信息 · 保存
};

// Read once at load (the whole renderer tree), not inside a test under its time limit.
const found: Record<string, number> = {};
for (const file of files(root)) {
  if (file.includes(`${sep}dev${sep}`)) continue;
  const n = readFileSync(file, "utf8").match(/<Section\s+pin\b/g)?.length ?? 0;
  if (n) found[relative(root, file).split(sep).join("/")] = n;
}

describe("pinned settings card titles", () => {
  it("only the cards with an edit's 保存 / 应用 button say pin", () => {
    expect(found).toEqual(PINNED);
  });

  it("本机提醒 (its test buttons) does not pin", () => {
    const page = readFileSync(join(root, "modules/notifications/NotificationsPage.tsx"), "utf8");
    expect(page).toMatch(/<Section\s+id=\{settingsAnchorId\("device"\)\}\s+title=\{t\("notifications\.device\.title"\)\}/);
    expect(page).not.toMatch(/<Section\s+pin\b/);
  });
});

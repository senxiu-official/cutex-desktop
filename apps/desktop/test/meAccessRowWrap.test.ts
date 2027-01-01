// Settings › 你 › 你在各主机上 in a narrow pane (owner's split view, 2026-12-26): 「这台主机还不认得你的身份 · 记住」 and
// 管理访问 were fixed-width neighbours of the host column, which shrank to nothing — the name gone, 「主人 · 全部项目」 one
// character per line. Real-browser probe (mock preview, ?mh=1, 1100 / 1300 / 2200 px): before, the workstation name was
// 0 px wide at 1300; after, 77 px at every width, the issue wrapping under the text when narrow and staying beside it wide.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(__dirname, "../src/renderer/src/components/settings/MeSettings.tsx"), "utf8");
const row = src.slice(src.indexOf("function AccessRow("), src.indexOf("</SettingsGroup></TargetHostContext>", src.indexOf("function AccessRow(")));

describe("your access row keeps the host's name in a narrow pane", () => {
  it("the host column has a basis and the issue / 管理访问 wrap beside or under it", () => {
    expect(row).toContain('className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-1.5" data-testid="my-access-parts"');
    expect(row).toContain('className="min-w-0 flex-[1_1_9rem] space-y-0.5"');
    // The issue wraps itself too (no shrink-0 neighbour squeezing the name).
    expect(row).toContain('className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-testid="my-access-issue"');
    expect(row).not.toMatch(/className="flex shrink-0 items-center gap-2 text-xs" data-testid="my-access-issue"/);
  });

  it("the issue and 管理访问 sit inside the wrapping group, after the host column", () => {
    const parts = row.indexOf('data-testid="my-access-parts"');
    expect(parts).toBeGreaterThan(0);
    expect(row.indexOf('data-testid="my-access-issue"')).toBeGreaterThan(parts);
    expect(row.indexOf('data-testid="my-access-manage"')).toBeGreaterThan(row.indexOf('data-testid="my-access-issue"'));
  });
});

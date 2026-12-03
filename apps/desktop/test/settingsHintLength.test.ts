// Settings text under a row or a card title is one short line at most; the rest goes behind an ⓘ (`info`), owner
// 2026-11-28 (repeated). For the pages swept so far, every `hint={t("key")}` must be short in zh-CN; longer ones use
// `info={t("key")}`. Dynamic hints (state such as 「本窗口现在是横屏」) are built in code and kept short by hand.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../src/renderer/src");
const FILES = [
  // 外观
  "components/settings/AppearanceSettings.tsx",
  "components/settings/AppearanceRows.tsx",
  "components/WorkSurfaceSettings.tsx",
  "components/settings/LaunchArtSettings.tsx",
  "components/settings/HeadwearSettings.tsx",
  "components/settings/PortraitSettings.tsx",
  "components/settings/AvatarSettings.tsx",
  "components/settings/FontPackSettings.tsx",
  // the 2026-11-28 settings sweep's pages
  "components/settings/AccessSettings.tsx",
  "components/settings/CapabilitiesSettings.tsx",
  "components/settings/SkillsArchive.tsx",
  "components/settings/ThreadDefaults.tsx",
  "modules/shell/ModulesPage.tsx",
];
/** Characters a visible hint may have (a placeholder counts as one). */
const MAX = 28;

function zhStrings(): Map<string, string> {
  const out = new Map<string, string>();
  const tables = ["i18n/zh-CN.ts", "modules/codex-config/i18n.ts", "modules/agent-config/i18n.ts", "lib/portraitCollectionsMessages.ts"];
  for (const f of tables) for (const m of readFileSync(join(SRC, f), "utf8").matchAll(/^\s*"([\w.-]+)":\s*"((?:[^"\\]|\\.)*)"/gm)) if (!out.has(m[1]!)) out.set(m[1]!, m[2]!);
  return out;
}

describe("settings hints are one short line; longer text is an ⓘ", () => {
  const zh = zhStrings();
  for (const file of FILES) {
    it(file, () => {
      const src = readFileSync(join(SRC, file), "utf8");
      const long: string[] = [];
      for (const m of src.matchAll(/\bhint=\{t\("([\w.-]+)"/g)) {
        const text = zh.get(m[1]!);
        if (text !== undefined && text.replace(/\{\{?[^}]*\}?\}/g, "某").length > MAX) long.push(`${m[1]}: ${text}`);
      }
      expect(long).toEqual([]);
    });
  }
});

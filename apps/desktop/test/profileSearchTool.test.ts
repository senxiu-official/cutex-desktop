// cutex profile-search-tool: the per-profile `searchTool` switch (Profile → 模型), owner-set, default
// off, Codex API-key profiles only — mirrored by the preview mock like cutex's PATCH.
import { describe, expect, it } from "vitest";
import { patchSearchTool, searchToolOffered, searchToolValue, type SearchToolProfile } from "../src/renderer/src/dev/mockProfileSearchTool";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { enAU } from "../src/renderer/src/i18n/en-AU";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
import { zhHantTW } from "../src/renderer/src/i18n/zh-Hant-TW";
import { zhHantHK } from "../src/renderer/src/i18n/zh-Hant-HK";
import { deDE } from "../src/renderer/src/i18n/de-DE";
import { esES } from "../src/renderer/src/i18n/es-ES";
import { frFR } from "../src/renderer/src/i18n/fr-FR";
import { itIT } from "../src/renderer/src/i18n/it-IT";
import { jaJP } from "../src/renderer/src/i18n/ja-JP";
import { koKR } from "../src/renderer/src/i18n/ko-KR";
import { ptBR } from "../src/renderer/src/i18n/pt-BR";
import { ruRU } from "../src/renderer/src/i18n/ru-RU";

describe("profile searchTool", () => {
  // The rule on its own (dev/mockProfileSearchTool), without loading the whole preview bridge: loading it took 15–20 s
  // on EVA and ran past the 5 s limit (review fefed1bff).
  it("is off by default, offered on API-key profiles only, and round-trips through PATCH", () => {
    const deepseek: SearchToolProfile = { cliKind: "codex", authKind: "apiKey" };
    expect(searchToolValue(deepseek)).toBe(false);
    expect(searchToolOffered(deepseek)).toBe(true);
    patchSearchTool(deepseek, true);
    expect(searchToolValue(deepseek)).toBe(true);
    patchSearchTool(deepseek, false);
    expect(searchToolValue(deepseek)).toBe(false);
    const claude: SearchToolProfile = { cliKind: "claude", authKind: "apiKey" };
    expect(searchToolValue(claude)).toBe(false);
    expect(searchToolOffered(claude)).toBe(false);
    expect(() => patchSearchTool(claude, true)).toThrow("Codex API-key profiles only");
    const chatgpt: SearchToolProfile = { cliKind: "codex", authKind: "chatgpt", searchTool: true };
    expect(searchToolOffered(chatgpt)).toBe(false);
    expect(searchToolValue(chatgpt)).toBe(false);
    expect(() => patchSearchTool(chatgpt, true)).toThrow("Codex API-key profiles only");
    patchSearchTool(chatgpt, false);
    expect(chatgpt.searchTool).toBe(false);
  });

  it("has localized hints without the removed per-agent hourly quota (the tool id stays in the label's tooltip)", () => {
    for (const catalog of [zhCN, en, enAU, zhHantCN, zhHantTW, { ...zhHantTW, ...zhHantHK }, deDE, esES, frFR, itIT, jaJP, koKR, ptBR, ruRU]) {
      expect(catalog["agent-config.profile.searchTool"]).toBeTruthy();
      expect(catalog["agent-config.profile.searchToolHint"]).toBeTruthy();
      expect(catalog["agent-config.profile.searchToolHint"]).not.toContain("web_search");
      expect(catalog["agent-config.profile.searchToolHint"]).not.toContain("20");
      expect(catalog["agent-config.profile.searchToolHint"]).not.toContain("{{agent}}");
    }
    expect(zhCN["agent-config.profile.searchToolHint"]).toContain("网页搜索");
    // New keys go right after app.name, so later features push these two down: only their adjacency is fixed.
    const keys = Object.keys(zhCN);
    expect(keys[keys.indexOf("agent-config.profile.searchTool") + 1]).toBe("agent-config.profile.searchToolHint");
  });
});

// Owner 2026-12-18 (via the Director): the Claude group that holds both subscriptions and API keys is 「Claude 订阅与 API」,
// and every row says which it is (订阅 / API 密钥) with the shared Tag; single-provider sign-ins stay 「… 订阅」.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { zhCN as zh } from "../src/renderer/src/modules/claude-accounts/i18n";
import { en } from "../src/renderer/src/modules/claude-accounts/i18n.en";

it("names the mixed group and each row's kind", () => {
  const z = zh as Record<string, string>, e = en as Record<string, string>;
  expect([z["claude-accounts.title"], z["claude-accounts.section"]]).toEqual(["Claude 订阅与 API", "Claude 订阅与 API"]);
  expect([z["claude-accounts.kind.subscription"], z["claude-accounts.kind.api"]]).toEqual(["订阅", "API 密钥"]);
  expect([e["claude-accounts.section"], e["claude-accounts.kind.api"]]).toEqual(["Claude subscriptions & API", "API key"]);
});

it("each account row carries its kind as the shared Tag", () => {
  const src = readFileSync(new URL("../src/renderer/src/modules/claude-accounts/ClaudeAccountsSection.tsx", import.meta.url), "utf8");
  expect(src).toMatch(/<Tag data-claude-account-kind=\{api_ \? "api" : "subscription"\}>/);
});

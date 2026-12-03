// @vitest-environment jsdom
// The sidebar's 个人助理 group label (owner 2026-11-28/29): the owner's own name wins; else the 个人助理 term's plural
// where the UI language has one (en), else its singular (zh / zh-Hant / ja / ko). A plural stored by a preset in a
// language without one (Maid in zh: 「Lady's Maid」) never outlives an edited singular, and never shows another
// language's form.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { applyTerms, replaceTermOverrides, resolveTerms, setTerm, termHasPlural, useTermOverrides, type TermLocale, type TermOverrides } from "../src/renderer/src/lib/terms";
import { applyTermPreset } from "../src/renderer/src/lib/termPresets";
import { assistantsGroupName } from "../src/renderer/src/lib/sidebarAssistants";
import { en } from "../src/renderer/src/i18n/en";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEMPLATE = { en: en["sidebar.assistantsGroup"], zh: zhCN["sidebar.assistantsGroup"] };
const label = (overrides: TermOverrides, locale: TermLocale) => applyTerms(locale.startsWith("zh") ? TEMPLATE.zh : TEMPLATE.en, resolveTerms(overrides, locale), locale);

beforeEach(() => replaceTermOverrides({}));
afterEach(() => replaceTermOverrides({}));

it("en: the plural of the term; zh / zh-Hant / ja / ko: the singular", () => {
  expect(["en", "en-AU", "fr-FR", "de-DE"].every((l) => termHasPlural(l as TermLocale))).toBe(true);
  expect(["zh-CN", "zh-Hant-CN", "zh-Hant-TW", "ja-JP", "ko-KR"].some((l) => termHasPlural(l as TermLocale))).toBe(false);
  expect(label({}, "en")).toBe("Personal assistants");
  expect(label({}, "zh-CN")).toBe("个人助理");
  expect(label({}, "zh-Hant-CN")).toBe("個人助理");
  expect(label({}, "ja-JP")).toBe("パーソナルアシスタント");
  expect(label({ en: { assistant: { one: "Personal Maid" } } }, "en")).toBe("Personal Maids");
});

it("the bug: Maid preset in zh, singular edited later — the stale hidden plural no longer shows", () => {
  applyTermPreset("zh-CN", "maid");
  setTerm("zh-CN", "assistant", "one", "女仆");
  let o: TermOverrides = JSON.parse(JSON.stringify(useTermOverridesSnapshot()));
  expect(o["zh-CN"]?.assistant?.many).toBe("Lady's Maid"); // still stored, hidden in Settings
  expect(label(o, "zh-CN")).toBe("女仆");
  // ja: the Maid preset stores English plurals; ja has none, so the singular.
  applyTermPreset("ja-JP", "maid");
  o = useTermOverridesSnapshot();
  expect(label(o, "ja-JP")).toBe("Lady's Maid");
  expect(label({ "ja-JP": { assistant: { one: "メイド", many: "Lady's Maids" } } }, "ja-JP")).toBe("メイド");
});

it("the owner's own group name wins over the term", () => {
  expect(assistantsGroupName({ name: "我的女仆" }, label({}, "zh-CN"))).toBe("我的女仆");
  expect(assistantsGroupName({}, label({}, "zh-CN"))).toBe("个人助理");
});

it("a term changed live re-renders the label", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  function Label({ locale }: { locale: TermLocale }) {
    const overrides = useTermOverrides();
    return h("span", null, assistantsGroupName({}, label(overrides, locale)));
  }
  await act(async () => root.render(h("div", null, h(Label, { locale: "zh-CN" }), h(Label, { locale: "en" }))));
  expect(host.textContent).toBe("个人助理Personal assistants");
  await act(async () => { setTerm("zh-CN", "assistant", "one", "女付"); setTerm("en", "assistant", "one", "Lady's Maid"); });
  expect(host.textContent).toBe("女付Lady's Maids");
  act(() => root.unmount());
  host.remove();
});

function useTermOverridesSnapshot(): TermOverrides {
  let seen: TermOverrides = {};
  const host = document.createElement("div");
  const root = createRoot(host);
  function Read() { seen = useTermOverrides(); return null; }
  act(() => root.render(h(Read)));
  act(() => root.unmount());
  return seen;
}

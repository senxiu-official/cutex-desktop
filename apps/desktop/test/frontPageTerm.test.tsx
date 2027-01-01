// @vitest-environment jsdom
// The name of the 个人助理 page's first tab (owner 2026-12-30): each language's own press word for a newspaper's front
// page (要闻 / Front page / À la une …) instead of 「À LA UNE」 everywhere, and renamable in Settings → 通用 → 术语.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/lib/agentLook", () => ({ useAgentLook: () => ({ color: "#3366cc", family: "openai", themes: null, isDirector: false, isOperator: false, project: null, pinned: false }), useMinorDot: () => false, useProjectStyleWorn: () => new Set() }));
vi.mock("../src/renderer/src/lib/directorAvatars", () => ({ useDirectorAvatarUrl: () => null }));
vi.mock("../src/renderer/src/lib/portraitPacks", () => ({ portraitFor: () => null, portraitRefOf: () => null, usePortraitImage: () => null, usePortraitPacks: () => ({ index: {} }) }));
vi.mock("../src/renderer/src/lib/avatarStylePreview", () => ({ useStyleAssignmentPreview: () => null }));
import { PageHeadRow } from "../src/renderer/src/components/PageHeadRow";
import { TermsSection } from "../src/renderer/src/components/settings/TermsSettings";
import { I18nProvider, useI18n } from "../src/renderer/src/i18n";
import { searchSettings } from "../src/renderer/src/lib/settingsSearch";
import { settingsTermSearchTexts } from "../src/renderer/src/lib/settingsSearchView";
import { frontPageItem } from "../src/renderer/src/modules/quick-switch/items";
import { matchItem } from "../src/renderer/src/modules/quick-switch/model";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { applyTermPreset, currentTermPreset, termPresets } from "../src/renderer/src/lib/termPresets";
import { applyTerms, DEFAULT_TERMS, getTermOverrides, resetTerm, resolveTerms, setEnglishTerms, setTerm, TERM_IDS, TERM_LOCALES } from "../src/renderer/src/lib/terms";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, div: HTMLDivElement;
beforeEach(() => { div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
afterEach(() => {
  act(() => root.unmount());
  div.remove();
  for (const l of ["zh-CN", "en"] as const) for (const id of TERM_IDS) resetTerm(l, id);
});

function Tab() {
  const { t } = useI18n();
  return h("b", { "data-tab": "" }, t("personal-assistants.shelf.tab.today"));
}
async function mount(locale: "zh-CN" | "en") {
  localStorage.setItem("cutex-desktop.locale", locale);
  await act(async () => root.render(h(I18nProvider, null, h(Tab), h(TermsSection))));
}
const tab = () => div.querySelector("[data-tab]")!.textContent;
const row = () => div.querySelector<HTMLElement>('[data-term-fields="frontpage"]')!;
const input = () => row().querySelector("input")!;
async function type(value: string) {
  await act(async () => {
    input().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { input().blur(); });
}

describe("the front page's name", () => {
  it("is each language's own press word", () => {
    expect(Object.fromEntries(TERM_LOCALES.map((l) => [l, DEFAULT_TERMS[l].frontpage.one]))).toEqual({
      "zh-CN": "要闻", "zh-Hant-CN": "要聞", "zh-Hant-TW": "要聞", "zh-Hant-HK": "要聞", "zh-Hant-MO": "要聞",
      en: "Front page", "en-AU": "Front page", "fr-FR": "À la une", "de-DE": "Titelseite", "es-ES": "Portada",
      "it-IT": "Prima pagina", "pt-BR": "Primeira página", "ru-RU": "Главное", "ja-JP": "トップ", "ko-KR": "헤드라인",
    });
  });

  it("no text spells out the former name", () => {
    const src = join(__dirname, "../src/renderer/src");
    const files = [
      ...readdirSync(join(src, "i18n")).map((f) => join(src, "i18n", f)),
      ...readdirSync(join(src, "modules")).flatMap((m) => ["i18n.ts", "i18n.en.ts"].map((f) => join(src, "modules", m, f))),
    ];
    const read = (f: string) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
    expect(files.filter((f) => /^\s*"[\w.-]+": ".*À LA UNE/m.test(read(f)))).toEqual([]);
  });

  it("a custom name replaces it as typed; no plural is derived; Chinese spaces an accented Latin edge", () => {
    expect(resolveTerms({ en: { frontpage: { one: "my Day" } } }, "en").frontpage).toEqual({ one: "my Day", many: "my Day" });
    const terms = resolveTerms({ "zh-CN": { frontpage: { one: "À la une" } } }, "zh-CN");
    expect(applyTerms("打开{{frontpage}}", terms, "zh-CN")).toBe("打开 À la une");
    expect(applyTerms("右侧的{{frontpage}}；", terms, "zh-CN")).toBe("右侧的 À la une；");
  });

  it("neither a wording preset nor 「默认术语用英文」 changes it", () => {
    setTerm("zh-CN", "frontpage", "one", "头条");
    expect(currentTermPreset("zh-CN")).toBe("default");
    for (const p of termPresets("zh-CN")) {
      applyTermPreset("zh-CN", p.id);
      expect(getTermOverrides()["zh-CN"]?.frontpage).toEqual({ one: "头条" });
    }
    resetTerm("zh-CN", "frontpage");
    try {
      setEnglishTerms("zh-CN", true);
      expect(resolveTerms({}, "zh-CN").frontpage.one).toBe("要闻");
    } finally { setEnglishTerms("zh-CN", false); }
  });

  it("settings search finds 术语 by the default name, in either language, and by the custom one", () => {
    const find = (q: string, overrides = {}) => searchSettings([{ page: "general", pageOrder: 0, pageTitle: { current: "通用", other: "General" }, anchor: "terms", sectionTitle: { current: "术语", other: "Terminology" }, keywords: settingsTermSearchTexts(overrides, "zh-CN", "en") } as never], q).length;
    expect([find("要闻"), find("front page"), find("晨报")]).toEqual([1, 1, 0]);
    expect([find("À LA UNE"), find("a la une")]).toEqual([1, 1]); // its name before
    expect(find("晨报", { "zh-CN": { frontpage: { one: "晨报" } } })).toBe(1);
  });
});

describe("Ctrl+K", () => {
  const titled = (custom?: string) => {
    const terms = resolveTerms(custom ? { "zh-CN": { frontpage: { one: custom } } } : {}, "zh-CN");
    const run = vi.fn();
    return { run, item: frontPageItem((key) => applyTerms(zhCN[key], terms, "zh-CN"), "zh-CN", run) };
  };
  it("lists 「个人助理 › 要闻」, found by the default, custom and former names", () => {
    const { item, run } = titled();
    expect(item.title).toBe("个人助理 › 要闻");
    for (const q of ["要闻", "front page", "À LA UNE", "a la une"]) expect(matchItem(q, item), q).not.toBeNull();
    expect(matchItem("晨报", item)).toBeNull();
    const renamed = titled("晨报").item;
    expect(renamed.title).toBe("个人助理 › 晨报");
    for (const q of ["晨报", "要闻", "À LA UNE"]) expect(matchItem(q, renamed), q).not.toBeNull();
    void (item.target as { run(): void }).run();
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("its row in 术语", () => {
  for (const [locale, name] of [["zh-CN", "要闻"], ["en", "Front page"]] as const) {
    it(`${locale}: renaming changes the tab at once; empty goes back to the default`, async () => {
      await mount(locale);
      expect(tab()).toBe(name);
      expect(row().querySelectorAll("input")).toHaveLength(1);
      expect(input().placeholder).toBe(name);
      await type("Morning");
      expect(tab()).toBe("Morning");
      expect(row().closest("[data-setting-row]")!.hasAttribute("data-modified")).toBe(true);
      await type("");
      expect(tab()).toBe(name);
      expect(getTermOverrides()[locale]?.frontpage).toBeUndefined();
    });
  }
});

describe("the page head", () => {
  it("measures its tabs again when one is renamed", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) { return this.dataset.headMeasure ? this.textContent!.length * 10 : 0; });
    const room = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    try {
      const show = (label: string) => act(async () => root.render(h(I18nProvider, null, h(PageHeadRow, { crumbs: "x", tabs: [{ id: "today", label }, { id: "projects", label: "Projects" }], current: "today", onOpen: () => {}, navLabel: "Pages" }))));
      const mode = () => div.querySelector<HTMLElement>("[data-head-row]")!.dataset.headRow;
      await show("Today");
      expect(mode()).toBe("tabs");
      await show("A much longer front page");
      expect(mode()).toBe("folded");
      await show("Today");
      expect(mode()).toBe("tabs");
    } finally { width.mockRestore(); room.mockRestore(); }
  });
});

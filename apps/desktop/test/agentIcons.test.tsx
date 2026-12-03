// @vitest-environment jsdom
// 图标风格 (owner 2026-11-29, .claude/previews/maid-icons round 6 → R6-3, stroke 1.5 for the bow set, Director keeps
// the crown). The row and the maid icons exist only while a term says maid / 女仆 / 女僕 / メイド (any case, any
// language, any form); then the icons follow the words ("auto" = maid) until the owner picks. The personal assistant
// wears the 十字星 in both styles (person + 十字星 / bow + 十字星). Each agent-role surface shows its role icon.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/lib/agentLook", () => ({ useAgentLook: () => ({ color: "#3366cc", family: "openai", themes: null, isDirector: false, isOperator: false, project: null, pinned: false }), useMinorDot: () => false, useProjectStyleWorn: () => new Set() }));
vi.mock("../src/renderer/src/lib/directorAvatars", () => ({ useDirectorAvatarUrl: () => null }));
vi.mock("../src/renderer/src/lib/portraitPacks", () => ({ portraitFor: () => null, portraitRefOf: () => null, usePortraitImage: () => null, usePortraitPacks: () => ({ index: {} }) }));
vi.mock("../src/renderer/src/lib/avatarStylePreview", () => ({ useStyleAssignmentPreview: () => null }));
import { I18nProvider } from "../src/renderer/src/i18n";
import { TermsSection } from "../src/renderer/src/components/settings/TermsSettings";
import { resetTerm, setSidebarRoleLabel, setTerm, TERM_IDS, TERM_LOCALES, type TermOverrides } from "../src/renderer/src/lib/terms";
import { effectiveAgentIconStyle, termsMentionMaid } from "../src/renderer/src/lib/agentIconStyle";
import { migrateAgentIconStyle } from "../src/renderer/src/lib/agentIconStylePref";
import { setUiPref } from "../src/renderer/src/lib/prefs";
import { MAID_GLYPHS, PERSON_STAR, type GlyphElement } from "../src/renderer/src/lib/agentIconShapes";
import { AgentIcon, AssistantIcon, NewAgentIcon, StandaloneAgentsIcon, SubagentIcon, SubagentThreadIcon } from "../src/renderer/src/components/AgentIcons";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const resetAll = () => { for (const l of TERM_LOCALES) for (const id of TERM_IDS) resetTerm(l, id); setUiPref("agentIconStyle", "auto"); };
afterEach(resetAll);

describe("detection: a term says maid", () => {
  const words: [string, keyof TermOverrides, string][] = [["Maid", "en", "agent"], ["MAID", "en-AU", "director"], ["head maid", "en", "parentagent"], ["女仆", "zh-CN", "agent"], ["小女仆", "zh-CN", "assistant"], ["女僕", "zh-Hant-TW", "agent"], ["女僕長", "zh-Hant-CN", "director"], ["メイド", "ja-JP", "agent"], ["Maid", "de-DE", "owner"]];
  for (const [word, locale, id] of words) {
    it(`${word} (${locale} · ${id}) → offered, maid by default`, () => {
      const o = { [locale]: { [id]: { one: word } } } as TermOverrides;
      expect(termsMentionMaid(o)).toBe(true);
      expect(effectiveAgentIconStyle("auto", o)).toBe("maid");
    });
  }
  it("a plural or a sidebar label alone counts", () => {
    expect(termsMentionMaid({ en: { agent: { many: "maids" } } })).toBe(true);
    expect(termsMentionMaid({ "zh-CN": { director: { sidebar: "女仆长" } } })).toBe(true);
  });
  it("no term says it → hidden, default icons, whatever was saved", () => {
    for (const o of [{}, { en: { agent: { one: "helper" } } }, { "zh-CN": { agent: { one: "代理" }, director: { sidebar: "管家" } } }] as TermOverrides[]) {
      expect(termsMentionMaid(o)).toBe(false);
      for (const pref of ["auto", "default", "maid"] as const) expect(effectiveAgentIconStyle(pref, o)).toBe("default");
    }
  });
  it("the owner's pick wins while a term matches; unknown saved values fall back to auto", () => {
    const o: TermOverrides = { en: { agent: { one: "maid" } } };
    expect(effectiveAgentIconStyle("default", o)).toBe("default");
    expect(effectiveAgentIconStyle("maid", o)).toBe("maid");
    expect(migrateAgentIconStyle("maid")).toBe("maid");
    expect(migrateAgentIconStyle("default")).toBe("default");
    expect(migrateAgentIconStyle(undefined)).toBe("auto");
    expect(migrateAgentIconStyle("bow")).toBe("auto");
  });
});

const iconOf = (C: (p: { size?: number }) => unknown) => /data-agent-icon="([^"]+)"/.exec(renderToStaticMarkup(h(C as never, { size: 16 })))?.[1];
const strokeOf = (C: (p: { size?: number }) => unknown) => /stroke-width="([^"]+)"/.exec(renderToStaticMarkup(h(C as never, { size: 16 })))?.[1];

describe("icon per role", () => {
  const roles = { AgentIcon, StandaloneAgentsIcon, NewAgentIcon, AssistantIcon, SubagentIcon, SubagentThreadIcon };
  const defaults = { AgentIcon: "bot", StandaloneAgentsIcon: "user", NewAgentIcon: "user-plus", AssistantIcon: "person-star", SubagentIcon: "bot", SubagentThreadIcon: "bot-message-square" };
  const maid = { AgentIcon: "maid-agent", StandaloneAgentsIcon: "maid-agent", NewAgentIcon: "maid-new-agent", AssistantIcon: "maid-assistant", SubagentIcon: "maid-subagent", SubagentThreadIcon: "maid-subagent" };
  const shown = () => Object.fromEntries(Object.entries(roles).map(([k, C]) => [k, iconOf(C)]));

  it("default terms: the default icons (the assistant is a person + 十字星, no bell)", () => {
    expect(shown()).toEqual(defaults);
  });
  it("a maid term: the bow set at stroke 1.5; switching to 默认 brings the default icons back", () => {
    setTerm("en", "agent", "one", "Maid");
    expect(shown()).toEqual(maid);
    expect(strokeOf(AgentIcon)).toBe("1.5");
    expect(strokeOf(AssistantIcon)).toBe("1.5");
    setUiPref("agentIconStyle", "default");
    expect(shown()).toEqual(defaults);
    setUiPref("agentIconStyle", "maid");
    expect(shown()).toEqual(maid);
  });
  it("the term stops matching: default icons, the saved choice kept", () => {
    setTerm("zh-CN", "agent", "one", "女仆");
    setUiPref("agentIconStyle", "maid");
    resetTerm("zh-CN", "agent");
    expect(shown()).toEqual(defaults);
    setSidebarRoleLabel("zh-CN", "director", "女仆长");
    expect(shown()).toEqual(maid);
  });
});

/** A closed four-point star: one path, four curved sides, top right of the 24 grid. */
function isTopRightStar(e: GlyphElement | undefined): boolean {
  if (!e || !("d" in e) || !e.d.endsWith("Z") || (e.d.match(/Q/g) ?? []).length !== 4) return false;
  const nums = (e.d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  return Math.min(...xs) >= 15 && Math.max(...xs) <= 23 && Math.min(...ys) >= 1 && Math.max(...ys) <= 10;
}
describe("十字星 on both personal-assistant icons", () => {
  it("person + 十字星 (default) and bow + 十字星 (maid); no other role has it", () => {
    expect(isTopRightStar(PERSON_STAR.at(-1))).toBe(true);
    expect(isTopRightStar(MAID_GLYPHS.assistant.at(-1))).toBe(true);
    for (const role of ["agent", "newAgent", "subagent"] as const) expect(MAID_GLYPHS[role].some(isTopRightStar)).toBe(false);
    // The maid assistant is the new-agent bow with the 十字星 where the "+" is.
    expect(MAID_GLYPHS.assistant.slice(0, -1)).toEqual(MAID_GLYPHS.newAgent.slice(0, -2));
  });
});

describe("surfaces use the role icons", () => {
  const SRC = join(__dirname, "../src/renderer/src");
  const read = (f: string) => readFileSync(join(SRC, f), "utf8");
  const SURFACES: [string, string, RegExp][] = [
    ["modules/agent-config/index.ts", "NewAgentIcon", /icon: NewAgentIcon, titleKey: "agent-config.newAgentNav"/],
    ["lib/projectMenus.tsx", "NewAgentIcon", /projects\.addMember[^\n]*<NewAgentIcon /],
    // The window-bar entry: AssistantNavIcon (its 十字星 moves bottom right under a count badge, test/paStarCorner).
    ["modules/personal-assistants/AssistantNavIcon.tsx", "AssistantIcon", /<AssistantIcon \{\.\.\.p\} star=/],
    // 需要你 and the home widget draw the assistant's face (its avatar), the icon only until its agent is known (test/paAvatarSync).
    ["components/AssistantFace.tsx", "AssistantIcon", /<AssistantIcon /],
    ["modules/personal-assistants/TodayShelf.tsx", "AssistantIcon", /<AssistantIcon /],
    ["modules/agent-config/AssistantChoice.tsx", "AssistantIcon", /<AssistantIcon /],
    ["modules/start/TryNext.tsx", "AssistantIcon", /assistant: <AssistantIcon /],
    ["modules/subagents/index.ts", "SubagentIcon", /id: "subagents\.status"[^\n]*icon: SubagentIcon/],
    ["modules/subagents/index.ts", "SubagentThreadIcon", /icon: SubagentThreadIcon,/],
    ["modules/subagents/CollabRow.tsx", "SubagentIcon", /<SubagentIcon /],
    ["modules/subagents/SubagentsStatus.tsx", "SubagentIcon", /<SubagentIcon /],
    ["modules/subagents/SubagentThread.tsx", "SubagentIcon", /<SubagentIcon /],
    ["modules/subagents/useSubagentsStatus.tsx", "SubagentIcon", /<SubagentIcon /],
    ["components/PlainToolRow.tsx", "SubagentIcon", /"collabAgentToolCall" \? SubagentIcon/],
    ["lib/menus.tsx", "AgentIcon", /<AgentIcon size=\{ICON\} \/>,\n\s*onSelect: \(\) => void promoteChatDialog/],
    ["lib/sideMenus.tsx", "AgentIcon", /side\.agents"\), icon: <AgentIcon /],
    ["components/BackgroundBot.tsx", "AgentIcon", /<AgentIcon /],
    ["components/ApprovalSource.tsx", "AgentIcon", /model: AgentIcon/],
    ["components/settings/AgentTimingIcon.tsx", "AgentIcon", /MessageCircle : AgentIcon/],
    ["components/QuickChatPromoteDialog.tsx", "AgentIcon", /<AgentIcon /],
    ["components/Sidebar.tsx", "StandaloneAgentsIcon", /<StandaloneTitle icon=\{StandaloneAgentsIcon\}/],
  ];
  for (const [file, icon, use] of SURFACES) {
    it(`${file}: ${icon}`, () => {
      const s = read(file);
      expect(s).toMatch(new RegExp(`import \\{[^}]*\\b${icon}\\b[^}]*\\} from "[./]+(components/)?AgentIcons"`));
      expect(s).toMatch(use);
    });
  }
  it("the bell is gone everywhere", () => {
    for (const [file] of SURFACES) expect(read(file)).not.toMatch(/ConciergeBell/);
  });
});

describe("通用 → 术语: the 图标风格 row", () => {
  let root: Root, div: HTMLDivElement;
  beforeEach(() => { div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
  afterEach(() => { act(() => root.unmount()); div.remove(); });
  const mount = async (locale: "zh-CN" | "en") => {
    localStorage.setItem("cutex-desktop.locale", locale);
    await act(async () => root.render(h(I18nProvider, null, h(TermsSection))));
  };
  const row = () => div.querySelector("[data-agent-icon-style]");
  const checked = () => row()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent;

  it("hidden without a maid term", async () => {
    await mount("zh-CN");
    expect(row()).toBeNull();
  });
  for (const [locale, word, labels] of [["zh-CN", "女仆", ["图标风格", "默认", "女仆"]], ["en", "Maid", ["Icon style", "Default", "Maid"]]] as const) {
    it(`${locale}: appears with ${word}, follows it, switches, explanation in (i)`, async () => {
      setTerm(locale, "agent", "one", word);
      await mount(locale);
      expect(row()).not.toBeNull();
      expect(row()!.textContent).toContain(labels[0]);
      expect(checked()).toBe(labels[2]);
      // The explanation is an ⓘ, not a paragraph under the label.
      const tip = row()!.querySelector("[data-setting-label-line] [data-setting-info-tip]")!;
      expect(tip.textContent).toMatch(/蝴蝶结|bow/);
      expect(row()!.textContent!.replace(tip.textContent!, "")).not.toMatch(/蝴蝶结|bow/);
      const radios = [...row()!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
      await act(async () => radios.find((r) => r.textContent === labels[1])!.click());
      expect(checked()).toBe(labels[1]);
      expect(iconOf(AgentIcon)).toBe("bot");
      resetTerm(locale, "agent");
      await act(async () => {});
      expect(row()).toBeNull();
    });
  }
});

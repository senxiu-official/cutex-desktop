// 快捷导航 (owner 2026-12-28, lib/settingsIntents): the list keeps up with Settings by itself —
// - every settings page has an intent, or a written reason here why it needs none;
// - every goal is a page / card that exists;
// - every intent has Chinese and English texts and search words;
// - the wordings in settingsIntentPhrases.json find their intent.
import { describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const { MODULES } = await import("../src/renderer/src/modules/registry");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { ALL_INTENTS, goalsOf, matchIntents, PAGE_INTENTS, SETTINGS_INTENTS } = await import("../src/renderer/src/lib/settingsIntents");
const { profileSearchAnchor } = await import("../src/renderer/src/lib/settingsProfileSearch");
const { AGENT_PAGE_TABS } = await import("../src/renderer/src/lib/agentPageState");
import PHRASES from "./settingsIntentPhrases.json";

type Key = import("../src/renderer/src/i18n").MessageKey;
type Goal = import("../src/renderer/src/lib/settingsIntents").IntentGoal;

/** Settings pages nobody needs to be led to from 快捷导航. A new page: add an intent, or a line here saying why not. */
const NO_INTENT: Readonly<Record<string, string>> = {
  quicknav: "快捷导航 itself.",
  sidebar: "Fine-tuning of one panel; its header offers 在主界面调整.",
  sides: "Fine-tuning of one panel; its header offers 在主界面调整.",
  tray: "Fine-tuning of one panel.",
  desktop: "Fine-tuning of one panel.",
  "owner-variables": "A tool for people who already write {{variables}} in instructions.",
  plugins: "Codex plugins: 给智能体添加工具 leads to MCP and 技能, the two kinds every runtime has.",
  hooks: "Scripts run on events: for people who know the word.",
  "registered-mcp": "A tab of MCP, where 给智能体添加工具 leads.",
  "whats-new": "Information, nothing to set.",
  help: "Its own row says what it is for.",
  "next-up-states": "An explanation under 帮助.",
  "status-capsule": "Fine-tuning, a detail page under 模块.",
  "working-indicator": "Fine-tuning, a detail page under 模块.",
  "chat-bubbles": "Decoration, a detail page under 外观.",
  "desk-pet": "Decoration, a detail page under 模块.",
  agenda: "Which projects use the agenda, a detail page under 模块.",
  nci: "One research centre's jobs, off by default.",
  whatsapp: "One connection, a detail page under 通知.",
  "service-notifications": "A detail page under 通知, where 开关提醒和声音 leads.",
  "mention-grants": "A record of what was shared, a detail page under 协作.",
  "input-refinement-detail": "Fine-tuning, a detail page under 会话.",
};

const pages = MODULES.flatMap((m) => m.contributes?.["settings.page"] ?? []);
const sections = MODULES.flatMap((m) => m.contributes?.["settings.section"] ?? []);
/** Every intent, the hidden ones too: they must still work the day they are shown. */
const EVERY = SETTINGS_INTENTS.flatMap((g) => g.intents);
const HIDDEN = new Set(EVERY.filter((it) => it.show === "hidden").map((it) => it.id));
const goals: { id: string; goal: Goal }[] = EVERY.flatMap((it) => goalsOf(it).flatMap((list) => list.map((goal) => ({ id: it.id, goal }))));
const pageOf = (g: Goal) => (g.kind === "settings" ? g.page : g.kind === "projects" || g.kind === "agentPage" ? null : "profiles");

describe("快捷导航 keeps up with Settings", () => {
  it("every settings page has an intent, or a reason in NO_INTENT", () => {
    const led = new Set(goals.map(({ goal }) => pageOf(goal)));
    const missing = pages.map((p) => p.page).filter((p) => !led.has(p) && !NO_INTENT[p]);
    expect(missing, "add an intent to lib/settingsIntents.ts for these settings pages, or a reason to NO_INTENT in this test").toEqual([]);
  });

  it("NO_INTENT holds no page that is gone or has an intent by now", () => {
    const led = new Set<string | null>(goals.map(({ goal }) => pageOf(goal)));
    const all = new Set<string>(pages.map((p) => p.page));
    // Pages of modules that ship as packs are not registered here.
    const packs = new Set(["desk-pet"]);
    expect(Object.keys(NO_INTENT).filter((p) => (!all.has(p) && !packs.has(p)) || led.has(p))).toEqual([]);
  });

  it.each(goals.map((g) => [`${g.id}: ${JSON.stringify(g.goal)}`, g.goal] as const))("goes to a card that exists — %s", (_name, goal) => {
    if (goal.kind === "projects") return expect(MODULES.some((m) => m.contributes?.["main.page"]?.some((p) => p.id === "projects.page"))).toBe(true);
    if (goal.kind === "agentPage") return expect(AGENT_PAGE_TABS).toContain(goal.tab);
    const page = pages.find((p) => p.page === pageOf(goal));
    expect(page).toBeTruthy();
    const anchor = goal.kind === "settings" ? goal.anchor : goal.kind === "account" ? goal.card : undefined;
    if (anchor === undefined) return;
    // What settings search indexes: the page's cards, and each section's own cards (else the section itself).
    const cards = [...(page!.sections ?? []).map((s) => s.anchor), ...sections.filter((s) => s.page === page!.page).flatMap((s) => (s.sections?.length ? s.sections.map((x) => x.anchor) : s.titleKey ? [s.id] : []))];
    expect(cards).toContain(anchor);
    if (goal.kind === "account") expect(profileSearchAnchor(goal.card)).toBe(goal.anchor);
  });

  it("every intent goes somewhere or asks, with Chinese and English texts and words", () => {
    expect(new Set(EVERY.map((it) => it.id)).size).toBe(EVERY.length);
    const keys = [...SETTINGS_INTENTS.map((g) => g.label), ...EVERY.flatMap((it) => [it.label, it.note, it.ask, ...(it.answers ?? []).flatMap((a) => [a.label, a.note])])].filter((k): k is Key => !!k);
    for (const key of keys) {
      expect(zhCN[key], key).toMatch(/[\u3400-\u9fff]|MCP/);
      expect(en[key], key).toBeTruthy();
      expect(en[key], key).not.toMatch(/[\u3400-\u9fff]/);
    }
    for (const it of EVERY) {
      expect(!!it.goals !== !!it.answers?.length, it.id).toBe(true);
      expect(!!it.ask, it.id).toBe(!!it.answers);
      expect(it.words.some((w) => /[\u3400-\u9fff]/.test(w)), `${it.id}: Chinese words`).toBe(true);
      expect(it.words.some((w) => /^[a-z]/.test(w)), `${it.id}: English words`).toBe(true);
      expect(it.words.filter((w) => w !== w.toLowerCase() || w !== w.trim()), it.id).toEqual([]);
      expect(new Set(it.words).size, `${it.id}: repeated words`).toBe(it.words.length);
    }
  });
});

describe("what is listed where (owner 2026-12-29)", () => {
  const onPage = PAGE_INTENTS.flatMap((g) => g.intents.map((it) => it.id));
  const labels = (it: { label: Key }) => zhCN[it.label];
  it("connecting a phone waits for the phone app: neither on the page nor in search, still in the list", () => {
    expect(EVERY.some((it) => it.id === "phone")).toBe(true);
    expect(onPage).not.toContain("phone");
    for (const q of ["手机", "用手机连接", "phone"]) expect(matchIntents(q, labels).map((it) => it.id), q).not.toContain("phone");
  });
  it("one agent's auto-continue and 额度守卫 is found by search only; the global switch stays on the page", () => {
    expect(onPage).not.toContain("autoContinue");
    expect(onPage).toContain("quotaContinue");
    expect(matchIntents("额度守卫", labels)[0]?.id).toBe("autoContinue");
  });
  it("uninstalling is under 更新与排查 and goes to its card on 关于", () => {
    expect(PAGE_INTENTS.find((g) => g.id === "update")!.intents.at(-1)).toMatchObject({ id: "uninstall", goals: [{ page: "about", anchor: "uninstall" }] });
  });
  it("every group on the page has something in it", () => expect(PAGE_INTENTS.every((g) => g.intents.length > 0)).toBe(true));
});

describe("the words people use find the thing to do", () => {
  const labels = { zh: (it: { label: Key }) => zhCN[it.label], en: (it: { label: Key }) => en[it.label] };
  const known = new Set(EVERY.map((it) => it.id));
  // `known`: the 31 wordings of the proposal (a sentence, a short Chinese and a short English form each). `batch1` and
  // `batch2`: written by someone who had not seen the words; the misses were then added, so they are a regression set now.
  it.each(["known", "batch1", "batch2"] as const)("%s: every wording lists its thing, in either interface language", (set) => {
    for (const [id, phrase] of PHRASES[set] as [string, string][]) {
      if (id === "none") continue;
      expect(known.has(id), id).toBe(true);
      if (HIDDEN.has(id)) continue;
      for (const label of [labels.zh, labels.en]) expect(matchIntents(phrase, label).map((it) => it.id), phrase).toContain(id);
    }
  });
  it("almost all of them put it first", () => {
    const all = [...PHRASES.known, ...PHRASES.batch1, ...PHRASES.batch2].filter(([id]) => id !== "none" && !HIDDEN.has(id!)) as [string, string][];
    const first = all.filter(([id, phrase]) => matchIntents(phrase, labels.zh)[0]?.id === id).length;
    expect(first / all.length).toBeGreaterThan(0.97);
  });
  it("unrelated or random typing lists nothing", () => {
    for (const [id, phrase] of [...PHRASES.batch1, ...PHRASES.batch2] as [string, string][]) if (id === "none") expect(matchIntents(phrase, labels.zh).map((it) => it.id), phrase).toEqual([]);
    for (const q of ["", "  ", "?", "、"]) expect(matchIntents(q, labels.zh)).toEqual([]);
  });
  it("works while typing: a part of the label, the start of a word", () => {
    expect(matchIntents("快捷", labels.zh)[0]?.id).toBe("keys");
    expect(matchIntents("notif", labels.en)[0]?.id).toBe("notify");
    expect(matchIntents("dark m", labels.en)[0]?.id).toBe("theme");
  });
});

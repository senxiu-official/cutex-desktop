// Display terms (lib/terms): placeholder resolution, overrides, and a lint over every i18n string —
// a user-facing mention of an agent / the Director goes through `{{agent}}` / `{{director}}`
// (docs/module-dev-guide.md §4 术语), never a hard-coded word.
import { describe, expect, it } from "vitest";
import { APP_NAME, coreCommand, CORE_COMMAND, CORE_NAME, expandBrand } from "../src/shared/brand";

const { TERM_LOCALES, applyTerms, splitTerms, autoPlural, DEFAULT_TERMS, parseOverrides, resolveTerms, retermDaemonText, setEnglishTerms, TERM_IDS, unknownTermTokens } = await import("../src/renderer/src/lib/terms");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");

describe("applyTerms", () => {
  const enTerms = DEFAULT_TERMS.en;
  const zhTerms = DEFAULT_TERMS["zh-CN"];

  it("resolves singular / plural / capitalised / article forms in en", () => {
    expect(applyTerms("New {{agent}}", enTerms, "en")).toBe("New agent");
    expect(applyTerms("{{Agents}} online", enTerms, "en")).toBe("Agents online");
    expect(applyTerms("Ask the {{director}}", enTerms, "en")).toBe("Ask the director");
    expect(applyTerms("{{Directors}}", enTerms, "en")).toBe("Directors");
    expect(applyTerms("Pick {{an agent}}", enTerms, "en")).toBe("Pick an agent");
    expect(applyTerms("{{A director}} is set", enTerms, "en")).toBe("A director is set");
    expect(applyTerms("{{subagents}} · {{Subagent}}", enTerms, "en")).toBe("subagents · Subagent");
    expect(applyTerms("{{Owner}} notices · ask the {{owner}}", enTerms, "en")).toBe("Owner notices · ask the owner");
    expect(applyTerms("等待{{owner}}", DEFAULT_TERMS["zh-CN"], "zh-CN")).toBe("等待主人");
  });

  it("zh has one form and no article", () => {
    expect(applyTerms("新建{{agent}}", zhTerms, "zh-CN")).toBe("新建智能体");
    expect(applyTerms("{{subagents}} · {{Director}} · {{an agent}}", zhTerms, "zh-CN")).toBe("子智能体 · 主管 · 智能体");
  });

  // Owner 2026-10-26: a Latin term between Han characters gets spaces (「是 Chief Maid」), not punctuation or Latin.
  it("zh: a Latin term next to Han gets a space on that side only", () => {
    const maid = resolveTerms({ "zh-CN": { agent: { one: "Maid" }, director: { one: "Chief Maid" } } }, "zh-CN");
    expect(applyTerms("这是{{director}}：可以管理{{agents}}", maid, "zh-CN")).toBe("这是 Chief Maid：可以管理 Maid");
    expect(applyTerms("「{{agent}}」· {{agent}} 列表 · {{agent}}1", maid, "zh-CN")).toBe("「Maid」· Maid 列表 · Maid1");
    expect(applyTerms("停止空闲的{{agent}}（3）", maid, "zh-Hant-TW" as never)).toBe("停止空闲的 Maid（3）");
    expect(applyTerms("新建{{agent}}", DEFAULT_TERMS["zh-CN"], "zh-CN")).toBe("新建智能体");
    expect(applyTerms("新建{{agent}}", resolveTerms({ ja: { agent: { one: "Maid" } } } as never, "ja-JP" as never), "ja-JP" as never)).not.toContain(" Maid");
    // splitTerms joins to the same text.
    const parts = splitTerms("这是{{director}}，{{agent}}在线", maid, "zh-CN");
    expect(parts.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe(applyTerms("这是{{director}}，{{agent}}在线", maid, "zh-CN"));
    expect(parts.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe("这是 Chief Maid，Maid 在线");
  });

  it("leaves {var} and unknown placeholders alone", () => {
    expect(applyTerms("{name} · {{agentx}}", enTerms, "en")).toBe("{name} · {{agentx}}");
    expect(unknownTermTokens("{{agent}} {{Agents}} {{an director}} {{agentx}} {{ agent}}")).toEqual(["agentx", " agent"]);
  });

  it("the sub-agent word follows the agent word unless set on its own", () => {
    expect(resolveTerms({ "zh-CN": { agent: { one: "Maid" } } }, "zh-CN").subagent).toEqual({ one: "子Maid", many: "子Maid" });
    expect(resolveTerms({ "zh-CN": { agent: { one: "Maid" }, subagent: { one: "小女仆" } } }, "zh-CN").subagent).toEqual({ one: "小女仆", many: "小女仆" });
    expect(resolveTerms({ en: { agent: { one: "maid" } } }, "en").subagent).toEqual({ one: "sub-maid", many: "sub-maids" });
    expect(resolveTerms({ en: { subagent: { one: "helper" } } }, "en").subagent).toEqual({ one: "helper", many: "helpers" });
  });

  it("uses English defaults per supported locale while preserving custom terms and CJK inflection", () => {
    const overrides = { "ja-JP": { owner: { one: "管理者" } } };
    try {
      setEnglishTerms("ja-JP", true);
      const terms = resolveTerms(overrides, "ja-JP");
      for (const id of TERM_IDS.filter((id) => id !== "owner" && id !== "frontpage")) {
        expect(terms[id].one).toBe(DEFAULT_TERMS.en[id].one);
        expect(terms[id].many).toBe(terms[id].one);
      }
      expect(applyTerms("{{an agent}}を作成", terms, "ja-JP")).toBe("agentを作成");
      expect(terms.owner.one).toBe("管理者");
      expect(resolveTerms({}, "ko-KR").agent).toEqual(DEFAULT_TERMS["ko-KR"].agent);
      setEnglishTerms("de-DE", true);
      expect(resolveTerms({}, "de-DE")).toEqual(DEFAULT_TERMS["de-DE"]);
    } finally {
      setEnglishTerms("ja-JP", false);
    }
    expect(resolveTerms(overrides, "ja-JP").agent).toEqual(DEFAULT_TERMS["ja-JP"].agent);
  });

  it("overrides replace the defaults; en derives a plural from a custom singular", () => {
    const o = parseOverrides({ en: { agent: { one: " butler " }, director: { one: "Boss", many: "Bosses!" } }, "zh-CN": { agent: { one: "管家" } }, fr: { agent: { one: "x" } } });
    expect(o).toEqual({ en: { agent: { one: "butler" }, director: { one: "Boss", many: "Bosses!" } }, "zh-CN": { agent: { one: "管家" } } });
    const t = resolveTerms(o, "en");
    expect(t.agent).toEqual({ one: "butler", many: "butlers" });
    expect(t.director).toEqual({ one: "Boss", many: "Bosses!" });
    expect(applyTerms("{{An agent}} and {{an agent}}", t, "en")).toBe("A butler and a butler");
    expect(resolveTerms(o, "zh-CN").agent).toEqual({ one: "管家", many: "管家" });
    expect(resolveTerms({}, "en")).toEqual(DEFAULT_TERMS.en);
    expect(autoPlural("assistant")).toBe("assistants");
    expect(autoPlural("deputy")).toBe("deputies");
    expect(autoPlural("boss")).toBe("bosses");
  });
});

// ---- lint over the catalogs ----

/**
 * Keys whose text names the word on purpose (a literal tool / product name, a native concept that
 * is not one of our agents). Each entry says why; keep it short.
 */
const ALLOWED: Record<string, string> = {
  // 通用 → 术语: the example names the built-in word itself (a {{agent}} would read 「助手 → 助手」 once renamed).
  "terms.hint": "example of renaming the built-in word",
  "shell.language.englishTerms.hint": "examples of the built-in words switched by this setting",
  // Onboarding wording presets: each option names the words it sets.
  "onboarding.preset.default": "wording preset name",
  "onboarding.preset.daili": "wording preset name",
  "onboarding.preset.english": "wording preset name",
  // 代理 is the network proxy (Settings → 网络代理) the font pack download went through.
  "appearance.fontPack.error.proxyAuth": "network proxy",
  // Claude's Agent SDK is a product name (Settings → 运行时, the Claude runtime's (i)).
  "runtimes.claudeSdkVersion": "product name",
  // The voice media's local network proxy did not connect (no direct fallback).
  "voice.error.proxy_failed": "network proxy",
};
/** Whole key families that use a banned word in another sense. */
const ALLOWED_PREFIXES: Record<string, string> = {
  // 代理 here is the network proxy (Settings → 网络代理), never one of our agents.
  "proxy.": "network proxy settings",
  "quickNav.proxy": "network proxy settings (快捷导航)",
  // 浏览器通过系统代理上网 (r290 P11 / B1): the system network proxy.
  "browser.systemProxy.": "network proxy (browser egress)",
  // 固定出口 (owner 2026-12-15): named network proxy exits of the browser identities.
  "browser.egress.": "network proxy (browser fixed exits)",
  // 语音对话 「经代理 / 直连」 (Director 12-23): the media's local network proxy port.
  "voice.route.": "network proxy (voice media route)",
};

/**
 * Words owned by a frozen, owner-approved table that the catalogs only mirror: changing them needs that table's own
 * approval (a {{agent}} there would change what the owner approved). Listed here until it is approved.
 */
const FROZEN_PREFIXES: Record<string, string> = {
  // 「接下来」 registry (lib/inputLedger/nextUpRegistry, docs/design/next-up-registry.md) mirrored by nextUpMessages.
  "nextUp.text.": "Next Up registry words (registry approval needed for {{agent}})",
};

/** Strips what is not prose: `code`, identifiers with _ - . / (agent_tell, cutex-agent-bus, AGENTS.md), placeholders. */
function prose(text: string): string {
  return text
    .replace(/`[^`]*`/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\{\w+\}/g, " ")
    .replace(/[\w.-]*[A-Za-z0-9][_./-][\w./-]*/g, (w) => (/agent|director|owner/i.test(w) && !/^sub-agents?$/i.test(w) ? " " : w));
}

const ZH_BANNED = /agent|代理|智能体|director|主管|主人|owner/i;
const EN_BANNED = /\b(sub-?)?agents?\b|\bdirectors?\b|\bowners?\b/i;

function offenders(catalog: Record<string, string>, banned: RegExp): string[] {
  return Object.entries(catalog)
    .filter(([key, text]) => !ALLOWED[key] && !Object.keys(FROZEN_PREFIXES).some((prefix) => key.startsWith(prefix)) && !Object.keys(ALLOWED_PREFIXES).some((prefix) => key.startsWith(prefix) && banned === ZH_BANNED) && banned.test(prose(text)))
    .map(([key, text]) => `${key}: ${text}`);
}

describe("i18n terms lint", () => {
  it("sub-agents use {{subagent}}, never 子{{agent}} / sub-{{agent}}", () => {
    const bad = [...Object.entries(zhCN), ...Object.entries(en)].filter(([, v]) => /子\{\{agents?\}\}|sub-?\{\{agents?\}\}/i.test(v)).map(([k, v]) => `${k}: ${v}`);
    expect(bad).toEqual([]);
  });

  it("no unknown {{placeholders}}", () => {
    const bad = [...Object.entries(zhCN), ...Object.entries(en)].filter(([, v]) => unknownTermTokens(v).length > 0).map(([k, v]) => `${k}: ${v}`);
    expect(bad).toEqual([]);
  });

  it("zh-CN strings say agent / Director only through {{agent}} / {{director}}", () => {
    expect(offenders(zhCN as Record<string, string>, ZH_BANNED)).toEqual([]);
  });

  it("en strings say agent / Director only through {{agent}} / {{director}}", () => {
    expect(offenders(en, EN_BANNED)).toEqual([]);
  });

  it("allow-listed keys exist", () => {
    for (const key of Object.keys(ALLOWED)) expect(key in zhCN, key).toBe(true);
  });
});

describe("retermDaemonText", () => {
  it("swaps cutex's default zh words for the owner's terms", () => {
    const terms = resolveTerms({ "zh-CN": { agent: { one: "女仆" }, owner: { one: "我" } } }, "zh-CN");
    expect(retermDaemonText("主人回合中子智能体与智能体出错", terms, "zh-CN")).toBe("我回合中子女仆与女仆出错");
  });
  it("spaces a Latin term between Han characters", () => {
    const terms = resolveTerms({ "zh-CN": { agent: { one: "Maid" } } }, "zh-CN");
    expect(retermDaemonText("三个智能体在线", terms, "zh-CN")).toBe("三个 Maid 在线");
  });
  it("leaves default terms and other languages alone", () => {
    const zh = resolveTerms({}, "zh-CN");
    expect(retermDaemonText("智能体消息", zh, "zh-CN")).toBe("智能体消息");
    expect(retermDaemonText("Agent message", resolveTerms({}, "en"), "en")).toBe("Agent message");
  });
});

describe("fixed product names in desktop templates", () => {
  it("requires the exact target host instruction, independent of versions or another host's reply", () => {
    const args = "upgrade status";
    expect(coreCommand({ line: "tethys-une-core upgrade status", args })).toBe("tethys-une-core");
    expect(coreCommand()).toBe("cutex");
    for (const line of [undefined, "r35x", "r360", "0.3.0", "0.3.1", "unknown", "tethys-une-core", "tethys-une-core upgrade status --json", "other upgrade status"]) {
      expect(coreCommand({ line, args })).toBe("cutex");
    }
  });

  it("keeps brands out of role preferences and respects custom role forms", () => {
    expect([APP_NAME, CORE_NAME, CORE_COMMAND]).toEqual(["TethysUNE", "TethysUNE Core", "tethys-une-core"]);
    const prefs = parseOverrides({ en: { app: { one: "Mine" }, core: { one: "Other" }, agent: { one: "Maid" } } });
    expect(prefs).toEqual({ en: { agent: { one: "Maid" } } });
    expect(applyTerms("{{app}} runs {{an agent}} on {{core}}", resolveTerms(prefs, "en"), "en"))
      .toBe("TethysUNE runs a Maid on TethysUNE Core");
    for (const locale of TERM_LOCALES) {
      expect(applyTerms("{{app}} / {{core}}", DEFAULT_TERMS[locale], locale)).toBe("TethysUNE / TethysUNE Core");
    }
  });

  it("requires exact tokens and leaves unknown placeholders visible", () => {
    const invalid = ["App", "APP", "apps", "Core", "cores", "an app", "A core", " app", "constructor"];
    const placeholders = invalid.map((name) => `{{${name}}}`).join(" ");
    const input = `{{app}} {{core}} {{agent}} ${placeholders}`;
    expect(unknownTermTokens(input)).toEqual(invalid);
    expect(applyTerms(input, DEFAULT_TERMS.en, "en", { App: "ignored" })).toBe(`TethysUNE TethysUNE Core agent ${placeholders}`);
    expect(expandBrand(input)).toBe(`TethysUNE TethysUNE Core {{agent}} ${placeholders}`);
  });

  it("marks only editable roles in rich text, using the same Chinese spacing as plain text", () => {
    const text = "打开{{app}}，由{{core}}启动{{agent}}。";
    const terms = DEFAULT_TERMS["zh-CN"];
    const parts = splitTerms(text, terms, "zh-CN");
    expect(parts.filter((p) => typeof p !== "string")).toEqual([{ id: "agent", text: "智能体" }]);
    const plain = parts.map((p) => typeof p === "string" ? p : p.text).join("");
    expect(plain).toBe("打开 TethysUNE，由 TethysUNE Core 启动智能体。");
    expect(plain).toBe(applyTerms(text, terms, "zh-CN"));
    expect(applyTerms("{{app}}を開く", DEFAULT_TERMS["ja-JP"], "ja-JP")).toBe("TethysUNEを開く");
  });

  it("does not interpret any part of a substitution or a daemon response as another template", () => {
    const terms = resolveTerms({ en: { agent: { one: "{{core}} {name}" } } }, "en");
    const data = "{{app}} {name} cutex:service/demo";
    expect(applyTerms("{{agent}}: {name} / {{app}} / {n}", terms, "en", { name: data, core: "override", n: 0 }))
      .toBe(`{{core}} {name}: ${data} / TethysUNE / 0`);
    expect(retermDaemonText(data, DEFAULT_TERMS["zh-CN"], "zh-CN")).toBe(data);
  });

  it("expands controlled fallback messages once and leaves unknown keys alone", async () => {
    const { translate, registerModuleMessages, unregisterModuleMessages } = await import("../src/renderer/src/i18n");
    const id = "brand-test";
    const key = "brand-test.notice" as keyof typeof en;
    registerModuleMessages(id, { en: { [key]: "{{app}} {name} {{core}}" } });
    try {
      expect(translate(key, { name: "{{app}} {name}" })).toBe("TethysUNE {{app}} {name} TethysUNE Core");
      const missing = "brand-test.{{app}}.{name}" as keyof typeof en;
      expect(translate(missing, { name: "test" })).toBe(missing);
    } finally {
      unregisterModuleMessages(id);
    }
  });

  it("keeps brand roles and executable examples aligned across the merged source catalogs", async () => {
    const { enAU } = await import("../src/renderer/src/i18n/en-AU");
    const tokens = (value: string) => value.match(/\{\{(?:app|core)\}\}|\{command\}|tethys-une-core/g)?.sort() ?? [];
    for (const catalog of [en, enAU, zhCN]) {
      expect(catalog["app.name"]).toBe("{{app}}");
      expect(catalog["daemon.notRunning"]).toContain("{{core}}");
      expect(catalog["host.add.hint"]).not.toMatch(/cutex|tethys-une-core|client-token issue/i);
      expect(catalog["host.removedNotRevoked"]).toContain("{command} management client-token revoke");
      const drift = Object.entries(catalog).filter(([key, text]) =>
        tokens(text).join() !== tokens(en[key as keyof typeof en]).join());
      expect(drift).toEqual([]);
    }
  });

  it("preserves only the reviewed legacy literals in source catalogs", async () => {
    // Paths, protocol names, environment variables, examples and the retired task service.
    const literals: Partial<Record<keyof typeof en, string[]>> = {
      "identity.person.pasteHint": ["cutex-id-"],
      "identity.person.keyErrorPrefix": ["cutex-id-"],
      "appearance.appIcon.where.win32": ["cutex.exe"],
      "appearance.appIcon.where.linux": ["cutex-desktop.desktop"],
      "composer.tools.skillsClaudeScope": ["cutex-skills", "~/.cutex/claude-skills"],
      "composer.tools.skillsImportHint": ["~/.cutex/claude-skills"],
      "agent-config.profile.claudeSkillsImportHint": ["~/.cutex/claude-skills"],
      "launch.rootExposesCutex": ["~/.cutex"],
      "promote.error.nameInvalid": ["cutex."],
      "variants.credential.envInvalid": ["CUTEX_"],
      "variants.error.envNameInvalid": ["CUTEX_"],
      "browser.invalidUrl": ["cutex:service/"],
      "browser.refusal.remoteLoopback": ["cutex:service/"],
      "browser.timeline.refused.serviceProxy": ["cutex:service/"],
      "browser.externalPages.forced": ["CUTEX_DESKTOP_BROWSER_EGRESS"],
      "modules.dev.err.noBuild": ["cutex-module build"],
      "nci.gadi.helperHint": ["~/.cutex/nci-qstat-only.py", "~/.cutex"],
      "projects.mcpInfo": ["cutex_job", "cutex"],
      "quick-switch.emptyHint": ["cutex-dev"],
      "remote-copies.changeFolderHint": ["Cutex Downloads"],
      "shell.access.projectRoot.help": ["~/.cutex-project-workspaces", ".cutex"],
      "shell.access.projectRoot.insideHome": [".cutex"],
      "task-service.description": ["cutex task-service"],
    };
    const { enAU } = await import("../src/renderer/src/i18n/en-AU");
    for (const [locale, catalog] of Object.entries({ en, enAU, zhCN })) {
      const unexpected = [];
      for (const [key, text] of Object.entries(catalog)) {
        let remaining = text;
        for (const literal of literals[key as keyof typeof en] ?? []) {
          expect(remaining, `${locale} ${key}`).toContain(literal);
          remaining = remaining.replace(literal, "");
        }
        if (/cutex|TethysUNE/i.test(remaining)) unexpected.push(key);
      }
      expect(unexpected, locale).toEqual([]);
    }
  });
});

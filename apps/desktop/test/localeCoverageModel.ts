import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
import { zhHantTW } from "../src/renderer/src/i18n/zh-Hant-TW";
import { zhHantHK } from "../src/renderer/src/i18n/zh-Hant-HK";
import { zhHantMO } from "../src/renderer/src/i18n/zh-Hant-MO";
import { ruRU } from "../src/renderer/src/i18n/ru-RU";
import { frFR } from "../src/renderer/src/i18n/fr-FR";
import { esES } from "../src/renderer/src/i18n/es-ES";
import { ptBR } from "../src/renderer/src/i18n/pt-BR";
import { itIT } from "../src/renderer/src/i18n/it-IT";
import { deDE } from "../src/renderer/src/i18n/de-DE";
import { jaJP } from "../src/renderer/src/i18n/ja-JP";
import { koKR } from "../src/renderer/src/i18n/ko-KR";
import type { AppLocale } from "../src/shared/locales";
import sameWords from "./localeSameWords.json";

type Catalog = Record<string, string | undefined>;

// en-AU is English and is not measured. Hant regions inherit MO → HK → TW at runtime.
type MeasuredLocale = Exclude<AppLocale, "zh-CN" | "en" | "en-AU">;
export const CATALOGS: Record<string, Catalog> = {
  "zh-Hant-CN": zhHantCN,
  "zh-Hant-TW": zhHantTW,
  "zh-Hant-HK": { ...zhHantTW, ...zhHantHK },
  "zh-Hant-MO": { ...zhHantTW, ...zhHantHK, ...zhHantMO },
  "ru-RU": ruRU,
  "fr-FR": frFR,
  "es-ES": esES,
  "pt-BR": ptBR,
  "it-IT": itIT,
  "de-DE": deDE,
  "ja-JP": jaJP,
  "ko-KR": koKR,
} satisfies Record<MeasuredLocale, Catalog>;

/**
 * All measured locales are retained for public releases (owner 2026-12-14).
 */
export const RELEASE_LOCALES: readonly string[] = Object.keys(CATALOGS);
export const TRANSLATION_LOCALES: readonly string[] = RELEASE_LOCALES.filter((locale) => !locale.startsWith("zh-Hant"));

/** Words kept in English on purpose: product and vendor names, platforms, formats, keys, units. */
const KEEP_ENGLISH =
  /^(Cutex|Claude|Codex|Gemini|OpenAI|GitHub|SSH|API|APIs|URL|URLs|MCP|JSON|JSONL|CSV|PDF|DOCX|HTML|CSS|SVG|PNG|JPEG|YAML|TOML|Markdown|Token|Tokens|OK|ID|IDs|Kimi|DeepSeek|Native|Shelf|Rail|Waveline|Electron|Chrome|Chromium|macOS|Windows|Linux|Android|iPad|iPhone|iOS|Tailscale|WebRTC|WhatsApp|Antigravity|Moonshot|Zhipu|OpenRouter|Anthropic|Google|Outlook|Gmail|Ctrl|Shift|Alt|Enter|Esc|Tab|Mod|Cmd|KiB|MiB|GiB|TiB|KB|MB|GB|TB|UTF|ACP|CLI|TUI|PTY|SQLite|Git|npm|pnpm|Node|WSL|PowerShell|Bash|Zsh|CDP|LSP|ANU|EVA|SYD|Vultr|OVH|Sol|Astra|Fable|Opus|Sonnet|Haiku|GPT|ChatGPT|DSH|ZCode|Bing|DuckDuckGo|HTTP|HTTPS|SHA|PID|CPU|GPU|SDK|AppKey|SecretKey|tok)$/i;

/**
 * Keys whose English value is intentionally shown as is in every language (a word list alone
 * cannot tell). Add a key here only with a reason.
 */
export const INTENTIONAL_ENGLISH: Readonly<Record<string, string>> = {
  // Product names, a service unit name and a literal example of the API-key prefix.
  "agent-config.claudeCode.title": "Claude Code",
  "profile-import.app.claude": "Claude Code",
  "usage.sources.kind.claude-code": "Claude Code",
  "runtimes.claudeCliVersion": "Claude Code CLI {version}",
  "runtimes.claudeSdkVersion": "Agent SDK {version}",
  "variants.runtime.claude.what": "Claude Code SDK",
  "backend-upgrade.serviceManager.runtime-host": "runtime-host",
  "feature-profiles.form.keyPlaceholder": "sk-…",
};

// Accepted target-language labels with exactly the same spelling as the English source.
const SAME_WORD_IN_LOCALE: Record<string, Readonly<Record<string, string>>> = sameWords;

// Some partial catalogs still contain copied English text from before these hints were revised.
const OLD_ENGLISH: Readonly<Record<string, string>> = {
  "settings.pageHint.sides": "The {{shelf}} beside a conversation: where its Rail is, where pages open, its width and what stays loaded, and the artifact panes.",
  "settings.pageHint.storage": "Data kept on this host.",
};

const STRIP = [
  /\{\{[^{}]*\}\}/g, // {{term}}
  /\{[^{}\n]*\}/g, // {var}
  /`[^`\n]*`/g, // code
  /(?:https?|wss?):\/\/\S+/g, // URLs
  /(?:[A-Za-z]:[\\/]|~[\\/]|\.{1,2}[\\/])\S+/g, // paths
  /\b[\w-]+\.[a-z]{2,4}\b/g, // file names (foo.json)
];

/** Does this en value contain a word a translator should translate? */
export function hasTranslatableWord(value: string | undefined): boolean {
  if (!value) return false;
  let text = value;
  for (const pattern of STRIP) text = text.replace(pattern, " ");
  // Articles, verbs and prepositions can be as short as "a", "go", "no", "of" or "on".
  const words = text.match(/[A-Za-z]{2,}|\b[aAI]\b/g) ?? [];
  return words.some((word) => !KEEP_ENGLISH.test(word) && !/^(?:ms|px|Hz)$/i.test(word));
}

interface Coverage {
  /** Keys with something to translate in en. */
  translatable: number;
  /** Of those, keys whose value in this locale is a translation. */
  translated: number;
  /** Translatable keys still shown in English (absent or equal to en), by first key segment. */
  englishByPrefix: Record<string, number>;
}

export const enCatalog = en as Catalog;
const keys = Object.keys(zhCN);
export const translatableKeys = keys.filter((key) => {
  const source = enCatalog[key];
  return source !== INTENTIONAL_ENGLISH[key] && hasTranslatableWord(source);
});

export function isTranslated(catalog: Catalog, key: string, locale?: string): boolean {
  const value = catalog[key];
  const sameWord = locale ? SAME_WORD_IN_LOCALE[locale]?.[key] : undefined;
  const source = enCatalog[key];
  if (sameWord !== undefined && sameWord === source && (value === undefined || value === source)) return true;
  return !!value?.trim() && value !== source && value !== OLD_ENGLISH[key];
}

export function coverage(catalog: Catalog, locale: string): Coverage {
  const missing = missingTranslations(catalog, locale);
  const englishByPrefix = Object.fromEntries(Object.entries(missing).map(([prefix, entries]) => [prefix, Object.keys(entries).length]));
  const untranslated = Object.values(englishByPrefix).reduce((sum, count) => sum + count, 0);
  return { translatable: translatableKeys.length, translated: translatableKeys.length - untranslated, englishByPrefix };
}

/** Translatable keys a catalog still shows in English: prefix → key → the en text to translate. */
export function missingTranslations(catalog: Catalog, locale?: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const key of translatableKeys) {
    // Traditional Chinese is generated from zh-CN: an English word zh-CN itself keeps (Profile, API key) stays.
    if (locale?.startsWith("zh-Hant") && catalog[key] === enCatalog[key] && (zhCN as Catalog)[key] === enCatalog[key]) continue;
    if (isTranslated(catalog, key, locale)) continue;
    (out[key.split(".")[0]!] ??= {})[key] = enCatalog[key]!;
  }
  return out;
}

export { zhCN };

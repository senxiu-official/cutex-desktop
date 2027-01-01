// Display terms (术语): the words the UI uses for "agent" and "director", configurable per language
// (Settings → 通用 → 术语; owner 2026-10-09: "用户爱叫啥叫啥"). UI text only — nothing the agents or
// the model see changes.
//
// i18n strings write a term as a placeholder, resolved before `{var}` substitution (i18n/index.tsx):
//
//   {{agent}}  {{agents}}          the term as stored (singular / plural)
//   {{Agent}}  {{Agents}}          same, first letter upper-cased (sentence start, titles)
//   {{an agent}}  {{An agent}}     en: with "a" / "an" picked for the word (zh: the bare term)
//   {{director}} … same set for the Director role
//   {{assistant}} … same set for a 个人助理 (personal assistant: an agent that works for the owner across projects)
//   {{owner}} …    same set for the owner (the human the UI belongs to, as a party: 主人通知,
//                  等待主人, requester = owner); direct address stays 「你」 / "you"
//
// The stored form is the mid-sentence form: en defaults are "agent", "director" and "owner", all
// lower case (owner 2026-10-18: one rule, no capitalised role name; {{Director}} capitalises a sentence
// start). German keeps its capitalised nouns. zh has no plural or case: every form is the one word.
//   {{subagent}} …  a native sub-agent; unless set on its own it is derived from the agent term
//                  (「子」 + agent / "sub-" + agent), so a custom agent word can get a better sub word
//                  (owner 2026-10-12: Maid → not 「子Maid」). Never write 「子{{agent}}」 / "sub-{{agent}}".
//   {{parentagent}} …  the agent a sub-agent works for; its own term, never derived from the
//                  agent word (owner 2026-10-13: Maid → not 「父Maid」). Unset = the language's default.
//   {{shelf}} {{shelves}} {{Shelf}} …  the container left / right of the conversations (canvas principles
//                  §6, owner 2026-10-20: "Shelf", untranslated in every language, plural the same word;
//                  renamable like the others; the wording presets leave it as it is — lib/termPresets).
//   {{frontpage}}  the first tab of the 个人助理 page: what matters most today, named as a newspaper names its front
//                  page in each language (owner 2026-12-30; before that 「À LA UNE」 everywhere). A label, so it is
//                  stored and shown as written; it has no plural, and neither the wording presets nor 「默认术语用英文」
//                  change it.
// Unknown placeholders stay as they are (test/terms.test.ts catches typos).
import { useSyncExternalStore } from "react";
import { brandName } from "../../../shared/brand";
import { APP_LOCALES, isTraditionalLocale, type AppLocale } from "../../../shared/locales";
import { migrateAssistantTerm, migrateDeputyTerm, migrateMaidTerms } from "./termPresetMigration";

export type TermLocale = AppLocale;
export type TermId = "agent" | "subagent" | "parentagent" | "director" | "operator" | "assistant" | "owner" | "shelf" | "frontpage";
export const TERM_IDS: readonly TermId[] = ["agent", "subagent", "parentagent", "director", "operator", "assistant", "owner", "shelf", "frontpage"];

/** The Shelf's word: the same in every language until the owner names it (canvas principles §6). */
const SHELF: TermForms = { one: "Shelf", many: "Shelf" };
const label = (word: string): TermForms => ({ one: word, many: word });
/** The front page's name in every language until 2026-12-30: searches still find it by this (with and without accents). */
export const FRONT_PAGE_FORMER_NAMES: readonly string[] = ["À LA UNE", "A LA UNE"];
export const TERM_LOCALES: readonly TermLocale[] = APP_LOCALES;

/** One term in one language: singular and plural (zh: the same word). */
export interface TermForms {
  one: string;
  many: string;
}
export type TermSet = Record<TermId, TermForms>;

const TW_TERMS: TermSet = {
  agent: { one: "智慧體", many: "智慧體" }, subagent: { one: "子智慧體", many: "子智慧體" },
  parentagent: { one: "父智慧體", many: "父智慧體" }, director: { one: "主管", many: "主管" },
  operator: { one: "副主管", many: "副主管" }, assistant: { one: "個人助理", many: "個人助理" }, owner: { one: "主人", many: "主人" }, shelf: SHELF, frontpage: label("要聞"),
};
const HK_TERMS: TermSet = { ...TW_TERMS, agent: { one: "智能體", many: "智能體" },
  subagent: { one: "子智能體", many: "子智能體" }, parentagent: { one: "父智能體", many: "父智能體" } };

export const DEFAULT_TERMS: Record<TermLocale, TermSet> = {
  "zh-Hant-TW": TW_TERMS,
  "zh-Hant-HK": HK_TERMS,
  "zh-Hant-MO": { ...HK_TERMS },
  "zh-CN": { agent: { one: "智能体", many: "智能体" }, subagent: { one: "子智能体", many: "子智能体" }, parentagent: { one: "父智能体", many: "父智能体" }, director: { one: "主管", many: "主管" }, operator: { one: "副主管", many: "副主管" }, assistant: { one: "个人助理", many: "个人助理" }, owner: { one: "主人", many: "主人" }, shelf: SHELF, frontpage: label("要闻") },
  en: { agent: { one: "agent", many: "agents" }, subagent: { one: "subagent", many: "subagents" }, parentagent: { one: "parent agent", many: "parent agents" }, director: { one: "director", many: "directors" }, operator: { one: "deputy", many: "deputies" }, assistant: { one: "personal assistant", many: "personal assistants" }, owner: { one: "owner", many: "owners" }, shelf: SHELF, frontpage: label("Front page") },
  "zh-Hant-CN": { agent: { one: "智能體", many: "智能體" }, subagent: { one: "子智能體", many: "子智能體" }, parentagent: { one: "父智能體", many: "父智能體" }, director: { one: "主管", many: "主管" }, operator: { one: "副主管", many: "副主管" }, assistant: { one: "個人助理", many: "個人助理" }, owner: { one: "主人", many: "主人" }, shelf: SHELF, frontpage: label("要聞") },
  "en-AU": { agent: { one: "agent", many: "agents" }, subagent: { one: "subagent", many: "subagents" }, parentagent: { one: "parent agent", many: "parent agents" }, director: { one: "director", many: "directors" }, operator: { one: "deputy", many: "deputies" }, assistant: { one: "personal assistant", many: "personal assistants" }, owner: { one: "owner", many: "owners" }, shelf: SHELF, frontpage: label("Front page") },
  "ru-RU": { agent: { one: "агент", many: "агенты" }, subagent: { one: "субагент", many: "субагенты" }, parentagent: { one: "родительский агент", many: "родительские агенты" }, director: { one: "директор", many: "директоры" }, operator: { one: "заместитель директора", many: "заместители директора" }, assistant: { one: "личный помощник", many: "личные помощники" }, owner: { one: "владелец", many: "владельцы" }, shelf: SHELF, frontpage: label("Главное") },
  "fr-FR": { agent: { one: "agent", many: "agents" }, subagent: { one: "sous-agent", many: "sous-agents" }, parentagent: { one: "agent parent", many: "agents parents" }, director: { one: "directeur", many: "directeurs" }, operator: { one: "directeur adjoint", many: "directeurs adjoints" }, assistant: { one: "assistant personnel", many: "assistants personnels" }, owner: { one: "propriétaire", many: "propriétaires" }, shelf: SHELF, frontpage: label("À la une") },
  "es-ES": { agent: { one: "agente", many: "agentes" }, subagent: { one: "subagente", many: "subagentes" }, parentagent: { one: "agente padre", many: "agentes padre" }, director: { one: "director", many: "directores" }, operator: { one: "director adjunto", many: "directores adjuntos" }, assistant: { one: "asistente personal", many: "asistentes personales" }, owner: { one: "propietario", many: "propietarios" }, shelf: SHELF, frontpage: label("Portada") },
  "pt-BR": { agent: { one: "agente", many: "agentes" }, subagent: { one: "subagente", many: "subagentes" }, parentagent: { one: "agente pai", many: "agentes pai" }, director: { one: "diretor", many: "diretores" }, operator: { one: "diretor adjunto", many: "diretores adjuntos" }, assistant: { one: "assistente pessoal", many: "assistentes pessoais" }, owner: { one: "proprietário", many: "proprietários" }, shelf: SHELF, frontpage: label("Primeira página") },
  "it-IT": { agent: { one: "agente", many: "agenti" }, subagent: { one: "sottoagente", many: "sottoagenti" }, parentagent: { one: "agente padre", many: "agenti padre" }, director: { one: "direttore", many: "direttori" }, operator: { one: "vicedirettore", many: "vicedirettori" }, assistant: { one: "assistente personale", many: "assistenti personali" }, owner: { one: "proprietario", many: "proprietari" }, shelf: SHELF, frontpage: label("Prima pagina") },
  "de-DE": { agent: { one: "Agent", many: "Agenten" }, subagent: { one: "Sub-Agent", many: "Sub-Agenten" }, parentagent: { one: "übergeordneter Agent", many: "übergeordnete Agenten" }, director: { one: "Leiter", many: "Leiter" }, operator: { one: "stellvertretender Leiter", many: "stellvertretende Leiter" }, assistant: { one: "persönlicher Assistent", many: "persönliche Assistenten" }, owner: { one: "Besitzer", many: "Besitzer" }, shelf: SHELF, frontpage: label("Titelseite") },
  "ja-JP": { agent: { one: "エージェント", many: "エージェント" }, subagent: { one: "サブエージェント", many: "サブエージェント" }, parentagent: { one: "親エージェント", many: "親エージェント" }, director: { one: "ディレクター", many: "ディレクター" }, operator: { one: "副ディレクター", many: "副ディレクター" }, assistant: { one: "パーソナルアシスタント", many: "パーソナルアシスタント" }, owner: { one: "オーナー", many: "オーナー" }, shelf: SHELF, frontpage: label("トップ") },
  "ko-KR": { agent: { one: "에이전트", many: "에이전트" }, subagent: { one: "하위 에이전트", many: "하위 에이전트" }, parentagent: { one: "상위 에이전트", many: "상위 에이전트" }, director: { one: "디렉터", many: "디렉터" }, operator: { one: "부디렉터", many: "부디렉터" }, assistant: { one: "개인 비서", many: "개인 비서" }, owner: { one: "소유자", many: "소유자" }, shelf: SHELF, frontpage: label("헤드라인") },
};

/** Saved forms: absent/empty = default. Role sidebar labels: absent = derived default, empty = hidden. */
export type TermOverrides = Partial<Record<TermLocale, Partial<Record<TermId, Partial<TermForms> & { sidebar?: string }>>>>;

/** Longest accepted term (a label, not a sentence). */
export const TERM_MAX = 24;

/** en plural of a custom singular when no plural is given (the plural field overrides it). */
export function autoPlural(one: string): string {
  if (/[^aeiou]y$/i.test(one)) return `${one.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(one)) return `${one}es`;
  return `${one}s`;
}

const isZhLocale = (locale: TermLocale) => locale === "zh-CN" || locale === "zh-Hant-CN";
/**
 * Whether a language has a plural form of the terms (Settings → 通用 → 术语 shows the 复数 field only then). Without one
 * (zh, ja, ko) the plural is always the singular, whatever plural is stored: a preset (Maid: 「Lady's Maid」) leaves one,
 * hidden, and it must never outlive an edited singular (owner 2026-11-29: the 个人助理 group read 「Lady's Maid」 in zh).
 */
export const termHasPlural = (locale: TermLocale): boolean => !locale.startsWith("zh") && !locale.startsWith("ja") && !locale.startsWith("ko");
/** Whether a term has a plural of its own in a language (the front page's name is a label: never). */
export const termTakesPlural = (locale: TermLocale, id: TermId): boolean => id !== "frontpage" && termHasPlural(locale);
const isEnLocale = (locale: TermLocale) => locale === "en" || locale === "en-AU";

export function offersEnglishTerms(locale: TermLocale): boolean {
  return locale === "ja-JP" || locale === "ko-KR" || locale === "zh-CN" || isTraditionalLocale(locale);
}

export function termDefaultLocale(locale: TermLocale): TermLocale {
  return englishTerms.has(locale) ? "en" : locale;
}

/** The language a term's default comes from: 「默认术语用英文」 is about the role words, so the front page keeps its own. */
const defaultLocaleOf = (locale: TermLocale, id: TermId): TermLocale => (id === "frontpage" ? locale : termDefaultLocale(locale));

/** The word a term shows while it is not set (`agent`: the agent word in use, which the sub-agent word follows). */
export function termDefault(locale: TermLocale, id: TermId, agent: TermForms): TermForms {
  const from = defaultLocaleOf(locale, id);
  return id === "subagent" ? subagentDefault(agent, from) : DEFAULT_TERMS[from][id];
}

/** The effective terms for a locale: overrides over defaults; en plural derived from a custom singular. */
export function resolveTerms(overrides: TermOverrides, locale: TermLocale): TermSet {
  const out = {} as TermSet;
  for (const id of TERM_IDS) {
    // TERM_IDS lists agent before subagent, so the derived sub word sees the resolved agent.
    const base = termDefault(locale, id, out.agent);
    const o = overrides[locale]?.[id] ?? {};
    const one = clean(o.one) ?? base.one;
    // zh / ja / ko and the front page have no plural (termTakesPlural): the singular; en derives one; the other languages reuse a custom
    // singular as the plural unless the plural field is set too (each default carries its own real plural).
    const many = !termTakesPlural(locale, id) ? one : clean(o.many) ?? (isEnLocale(locale) ? (clean(o.one) ? autoPlural(one) : base.many) : clean(o.one) ?? base.many);
    out[id] = { one, many };
  }
  return out;
}

/** Sidebar-only labels; full role terms continue to name the role everywhere else. */
export type SidebarRole = "director" | "operator" | "assistant";
export const SIDEBAR_ROLES: readonly SidebarRole[] = ["director", "operator", "assistant"];
const ROLE_SHORT_LABELS: Record<SidebarRole, Readonly<Record<string, string>>> = {
  director: { "Chief Maid": "Chief" }, operator: { "Deputy Maid": "Deputy" },
  // The chip beside a name is short: 「助理」 / "assistant" (the full term names the role everywhere else).
  assistant: { "个人助理": "助理", "個人助理": "助理", "personal assistant": "assistant" },
};
export function sidebarRoleDefault(terms: TermSet, role: SidebarRole): string {
  return ROLE_SHORT_LABELS[role][terms[role].one] ?? terms[role].one;
}
export function resolveSidebarRoleLabel(overrides: TermOverrides, locale: TermLocale, role: SidebarRole): string {
  return overrides[locale]?.[role]?.sidebar ?? sidebarRoleDefault(resolveTerms(overrides, locale), role);
}
/** null restores automatic derivation; an empty string explicitly hides the chip. */
export function setSidebarRoleLabel(locale: TermLocale, role: SidebarRole, value: string | null): void {
  const forms = { ...current[locale]?.[role] };
  if (value === null) delete forms.sidebar;
  else forms.sidebar = value.trim().slice(0, TERM_MAX);
  const byTerm = { ...current[locale], [role]: forms };
  if (!forms.one && !forms.many && forms.sidebar === undefined) delete byTerm[role];
  save({ ...current, [locale]: byTerm });
}

/** The sub-agent prefix per language: 「子」智能体 / "sub-" agent / sous-agent / サブエージェント … */
const SUB_PREFIX: Record<TermLocale, string> = { "zh-CN": "子", "zh-Hant-CN": "子", "zh-Hant-TW": "子", "zh-Hant-HK": "子", "zh-Hant-MO": "子", en: "sub-", "en-AU": "sub-", "ru-RU": "суб-", "fr-FR": "sous-", "es-ES": "sub", "pt-BR": "sub", "it-IT": "sotto-", "de-DE": "Sub-", "ja-JP": "サブ", "ko-KR": "하위 " };

/**
 * The sub-agent word derived from the agent word: 「子」 + agent / "sub-" + agent / … The default agent
 * word gets the language's own default (en "subagent", owner 2026-10-18: no hyphen); a custom word
 * keeps the prefix so it stays readable ("sub-maid").
 */
export function subagentDefault(agent: TermForms, locale: TermLocale): TermForms {
  if (agent.one === DEFAULT_TERMS[locale].agent.one) return DEFAULT_TERMS[locale].subagent;
  const p = SUB_PREFIX[locale];
  return { one: `${p}${agent.one}`, many: `${p}${agent.many}` };
}

function clean(v: string | undefined): string | null {
  const s = v?.trim().slice(0, TERM_MAX);
  return s ? s : null;
}

// Match variables in the same pass as terms so substitutions never become new templates.
const TOKEN = /\{\{([^{}]*)\}\}|(?<!\{)\{(\w+)\}(?!\})/g;
const FORMS: Record<string, [TermId, keyof TermForms]> = { agent: ["agent", "one"], agents: ["agent", "many"], subagent: ["subagent", "one"], subagents: ["subagent", "many"], parentagent: ["parentagent", "one"], parentagents: ["parentagent", "many"], director: ["director", "one"], directors: ["director", "many"], operator: ["operator", "one"], operators: ["operator", "many"], assistant: ["assistant", "one"], assistants: ["assistant", "many"], owner: ["owner", "one"], owners: ["owner", "many"], shelf: ["shelf", "one"], shelves: ["shelf", "many"], frontpage: ["frontpage", "one"] };

const upperFirst = (s: string) => (s ? s[0]!.toLocaleUpperCase() + s.slice(1) : s);
const article = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");

/** Han / kana: a Latin term next to one gets a space in Chinese text (owner 2026-10-26: 「是 Chief Maid」, not 「是Chief Maid」). */
const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff]/;
const LATIN = /[A-Za-z0-9\u00c0-\u024f]/;

/** `word` as it sits between `before` and `after` in Chinese text: a space wherever a Latin edge meets Han. */
export function spacedTerm(word: string, before: string | undefined, after: string | undefined, locale: TermLocale): string {
  if (!locale.startsWith("zh") || !word) return word;
  const lead = before !== undefined && CJK.test(before) && LATIN.test(word[0]!) ? " " : "";
  const tail = after !== undefined && CJK.test(after) && LATIN.test(word[word.length - 1]!) ? " " : "";
  return lead + word + tail;
}

function parseToken(body: string) {
  const brand = brandName(body);
  if (brand) return brand;
  const match = /^(an? |An? )?([A-Za-z]+)$/.exec(body);
  if (!match) return;
  const name = match[2]!;
  const key = name.toLowerCase();
  if (!Object.hasOwn(FORMS, key)) return;
  const [id, form] = FORMS[key]!;
  return { id, form, name, art: match[1] };
}

type TermPart = string | { id: TermId; text: string };

function renderToken(body: string, terms: TermSet, locale: TermLocale, before?: string, after?: string): TermPart | undefined {
  const token = parseToken(body);
  if (token === undefined) return;
  if (typeof token === "string") return spacedTerm(token, before, after, locale);
  const { id, form, name, art } = token;
  const raw = terms[id][form];
  const word = name[0] === name[0]!.toUpperCase() ? upperFirst(raw) : raw;
  if (!art || !isEnLocale(locale)) return { id, text: spacedTerm(word, before, after, locale) };
  const a = article(word);
  return { id, text: `${art[0] === "A" ? upperFirst(a) : a} ${word}` };
}

/** Only the original catalog template is parsed. Names, role overrides and server data stay literal. */
export function applyTerms(template: string, terms: TermSet, locale: TermLocale, vars?: Record<string, string | number>): string {
  if (!template.includes(vars ? "{" : "{{")) return template;
  return template.replace(TOKEN, (whole, body: string | undefined, variable: string, at: number) => {
    if (body === undefined) return vars && Object.hasOwn(vars, variable) ? String(vars[variable] ?? whole) : whole;
    const part = renderToken(body, terms, locale, template[at - 1], template[at + whole.length]);
    return typeof part === "string" ? part : part?.text ?? whole;
  });
}

/** Mark editable terms in previews. Fixed names are ordinary text. */
export function splitTerms(template: string, terms: TermSet, locale: TermLocale): TermPart[] {
  const out: TermPart[] = [];
  let last = 0;
  for (const m of template.matchAll(TOKEN)) {
    if (m[1] === undefined) continue;
    const end = m.index + m[0].length;
    const part = renderToken(m[1], terms, locale, template[m.index - 1], template[end]);
    if (part === undefined) continue;
    if (m.index > last) out.push(template.slice(last, m.index));
    out.push(part);
    last = end;
  }
  if (last < template.length) out.push(template.slice(last));
  return out;
}

/** Daemon-supplied Chinese text (cutex writes the default words: 个人助理 / 智能体 / 子智能体 / 主管 / 主人) in
 *  the owner's terms. Other languages and default terms come back unchanged. */
export function retermDaemonText(text: string, terms: TermSet, locale: TermLocale): string {
  if (!isZhLocale(locale) || !text) return text;
  const defaults = DEFAULT_TERMS["zh-CN"];
  const ids: TermId[] = ["assistant", "subagent", "agent", "operator", "director", "owner"];
  const swaps = ids.filter((id) => terms[id].one !== defaults[id].one);
  if (!swaps.length) return text;
  const pattern = new RegExp(ids.map((id) => defaults[id].one).join("|"), "g");
  return text.replace(pattern, (word, at: number) => {
    const id = ids.find((i) => defaults[i].one === word)!;
    return spacedTerm(terms[id].one, text[at - 1], text[at + word.length], locale);
  });
}

/** Placeholder names a template uses that are not terms (for tests). */
export function unknownTermTokens(template: string): string[] {
  return [...template.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]!).filter((body) => parseToken(body) === undefined);
}

// ---- store (localStorage; desktop-local like the other UI prefs) ----

const KEY = "cutex-desktop.terms";
const ENGLISH_KEY = "cutex-desktop.terms.englishLocales";
const listeners = new Set<() => void>();
const englishListeners = new Set<() => void>();
let current: TermOverrides = load();
let englishTerms = readEnglishTerms();

function readEnglishTerms(): Set<TermLocale> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(ENGLISH_KEY) ?? "[]");
    if (Array.isArray(raw)) return new Set(APP_LOCALES.filter((locale) => offersEnglishTerms(locale) && raw.includes(locale)));
  } catch { /* Storage may be unavailable. */ }
  return new Set();
}

function updateEnglishTerms(next: Set<TermLocale>): void {
  englishTerms = next;
  // Refresh the term snapshot so all consumers resolve the new defaults.
  current = { ...current };
  for (const listener of englishListeners) listener();
}

export function setEnglishTerms(locale: TermLocale, enabled: boolean): void {
  if (!offersEnglishTerms(locale) || englishTerms.has(locale) === enabled) return;
  const next = new Set(englishTerms);
  if (enabled) next.add(locale);
  else next.delete(locale);
  try { localStorage.setItem(ENGLISH_KEY, JSON.stringify([...next])); }
  catch { /* Keep the live setting when storage is unavailable. */ }
  updateEnglishTerms(next);
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === ENGLISH_KEY || event.key === null) updateEnglishTerms(readEnglishTerms());
  });
}

function load(): TermOverrides {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    const parsed = parseOverrides(raw);
    const migrated = migrateDeputyTerm(migrateAssistantTerm(migrateMaidTerms(parsed)));
    if (migrated !== parsed) {
      try { localStorage.setItem(KEY, JSON.stringify(migrated)); } catch { /* Memory still uses the migrated terms. */ }
    }
    return migrated;
  } catch {
    return {};
  }
}

/** Keeps only known locales / terms / forms with string values. */
export function parseOverrides(raw: unknown): TermOverrides {
  const out: TermOverrides = {};
  if (!raw || typeof raw !== "object") return out;
  for (const locale of TERM_LOCALES) {
    const byTerm = (raw as Record<string, unknown>)[locale];
    if (!byTerm || typeof byTerm !== "object") continue;
    for (const id of TERM_IDS) {
      const forms = (byTerm as Record<string, unknown>)[id];
      if (!forms || typeof forms !== "object") continue;
      if ((SIDEBAR_ROLES as readonly string[]).includes(id)) {
        const sidebar = (forms as Record<string, unknown>).sidebar;
        if (typeof sidebar === "string") ((out[locale] ??= {})[id] ??= {}).sidebar = sidebar.trim().slice(0, TERM_MAX);
      }
      for (const f of ["one", "many"] as const) {
        const v = (forms as Record<string, unknown>)[f];
        if (typeof v === "string" && v.trim()) ((out[locale] ??= {})[id] ??= {})[f] = v.trim().slice(0, TERM_MAX);
      }
    }
  }
  return out;
}

function save(next: TermOverrides): void {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // not persisted
  }
  for (const l of listeners) l();
}

/** Sets one form ("" = back to the default). */
export function setTerm(locale: TermLocale, id: TermId, form: keyof TermForms, value: string): void {
  const v = value.trim().slice(0, TERM_MAX);
  const forms = { ...current[locale]?.[id] };
  if (v) forms[form] = v;
  else delete forms[form];
  const byTerm = { ...current[locale], [id]: forms };
  if (!forms.one && !forms.many && forms.sidebar === undefined) delete byTerm[id];
  save({ ...current, [locale]: byTerm });
}

/** Clears the full forms and any sidebar label of a term in one language. */
export function resetTerm(locale: TermLocale, id: TermId): void {
  const byTerm = { ...current[locale] };
  delete byTerm[id];
  save({ ...current, [locale]: byTerm });
}

export function getTermOverrides(): TermOverrides {
  return current;
}

/** Settings sync (lib/settingsSync): every term as synced from another device (validated like a stored copy). */
export function replaceTermOverrides(next: unknown): void {
  save(parseOverrides(next));
}

export function subscribeTerms(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTermOverrides(): TermOverrides {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      englishListeners.add(l);
      return () => {
        listeners.delete(l);
        englishListeners.delete(l);
      };
    },
    () => current,
    // Server snapshot (static rendering in tests): the same overrides.
    () => current,
  );
}

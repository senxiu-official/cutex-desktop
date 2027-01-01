import type { DaemonApi, ProfileItem, ProfilePreset } from "../../../../shared/ipc";
import { domesticPresets, gatewayAddress, type DomesticPreset, type KeyCheck, type KeyPreset } from "../../../../shared/firstChat";
import type { MessageKey } from "../../i18n";
import { profileKind } from "../../lib/profileKind";

export type Card = "chatgpt" | "claude" | "api" | "domestic";
export const cards: Card[] = ["chatgpt", "claude", "api", "domestic"];
export const providers = {
  deepseek: "DeepSeek", "moonshot-cn": "Kimi", "zhipu-api": "GLM", qwen: "Qwen",
  openai: "OpenAI", anthropic: "Anthropic", custom: "API", chatgpt: "ChatGPT", claude: "Claude",
};

export const domesticIcons = { deepseek: "deepseek", "moonshot-cn": "kimi", "zhipu-api": "glm", qwen: "qwen" } as const;

/** The Chinese providers this host can create an account for; what it lacks is not offered. */
export function offeredDomestic(presets: ProfilePreset[]): DomesticPreset[] {
  return domesticPresets.filter(id => destination(id, "", false, presets).url);
}

export function domesticName(id: DomesticPreset, t: (key: MessageKey) => string) {
  return id === "zhipu-api" ? t("firstChat.glm") : id === "qwen" ? t("firstChat.qwen") : providers[id];
}

/** "DeepSeek, Kimi or …" in the UI's language, with the space our Chinese copy puts between Latin letters and 或. */
export function domesticHint(ids: DomesticPreset[], locale: string, t: (key: MessageKey) => string) {
  return new Intl.ListFormat(locale, { type: "disjunction" }).format(ids.map(id => domesticName(id, t)))
    .replace(/(?<=[a-z])(?=或)|(?<=或)(?=[a-z])/gi, " ");
}

export function freeName(base: string, names: string[]) {
  const used = new Set(names.map(name => name.trim().toLowerCase()));
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base}-${i}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

export function destination(domestic: DomesticPreset | undefined, address: string, anthropic: boolean, presets: ProfilePreset[]) {
  const preset: KeyPreset = domestic ?? (address.trim() ? "custom" : anthropic ? "anthropic" : "openai");
  // An alias may identify a different product or billing plan. Only exact IDs route keys.
  const option = presets.find(p => p.id === preset);
  const url = preset === "custom" ? gatewayAddress(address.trim()) : preset === "anthropic" ? "https://api.anthropic.com/v1" :
    option?.baseUrl ? gatewayAddress(option.baseUrl) : null;
  return { preset, url, model: option?.defaultModel ?? option?.candidateModels?.[0] ?? "" };
}

export function checked(result: KeyCheck, preset: KeyPreset) {
  return result.status === "ok" && result.connection === "verified" && !result.failureKind &&
    (result.responses === "supported" || (preset === "anthropic" && result.responses === "not_applicable"));
}

export function usable(profile: ProfileItem) {
  return profile.authPresent && ["chatgpt", "apiKey", "claude"].includes(profileKind(profile));
}

/** Only return to a signed-out ChatGPT profile. Never replace another account's credentials. */
export async function chatProfile(host: DaemonApi, profiles: ProfileItem[]) {
  const existing = profiles.find(p => profileKind(p) === "chatgpt" && !p.authPresent);
  return existing ?? await host.createProfile({ name: freeName("ChatGPT", profiles.map(p => p.name)), kind: "chatgpt" });
}

export function safeLoginLink(url: string | null | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port &&
      (u.hostname === "auth.openai.com" || u.hostname === "login.openai.com" || u.hostname === "chatgpt.com") ? u.href : null;
  } catch { return null; }
}

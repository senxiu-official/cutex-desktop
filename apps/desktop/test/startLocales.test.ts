import { expect, it } from "vitest";
import { loadLocale, loadedCatalog } from "../src/renderer/src/i18n";
import { APP_LOCALES, type AppLocale } from "../src/shared/locales";

const folderNames: Record<AppLocale, RegExp> = {
  "zh-CN": /临时文件夹/,
  "zh-Hant-CN": /臨時文件夾/,
  "zh-Hant-HK": /臨時文件夾/,
  "zh-Hant-MO": /臨時文件夾/,
  "zh-Hant-TW": /臨時資料夾/,
  en: /temporary folder/i,
  "en-AU": /temporary folder/i,
  "de-DE": /temporäre[nr] Ordner/i,
  "es-ES": /carpeta temporal/i,
  "fr-FR": /dossier temporaire/i,
  "it-IT": /cartella temporanea/i,
  "ja-JP": /一時フォルダー/,
  "ko-KR": /임시 폴더/,
  "pt-BR": /pasta temporária/i,
  "ru-RU": /временн(ая папка|ую папку|ой папке)/i,
};

it.each(APP_LOCALES)("%s calls the optional folder the same thing on both creation paths", async (locale) => {
  await loadLocale(locale);
  const messages = loadedCatalog(locale)!;
  for (const key of [
    "start.message.folder.scratch",
    "start.message.folder.scratchPlaceholder",
    "agent-config.newAgent.scratchShort",
    "agent-config.newAgent.scratchProject",
    "agent-config.newAgent.scratchHint",
    "agent-config.newAgent.kind.scratch",
    "agent-config.newAgent.kind.scratchLine",
  ] as const) expect(messages[key], key).toMatch(folderNames[locale]);
  expect(messages["agent-config.newAgent.scratchShort"]).toBe(messages["agent-config.newAgent.kind.scratch"]);
  expect(messages).not.toHaveProperty(["start.message.example"]);
});

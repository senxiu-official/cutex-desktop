#!/usr/bin/env node
import { open, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const desktop = join(root, "apps/desktop");
const renderer = join(desktop, "src/renderer/src");
const require = createRequire(join(desktop, "package.json"));
const priorityPrefixes = new Set([
  "storage", "codex-config", "agent-config", "users", "runtimes", "input-refinement", "appearance", "settings",
  "settingsSync", "runtimeConfig", "keySchemes", "feature-profiles", "resetSchedule", "notifications", "uninstall",
  "nextUp", "kimi", "kimi-accounts", "approvals", "host-maintenance", "updater", "terms", "proxy", "owner-notify", "shell",
  "approvalNotice", "systemNotice", "quotaAlerts", "quota-alerts",
]);

const isPriority = (key) => priorityPrefixes.has(key.split(".")[0]) || key.startsWith("conversation.tools.") || key === "queue.row.previewOnly";

// Small UI surfaces need limits. Paragraphs and help text have room to wrap.
const shortLabel = /\.(?:button|menu|action|tab|nav|label)(?:\.[^.]+)?$/i;
const longCopy = /(?:hint|tooltip|details|description|warning|reason)(?:\.|$)/i;
const fixedWidthLabels = new Map([
  ["runtimes.card.check", 20], ["runtimes.card.upgrade", 28],
  ["storage.archive.now", 22],
]);
const formattedWidth = (text) => [...text.replace(/\{\{[^{}]+\}\}|\{\w+\}/g, "00000000")]
  .reduce((width, char) => width + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char) ? 2 : 1), 0);
function labelLimit(key, english) {
  if (fixedWidthLabels.has(key)) return fixedWidthLabels.get(key);
  if (/^nextUp\.text\.panel\.[^.]+\.buttons\.\d+$/.test(key)) return 32;
  const width = formattedWidth(english);
  return shortLabel.test(key) && !longCopy.test(key) && width <= 48 ? Math.max(32, Math.ceil(width * 1.7)) : null;
}

async function contextPaths() {
  const sources = new Map();
  const entries = await readdir(renderer, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const file = join(entry.parentPath, entry.name);
    const path = relative(renderer, file).replaceAll("\\", "/");
    if (path !== "i18n/en.ts" && !path.endsWith(".en.ts") && !path.startsWith("lib/")) continue;
    const text = await readFile(file, "utf8");
    const dictionary = path.startsWith("lib/") ? /export const (?:en|\w+En)(?:\s|:|=)/.exec(text) : null;
    if (path.startsWith("lib/") && !dictionary) continue;
    for (const match of text.slice(dictionary?.index ?? 0).matchAll(/^\s*["']([\w.-]+)["']\s*:/gm)) {
      sources.set(match[1], `${relative(root, renderer).replaceAll("\\", "/")}/${path}`);
    }
  }
  return sources;
}

async function withCatalogs(run) {
  const { createServer } = await import(pathToFileURL(require.resolve("vite")).href);
  const server = await createServer({
    root: desktop,
    cacheDir: join(desktop, "node_modules/.vite-locale-tool"),
    configFile: false,
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const model = await server.ssrLoadModule("/test/localeCoverageModel.ts");
    const { templateMatches } = await server.ssrLoadModule("/test/localeTemplate.ts");
    return await run(model, templateMatches);
  } finally {
    await server.close();
  }
}

function fields(key, en, zh, sources) {
  const nextUp = `${relative(root, renderer).replaceAll("\\", "/")}/lib/inputLedger/nextUpMessages.ts`;
  return { key, en, zh, context: sources.get(key) ?? (key.startsWith("nextUp.text.") ? nextUp : null), maxWidth: labelLimit(key, en), translation: "" };
}

async function importTranslations(file, model, templateMatches) {
  const { locale, messages } = JSON.parse(await readFile(file, "utf8"));
  if (!model.TRANSLATION_LOCALES.includes(locale) || !Array.isArray(messages)) throw new Error("Invalid translation file");
  const catalog = model.CATALOGS[locale];
  const targets = new Map();
  const errors = [];
  for (const { key, en, zh, translation } of messages) {
    if (translation === "") continue;
    if (typeof key !== "string" || !Object.hasOwn(model.enCatalog, key) || en !== model.enCatalog[key] || zh !== model.zhCN[key]) {
      errors.push(`${key}: source changed; export it again`);
      continue;
    }
    const width = labelLimit(key, en);
    if (targets.has(key)) errors.push(`${key}: duplicate translation`);
    if (typeof translation !== "string" || !translation.trim()) errors.push(`${key}: expected nonempty text`);
    else if (translation === en) errors.push(`${key}: identical to the English source`);
    else if (!templateMatches(en, translation)) errors.push(`${key}: placeholders or literal braces changed`);
    else if (width !== null && formattedWidth(translation) > width) errors.push(`${key}: UI label exceeds ${width} columns`);
    else if (model.isTranslated(catalog, key, locale) && catalog[key] !== translation) errors.push(`${key}: already translated; edit the catalog directly to revise it`);
    else targets.set(key, translation);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  if (!targets.size) return 0;

  const output = join(renderer, `i18n/translated-${locale}.json`);
  const lockPath = `${output}.lock`;
  const lock = await open(lockPath, "wx");
  const temporary = `${output}.${process.pid}.tmp`;
  try {
    const previous = JSON.parse(await readFile(output, "utf8"));
    for (const [key, value] of targets) {
      if (Object.hasOwn(previous, key) && previous[key] !== value) throw new Error(`${key}: the imported catalog changed; export it again`);
    }
    const sorted = Object.fromEntries(Object.entries({ ...previous, ...Object.fromEntries(targets) })
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    await writeFile(temporary, `${JSON.stringify(sorted, null, 2)}\n`);
    await rename(temporary, output);
  } finally {
    await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
    await lock.close();
    await unlink(lockPath);
  }
  return targets.size;
}

const [command, localeOrFile, file, ...filters] = process.argv.slice(2);
const usage = "Usage: node scripts/desktop-locale.mjs export <locale> <file.json> [--priority | prefix ...] | import <file.json> | release [missing.json]";
try {
  await withCatalogs(async (model, templateMatches) => {
    if (command === "export" && file && model.TRANSLATION_LOCALES.includes(localeOrFile) && filters.every((filter) => filter === "--priority" || !filter.startsWith("-"))) {
      const locale = localeOrFile;
      const missing = Object.assign({}, ...Object.values(model.missingTranslations(model.CATALOGS[locale], locale)));
      const sources = await contextPaths();
      const messages = Object.keys(missing).sort()
        .filter((key) => !filters.length || filters.some((prefix) => prefix === "--priority" ? isPriority(key) : key === prefix || key.startsWith(`${prefix}.`)))
        .map((key) => fields(key, missing[key], model.zhCN[key], sources));
      await writeFile(resolve(file), `${JSON.stringify({ locale, messages }, null, 2)}\n`);
      console.log(`${locale}: ${messages.length} messages exported to ${resolve(file)}`);
    } else if (command === "import" && localeOrFile && !file) {
      console.log(`${await importTranslations(resolve(localeOrFile), model, templateMatches)} translations imported`);
    } else if (command === "release" && !file) {
      const missing = Object.fromEntries(model.RELEASE_LOCALES.map((locale) => [locale, model.missingTranslations(model.CATALOGS[locale], locale)]));
      if (localeOrFile) await writeFile(resolve(localeOrFile), `${JSON.stringify(missing, null, 2)}\n`);
      for (const [locale, prefixes] of Object.entries(missing)) {
        const count = Object.values(prefixes).reduce((sum, keys) => sum + Object.keys(keys).length, 0);
        console.log(`${locale}: ${count} untranslated`);
        if (count) process.exitCode = 1;
      }
    } else throw new Error(usage);
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

// The icon vocabulary guard (Director 2026-12-03, icon audit): UI icons come from the shared table in
// @cutex-desktop/ui-icons at a size tier — not a lucide icon picked on the spot, not a text character standing in for an
// icon, not an in-between size. Existing code is grandfathered in test/iconBaseline.json, per file, and may only go
// down: a file may not import more lucide icons, use more icon characters or more off-tier sizes than its baseline,
// and a new file starts at zero. After a migration batch lowers counts, refresh the baseline:
//   UPDATE_ICON_BASELINE=1 pnpm exec vitest run test/iconVocabulary.test.ts
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { EVENT_ICONS, FAMILIES, ICON_GROUPS, ICON_PIXELS, ICONS, type IconName } from "@cutex-desktop/ui-icons";
import { STATIC_SCAN } from "./staticScan";

const REPO = resolve(__dirname, "../../..");
const SCAN = ["apps/desktop/src/renderer/src", "packages/cutex-mobile/src", "apps/ipad/src"];
const BASELINE = resolve(__dirname, "iconBaseline.json");

/** Files that may draw on lucide directly: the vocabulary itself and lucide-style custom icons. */
const LUCIDE_HOME = [/^packages\/ui-icons\//, /components\/(GestureIcons|AgentIcons)\.tsx$/];
/** Tests, previews, mocks and translations are not UI code; the emoji an owner picks for a project / agent are content. */
const SKIP = /(\.test\.tsx?|\/test\/|\/dev\/|\/mock\.ts|mockBridge|\/i18n\/|i18n(\.\w+)?\.ts$|Messages(\.\w+)?\.ts$|locales?\.ts$|lib\/(projectIcons|agentEmoji)\.ts$)/;

/** lucide's own collection form of a glyph (a family member may use only these). */
const NATIVE_PLURALS: Record<string, string> = { FileText: "FileStack", File: "Files", Folder: "Folders", UserRound: "UsersRound", User: "Users", Box: "Boxes" };

/** lucide's renamed icons: the old names may not come back. */
const OLD_ALIASES = ["AlertTriangle", "Loader2", "CheckCircle2", "XCircle", "AlertCircle"];

/**
 * Characters that stand in for an icon. Punctuation (· … « » → in prose, × in "1920×1080") and the keyboard symbols
 * shown in Kbd (↵ ⌘ ⇧ ⌥ ⌃ ↑ ↓ ←) are text and not listed.
 */
const ICON_CHARS = "✓✔✕✖✗✘▸▾▴▶◀●○◌◐◉★☆⚠⚡↻↺⟳↗✎⚙⇄";
const CHAR = `[${ICON_CHARS}]`;
/** The character alone in a JSX text node / string, or leading a label ("✓ ", "⚠ 3"). */
const CHAR_AS_ICON = [
  new RegExp(`>\\s*${CHAR}\\s*<`, "u"),
  new RegExp(`^\\s*${CHAR}\\s*$`, "u"),
  new RegExp(`["'\`]\\s*${CHAR}`, "u"),
  // × is also the times sign ("1920×1080"): only a lone × in an element or closing a line is a close icon.
  />\s*×\s*</u,
  /^\s*×\s*$/u,
  /(>|\})\s*×\s*$/u,
];
const OFF_TIER = new RegExp(`<[A-Z]\\w*\\b[^>]*\\bsize=\\{(\\d+)\\}`, "g");

type Counts = { lucide: number; chars: number; offTier: number };
type Baseline = Record<string, Counts>;

function files(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(name)) out.push(relative(REPO, p).replace(/\\/g, "/"));
  }
  return out;
}

const codeOf = (line: string) => line.replace(/\{\/\*.*?\*\/\}/g, "").replace(/\/\*.*?\*\//g, "").replace(/(^|\s)\/\/.*$/, "$1");
const isComment = (line: string) => /^\s*(\/\/|\*|\/\*)/.test(line);

function scan(): { counts: Baseline; aliases: string[] } {
  const counts: Baseline = {};
  const aliases: string[] = [];
  for (const root of SCAN) for (const f of files(resolve(REPO, root))) {
    if (SKIP.test(f)) continue;
    const src = readFileSync(resolve(REPO, f), "utf8");
    const c: Counts = { lucide: 0, chars: 0, offTier: 0 };
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const raw of m[1]!.split(",")) {
        const name = raw.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!;
        if (!name || raw.trim().startsWith("type ") || /^Lucide(Icon|Props)$/.test(name)) continue;
        if (OLD_ALIASES.includes(name)) aliases.push(`${f}: ${name}`);
        if (!LUCIDE_HOME.some((r) => r.test(f))) c.lucide++;
      }
    }
    src.split("\n").forEach((line) => {
      if (isComment(line)) return;
      const code = codeOf(line);
      if (CHAR_AS_ICON.some((r) => r.test(code))) c.chars++;
      for (const m of code.matchAll(OFF_TIER)) if (!ICON_PIXELS.includes(Number(m[1]))) c.offTier++;
    });
    if (c.lucide || c.chars || c.offTier) counts[f] = c;
  }
  return { counts, aliases };
}

describe("icon vocabulary", STATIC_SCAN, () => {
  it("table: every meaning is unique across groups and every entry is a lucide icon", () => {
    const keys = Object.values(ICON_GROUPS).flatMap((g) => Object.keys(g));
    expect(keys.length).toBe(new Set(keys).size);
    expect(Object.keys(ICONS).sort()).toEqual([...keys].sort());
    for (const [k, icon] of [...Object.entries(ICONS), ...Object.entries(EVENT_ICONS)]) expect(icon, k).toBeTruthy();
  });

  it("decisions (2026-12-03): 委托 = ArrowLeftRight, 成果 = FileText / 成果库 = FileStack, 记忆 = BookMarked, events use the same icons", () => {
    expect(ICONS.delegation.displayName).toBe("ArrowLeftRight");
    expect(ICONS.memory.displayName).toBe("BookMarked");
    expect(ICONS.artifact.displayName).toBe("FileText");
    expect(ICONS.artifacts.displayName).toBe("FileStack");
    expect(EVENT_ICONS.delegation).toBe(ICONS.delegation);
    expect(EVENT_ICONS.artifact).toBe(ICONS.artifact);
    expect(EVENT_ICONS.memory).toBe(ICONS.memory);
  });

  it("families: every collection icon is its single icon's plural, stack or frame (owner 2026-12-03)", () => {
    for (const [key, f] of Object.entries(FAMILIES)) {
      expect(ICONS[key as IconName], key).toBe(f.one);
      expect(ICONS[(key === "memory" ? "memories" : `${key}s`) as IconName], key).toBe(f.all);
      const one = f.one.displayName!;
      const all = f.all.displayName!;
      // lucide plurals keep the glyph's name (FileText -> FileStack, UserRound -> UsersRound); derived ones append Stack / Frame.
      if (f.how === "lucide") expect(NATIVE_PLURALS[one], key).toBe(all);
      else expect(all, key).toBe(`${one}${f.how === "stack" ? "Stack" : "Frame"}`);
    }
  });

  const { counts, aliases } = scan();

  it("lucide's old alias names are not used", () => {
    expect(aliases).toEqual([]);
  });

  it("no file uses more direct lucide icons, icon characters or off-tier sizes than its baseline", () => {
    if (process.env.UPDATE_ICON_BASELINE) {
      const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
      writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 1)}\n`);
    }
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline;
    const over: string[] = [];
    for (const [f, c] of Object.entries(counts)) {
      const b = baseline[f] ?? { lucide: 0, chars: 0, offTier: 0 };
      for (const k of ["lucide", "chars", "offTier"] as const) if (c[k] > b[k]) over.push(`${f}: ${k} ${c[k]} > ${b[k]}`);
    }
    // lucide: pick the icon from @cutex-desktop/ui-icons (ICONS / <Icon name>), adding a meaning to its table if needed.
    // chars: draw the icon (<Icon name="checked" />), don't type it. offTier: use a tier (12 / 14 / 16 / 20 / 24).
    expect(over).toEqual([]);
  });
});

// UI audit P0-4 (.claude/reports/ui-audit-20261217.md §4): three ratchets over places the audit found the design
// language drifting. Each counts what is there today (uiGuardBaselines.json); a file may only go down. New code that
// adds one fails here; a fix that removes one must lower the baseline in the same change, so the count never creeps
// back. Regenerate after a fix:
//   UPDATE_UI_GUARD_BASELINE=1 pnpm exec vitest run test/uiGuardBaselines.test.ts
// The update only lowers counts: it is refused (and writes nothing) while any file is over its baseline or new.
// Comments are not counted (a rule explained in a comment is not a use).
// 1. Native `title` (040 §2.1; button.md rule 4) in floats and frame areas not yet in nativeTitleGuard's zero list:
//    the Shelf card head, the Shelf / conversation splitters, the composer's queue, pause row, quick bar, browser bar.
// 2. `text-warn` / `text-danger` used as a text colour (040 §1.2: text uses the `*-text` roles; light `--warn` on white
//    is about 3.2:1), everywhere in the renderer.
// 3. Glossary 动作与状态 words that are not used (停下, 没能, 不明, 扣住, 入队, 读到, 发出去) in the zh copy of modules the
//    round-3 guards do not cover (services, quick switch, artifacts).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { jsxTags, nativeTitle as isNativeTitle } from "./helpers/jsxTitles";
import { stripComments } from "./helpers/stripComments";

const SRC = join(process.cwd(), "src/renderer/src");
const BASELINE = resolve(__dirname, "uiGuardBaselines.json");

/** Frame and float files whose native titles are counted (they move to nativeTitleGuard's TIP_AREAS once at zero). */
export const TITLE_FILES = [
  "components/side/SideCard.tsx",
  "components/side/SideArea.tsx",
  "components/QueuePanel.tsx",
  "components/TurnQueue.tsx",
  "components/AgentPauseParts.tsx",
  "components/IncomingStrip.tsx",
  "components/gutter/ComposerTriggers.tsx",
  "components/gutter/GutterHost.tsx",
  "components/gutter/GutterPopover.tsx",
  "components/gutter/GutterTrigger.tsx",
  "components/gutter/PeekCard.tsx",
  "components/gutter/QuickBarIcon.tsx",
  "components/gutter/ReturnChip.tsx",
  "components/gutter/StatusQuickBar.tsx",
  "modules/browser/BrowserBody.tsx",
  "modules/browser/BrowserControls.tsx",
];

/** zh copy files outside the round-3 guards. */
export const COPY_FILES = ["modules/services/i18n.ts", "modules/quick-switch/i18n.ts", "modules/artifacts/i18n.ts"];
export const AVOIDED_WORDS = ["停下", "没能", "不明", "扣住", "入队", "读到", "发出去"];

/** `text-warn` / `text-danger` as a text colour (also `/40`, `hover:`…); not `text-warn-text`, `text-danger-solid`. */
export const RAW_STATUS_TEXT = /(?<![\w-])text-(?:warn|danger)(?![\w-])/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "dev" || n === "i18n" ? [] : files(p);
    return /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

type Baseline = { nativeTitle: Record<string, number>; statusText: Record<string, number>; avoidedWords: Record<string, number> };

function measure(): Baseline {
  const nativeTitle: Record<string, number> = {};
  for (const rel of TITLE_FILES) {
    const n = jsxTags(readFileSync(join(SRC, rel), "utf8")).filter(isNativeTitle).length;
    if (n) nativeTitle[rel] = n;
  }
  const statusText: Record<string, number> = {};
  for (const path of files(SRC)) {
    const rel = relative(SRC, path).replace(/\\/g, "/");
    const n = [...stripComments(readFileSync(path, "utf8"), path.endsWith(".tsx")).matchAll(RAW_STATUS_TEXT)].length;
    if (n) statusText[rel] = n;
  }
  const avoidedWords: Record<string, number> = {};
  for (const rel of COPY_FILES) {
    const code = stripComments(readFileSync(join(SRC, rel), "utf8"), rel.endsWith(".tsx"));
    for (const w of AVOIDED_WORDS) {
      const n = code.split(w).length - 1;
      if (n) avoidedWords[`${rel} ${w}`] = n;
    }
  }
  const sort = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)));
  return { nativeTitle: sort(nativeTitle), statusText: sort(statusText), avoidedWords: sort(avoidedWords) };
}

const KINDS = ["nativeTitle", "statusText", "avoidedWords"] as const;
/** Entries over their baseline (or new): never allowed, also not while updating. */
export const overOf = (now: Baseline, base: Baseline, kind: keyof Baseline) =>
  Object.entries(now[kind]).filter(([k, n]) => n > (base[kind][k] ?? 0)).map(([k, n]) => `${k}: ${base[kind][k] ?? 0} → ${n}`);
/** Entries now below their baseline: the baseline has to follow the fix down. */
export const staleOf = (now: Baseline, base: Baseline, kind: keyof Baseline) =>
  Object.entries(base[kind]).filter(([k, n]) => (now[kind][k] ?? 0) < n).map(([k, n]) => `${k}: ${n} → ${now[kind][k] ?? 0}`);
/** What an update run writes: the lowered counts, only with UPDATE_UI_GUARD_BASELINE=1 and nothing over (else null). */
export function loweredBaseline(now: Baseline, base: Baseline, update: string | undefined): Baseline | null {
  if (update !== "1") return null;
  return KINDS.some((kind) => overOf(now, base, kind).length) ? null : now;
}

describe("UI guard baselines (audit 2026-12-17, P0-4)", () => {
  const now = measure();
  let base = JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline;
  const checked = base;
  const lowered = loweredBaseline(now, base, process.env.UPDATE_UI_GUARD_BASELINE);
  if (lowered) {
    writeFileSync(BASELINE, `${JSON.stringify(lowered, null, 1)}\n`);
    base = lowered;
  }

  // Increases are judged against the baseline as it was read, so an update run cannot make a new use legal.
  const over = (kind: keyof Baseline) => overOf(now, checked, kind);
  const stale = (kind: keyof Baseline) => staleOf(now, base, kind);

  it("no new native title in the counted frame / float files (use data-tip)", () => {
    expect(over("nativeTitle"), "use data-tip (lib/tips); how-to text goes into an InfoMark").toEqual([]);
  });
  it("no new text-warn / text-danger as a text colour (use text-warn-text / text-danger-text)", () => {
    expect(over("statusText"), "040 §1.2: text uses the *-text roles").toEqual([]);
  });
  it("no new avoided glossary word in the counted zh copy (GLOSSARY 动作与状态)", () => {
    expect(over("avoidedWords"), "停止 / 未能 / 未确认 / 暂缓 / 排队 / 读取 / 发送").toEqual([]);
  });
  it("the baseline follows fixes down (regenerate with UPDATE_UI_GUARD_BASELINE=1)", () => {
    expect([...stale("nativeTitle"), ...stale("statusText"), ...stale("avoidedWords")]).toEqual([]);
  });
  it("the counted files exist", () => {
    for (const rel of [...TITLE_FILES, ...COPY_FILES]) expect(existsSync(join(SRC, rel)), rel).toBe(true);
  });
  it("the status-text pattern sees the raw roles only", () => {
    const hits = (s: string) => [...s.matchAll(RAW_STATUS_TEXT)].map((m) => m[0]);
    expect(hits(`text-warn text-danger/80 hover:text-danger text-warn-text text-danger-solid bg-warn text-warning`)).toEqual(["text-warn", "text-danger", "text-danger"]);
  });
});

describe("the guards count code, not comments, and an update cannot pass a new use (review 2026-12-18)", () => {
  const b = (nativeTitle: Record<string, number>, statusText: Record<string, number> = {}): Baseline => ({ nativeTitle, statusText, avoidedWords: {} });

  it("an update run with one file down and another up writes nothing and still fails the rise", () => {
    const base = b({ "A.tsx": 3, "B.tsx": 1 });
    const now = b({ "A.tsx": 2, "B.tsx": 2 });
    expect(loweredBaseline(now, base, "1")).toBeNull();
    expect(overOf(now, base, "nativeTitle")).toEqual(["B.tsx: 1 → 2"]);
  });
  it("a new file is a rise too", () => {
    expect(loweredBaseline(b({ "A.tsx": 1, "C.tsx": 1 }), b({ "A.tsx": 1 }), "1")).toBeNull();
  });
  it("only UPDATE_UI_GUARD_BASELINE=1 writes; 0 or unset never does", () => {
    const base = b({ "A.tsx": 3 }), now = b({ "A.tsx": 2 });
    expect(loweredBaseline(now, base, "1")).toEqual(now);
    expect(loweredBaseline(now, base, "0")).toBeNull();
    expect(loweredBaseline(now, base, undefined)).toBeNull();
  });
  it("comments are blanked: a rule in a comment or a JSX example in one is not counted", () => {
    const code = `// use text-danger-text, never text-danger\n/* <span title="x" /> */\nconst a = <span title = "y" className="text-warn" />;`;
    const clean = stripComments(code);
    expect([...clean.matchAll(RAW_STATUS_TEXT)].map((m) => m[0])).toEqual(["text-warn"]);
    expect(jsxTags(code).filter(isNativeTitle).map((t) => t.line)).toEqual([3]);
    expect(clean.split("\n").length).toBe(3);
  });
});

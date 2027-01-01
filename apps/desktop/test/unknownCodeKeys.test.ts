// Unknown backend codes stay visible (owner 2026-12-06, memory feedback-show-unknown-codes): a key built from a value the
// host sends — t(`approvals.state.${record.state}`) — shows the raw key path when a newer host sends a value this app
// has no words for. Such keys go through lib/unknownCode knownOr (the words, else generic words with the code).
//
// Existing dynamic keys are grandfathered per file in test/unknownCodeKeysBaseline.json and may only go down; a new file
// starts at zero. Most of them build keys from the app's own enums (a unit, a tab, a size) and are fine: when a new one
// is one of those, add the file to the baseline with a note in the commit. Refresh after removing some:
//   UPDATE_UNKNOWN_CODE_BASELINE=1 pnpm exec vitest run test/unknownCodeKeys.test.ts
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../src/renderer/src");
const BASELINE = resolve(__dirname, "unknownCodeKeysBaseline.json");
const SKIP = /(\.test\.tsx?$|^dev\/|\/mock\.ts$|mockBridge|^i18n\/|i18n(\.\w+)?\.ts$|Messages(\.\w+)?\.ts$|locales?(\.[\w-]+)?\.ts$)/;
/** t(`a.b.${x}`) / translate(`a.b.${x}`): a translation key built with a template value. */
const DYNAMIC_KEY = /\b(?:t|translate)\(\s*`[^`]*\$\{/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

function counts(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const path of files(ROOT)) {
    const rel = relative(ROOT, path).replace(/\\/g, "/");
    if (SKIP.test(rel)) continue;
    const n = readFileSync(path, "utf8").match(DYNAMIC_KEY)?.length ?? 0;
    if (n) out[rel] = n;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

describe("unknown backend codes", () => {
  it("no new dynamic translation keys outside the baseline (use lib/unknownCode knownOr for backend values)", () => {
    const now = counts();
    if (process.env.UPDATE_UNKNOWN_CODE_BASELINE === "1" || !existsSync(BASELINE)) writeFileSync(BASELINE, `${JSON.stringify(now, null, 1)}\n`);
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, number>;
    const over = Object.entries(now).filter(([file, n]) => n > (baseline[file] ?? 0)).map(([file, n]) => `${file}: ${n} > ${baseline[file] ?? 0}`);
    expect(over).toEqual([]);
  }, 30_000); // scans every renderer source file; slow when the suite runs in parallel

  it("the sites fixed in the sweep build no backend-valued key again", () => {
    // Each was t(`<prefix>.${backend value}`) before ui/unknown-codes-sweep.
    const fixed: [string, RegExp][] = [
      ["modules/approvals/ApprovalsPage.tsx", /t\(`approvals\.state\.\$\{/],
      ["modules/approvals/ApprovalRules.tsx", /t\(`approvals\.(kind|rules\.audit)\.\$\{/],
      ["components/CutexRulesChip.tsx", /t\(`approvals\.kind\.\$\{/],
      ["modules/subagents/SubagentThread.tsx", /t\(`sub\.status\.\$\{/],
      ["components/GoalBar.tsx", /t\(`goal\.status\.\$\{/],
      ["components/Composer.tsx", /t\(`goal\.status\.\$\{/],
      ["modules/goal/GoalStatus.tsx", /t\(`goal\.status\.\$\{/],
      ["modules/goal/useGoalStatus.tsx", /t\(`goal\.status\.\$\{/],
      ["components/SafetyBlockCard.tsx", /t\(`safetyBlock\.state\.\$\{/],
      ["components/StopIdleDialog.tsx", /`stopIdle\.reason\.\$\{/],
      ["components/RecurringFailedNotice.tsx", /recurringFailed\.cause\.\$\{/],
    ];
    for (const [file, re] of fixed) expect(readFileSync(join(ROOT, file), "utf8"), file).not.toMatch(re);
  }, 30_000);
});

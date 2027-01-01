// audit3 P1-01 / P2-10: what an upgrade click's toast says and whether it offers 撤销, per runtime.
import { describe, expect, it } from "vitest";
import type { RuntimePackageRun } from "../src/shared/ipc";
import { createClaudeRuntimeBatch, runClaudeRuntimeBatch, type OutdatedClaudeRuntimeAgent } from "../src/renderer/src/lib/claudeRuntimeBatch";
import { upgradeOutcomeToast } from "../src/renderer/src/modules/runtimes/runtimeCardModel";
import { zhCN } from "../src/renderer/src/modules/runtimes/i18n";
import { en } from "../src/renderer/src/modules/runtimes/i18n.en";

const words = (table: Record<string, string>) => (k: string, vars: Record<string, string | number> = {}) =>
  (table[k] ?? k).replace(/\{(\w+)\}/g, (_m, name: string) => String(vars[name] ?? `{${name}}`));
const t = words(zhCN as Record<string, string>);

const agent = (id: string, over: Partial<OutdatedClaudeRuntimeAgent> = {}): OutdatedClaudeRuntimeAgent => ({
  cutexSessionId: id, name: id, current: "claude-r24", target: "claude-r25", currentLabel: "claude-r24", targetLabel: "claude-r25",
  runtimeStatus: "offline", online: false, busy: false, busyReason: null, activeTurnId: null, threadStatus: "idle", runtimeGeneration: 7, ...over,
});
const nativeRun = (moved: number, over: Partial<RuntimePackageRun> = {}): RuntimePackageRun => ({
  runId: "own", kind: "upgrade", revertOf: null, revertedBy: [], state: "completed", startedAt: "a", finishedAt: "b",
  selected: { manifest: null, nativePath: null, nativeVersion: "r90", nativeRelease: "r90", facadePath: null, facadeRelease: null, readable: true },
  counts: { total: moved + 1, pending: 0, moved, skipped: 1, failed: 0 }, currentAgentId: null, items: [], ...over,
});

describe("upgrade outcome toast", () => {
  it("Claude: one busy, one idle and one archived agent — busy named as skipped, no 撤销", async () => {
    const initial = createClaudeRuntimeBatch([
      agent("idle"),
      agent("busy", { busy: true, busyReason: "activeTurn", activeTurnId: "turn-1", online: true }),
      agent("archived", { archived: true }),
    ], null);
    const done = await runClaudeRuntimeBatch(initial, {
      claudeRuntime: async (id) => ({ cutexSessionId: id, name: id, current: { release: "claude-r24", missing: false }, pending: null, selected: { release: "claude-r25" }, selectedError: null, direction: "upgrade", upgradeAvailable: true, dryRun: { outcome: "applied", reason: null, restartRequired: false } }) as never,
      repinClaudeRuntime: async () => ({ ok: true, done: { result: { outcome: "applied", reason: null, restartRequired: false, previous: "claude-r24", target: "claude-r25" }, runtime: null } }) as never,
      sessionAction: async () => ({}),
    }, () => {});
    expect(done.run.counts).toMatchObject({ moved: 2, skipped: 1, failed: 0 });
    const toast = upgradeOutcomeToast(t, { claude: done });
    expect(toast).toMatchObject({ revertRunId: null, tone: "info" });
    expect(toast!.text).toContain("已升级 2 个");
    expect(toast!.text).toContain("1 个正忙已跳过");
    expect(toast!.text).not.toContain("跳过 1 个");
    // Review P3-1: it can be merged into a native toast's 撤销, which does not undo this batch.
    expect(toast!.text.endsWith("（这一批不能撤销）")).toBe(true);
    expect(upgradeOutcomeToast(t, { native: { run: nativeRun(3), revertable: true } })!.text).not.toContain("不能撤销");
  });

  it("native: 撤销 only when cutex lists the run as revertable and something moved", () => {
    expect(upgradeOutcomeToast(t, { native: { run: nativeRun(3), revertable: true } })).toMatchObject({ revertRunId: "own" });
    expect(upgradeOutcomeToast(t, { native: { run: nativeRun(3), revertable: false } })).toMatchObject({ revertRunId: null });
    expect(upgradeOutcomeToast(t, { native: { run: nativeRun(0), revertable: true } })).toMatchObject({ revertRunId: null });
    expect(upgradeOutcomeToast(t, { native: { run: nativeRun(3, { kind: "revert" }), revertable: false } })).toBeNull();
  });

  it("the button notes say per runtime that busy agents are skipped, and only the native batch can be undone", () => {
    for (const table of [zhCN, en] as Record<string, string>[]) {
      expect(table["runtimes.card.upgradeInfoNative"]).toBeTruthy();
      expect(table["runtimes.card.upgradeInfoClaude"]).toBeTruthy();
    }
    expect(zhCN["runtimes.card.upgradeInfoNative"]).toContain("忙的这次跳过");
    expect(zhCN["runtimes.card.upgradeInfoNative"]).toContain("已归档的{{agent}}不留撤销记录");
    expect(zhCN["runtimes.card.upgradeInfoClaude"]).toContain("忙的这次跳过");
    expect(zhCN["runtimes.card.upgradeInfoClaude"]).toContain("不能整批撤销");
    expect(zhCN["runtimes.card.upgradeInfoClaude"]).not.toContain("等当前回合结束");
  });
});

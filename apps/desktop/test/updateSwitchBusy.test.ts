// Owner 2026-12-30 (EVA, 6cae1fb → beeda97): replacing update-pending.json a few milliseconds after its first record
// was published failed with EPERM and blocked recovery. Windows retries a busy replace briefly; other errors, other
// platforms and a step that stays busy keep the old outcome (the caller's rollback / recovery path).
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSY_RETRY_MS, retryWhileBusy, switchFs, UPDATE_PENDING_FILE, writePendingUpdate, type PendingUpdate } from "../src/main/updateSwitch";
import type { InstallLayout } from "../src/shared/update";

const busy = (code = "EPERM") => Object.assign(new Error(`${code}: operation not permitted, rename`), { code });

/** A clock that only moves when the retry sleeps. */
function clock() {
  let t = 0;
  const sleeps: number[] = [];
  return { sleeps, now: () => t, sleep: (ms: number) => { sleeps.push(ms); t += ms; } };
}

describe("retryWhileBusy", () => {
  it("Windows: retries a busy step with a growing pause and returns its result", () => {
    const c = clock();
    let calls = 0;
    const step = () => { if (++calls <= 3) throw busy(calls === 2 ? "EBUSY" : calls === 3 ? "EACCES" : "EPERM"); return "done"; };
    expect(retryWhileBusy(step, { platform: "win32", ...c })).toBe("done");
    expect(calls).toBe(4);
    expect(c.sleeps).toEqual([10, 20, 40]);
  });

  it("Windows: a step that stays busy throws its last error once the budget is spent", () => {
    const c = clock();
    let calls = 0;
    expect(() => retryWhileBusy(() => { calls++; throw busy(); }, { platform: "win32", ...c })).toThrow(/EPERM/);
    expect(c.sleeps.reduce((a, b) => a + b, 0)).toBe(BUSY_RETRY_MS);
    expect(Math.max(...c.sleeps)).toBeLessThanOrEqual(250);
    expect(calls).toBe(c.sleeps.length + 1);
  });

  it("other errors and other platforms are not retried", () => {
    const c = clock();
    const exists = vi.fn(() => { throw busy("EEXIST"); });
    expect(() => retryWhileBusy(exists, { platform: "win32", ...c })).toThrow(/EEXIST/);
    expect(exists).toHaveBeenCalledTimes(1);
    const linux = vi.fn(() => { throw busy(); });
    expect(() => retryWhileBusy(linux, { platform: "linux", ...c })).toThrow(/EPERM/);
    expect(linux).toHaveBeenCalledTimes(1);
    expect(c.sleeps).toEqual([]);
  });
});

describe("writePendingUpdate on a busy journal (Windows)", () => {
  const real = { ...switchFs };
  let base: string;
  let c: ReturnType<typeof clock>;
  const layout = () => ({ baseDir: base }) as InstallLayout;
  const record = (phase: PendingUpdate["phase"]): PendingUpdate => ({
    id: "266c2c88-7203-450a-913a-85e33da70e5b", phase, entries: null,
    from: { dir: join(base, "releases", "a"), launcher: ["cutex.exe"], version: "1" },
    to: { dir: join(base, "releases", "b"), launcher: ["cutex.exe"], version: "2" },
  });
  const journal = () => JSON.parse(readFileSync(join(base, UPDATE_PENDING_FILE), "utf8")) as PendingUpdate;
  const leftovers = () => readdirSync(base).filter((n) => n.endsWith(".tmp"));
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), "cutex-update-busy-"));
    c = clock();
    Object.assign(switchFs, { platform: "win32", sleep: c.sleep, now: c.now });
  });
  afterEach(() => {
    Object.assign(switchFs, real);
    rmSync(base, { recursive: true, force: true });
  });

  it("a replace refused twice, then allowed, publishes the new phase", () => {
    writePendingUpdate(layout(), record("switching"), true);
    let refusals = 2;
    switchFs.renameSync = ((from: string, to: string) => {
      if (refusals-- > 0) throw busy();
      real.renameSync(from, to);
    }) as typeof switchFs.renameSync;
    writePendingUpdate(layout(), record("launching"));
    expect(journal().phase).toBe("launching");
    expect(c.sleeps).toEqual([10, 20]);
    expect(leftovers()).toEqual([]);
  });

  it("a replace that stays refused throws EPERM, keeps the previous record and leaves no temporary file", () => {
    writePendingUpdate(layout(), record("switching"), true);
    switchFs.renameSync = (() => { throw busy(); }) as typeof switchFs.renameSync;
    expect(() => writePendingUpdate(layout(), record("launching"))).toThrow(/EPERM/);
    expect(journal().phase).toBe("switching");
    expect(leftovers()).toEqual([]);
  });

  it("the first record still refuses to replace another switch's record", () => {
    writePendingUpdate(layout(), record("switching"), true);
    expect(() => writePendingUpdate(layout(), record("switching"), true)).toThrow(/EEXIST/);
    expect(c.sleeps).toEqual([]);
    expect(existsSync(join(base, UPDATE_PENDING_FILE))).toBe(true);
    expect(leftovers()).toEqual([]);
  });
});

describe("cleanPendingTemps", () => {
  it("removes only the journal's own temporary files", async () => {
    const { cleanPendingTemps } = await import("../src/main/updateSwitch");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const base = mkdtempSync(join(tmpdir(), "cutex-update-temps-"));
    try {
      const ours = ["update-pending.json.68ebc3d3-46c2-49dc-907b-d16e9b211802.tmp", "update-pending.json.4d0014d8-ec3f-4100-8893-58958fe9c31a.tmp"];
      const others = ["update-pending.json", "update-pending.json.tmp", "update-pending.json.notes.tmp", "channel", "other.68ebc3d3-46c2-49dc-907b-d16e9b211802.tmp"];
      for (const name of [...ours, ...others]) writeFileSync(join(base, name), "{}");
      mkdirSync(join(base, "update-pending.json.11111111-2222-3333-4444-555555555555.tmp"));
      cleanPendingTemps(base);
      expect(readdirSync(base).sort()).toEqual([...others, "update-pending.json.11111111-2222-3333-4444-555555555555.tmp"].sort());
      cleanPendingTemps(join(base, "missing"));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

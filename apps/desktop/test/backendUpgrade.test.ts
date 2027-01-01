import { describe, expect, it } from "vitest";
import type { UpgradeRun, UpgradeStatus } from "../src/shared/backendUpgrade";
import { BOOTSTRAP_RELEASE } from "../src/shared/hostUpgrade";
import { applyRequest, canCancel, oldBootstrapEntry, formatDuration, intervalChoices, intervalWords, minutesOf, modeKeys, RECENT_RUN_MS, recoveryCommand, refusalKey, releaseNative, runDisplay, runModeKeys, runPhases, runRuntime, runSteps, runtimeLine, upgradeAttention } from "../src/renderer/src/modules/backend-upgrade/model";
import { OWNER_ONLY_CAPABILITIES } from "../src/shared/users";

describe("host recovery commands", () => {
  it.each(["cutex", "tethys-une-core"])("keeps the program reported for the run and rebuilds known arguments for %s", program => {
    for (const args of ["upgrade status", "service install --dry-run", "upgrade rollback --to r360 --no-follow", "upgrade rollback --to 0.3.0"]) {
      expect(recoveryCommand(`${program} ${args}`)).toBe(`${program} ${args}`);
    }
    expect(recoveryCommand(`${program} upgrade status && echo extra`)).toBeNull();
    expect(recoveryCommand(`${program};echo extra`)).toBeNull();
    expect(recoveryCommand(`${program} upgrade rollback --to r360;echo`)).toBeNull();
    expect(recoveryCommand(`${program} upgrade status\nextra`)).toBeNull();
  });
  it("does not rewrite other tools or paths", () => {
    for (const line of ["systemctl --user status cutex-management-api.service", "/opt/cutex upgrade status"]) {
      expect(recoveryCommand(line)).toBe(line);
    }
  });
});

const SETTINGS = { channel: "release" as const, source: "https://example.invalid", checkIntervalHours: 6, autoStage: true, autoApply: false, packageRun: "after" as const, packageRunBatch: 5, maxWaitSecs: 3600 };

function status(over: Partial<UpgradeStatus> = {}): UpgradeStatus {
  return { managed: true, serviceManager: "systemd", build: {}, installed: { release: "r240" }, installedReleases: ["r240"], settings: SETTINGS, trustedKeys: ["0123456789ABCDEF"], ...over };
}

function run(over: Partial<UpgradeRun> = {}): UpgradeRun {
  return { runId: "upg-000000000001", kind: "apply", fromRelease: "r240", toRelease: "r241", mode: "reload", class: "rollback-safe", phase: "queued", createdAt: "2026-10-15T00:00:00Z", maxWaitSecs: 3600, packageRun: "after", timeline: [], ...over };
}

const at = (phase: UpgradeRun["phase"], i: number) => ({ phase, at: `2026-10-15T00:00:${String(i).padStart(2, "0")}Z` });

describe("backend upgrade attention (nav dot)", () => {
  it("is quiet on an unmanaged or up-to-date host", () => {
    expect(upgradeAttention(undefined)).toBe("none");
    expect(upgradeAttention(status({ managed: false, available: { release: "r241", sequence: 241, tag: "t", manifestSha256: "x", class: "reload-safe", mode: "reload" } }))).toBe("none");
    expect(upgradeAttention(status())).toBe("none");
  });

  it("calls out available, staged, a running run and needs-owner (also from the event)", () => {
    const available = { release: "r241", sequence: 241, tag: "t", manifestSha256: "x", class: "reload-safe" as const, mode: "reload" as const };
    expect(upgradeAttention(status({ available }))).toBe("available");
    expect(upgradeAttention(status({ available, staged: { release: "r241", sequence: 241, stagedAt: "", manifestSha256: "x", preflightOk: true } }))).toBe("staged");
    expect(upgradeAttention(status({ run: run({ phase: "waiting-idle" }) }))).toBe("running");
    expect(upgradeAttention(status({ run: run({ phase: "committed" }) }))).toBe("none");
    expect(upgradeAttention(status({ managed: false, run: run({ phase: "needs-owner" }) }))).toBe("needsOwner");
    expect(upgradeAttention(status(), { reason: "state", hostId: "h", run: { runId: "upg-000000000001", kind: "apply", phase: "stopping", fromRelease: "r240", toRelease: "r241", servicesDown: true }, available: null, staged: null })).toBe("running");
  });

  it("uses a recovery event while the last status still offers an install", () => {
    const staged = { release: "r241", sequence: 241, stagedAt: "", manifestSha256: "x", preflightOk: true };
    const stale = status({ staged });
    const needsOwner = { ...run({ phase: "needs-owner" }), servicesDown: true };
    expect(upgradeAttention(stale, { reason: "state", hostId: "h", run: needsOwner, available: null, staged: "r241" }))
      .toBe("needsOwner");
  });
});

describe("backend upgrade run steps", () => {
  it("lists the phases of reload, full + during and rollback runs", () => {
    expect(runPhases(run())).toEqual(["waiting-idle", "stopping", "backing-up", "swapping", "starting", "waiting-ready", "verifying"]);
    expect(runPhases(run({ mode: "full", packageRun: "during" }))).toEqual(["waiting-idle", "quiescing", "stopping", "backing-up", "swapping", "starting", "waiting-ready", "package-run", "restoring-online", "verifying"]);
    expect(runPhases(run({ kind: "rollback" }))).toEqual(["waiting-idle", "stopping", "backing-up", "swapping", "starting", "verifying"]);
  });

  it("shows the current phase as current after the run went back (quiescing → waiting-idle)", () => {
    const steps = runSteps(run({ mode: "full", packageRun: "during", phase: "waiting-idle", timeline: [at("waiting-idle", 1), at("quiescing", 2), at("waiting-idle", 3)] }));
    expect(steps.map((s) => [s.phase, s.state]).slice(0, 3)).toEqual([
      ["waiting-idle", "current"],
      ["quiescing", "pending"],
      ["stopping", "pending"],
    ]);
    // rolling-back is no step: the one it left (last on the timeline) is the failed one.
    const rb = runSteps(run({ phase: "rolling-back", timeline: [at("waiting-idle", 1), at("stopping", 2), at("backing-up", 3), at("swapping", 4), at("rolling-back", 5)] }));
    expect(rb.map((s) => s.state)).toEqual(["done", "done", "done", "failed", "pending", "pending", "pending"]);
  });

  it("marks done / current / pending while it runs", () => {
    const steps = runSteps(run({ phase: "backing-up", timeline: [at("queued", 0), at("waiting-idle", 1), at("stopping", 2), at("backing-up", 3)] }));
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "current", "pending", "pending", "pending", "pending"]);
    expect(steps[2]!.at).toBe("2026-10-15T00:00:03Z");
  });

  it("marks the step a failed run reached; a deferred one stops neutral; a committed one is all done", () => {
    const failed = runSteps(run({ phase: "rolled-back", timeline: [at("waiting-idle", 1), at("stopping", 2), at("backing-up", 3), at("swapping", 4), at("starting", 5), at("waiting-ready", 6), at("verifying", 7), at("rolling-back", 8), at("rolled-back", 9)] }));
    expect(failed.at(-1)!.state).toBe("failed");
    const deferred = runSteps(run({ phase: "deferred", timeline: [at("waiting-idle", 1), at("deferred", 2)] }));
    expect(deferred.map((s) => s.state)).toEqual(["stopped", "pending", "pending", "pending", "pending", "pending", "pending"]);
    expect(runSteps(run({ phase: "committed" })).every((s) => s.state === "done")).toBe(true);
  });

  it("offers cancel only before anything changed", () => {
    expect(canCancel(run({ phase: "waiting-idle" }))).toBe(true);
    expect(canCancel(run({ phase: "waiting-idle", cancelRequested: true }))).toBe(false);
    expect(canCancel(run({ phase: "stopping" }))).toBe(false);
    expect(canCancel(null)).toBe(false);
  });
});

describe("backend upgrade wording helpers", () => {
  it("maps refusals to keys", () => {
    expect(refusalKey({ code: "upgrade_blocked", reason: "unmanaged_install" })).toBe("blocked.unmanaged_install");
    expect(refusalKey({ code: "upgrade_blocked", reason: "new_reason" })).toBe("blocked.other");
    expect(refusalKey({ code: "one_way_unconfirmed" })).toBe("one_way_unconfirmed");
    expect(refusalKey({ code: "something_new" })).toBeNull();
  });

  it("formats durations, minutes and interval choices", () => {
    expect(formatDuration(7400)).toBe("7 s");
    expect(formatDuration(185_000)).toBe("3 min 05 s");
    expect(formatDuration(3_720_000)).toBe("1 h 02 min");
    expect(formatDuration(null)).toBeNull();
    expect(minutesOf(3600)).toBe(60);
    expect(minutesOf(61)).toBe(2);
    expect(intervalChoices(6)).toEqual([0, 1, 6, 12, 24, 72, 168]);
    expect(intervalChoices(48)).toEqual([0, 1, 6, 12, 24, 48, 72, 168]);
  });

  it("words check intervals as hours / days / weeks", () => {
    expect(intervalWords(0)).toEqual({ key: "backend-upgrade.settings.intervalOff" });
    expect(intervalWords(1)).toEqual({ key: "backend-upgrade.settings.intervalHourly" });
    expect(intervalWords(6)).toEqual({ key: "backend-upgrade.settings.intervalHours", n: 6 });
    expect(intervalWords(24)).toEqual({ key: "backend-upgrade.settings.intervalDaily" });
    expect(intervalWords(72)).toEqual({ key: "backend-upgrade.settings.intervalDays", n: 3 });
    expect(intervalWords(168)).toEqual({ key: "backend-upgrade.settings.intervalWeekly" });
    expect(intervalWords(336)).toEqual({ key: "backend-upgrade.settings.intervalWeeks", n: 2 });
  });

  it("treats backend-upgrade as owner-only", () => {
    expect(OWNER_ONLY_CAPABILITIES).toContain("backend-upgrade");
  });
});

describe("backend upgrade apply body", () => {
  it("sends max wait / package run only when edited, the one-way confirmation when needed", () => {
    expect(applyRequest({ release: "r241", forceFull: false, effectiveMode: "full", waitMin: null, packageRun: null, oneWay: false })).toEqual({ release: "r241" });
    expect(applyRequest({ release: "r241", forceFull: true, effectiveMode: "full", waitMin: 5, packageRun: "during", oneWay: true })).toEqual({ release: "r241", mode: "full", maxWaitSecs: 300, packageRun: "during", confirmOneWay: "r241" });
    expect(applyRequest({ release: "r241", forceFull: false, effectiveMode: "reload", waitMin: 0, packageRun: "during", oneWay: false })).toEqual({ release: "r241", maxWaitSecs: 0 });
  });
});

describe("backend upgrade: a finished run and the full-mode wording", () => {
  const end = Date.parse("2026-10-16T05:00:00Z");
  const done = run({ fromRelease: "0.1.0", toRelease: "0.1.1", mode: "full", phase: "committed", finishedAt: "2026-10-16T05:00:00Z" });

  it("keeps the card only while the run goes or needs the owner; a finished one is a dismissable note for a day", () => {
    expect(runDisplay(run({ phase: "waiting-idle" }), end, null)).toBe("card");
    expect(runDisplay(run({ phase: "needs-owner", finishedAt: "2026-10-01T00:00:00Z" }), end, "upg-000000000001")).toBe("card");
    // Just updated 0.1.0 → 0.1.1: no active card, a note.
    expect(runDisplay(done, end + 60_000, null)).toBe("note");
    expect(runDisplay(run({ phase: "rolled-back", finishedAt: "2026-10-16T05:00:00Z" }), end + 60_000, null)).toBe("note");
    expect(runDisplay(done, end + 60_000, done.runId)).toBeNull();
    expect(runDisplay(done, end + RECENT_RUN_MS + 1, null)).toBeNull();
    expect(runDisplay(null, end, null)).toBeNull();
  });

  it("says new native runtime only when the release brings one", () => {
    const staged = { release: "0.1.1", sequence: 2, stagedAt: "", manifestSha256: "x", preflightOk: true, nativeVersion: null };
    const available = { release: "0.1.1", sequence: 2, tag: "v0.1.1", manifestSha256: "x", class: "rollback-safe" as const, mode: "full" as const, nativeVersion: null };
    expect(releaseNative(status({ staged }), "0.1.1")).toBeNull();
    expect(releaseNative(status({ available }), "0.1.1")).toBeNull();
    expect(releaseNative(status({ staged: { ...staged, nativeVersion: "0.162.1-r53" } }), "0.1.1")).toBe("0.162.1-r53");
    expect(releaseNative(status({ available: { ...available, nativeVersion: "0.162.1-r53" } }), "0.1.1")).toBe("0.162.1-r53");
    expect(releaseNative(status({ available: { ...available, nativeVersion: "0.162.1-r53" } }), "0.1.2")).toBeNull();
    expect(modeKeys("full", null)).toEqual({ mode: "backend-upgrade.mode.fullPackage", impact: "backend-upgrade.impact.fullPackage" });
    expect(modeKeys("full", "0.162.1-r53")).toEqual({ mode: "backend-upgrade.mode.full", impact: "backend-upgrade.impact.full" });
    expect(modeKeys("reload", "0.162.1-r53")).toEqual({ mode: "backend-upgrade.mode.reload", impact: "backend-upgrade.impact.reload" });
  });

  it("prefers the run's recorded runtimeChange (upgrade-run-native) over the manifest guess", () => {
    const base = { mode: "full" as const };
    // Recorded: wins over any guess, also a wrong one.
    const pkg = runRuntime({ ...base, runtimeChange: "package", nativeVersion: null, previousNativeVersion: "0.160.0-r51" }, "0.162.1-r53");
    expect(pkg).toEqual({ change: "package", native: null, previous: "0.160.0-r51", recorded: true });
    expect(runModeKeys(pkg).mode).toBe("backend-upgrade.mode.fullPackage");
    expect(runtimeLine(pkg)).toEqual({ key: "backend-upgrade.runtime.package", vars: {} });
    const nat = runRuntime({ ...base, runtimeChange: "native", nativeVersion: "0.162.1-r53", previousNativeVersion: "0.160.0-r51" }, null);
    expect(runModeKeys(nat).mode).toBe("backend-upgrade.mode.full");
    expect(runtimeLine(nat)).toEqual({ key: "backend-upgrade.runtime.nativeFrom", vars: { from: "0.160.0-r51", to: "0.162.1-r53" } });
    expect(runtimeLine(runRuntime({ ...base, runtimeChange: "native", nativeVersion: "0.162.1-r53", previousNativeVersion: null }, null))).toEqual({ key: "backend-upgrade.runtime.native", vars: { version: "0.162.1-r53" } });
    const none = runRuntime({ mode: "reload", runtimeChange: "none", nativeVersion: "0.162.1-r53" }, null);
    expect(runModeKeys(none).mode).toBe("backend-upgrade.mode.reload");
    expect(runtimeLine(none)).toBeNull();
    // Older cutex (field absent) or an older record (null) or an unknown value: the guess, and no line.
    for (const runtimeChange of [undefined, null, "bogus" as never]) {
      const guessed = runRuntime({ ...base, runtimeChange }, "0.162.1-r53");
      expect(guessed).toEqual({ change: "native", native: "0.162.1-r53", previous: null, recorded: false });
      expect(runModeKeys(guessed).mode).toBe("backend-upgrade.mode.full");
      expect(runtimeLine(guessed)).toBeNull();
    }
    expect(runModeKeys(runRuntime(base, null)).mode).toBe("backend-upgrade.mode.fullPackage");
    expect(runModeKeys(runRuntime({ mode: "reload" }, "0.162.1-r53")).mode).toBe("backend-upgrade.mode.reload");
  });
});

describe("signed bootstrap entry on an older managed host", () => {
  const available = (over: Partial<NonNullable<UpgradeStatus["available"]>> = {}) =>
    ({ release: "0.3.0", sequence: 19, tag: "cutex-0.3.0", manifestSha256: "a".repeat(64), class: "rollback-safe" as const, mode: "full" as const, ...over });
  const installed = { release: "0.2.10" };
  // A bootstrap release in the installed series, so only the update / run decides.
  const same = "0.2.11";

  it("is folded until the update cannot be used or its last run failed", () => {
    expect(oldBootstrapEntry(status({ installed }), same)).toBe("folded");
    expect(oldBootstrapEntry(status({ installed, available: available() }), same)).toBe("folded");
    expect(oldBootstrapEntry(status({ installed, available: available({ belowFloor: "0.2.9" }) }), same)).toBe("open");
    for (const phase of ["failed", "rolled-back", "needs-owner"] as const) {
      expect(oldBootstrapEntry(status({ installed, run: run({ fromRelease: "0.2.10", toRelease: "0.3.0", phase }) }), same)).toBe("open");
    }
    expect(oldBootstrapEntry(status({ installed, run: run({ toRelease: "0.3.0", phase: "committed" }) }), same)).toBe("folded");
    // No bootstrap release, or an installed release it cannot read: the series rule does not apply.
    expect(oldBootstrapEntry(status({ installed }), null)).toBe("folded");
    expect(oldBootstrapEntry(status({ installed: { release: "r363" } }))).toBe("folded");
  });

  it("is not offered for a one-way update: the launcher refuses one on an existing install", () => {
    expect(oldBootstrapEntry(status({ installed, available: available({ class: "one-way" }) }), same)).toBe("hidden");
    // Even when it would have opened: below the floor, or after a failed one-way run.
    expect(oldBootstrapEntry(status({ installed, available: available({ class: "one-way", belowFloor: "0.2.9" }) }), same)).toBe("hidden");
    for (const phase of ["failed", "rolled-back", "needs-owner"] as const) {
      expect(oldBootstrapEntry(status({ installed, run: run({ fromRelease: "0.2.10", toRelease: "0.3.0", class: "one-way", phase }) }), same)).toBe("hidden");
    }
    // A one-way run that already installed its release says nothing about the next update.
    expect(oldBootstrapEntry(status({ installed: { release: "0.3.0" }, run: run({ fromRelease: "0.2.10", toRelease: "0.3.0", class: "one-way", phase: "needs-owner" }) }), "0.3.1")).toBe("open");
    expect(oldBootstrapEntry(status({ installed: { release: "0.3.0" }, run: run({ toRelease: "0.3.0", class: "one-way", phase: "committed" }) }), "0.3.1")).toBe("folded");
  });

  it("is hidden on every 0.2.x host with the 0.3.1 launcher, reported update or not (every 0.2.x → 0.3.1 upgrade is one-way)", () => {
    expect(BOOTSTRAP_RELEASE).toBe("0.3.1");
    // No update reported (check not run, check failed, channel not at 0.3.1 yet), a rollback-safe one, below the floor, a failed run.
    expect(oldBootstrapEntry(status({ installed }))).toBe("hidden");
    expect(oldBootstrapEntry(status({ installed: { release: "0.2.12-beta.1" } }))).toBe("hidden");
    expect(oldBootstrapEntry(status({ installed, available: available() }))).toBe("hidden");
    expect(oldBootstrapEntry(status({ installed, available: available({ belowFloor: "0.2.9" }) }))).toBe("hidden");
    expect(oldBootstrapEntry(status({ installed, run: run({ fromRelease: "0.2.10", toRelease: "0.3.1", phase: "failed" }) }))).toBe("hidden");
    // A later bootstrap release (0.4.x) hides it on 0.3.x hosts; within a series the update / run decides again.
    expect(oldBootstrapEntry(status({ installed: { release: "0.3.1" } }), "0.4.0")).toBe("hidden");
    expect(oldBootstrapEntry(status({ installed: { release: "0.3.1" } }))).toBe("folded");
  });
});

// 升级主机 (Everflow U4): the host-upgrade-v1 draft readers / request checks (shared/hostUpgrade) and the card logic
// (modules/backend-upgrade/hostUpgradeModel): one main action and why it is blocked, the watched operation (a lost
// answer is looked up, never re-sent), steps and results, and the signed bootstrap fallback links.
import { describe, expect, it } from "vitest";
import { BOOTSTRAP_RELEASE, isOperationExpired, isHostUpgradePending, bootstrapArch, bootstrapLinks, bootstrapPlatform, checkHostUpgradeLookup, contractMismatch, isDefiniteStartRefusal, isOperationNotFound, checkHostUpgradeStart, hostUpgradeChangedOf, HOST_UPGRADE_CHANGED_EVENT, readHostUpgrade, readHostUpgradeOperation, readHostUpgradeReceipt, type HostUpgradeOperation, type HostUpgradeView } from "../src/shared/hostUpgrade";
import { minimumDesktopVersion, bytesText, cardState, confirmBlock, isOperationActive, isOperationFinished, minutesText, operationSteps, parseWatched, resultTone, shownOperation, type WatchedOperation } from "../src/renderer/src/modules/backend-upgrade/hostUpgradeModel";
import { OWNER_ONLY_CAPABILITIES } from "../src/shared/users";
import { translate } from "../src/renderer/src/i18n";
import { knownOr } from "../src/renderer/src/lib/unknownCode";

const READY = {
  contract: "host-upgrade/1",
  revision: 4,
  installed: { release: "r240", commit: "4c7d21e0" },
  check: { state: "idle", at: "2026-12-28T10:00:00Z" },
  target: { release: "r241", migrationClass: "rollback-safe", notes: { en: "x", "zh-CN": "y", bad: 3 } },
  prepare: { state: "ready" },
  signature: { state: "verified", keyId: "8A3F" },
  space: { state: "ok", volumes: [{ label: "D:\\cutex", requiredBytes: 1_400_000_000, freeBytes: 9e10 }, { requiredBytes: 1 }] },
  impact: { agents: 3, busy: 1, online: 1, paused: 1, sessions: [{ sessionId: "s1", name: "Eva", state: "busy" }, { name: "no id" }], waitIdleMaxSecs: 3600 },
  rollback: { automatic: true, to: "r240" },
  blockers: [],
  planId: "plan-1",
};

const view = (over: Record<string, unknown> = {}): HostUpgradeView => readHostUpgrade({ ...READY, ...over });

function op(over: Partial<HostUpgradeOperation> = {}): HostUpgradeOperation {
  return { operationId: "op-1", requestId: "desk-upg-aaaaaaaa", fromRelease: "r240", toRelease: "r241", phase: "switching", revision: 1, startedAt: null, finishedAt: null, blockers: [], nextStep: null, result: null, error: null, failedStep: null, cancellable: false, ...over };
}

const watched = (over: Partial<WatchedOperation> = {}): WatchedOperation => ({ requestId: "desk-upg-aaaaaaaa", operationId: "op-1", planId: "plan-1", toRelease: "r241", at: 1, ...over });

it("shows unknown blockers once using the appropriate context", () => {
  expect(knownOr(translate, "backend-upgrade.host.blocker", "future_blocker", "backend-upgrade.host.blocker.other"))
    .toBe("升级受阻（future_blocker）");
  expect(knownOr(translate, "backend-upgrade.host.blocker", "future_blocker", "backend-upgrade.host.blocker.waitingOther"))
    .toBe("等待原因（future_blocker）");
  expect(knownOr(translate, "backend-upgrade.host.blocker", "agent_busy", "backend-upgrade.host.blocker.waitingOther"))
    .toBe("当前回合未结束");
});

describe("host-upgrade readers", () => {
  it("reads a view, dropping malformed rows and keeping unknown codes", () => {
    const v = view({ blockers: [{ code: "future_code", detail: "d" }, { detail: "no code" }] });
    expect(v.target).toEqual({ release: "r241", publishedAt: null, notes: { en: "x", "zh-CN": "y" }, migrationClass: "rollback-safe", nativeVersion: null });
    expect(v.space.volumes).toHaveLength(1);
    expect(v.impact.sessions).toEqual([{ sessionId: "s1", name: "Eva", runtime: null, state: "busy" }]);
    expect(v.impact.offline).toBe(0);
    expect(v.blockers).toEqual([{ code: "future_code", detail: "d", sessionId: null, minimumDesktopVersion: null }]);
    expect(v.operation).toBeNull();
  });

  it("defaults an empty or broken answer instead of throwing", () => {
    const v = readHostUpgrade(null);
    expect(v.target).toBeNull();
    expect(v.signature.state).toBe("unknown");
    expect(v.prepare).toEqual({ state: "none", progress: null, error: null });
    expect(readHostUpgrade({ prepare: { state: "running", progress: 7 } }).prepare.progress).toBe(1);
  });

  it("reads an operation with its three results", () => {
    const o = readHostUpgradeOperation({ operationId: "op-9", phase: "completed", result: { version: { state: "verified", release: "r241" }, online: { state: "partial", expected: 3, done: 2, keptOffline: [{ sessionId: "s2", reason: "startFailed" }, { reason: "x" }] }, pauses: { state: "kept", expected: 1, done: 1 } } });
    expect(o?.result?.online.keptOffline).toEqual([{ sessionId: "s2", name: null, reason: "startFailed" }]);
    expect(o?.result?.pauses).toEqual({ state: "kept", expected: 1, done: 1 });
    expect(readHostUpgradeOperation({ phase: "x" })).toBeNull();
  });

  it("needs an operation id in a receipt and reads the change event", () => {
    expect(readHostUpgradeReceipt({ operationId: "op-1", revision: 3 }, "desk-upg-aaaaaaaa")).toEqual({ requestId: "desk-upg-aaaaaaaa", operationId: "op-1", revision: 3 });
    expect(() => readHostUpgradeReceipt({}, "desk-upg-aaaaaaaa")).toThrow();
    expect(hostUpgradeChangedOf({ cutex: { method: HOST_UPGRADE_CHANGED_EVENT, params: { revision: 5, operationId: "op-1" } } })).toEqual({ revision: 5, operationId: "op-1" });
    expect(hostUpgradeChangedOf({ cutex: { method: "cutex/other", params: {} } })).toBeNull();
  });
});

describe("host-upgrade request checks (main)", () => {
  it("passes only the known start fields; a one-way confirmation must name the same release", () => {
    expect(checkHostUpgradeStart({ requestId: "desk-upg-aaaaaaaa", planId: "plan-1", expectedRelease: "r241", extra: "x" })).toEqual({ requestId: "desk-upg-aaaaaaaa", planId: "plan-1", expectedRelease: "r241" });
    expect(checkHostUpgradeStart({ requestId: "desk-upg-aaaaaaaa", planId: "plan-1", expectedRelease: "r241", confirmOneWay: "r241" })?.confirmOneWay).toBe("r241");
    expect(checkHostUpgradeStart({ requestId: "desk-upg-aaaaaaaa", planId: "plan-1", expectedRelease: "r241", confirmOneWay: "r242" })).toBeNull();
    expect(checkHostUpgradeStart({ requestId: "short", planId: "plan-1", expectedRelease: "r241" })).toBeNull();
    expect(checkHostUpgradeStart({ requestId: "desk-upg-aaaaaaaa", planId: "../x", expectedRelease: "r241" })).toBeNull();
    expect(checkHostUpgradeStart({ requestId: "desk-upg-aaaaaaaa", planId: "plan-1", expectedRelease: "r 241" })).toBeNull();
  });

  it("looks up by exactly one of operation id or request id", () => {
    expect(checkHostUpgradeLookup({ operationId: "op-1" })).toEqual({ operationId: "op-1" });
    expect(checkHostUpgradeLookup({ requestId: "desk-upg-aaaaaaaa" })).toEqual({ requestId: "desk-upg-aaaaaaaa" });
    expect(checkHostUpgradeLookup({ operationId: "op-1", requestId: "desk-upg-aaaaaaaa" })).toBeNull();
    expect(checkHostUpgradeLookup({ operationId: "op/1" })).toBeNull();
    expect(checkHostUpgradeLookup({})).toBeNull();
  });

  it("is an owner-only capability", () => {
    expect(OWNER_ONLY_CAPABILITIES).toContain("host-upgrade-v1");
  });
});

describe("host-upgrade card", () => {
  it("offers the one action when prepared, signed, with space and a plan", () => {
    const v = view();
    expect(cardState(v, null, null, "idle")).toBe("ready");
    expect(confirmBlock(v)).toBeNull();
  });

  it("says why the action is blocked, most basic reason first", () => {
    expect(confirmBlock(view({ prepare: { state: "failed" } }))).toBe("prepareFailed");
    expect(confirmBlock(view({ signature: { state: "pending" } }))).toBe("signature");
    expect(confirmBlock(view({ space: { state: "short" } }))).toBe("space");
    // The host does not start on an unknown space either.
    expect(confirmBlock(view({ space: { state: "unknown" } }))).toBe("spaceUnknown");
    // A needsOwner operation blocks every new start; another major contract never starts from here.
    expect(confirmBlock(view({ operation: { operationId: "op-9", phase: "needsOwner" } }))).toBe("needsOwner");
    expect(confirmBlock(view({ contract: "host-upgrade/2" }))).toBe("contract");
    // A target that needs a newer desktop: its own reason (with the version), before other blockers.
    expect(confirmBlock(view({ blockers: [{ code: "preflight_failed" }, { code: "desktop_too_old", minimumDesktopVersion: "0.3.1" }] }))).toBe("desktopTooOld");
    expect(confirmBlock(view({ contract: "host-upgrade/1.3" }))).toBeNull();
    expect(confirmBlock(view({ blockers: [{ code: "preflight_failed" }, { code: "maintenance_active" }] }))).toBe("maintenance");
    expect(confirmBlock(view({ blockers: [{ code: "preflight_failed" }] }))).toBe("blocker");
    expect(confirmBlock(view({ blockers: [{ code: "desktop_too_old" }] }))).toBe("desktopTooOld");
    expect(confirmBlock(view({ planId: null }))).toBe("noPlan");
  });

  it("shows checking, up to date and preparing", () => {
    expect(cardState(view({ target: null, check: { state: "checking" } }), null, null, "idle")).toBe("checking");
    expect(cardState(view({ target: null, check: { state: "idle", at: null } }), null, null, "idle")).toBe("checking");
    expect(cardState(view({ target: null }), null, null, "idle")).toBe("upToDate");
    expect(cardState(view({ target: null, check: { state: "failed", error: { code: "x" } } }), null, null, "idle")).toBe("checkFailed");
    expect(cardState(view({ prepare: { state: "running" } }), null, null, "idle")).toBe("preparing");
  });

  it("a start without an answer is looked up; 'not found' by request id means nothing ran", () => {
    const lost = watched({ operationId: null });
    expect(cardState(view(), null, lost, "looking")).toBe("lookup");
    expect(cardState(view(), null, lost, "failed")).toBe("lookup");
    expect(cardState(view(), null, lost, "notFound")).toBe("notReceived");
    // 202 operation_pending: still looking, never "not received".
    expect(cardState(view(), null, lost, "pending")).toBe("lookup");
    // 410 operation_expired by request id: unknown for good (gone), not "not received".
    expect(cardState(view(), null, lost, "gone")).toBe("gone");
    expect(cardState(view(), null, watched({ operationId: null, parked: true }), "gone")).toBe("gone");
    // With a receipt (operation id known): reading its progress, never 「没有收到回执」; gone = the host lost the record.
    expect(cardState(view(), null, watched(), "idle")).toBe("reading");
    expect(cardState(view(), null, watched(), "looking")).toBe("reading");
    expect(cardState(view(), null, watched(), "gone")).toBe("gone");
  });

  it("a folded unknown outcome stays folded while it is looked up; a result or an authoritative 404 ends it", () => {
    const parked = watched({ parked: true });
    for (const lookup of ["idle", "looking", "failed"] as const) expect(cardState(view(), null, parked, lookup)).toBe("parked");
    expect(cardState(view(), null, watched({ operationId: null, parked: true }), "failed")).toBe("parked");
    expect(cardState(view(), null, parked, "gone")).toBe("gone");
    expect(cardState(view(), null, watched({ operationId: null, parked: true }), "notFound")).toBe("notReceived");
    expect(cardState(view(), op({ phase: "completed" }), parked, "idle")).toBe("finished");
    expect(parseWatched(JSON.stringify(parked))?.parked).toBe(true);
    expect(parseWatched(JSON.stringify({ ...parked, parked: "yes" }))).not.toHaveProperty("parked");
  });

  it("needsOwner: shown even when this desktop did not start it, not active, not finished", () => {
    const stuck = view({ operation: { operationId: "op-3", phase: "needsOwner", failedStep: "switching" } });
    expect(shownOperation(stuck, null, null)?.operationId).toBe("op-3");
    expect(cardState(stuck, stuck.operation, null, "idle")).toBe("needsOwner");
    expect(isOperationActive(stuck.operation)).toBe(false);
    expect(isOperationFinished(stuck.operation)).toBe(false);
    // rollingBack is still moving (polled).
    expect(isOperationActive(op({ phase: "rollingBack" }))).toBe(true);
  });

  it("prefers the newer copy when the view trails the operation's own read", () => {
    const v = view({ operation: { operationId: "op-1", phase: "switching", revision: 3 } });
    expect(shownOperation(v, watched(), op({ phase: "verifying", revision: 5 }))?.phase).toBe("verifying");
    expect(shownOperation(v, watched(), op({ phase: "quiescing", revision: 2 }))?.phase).toBe("switching");
  });

  it("follows the watched operation, not another one the host lists", () => {
    const v = view({ operation: { operationId: "op-other", phase: "completed" } });
    expect(shownOperation(v, watched(), null)).toBeNull();
    expect(shownOperation(v, watched(), op())?.operationId).toBe("op-1");
    expect(shownOperation(view({ operation: { operationId: "op-1", phase: "verifying" } }), watched(), null)?.phase).toBe("verifying");
    // A lost start: matched by request id.
    expect(shownOperation(view({ operation: { operationId: "op-7", requestId: "desk-upg-aaaaaaaa", phase: "waitingIdle" } }), watched({ operationId: null }), null)?.operationId).toBe("op-7");
    // Not watching: a running one shows (started elsewhere), a finished one does not.
    expect(shownOperation(view({ operation: { operationId: "op-2", phase: "quiescing" } }), null, null)?.operationId).toBe("op-2");
    expect(shownOperation(view({ operation: { operationId: "op-2", phase: "completed" } }), null, null)).toBeNull();
    expect(cardState(view(), op({ phase: "restoring" }), watched(), "idle")).toBe("running");
    expect(cardState(view(), op({ phase: "rolledBack" }), watched(), "idle")).toBe("finished");
    expect(isOperationActive(op({ phase: "needsOwner" }))).toBe(false);
    expect(cardState(view(), op({ phase: "needsOwner" }), watched(), "idle")).toBe("needsOwner");
  });

  it("keeps the watched record only when it is well formed", () => {
    expect(parseWatched(JSON.stringify(watched()))).toEqual(watched());
    expect(parseWatched(JSON.stringify(watched({ operationId: null })))?.operationId).toBeNull();
    expect(parseWatched(JSON.stringify({ requestId: "x" }))).toBeNull();
    expect(parseWatched("{")).toBeNull();
    expect(parseWatched(null)).toBeNull();
  });

  it("marks steps, and the step a rollback failed in", () => {
    const steps = (o: HostUpgradeOperation) => operationSteps(o).map((s) => `${s.step}:${s.state}`);
    expect(steps(op({ phase: "switching" }))).toEqual(["waitingIdle:done", "quiescing:done", "switching:current", "restoring:todo", "verifying:todo", "completed:todo"]);
    expect(operationSteps(op({ phase: "completed" })).every((s) => s.state === "done")).toBe(true);
    // A rollback replaces 完成 with 回退: current while it runs, done when back.
    expect(steps(op({ phase: "rollingBack", failedStep: "verifying" }))).toEqual(["waitingIdle:done", "quiescing:done", "switching:done", "restoring:todo", "verifying:failed", "rollingBack:current"]);
    expect(steps(op({ phase: "rolledBack", failedStep: "switching" }))).toEqual(["waitingIdle:done", "quiescing:done", "switching:failed", "restoring:todo", "verifying:todo", "rollingBack:done"]);
    expect(steps(op({ phase: "needsOwner", failedStep: "switching" }))).toEqual(["waitingIdle:done", "quiescing:done", "switching:failed", "restoring:todo", "verifying:todo", "completed:todo"]);
    expect(operationSteps(op({ phase: "cancelled" })).every((s) => s.state === "todo")).toBe(true);
  });

  it("restoring / verifying: no fixed order, the other one is done only by the result", () => {
    const result = (version: string, online: string) => readHostUpgradeOperation({ operationId: "x", result: { version: { state: version }, online: { state: online } } })!.result;
    const at = (phase: string, r: HostUpgradeOperation["result"]) => Object.fromEntries(operationSteps(op({ phase, result: r })).map((s) => [s.step, s.state]));
    // The current runner: restore first, then verify.
    expect(at("restoring", result("pending", "pending"))).toMatchObject({ restoring: "current", verifying: "todo" });
    expect(at("verifying", result("pending", "restored"))).toMatchObject({ restoring: "done", verifying: "current" });
    // Another order: verifying while nothing is back yet does not tick restoring.
    expect(at("verifying", result("pending", "pending"))).toMatchObject({ restoring: "todo", verifying: "current" });
    expect(at("restoring", result("verified", "pending"))).toMatchObject({ restoring: "current", verifying: "done" });
    expect(at("verifying", null)).toMatchObject({ switching: "done", restoring: "todo" });
  });

  it("tones the three results", () => {
    expect(resultTone("version", "verified")).toBe("ok");
    expect(resultTone("version", "failed")).toBe("bad");
    expect(resultTone("online", "partial")).toBe("warn");
    expect(resultTone("online", "skipped")).toBe("ok");
    expect(resultTone("pauses", "changed")).toBe("warn");
    expect(resultTone("pauses", "pending")).toBe("pending");
  });

  it("formats sizes and minutes", () => {
    expect(bytesText(1_400_000_000)).toBe("1.4 GB");
    expect(bytesText(182_000_000_000)).toBe("182 GB");
    expect(bytesText(620_000_000)).toBe("620 MB");
    expect(minutesText(90)).toBe(2);
    expect(minutesText(10)).toBe(1);
    expect(minutesText(null)).toBeNull();
  });
});

describe("host-upgrade start outcomes and contract", () => {
  it("only a definite 4xx refusal means nothing started", () => {
    expect(isDefiniteStartRefusal({ status: 409, code: "plan_changed" })).toBe(true);
    expect(isDefiniteStartRefusal({ status: 409, code: "maintenance_active" })).toBe(true);
    expect(isDefiniteStartRefusal({ status: 500, code: "internal" })).toBe(false);
    expect(isDefiniteStartRefusal({ status: 502, code: "plan_changed" })).toBe(false);
    expect(isDefiniteStartRefusal({ status: 503, code: "http_503" })).toBe(false);
    expect(isDefiniteStartRefusal({ status: 409, code: "request_id_conflict" })).toBe(false);
    expect(isDefiniteStartRefusal({ status: 400, code: "future_code" })).toBe(false);
  });

  it("reads the minimum desktop version of desktop_too_old", () => {
    expect(minimumDesktopVersion(view({ blockers: [{ code: "desktop_too_old", minimumDesktopVersion: "0.3.1" }] }))).toBe("0.3.1");
    expect(minimumDesktopVersion(view({ blockers: [{ code: "desktop_too_old" }] }))).toBe("");
    expect(minimumDesktopVersion(view())).toBeNull();
    expect(view({ blockers: [{ code: "desktop_too_old", minimumDesktopVersion: 3 }] }).blockers[0]!.minimumDesktopVersion).toBeNull();
  });

  it("recognises a 202 operation_pending lookup answer", () => {
    expect(isHostUpgradePending({ code: "operation_pending" })).toBe(true);
    expect(isHostUpgradePending({ error: { code: "operation_pending", message: "x" } })).toBe(true);
    expect(isHostUpgradePending({ operationId: "op-1", code: "operation_pending" })).toBe(false);
    expect(isHostUpgradePending({ operationId: "op-1", phase: "switching" })).toBe(false);
    expect(isHostUpgradePending(null)).toBe(false);
  });

  it("only an authoritative 404 operation_not_found counts as not found", () => {
    expect(isOperationNotFound({ status: 404, code: "operation_not_found" })).toBe(true);
    expect(isOperationNotFound({ status: 404, code: "http_404" })).toBe(false);
    expect(isOperationNotFound({ status: 410, code: "operation_not_found" })).toBe(false);
    expect(isOperationNotFound(null)).toBe(false);
    expect(isOperationExpired({ status: 410, code: "operation_expired" })).toBe(true);
    expect(isOperationExpired({ status: 404, code: "operation_expired" })).toBe(false);
    expect(isOperationExpired({ status: 410, code: "http_410" })).toBe(false);
  });

  it("compares the contract's major part", () => {
    expect(contractMismatch("host-upgrade/1")).toBe(false);
    expect(contractMismatch("host-upgrade/1.4")).toBe(false);
    expect(contractMismatch("host-upgrade/2")).toBe(true);
    expect(contractMismatch("other/1")).toBe(true);
    expect(contractMismatch(null)).toBe(false);
  });
});

describe("signed bootstrap fallback", () => {
  it("maps the host arch: x86_64 is the launcher's, others are not recommended, unknown lists both", () => {
    expect(bootstrapArch("x86_64")).toBe("x64");
    expect(bootstrapArch("AMD64")).toBe("x64");
    expect(bootstrapArch("aarch64")).toBe("other");
    expect(bootstrapArch(undefined)).toBeNull();
    expect(bootstrapArch("")).toBeNull();
  });

  it("maps the host platform; others get both launchers", () => {
    expect(bootstrapPlatform("windows")).toBe("windows");
    expect(bootstrapPlatform("linux")).toBe("linux");
    expect(bootstrapPlatform("macos")).toBeNull();
    expect(bootstrapPlatform(undefined)).toBeNull();
  });

  it("links the release assets and signatures, or the releases list before a tag exists", () => {
    expect(bootstrapLinks("windows", "0.3.0")).toEqual({
      page: "https://github.com/senxiu-official/tethys-une-core/releases/tag/cutex-0.3.0",
      asset: "https://github.com/senxiu-official/tethys-une-core/releases/download/cutex-0.3.0/cutex-bootstrap-windows-x64.exe",
      signature: "https://github.com/senxiu-official/tethys-une-core/releases/download/cutex-0.3.0/cutex-bootstrap-windows-x64.exe.minisig",
      name: "cutex-bootstrap-windows-x64.exe",
    });
    expect(bootstrapLinks("linux", null)).toEqual({ page: "https://github.com/senxiu-official/tethys-une-core/releases", asset: null, signature: null, name: "cutex-bootstrap-linux-x64" });
    // The released launcher: a plain release label, so the default links name an existing tag.
    expect(BOOTSTRAP_RELEASE).toMatch(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
    expect(bootstrapLinks("linux").asset).toBe(`https://github.com/senxiu-official/tethys-une-core/releases/download/cutex-${BOOTSTRAP_RELEASE}/cutex-bootstrap-linux-x64`);
  });
});

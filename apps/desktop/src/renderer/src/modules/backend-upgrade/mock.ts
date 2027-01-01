// Browser-preview data for 后端更新 (cutex backend-upgrade; dev/mockTypes.ts). The shown host is a
// managed install on r240 with r241 available; 下载 stages it (2.5 s), 更新 runs a scripted apply that
// walks every phase (waits for two busy agents first) and emits `cutex/upgrade/updated` on each step;
// 回滚 previews, then runs a rollback the same way. Remote (SSH) mock hosts are hand-deployed
// (managed: false). Not under `?legacy` (the page is hidden there).
//   ?upgrade=unmanaged   the shown host is hand-deployed too
//   ?upgrade=oneway      r241 is one-way (typed confirmation)
//   ?upgrade=needsowner  the apply fails in verify and its rollback needs the owner
//   ?upgrade=deferred    the agents stay busy: the run is deferred
//   ?upgrade=uptodate    nothing available
//   ?upgrade=nokeys      no trusted key (checks fail closed)
//   ?upgrade=justupdated a full update without a native (0.1.0 → 0.1.1) committed a minute ago; idle
//                        agents still move over in batches (followUp) — what a host shows right after
//                        an in-app update
import { coreCommand } from "../../../../shared/brand";
import { BACKEND_UPGRADE_FEATURE, UPGRADE_INSTALLED_NOTES_FEATURE, UPGRADE_RUN_NATIVE_FEATURE, isUpgradeTerminal, type HostServiceInfo, type UpgradeApplyRequest, type UpgradePhase, type UpgradeRefusal, type UpgradeResult, type UpgradeRollbackPreview, type UpgradeRun, type UpgradeStatus } from "../../../../shared/backendUpgrade";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";
import type { DesktopApi } from "../../../../shared/ipc";
import { HOST_UPGRADE_CHANGED_EVENT, HOST_UPGRADE_CONTRACT, HOST_UPGRADE_FEATURE, HOST_UPGRADE_TERMINAL, type HostUpgradeOperation, type HostUpgradeView } from "../../../../shared/hostUpgrade";

const MODE = typeof location !== "undefined" ? new URLSearchParams(location.search).get("upgrade") : null;
// 升级主机 (?hostUpgrade=…, see hostUpgradeWorld at the end of this file).
const HU_MODE = typeof location !== "undefined" ? new URLSearchParams(location.search).get("hostUpgrade") : null;
const HU_FROM = "r240";
const HU_TO = "r241";
const NATIVE_UNKNOWN = typeof location !== "undefined" && new URLSearchParams(location.search).get("nativeUnknown") === "1";
const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
const clone = <T>(x: T): T => structuredClone(x);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let runSeq = 0x3a1f00;
const runId = () => `upg-${(runSeq++).toString(16).padStart(12, "0")}`;

// Installed manifests' notes (upgrade-installed-notes: `installed.notes` / `publishedAt`).
const INSTALLED_NOTES: Record<string, Record<string, string>> = {
  r238: { en: "Usage ledger counts Claude turns.", "zh-CN": "用量账本计入 Claude 回合。" },
  r239: { en: "Alarms API; quieter idle CPU.", "zh-CN": "新增闹钟 API；空闲 CPU 更低。" },
  r240: { en: "Notes and side chats; Claude tool defaults on.", "zh-CN": "新增笔记与旁聊；Claude 写入 / 执行默认开启。" },
  "0.1.1": { en: "Backend updates keep optional components in step.", "zh-CN": "后端更新时可选组件同步更新。" },
};
const installedNotes = (release: string, daysAgo: number) =>
  INSTALLED_NOTES[release] ? { notes: { ...INSTALLED_NOTES[release] }, publishedAt: iso(daysAgo * 86400) } : { notes: null, publishedAt: null };

const SETTINGS = { channel: "release" as const, source: "https://github.com/example-org/cutex/releases/download", checkIntervalHours: 6, autoStage: true, autoApply: false, packageRun: "after" as const, packageRunBatch: 5, maxWaitSecs: 3600 };

function history(): UpgradeRun[] {
  const run = (from: string, to: string, daysAgo: number, phase: UpgradePhase, over: Partial<UpgradeRun> = {}): UpgradeRun => {
    const start = daysAgo * 86400;
    const steps: UpgradePhase[] = phase === "deferred" ? ["queued", "waiting-idle", "deferred"] : ["queued", "waiting-idle", "stopping", "backing-up", "swapping", "starting", "waiting-ready", "verifying", "committed"];
    return {
      runId: runId(),
      kind: "apply",
      fromRelease: from,
      toRelease: to,
      mode: "reload",
      class: "rollback-safe",
      phase,
      createdAt: iso(start),
      finishedAt: iso(start - 600),
      maxWaitSecs: 3600,
      packageRun: "after",
      requestedBy: "management-api",
      waitingFor: [],
      cancelRequested: false,
      timeline: steps.map((p, i) => ({ phase: p, at: iso(start - i * 40), ...(p === "deferred" ? { detail: "2 agents still busy after 3600 s" } : {}) })),
      downtimeMs: phase === "committed" ? 8200 + daysAgo * 300 : null,
      backupDir: phase === "committed" ? `~/.local/share/cutex/upgrade/runs/upg-…/backup` : null,
      error: null,
      needsOwner: null,
      displaced: [],
      ...over,
    };
  };
  return [run("r239", "r240", 3, "committed"), run("r239", "r240", 4, "deferred"), run("r238", "r239", 9, "committed", { mode: "full", packageRunId: "rpu-5c2e1a7d9b30" })];
}

/** A committed full-mode apply without a native (cutex 0.1.0 → 0.1.1, the first public update). */
function justUpdated(): UpgradeStatus {
  const phases: UpgradePhase[] = ["queued", "waiting-idle", "stopping", "backing-up", "swapping", "starting", "waiting-ready", "verifying", "committed"];
  const run: UpgradeRun = {
    runId: runId(),
    kind: "apply",
    fromRelease: "0.1.0",
    toRelease: "0.1.1",
    mode: "full",
    class: "rollback-safe",
    phase: "committed",
    createdAt: iso(90),
    finishedAt: iso(50),
    maxWaitSecs: 3600,
    packageRun: "after",
    requestedBy: "management-api",
    waitingFor: [],
    cancelRequested: false,
    timeline: phases.map((p, i) => ({ phase: p, at: iso(90 - i * 5) })),
    downtimeMs: 9100,
    backupDir: "~/.local/share/cutex/upgrade/runs/upg-…/backup",
    packageRunId: null,
    error: null,
    needsOwner: null,
    displaced: [],
    // upgrade-run-native: full, no native in the manifest → only the runtime package changed.
    nativeVersion: null,
    previousNativeVersion: "0.160.0-r51",
    runtimeChange: "package",
  };
  return {
    managed: true,
    base: "~/.local/share/cutex",
    serviceManager: "systemd",
    build: { version: "0.1.1", release: "0.1.1", commit: "3736d2ee5a1c9b04", builtAt: "2026-10-16T05:12:00Z", profile: "release", channel: "release" },
    installed: { release: "0.1.1", sequence: 2, commit: "3736d2ee5a1c9b04", manifestSha256: "5d1e…", ...installedNotes("0.1.1", 1) },
    previousRelease: "0.1.0",
    installedReleases: ["0.1.0", "0.1.1"],
    lastCheckAt: iso(120),
    lastCheckError: null,
    available: null,
    staged: null,
    staging: null,
    run,
    followUp: { upgradeRunId: run.runId, startedAt: iso(50), lastBatchAt: iso(40), packageRunIds: ["rpu-1f0c3b2a9d84"], done: false },
    settings: { ...SETTINGS },
    trustedKeys: ["8A3F5C21D0E9B746"],
  };
}

function initial(): UpgradeStatus {
  if (MODE === "justupdated") return justUpdated();
  const managed = MODE !== "unmanaged";
  const oneWay = MODE === "oneway";
  return {
    managed,
    base: managed ? "~/.local/share/cutex" : null,
    serviceManager: managed ? "systemd" : "none",
    build: { version: "0.1.0", release: "r240", commit: "4c7d21e0b9a3f5d6", builtAt: "2026-10-12T09:20:00Z", profile: "release", channel: "release" },
    installed: { release: "r240", sequence: 240, commit: "4c7d21e0b9a3f5d6", manifestSha256: "9f2c…", ...(managed ? installedNotes("r240", 3) : { notes: null, publishedAt: null }) },
    previousRelease: managed ? "r239" : null,
    installedReleases: managed ? ["r238", "r239", "r240"] : ["r240"],
    lastCheckAt: managed && MODE !== "nokeys" ? iso(40 * 60) : null,
    lastCheckError: MODE === "nokeys" ? { code: "no_trusted_keys", message: "this build trusts no release signing key" } : null,
    available:
      managed && MODE !== "uptodate" && MODE !== "nokeys"
        ? {
            release: "r241",
            sequence: 241,
            tag: "cutex-r241",
            manifestSha256: "c3a9…",
            publishedAt: iso(5 * 3600),
            notes: {
              en: "Faster session list; asks keep their order across restarts; fixes a stuck queue after a provider timeout.",
              "zh-CN": "会话列表更快；委托在重启后保持顺序；修复服务商超时后队列卡住的问题。",
            },
            class: oneWay ? "one-way" : "rollback-safe",
            mode: "reload",
            migrations: oneWay
              ? [{ id: "session-store-v3", class: "one-way", since: "r241", notes: { en: "Session store schema 3: older releases cannot open it.", "zh-CN": "会话库升级到第 3 版：旧版本无法打开。" }, newStores: [] }]
              : [{ id: "asks-order-index", class: "rollback-safe", since: "r241", notes: { en: "New index for ask ordering (moved aside on rollback).", "zh-CN": "新增委托排序索引（回滚时移开）。" }, newStores: ["runtime/asks/order-index.sqlite3"] }],
            belowFloor: null,
            nativeVersion: null,
            claudeRuntime: null,
            capabilitiesRemoved: [],
            desktopMinCommit: null,
          }
        : null,
    staged: null,
    staging: null,
    run: null,
    followUp: null,
    settings: { ...SETTINGS },
    trustedKeys: MODE === "nokeys" ? [] : ["8A3F5C21D0E9B746"],
  };
}

const HOST_INFO: HostServiceInfo = {
  serviceManager: { kind: "systemd", unit: "cutex-management-api.service", managedInstall: true },
  runtimes: {
    native: {
      selected: NATIVE_UNKNOWN ? null : "r53",
      selectedSha256Prefix: NATIVE_UNKNOWN ? "dddddddddddd" : null,
      latest: "r53",
      inUse: [
        { release: NATIVE_UNKNOWN ? "dddddddddddd" : "r53", version: NATIVE_UNKNOWN ? null : "0.162.1-r53", agents: 9, selected: true, missing: false },
        { release: "r52", version: "0.162.1-r52", agents: 3, selected: false, missing: false },
      ],
    },
    claude: { selected: "claude-r12", inUse: [{ release: "claude-r12", version: null, agents: 2, selected: true, missing: false }] },
    unpinnedAgents: 0,
  },
};

const refusal = (status: number, code: string, message: string, extra: Partial<UpgradeRefusal> = {}): { ok: false; error: UpgradeRefusal } => ({ ok: false, error: { code, message, status, ...extra } });
const unmanaged = () => refusal(409, "upgrade_blocked", "this daemon does not run from a managed install (no install.json)", { reason: "unmanaged_install" });
const ok = <T>(value: T): UpgradeResult<T> => ({ ok: true, value });

function world(emitHost: (method: string, params: Record<string, unknown>) => void, managedOverride?: boolean, link?: { installed?(release: string): void }) {
  const state = initial();
  if (managedOverride === false) Object.assign(state, { managed: false, base: null, serviceManager: "none", previousRelease: null, installedReleases: ["r240"], available: null, lastCheckAt: null });
  const past = MODE === "justupdated" && state.run ? [clone(state.run)] : state.managed ? history() : [];
  const emit = (reason: "startup" | "state" = "state") =>
    emitHost("cutex/upgrade/updated", {
      reason,
      hostId: "mock",
      run: state.run ? { runId: state.run.runId, kind: state.run.kind, phase: state.run.phase, fromRelease: state.run.fromRelease, toRelease: state.run.toRelease, servicesDown: ["stopping", "swapping", "starting", "waiting-ready", "rolling-back"].includes(state.run.phase) } : null,
      available: state.available?.release ?? null,
      staged: state.staged?.release ?? null,
      staging: state.staging ?? null,
    });
  // 升级主机 finished in the same preview host: 当前版本 shows the new release.
  if (link) link.installed = (release) => {
    state.installed = { release, sequence: Number(release.slice(1)) || 0, commit: "9e41c07d2b5a3f18", manifestSha256: null, ...installedNotes(release, 1) };
    state.build = { ...state.build, release };
    state.previousRelease = HU_FROM;
    if (!state.installedReleases.includes(release)) state.installedReleases = [...state.installedReleases, release];
    state.available = null;
    state.staged = null;
    state.lastCheckAt = new Date().toISOString();
    emit();
  };
  const active = () => !!state.run && !isUpgradeTerminal(state.run.phase);
  const enter = (phase: UpgradePhase, detail?: string) => {
    const run = state.run!;
    run.phase = phase;
    run.timeline.push({ phase, at: new Date().toISOString(), ...(detail ? { detail } : {}) });
    if (phase !== "waiting-idle") run.waitingFor = [];
    if (isUpgradeTerminal(phase)) run.finishedAt = new Date().toISOString();
    emit(phase === "waiting-ready" ? "startup" : "state");
  };

  /** Walks the phases; stops when the run was cancelled. */
  async function drive(steps: readonly [UpgradePhase, number, string?][], finish: () => void) {
    for (const [phase, ms, detail] of steps) {
      if (state.run?.phase === "cancelled") return;
      if (state.run?.cancelRequested && ["queued", "waiting-idle", "quiescing"].includes(state.run.phase)) {
        enter("cancelled", "cancelled by the owner");
        past.unshift(clone(state.run));
        return;
      }
      enter(phase, detail);
      if (phase === "waiting-idle") {
        state.run!.waitingFor = [
          { reason: "activeTurn", cutexSessionId: "cutex.builder-1", name: "builder-1", detail: "turn 14" },
          { reason: "threadActive", cutexSessionId: "cutex.reviewer-2", name: "reviewer-2", detail: null },
        ];
        emit();
        if (MODE === "deferred") {
          await sleep(ms);
          enter("deferred", "2 agents still busy after 60 s");
          past.unshift(clone(state.run!));
          return;
        }
        await sleep(ms / 2);
        state.run!.waitingFor = state.run!.waitingFor!.slice(1);
        emit();
        await sleep(ms / 2);
        if (state.run?.cancelRequested) continue;
        state.run!.waitingFor = [];
        emit();
        continue;
      }
      await sleep(ms);
    }
    if (state.run && state.run.phase !== "cancelled") finish();
  }

  const applySteps: [UpgradePhase, number, string?][] = [
    ["queued", 600],
    ["waiting-idle", 7000],
    ["stopping", 1500],
    ["backing-up", 1800, "14 files, 3 SQLite stores"],
    ["swapping", 1000],
    ["starting", 1200],
    ["waiting-ready", 1500],
    ["verifying", 1800],
  ];

  const api = {
    async upgradeStatus() {
      await sleep(150);
      return clone(state);
    },
    async upgradeCheck() {
      await sleep(600);
      if (!state.managed) return unmanaged();
      if (state.trustedKeys.length === 0) return refusal(503, "no_trusted_keys", "this build trusts no release signing key");
      state.lastCheckAt = new Date().toISOString();
      state.lastCheckError = null;
      emit();
      return ok(clone(state));
    },
    async upgradeStage(release?: string | null) {
      await sleep(200);
      if (!state.managed) return unmanaged();
      if (active()) return refusal(409, "upgrade_blocked", "an upgrade run is in progress", { reason: "run_in_progress", runId: state.run!.runId });
      const name = release ?? state.available?.release;
      if (!name) return refusal(409, "nothing_available", "no release is available");
      state.staging = { release: name, state: "running", startedAt: new Date().toISOString() };
      emit();
      setTimeout(() => {
        state.staging = null;
        state.staged = {
          release: name,
          sequence: 241,
          stagedAt: new Date().toISOString(),
          manifestSha256: state.available?.manifestSha256 ?? "c3a9…",
          preflightOk: true,
          preflight: ["version", "selftest", "nativeFiles", "disk", "rollbackTarget"].map((n) => ({ name: n, ok: true, detail: null })),
          nativeVersion: null,
        };
        emit();
      }, 2500);
      return ok({ release: name, state: "running" as const });
    },
    async upgradeApply(request: UpgradeApplyRequest) {
      await sleep(200);
      if (!state.managed) return unmanaged();
      if (active()) return refusal(409, "upgrade_blocked", "an upgrade run is in progress", { reason: "run_in_progress", runId: state.run!.runId });
      const staged = state.staged;
      if (!staged) return refusal(409, "not_staged", "stage a release first");
      const facts = state.available?.release === staged.release ? state.available : null;
      if (facts?.class === "one-way" && request.confirmOneWay !== staged.release) return refusal(409, "one_way_unconfirmed", `${staged.release} is one-way`, { migrations: facts.migrations });
      const from = state.installed!.release;
      const mode = request.mode === "full" || facts?.mode === "full" ? "full" : "reload";
      state.run = {
        runId: runId(),
        kind: "apply",
        fromRelease: from,
        toRelease: staged.release,
        mode,
        class: facts?.class ?? "rollback-safe",
        phase: "queued",
        createdAt: new Date().toISOString(),
        finishedAt: null,
        maxWaitSecs: request.maxWaitSecs ?? state.settings.maxWaitSecs,
        packageRun: request.packageRun ?? state.settings.packageRun,
        confirmOneWay: request.confirmOneWay ?? null,
        requestedBy: "management-api",
        waitingFor: [],
        cancelRequested: false,
        timeline: [],
        downtimeMs: null,
        backupDir: null,
        packageRunId: null,
        error: null,
        needsOwner: null,
        runnerPid: 41872,
        displaced: [],
        // upgrade-run-native, as cutex RuntimeChange::of records it when the run is prepared.
        nativeVersion: staged.nativeVersion ?? null,
        previousNativeVersion: HOST_INFO.runtimes?.native?.selected ?? null,
        runtimeChange: mode === "reload" ? "none" : staged.nativeVersion && staged.nativeVersion !== HOST_INFO.runtimes?.native?.selected ? "native" : "package",
      };
      const run = state.run;
      void drive(applySteps, () => {
        run.backupDir = `~/.local/share/cutex/upgrade/runs/${run.runId}/backup`;
        if (MODE === "needsowner") {
          run.error = { code: "verify_failed", message: "capability workflows missing after the restart" };
          enter("rolling-back", run.error.message);
          setTimeout(() => {
            run.needsOwner = {
              reason: "the rollback could not start the services again (unit cutex-management-api.service failed)",
              commands: ["systemctl --user status cutex-management-api.service", `${coreCommand()} upgrade rollback --to ${from} --no-follow`, `${coreCommand()} upgrade status`],
            };
            enter("needs-owner", "rollback start failed");
            past.unshift(clone(run));
          }, 2500);
          return;
        }
        run.downtimeMs = 7400;
        enter("committed", `${from} → ${run.toRelease}`);
        state.previousRelease = from;
        state.installed = { release: run.toRelease, sequence: staged.sequence, commit: "7be0c4a1d29f3e85", manifestSha256: staged.manifestSha256, notes: facts?.notes ?? null, publishedAt: facts?.publishedAt ?? null };
        state.build = { ...state.build, release: run.toRelease, commit: "7be0c4a1d29f3e85", builtAt: new Date().toISOString() };
        if (!state.installedReleases.includes(run.toRelease)) state.installedReleases.push(run.toRelease);
        state.available = null;
        state.staged = null;
        past.unshift(clone(run));
        emit();
      });
      return ok(clone(run));
    },
    async upgradeCancel() {
      await sleep(150);
      if (!state.managed) return unmanaged();
      if (!active()) return refusal(409, "no_run", "no upgrade run is in progress");
      if (!["queued", "waiting-idle", "quiescing"].includes(state.run!.phase)) return refusal(409, "not_cancellable", "the run already changed the host");
      state.run!.cancelRequested = true;
      emit();
      return ok(clone(state.run!));
    },
    async upgradeRollback(request: { to?: string; maxWaitSecs?: number; dryRun?: boolean }) {
      await sleep(300);
      if (!state.managed) return unmanaged();
      const from = state.installed!.release;
      const to = request.to ?? state.previousRelease;
      if (!to) return refusal(409, "no_rollback_target", "no previous release");
      const preview: UpgradeRollbackPreview = {
        from,
        to,
        class: "rollback-safe",
        migrations: from === "r241" ? [{ id: "asks-order-index", class: "rollback-safe", since: "r241", notes: { en: "New index for ask ordering (moved aside on rollback).", "zh-CN": "新增委托排序索引（回滚时移开）。" } }] : [],
        movedAside: from === "r241" ? ["runtime/asks/order-index.sqlite3"] : [],
        selectionBackup: null,
        sessionDataRestored: false,
      };
      if (request.dryRun) return ok({ preview });
      if (active()) return refusal(409, "upgrade_blocked", "an upgrade run is in progress", { reason: "run_in_progress", runId: state.run!.runId });
      state.run = {
        runId: runId(),
        kind: "rollback",
        fromRelease: from,
        toRelease: to,
        mode: "reload",
        class: "rollback-safe",
        phase: "queued",
        createdAt: new Date().toISOString(),
        finishedAt: null,
        maxWaitSecs: request.maxWaitSecs ?? state.settings.maxWaitSecs,
        packageRun: "none",
        requestedBy: "management-api",
        waitingFor: [],
        cancelRequested: false,
        timeline: [],
        downtimeMs: null,
        error: null,
        needsOwner: null,
        displaced: [],
      };
      const run = state.run;
      void drive(
        [
          ["queued", 500],
          ["waiting-idle", 3000],
          ["stopping", 1200],
          ["backing-up", 1200],
          ["swapping", 900],
          ["starting", 1200],
          ["verifying", 1200],
        ],
        () => {
          run.downtimeMs = 5100;
          run.displaced = preview.movedAside.map((p) => `upgrade/runs/${run.runId}/displaced/${p}`);
          enter("committed", `rolled back to ${to}`);
          state.installed = { release: to, sequence: Number(to.slice(1)) || 0, commit: "4c7d21e0b9a3f5d6", manifestSha256: INSTALLED_NOTES[to] ? "7a0e…" : null, ...installedNotes(to, 6) };
          state.build = { ...state.build, release: to };
          state.previousRelease = state.installedReleases.filter((r) => r < to).at(-1) ?? null;
          past.unshift(clone(run));
          emit();
        },
      );
      return ok({ preview, run: clone(run) });
    },
    async upgradeRuns(limit?: number) {
      await sleep(150);
      const runs = [...(active() ? [state.run!] : []), ...past].slice(0, limit ?? 20);
      return ok(clone(runs));
    },
    async upgradeRun(id: string) {
      const found = state.run?.runId === id ? state.run : past.find((r) => r.runId === id);
      return found ? ok(clone(found)) : refusal(404, "run_not_found", "no upgrade run has this id", { runId: id });
    },
    async patchUpgradeSettings(patch: Record<string, unknown>) {
      await sleep(150);
      if (!state.managed) return unmanaged();
      if ("source" in patch) return refusal(400, "source_not_editable", "set the source on the host");
      Object.assign(state.settings, patch);
      emit();
      return ok(clone(state.settings));
    },
    async hostServiceInfo(): Promise<HostServiceInfo> {
      await sleep(100);
      return state.managed ? clone(HOST_INFO) : { serviceManager: { kind: "none", unit: null, managedInstall: false }, runtimes: clone(HOST_INFO.runtimes) };
    },
  };
  return api;
}

export const mock: ModuleMock = {
  features: { new: [BACKEND_UPGRADE_FEATURE, UPGRADE_RUN_NATIVE_FEATURE, UPGRADE_INSTALLED_NOTES_FEATURE, ...(HU_MODE === "off" || MODE === "unmanaged" ? [] : [HOST_UPGRADE_FEATURE])] },
  api: (core: MockCore) => {
    const emit = (method: string, params: Record<string, unknown>) => core.emitHost(method, params);
    const link: { installed?(release: string): void } = {};
    return { ...world(emit, undefined, link), ...hostUpgradeWorld(core, emit, link) };
  },
  // SSH mock hosts: hand-deployed (the read-only page).
  remote: (_hostId, emitHost) => world(emitHost, false),
};

// ---------------------------------------------------------------------------------------------------------------------
// 升级主机 (Everflow U4, cutex host-upgrade-v1, contract `host-upgrade/1` as agreed with chief-rush 12-29;
// shared/hostUpgrade.ts). r240 → r241 is prepared (signed, enough space); 升级 runs waitingIdle → quiescing → switching
// → restoring → verifying → completed (about 2.5 s per step; the runner restores first, then verifies) and emits
// `cutex/host/upgradeChanged`. Query `?hostUpgrade=`:
//   off        the host has no host-upgrade-v1 (the earlier 下载 / 更新 cards + 签名引导安装器)
//   preparing  the host is still downloading / verifying r241 (ready 15 s after the first read)
//   blocked    not enough space on one volume + a maintenance operation still open
//   oneway     r241 has a one-way migration (typed confirmation; no rollback)
//   running    an operation already runs (the desktop watches it: as after a reconnect; moves on 6 s after the first read)
//   down       the reads fail for 8 s while the operation switches (the stale note), then it completes
//   lost       the start's answer is lost although the host started it (the view hides it for 5 s: looked up by request id)
//   unsent     the start's answer is lost and the host never got it (「主机没有收到」)
//   partial    completes with one agent that failed to start and one the owner took offline meanwhile
//   rolledback verification fails: rolling back (4 s), then rolled back to r240
//   rollingback an operation the desktop watches is rolling back after a failed verification (back 8 s after the first read)
//   needsowner the host stopped in the switch and waits for the owner (shown although no desktop started it; no retry)
//   conflict   the start answers 409 request_id_conflict though the host holds the operation: looked up, then followed
//   error500   the start answers 500 after the host accepted it: looked up by request id, never sent again
//   gone       the watched operation id is no longer on the host (reinstalled): 正在读取进度 for 8 s, then 「找不到记录」 + 收起
//   unknown    the watched operation cannot be looked up (timeouts, no authoritative answer): 收起 folds it to one line
//   pending    the start's answer is lost; the host answers 202 operation_pending for 10 s, then lists the operation
//   desktopold the target needs desktop 0.3.1 or newer (desktop_too_old + minimumDesktopVersion)
//   expired    the watched operation is past the host's retention (410 operation_expired): unknown, 收起 restores the offer
//   mismatch   the host speaks host-upgrade/2: the facts show, the start is disabled with the reason
//   deferred   the agents stay busy: deferred, nothing changed
//   uptodate   nothing to upgrade

function hostUpgradeWorld(core: MockCore, emitHost: (method: string, params: Record<string, unknown>) => void, link: { installed?(release: string): void }): Partial<DesktopApi> {
  let revision = 12;
  let op: HostUpgradeOperation | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let downUntil = 0;
  const receipts = new Map<string, string>();
  // Both start with the first read (the preview opens the page some seconds after load).
  let prepareReadyAt = 0;
  let started = false;
  let hideOpUntil = 0;
  let pendingUntil = 0;
  const nowIso = () => new Date().toISOString();
  const agents = () => core.projectRecords().active.slice(0, 7);
  const STATES = ["busy", "online", "online", "paused", "busy", "offline", "online"];
  const sessions = () => agents().map((a, i) => ({ sessionId: a.cutexSessionId, name: a.displayName, runtime: i % 3 === 1 ? "claude" : "codex", state: STATES[i % STATES.length]! }));
  const tally = (state: string) => sessions().filter((s) => s.state === state).length;
  const changed = () => {
    revision++;
    emitHost(HOST_UPGRADE_CHANGED_EVENT, { revision, operationId: op?.operationId ?? null });
  };
  const result = (phase: string): HostUpgradeOperation["result"] => {
    const back = tally("online") + tally("busy");
    const kept = tally("paused") + tally("offline");
    if (phase === "rolledBack") return { version: { state: "failed", release: HU_TO }, online: { state: "restored", expected: back, done: back, keptOffline: [] }, pauses: { state: "kept", expected: kept, done: kept } };
    if (phase === "deferred") return { version: { state: "pending", release: null }, online: { state: "restored", expected: back, done: back, keptOffline: [] }, pauses: { state: "kept", expected: kept, done: kept } };
    if (HU_MODE === "partial") {
      const failed = sessions().find((s) => s.state === "online");
      const owner = sessions().find((s) => s.state === "busy");
      const keptOffline = [failed && { sessionId: failed.sessionId, name: failed.name, reason: "startFailed" }, owner && { sessionId: owner.sessionId, name: owner.name, reason: "ownerOffline" }].filter((x): x is { sessionId: string; name: string; reason: string } => !!x);
      return { version: { state: "verified", release: HU_TO }, online: { state: "partial", expected: back, done: back - keptOffline.length, keptOffline }, pauses: { state: "kept", expected: kept, done: kept } };
    }
    return { version: { state: "verified", release: HU_TO }, online: { state: back ? "restored" : "skipped", expected: back, done: back, keptOffline: [] }, pauses: { state: "kept", expected: kept, done: kept } };
  };
  const newOp = (requestId: string, phase = "waitingIdle"): HostUpgradeOperation => ({
    operationId: `hup-${Math.random().toString(16).slice(2, 14)}`,
    requestId,
    fromRelease: HU_FROM,
    toRelease: HU_TO,
    phase,
    revision,
    startedAt: nowIso(),
    finishedAt: null,
    blockers: phase === "waitingIdle" ? sessions().filter((s) => s.state === "busy").map((s) => ({ code: "agent_busy", detail: s.name, sessionId: s.sessionId, minimumDesktopVersion: null })) : [],
    nextStep: null,
    result: null,
    error: null,
    failedStep: null,
    cancellable: phase === "waitingIdle" || phase === "quiescing",
  });
  const ORDER = ["waitingIdle", "quiescing", "switching", "restoring", "verifying", "completed"];
  const finish = (phase: string, extra: Partial<HostUpgradeOperation> = {}) => {
    op = { ...op!, phase, finishedAt: nowIso(), blockers: [], cancellable: false, result: result(phase), revision: revision + 1, ...extra };
    if (phase === "completed") {
      installed = HU_TO;
      link.installed?.(HU_TO);
    }
    changed();
  };
  const advance = () => {
    timer = null;
    if (!op || HOST_UPGRADE_TERMINAL.has(op.phase)) return;
    if (HU_MODE === "deferred" && op.phase === "waitingIdle") return finish("deferred", { nextStep: "waitForIdle", blockers: newOp("x").blockers });
    if ((HU_MODE === "rolledback" || HU_MODE === "rollingback") && op.phase === "verifying") {
      op = { ...op, phase: "rollingBack", failedStep: "verifying", error: { code: "verify_failed", message: "management API did not answer within 60 s" }, cancellable: false, blockers: [], revision: revision + 1 };
      changed();
      timer = setTimeout(advance, HU_MODE === "rollingback" ? 8_000 : 4_000);
      return;
    }
    if (op.phase === "rollingBack") return finish("rolledBack", { nextStep: "contactHostOwner" });
    const next = ORDER[ORDER.indexOf(op.phase) + 1]!;
    if (next === "completed") return finish("completed");
    if (next === "switching" && HU_MODE === "down") downUntil = Date.now() + 8_000;
    // restoring: agents come back (version not verified yet); verifying: they are back, the final check runs.
    const partial = next === "restoring" ? { result: { ...result("completed")!, version: { state: "pending", release: null }, online: { ...result("completed")!.online, state: "pending", done: 1 } } } : next === "verifying" ? { result: { ...result("completed")!, version: { state: "pending", release: null } } } : {};
    op = { ...op, phase: next, blockers: [], cancellable: next === "quiescing", revision: revision + 1, ...partial };
    changed();
    timer = setTimeout(advance, HU_MODE === "down" && next === "switching" ? 9_000 : 2_500);
  };
  let installed = HU_MODE === "uptodate" ? HU_TO : HU_FROM;
  const watch = (requestId: string, operationId: string) => {
    try {
      localStorage.setItem("cutex-desktop.host-upgrade.watch.local", JSON.stringify({ requestId, operationId, planId: "hup-plan-r241", toRelease: HU_TO, at: Date.now() - 60_000 }));
    } catch {
      // the card still shows a running operation from the view
    }
  };
  if (HU_MODE === "running") {
    op = newOp("desk-upg-mock-reconnect", "quiescing");
    watch(op.requestId!, op.operationId);
  }
  if (HU_MODE === "rollingback") {
    op = { ...newOp("desk-upg-mock-rollback", "rollingBack"), failedStep: "verifying", cancellable: false, blockers: [], error: { code: "verify_failed", message: "management API did not answer within 60 s" }, result: { ...result("completed")!, version: { state: "failed", release: HU_TO } } };
    watch(op.requestId!, op.operationId);
  }
  if (HU_MODE === "needsowner") {
    // Started from another desktop: this one does not watch it, and still shows it (it blocks every new start).
    op = {
      ...newOp("desk-upg-other-desktop", "needsOwner"),
      failedStep: "switching",
      cancellable: false,
      blockers: [],
      error: { code: "swap_failed", message: "could not restore the backup of D:\\cutex\\bin (access denied)" },
      nextStep: "contactHostOwner",
      result: { version: { state: "pending", release: null }, online: { state: "pending", expected: 4, done: 0, keptOffline: [] }, pauses: { state: "kept", expected: 2, done: 2 } },
    };
  }
  if (HU_MODE === "gone") watch("desk-upg-mock-gone", "hup-0f3c9e21a7b4");
  if (HU_MODE === "unknown") watch("desk-upg-mock-unknown", "hup-7d21c0a4e9f3");
  if (HU_MODE === "expired") watch("desk-upg-mock-expired", "hup-2b9e44f01c6a");
  const firstRead = () => {
    if (started) return;
    started = true;
    if (HU_MODE === "preparing") prepareReadyAt = Date.now() + 15_000;
    if (HU_MODE === "running") timer = setTimeout(advance, 6_000);
    if (HU_MODE === "rollingback") timer = setTimeout(advance, 8_000);
  };
  const view = (): HostUpgradeView => {
    const preparing = prepareReadyAt > Date.now();
    const target = installed === HU_TO ? null : { release: HU_TO, publishedAt: new Date(Date.now() - 86_400_000).toISOString(), notes: { en: "Upgrades take one confirmation; agents come back online by themselves.", "zh-CN": "升级只需确认一次；智能体会自动恢复上线。" }, migrationClass: HU_MODE === "oneway" ? "one-way" : "rollback-safe", nativeVersion: null };
    const short = HU_MODE === "blocked";
    return {
      contract: HU_MODE === "mismatch" ? "host-upgrade/2" : HOST_UPGRADE_CONTRACT,
      instanceId: "mock-instance-1",
      revision,
      installed: { release: installed, commit: "4c7d21e0b9a3f5d6" },
      check: { state: "idle", at: new Date(Date.now() - 600_000).toISOString(), error: null },
      target,
      prepare: preparing ? { state: "running", progress: Math.max(0, Math.min(0.95, 1 - (prepareReadyAt - Date.now()) / 15_000)), error: null } : { state: target ? "ready" : "none", progress: null, error: null },
      signature: preparing ? { state: "pending", keyId: null, detail: null } : { state: "verified", keyId: "8A3F5C21D0E9B746", detail: null },
      space: short ? { state: "short", volumes: [{ label: "D:\\cutex", requiredBytes: 1_400_000_000, freeBytes: 620_000_000 }, { label: "C:\\Users\\owner\\.cutex", requiredBytes: 90_000_000, freeBytes: 41_000_000_000 }] } : { state: "ok", volumes: [{ label: "D:\\cutex", requiredBytes: 1_400_000_000, freeBytes: 182_000_000_000 }] },
      impact: { agents: sessions().length, busy: tally("busy"), online: tally("online"), offline: tally("offline"), paused: tally("paused"), jobs: 1, sessions: sessions(), downtimeSecs: 90, waitIdleMaxSecs: 3600 },
      rollback: { automatic: HU_MODE !== "oneway", to: HU_MODE === "oneway" ? null : HU_FROM, oneWay: HU_MODE === "oneway" },
      blockers: HU_MODE === "desktopold" ? [{ code: "desktop_too_old", detail: null, sessionId: null, minimumDesktopVersion: "0.3.1" }] : short ? [{ code: "space_short", detail: "D:\\cutex", sessionId: null, minimumDesktopVersion: null }, { code: "maintenance_active", detail: null, sessionId: null, minimumDesktopVersion: null }] : [],
      planId: target && !preparing ? "hup-plan-r241" : null,
      operation: op && Date.now() >= hideOpUntil ? structuredClone(op) : null,
    };
  };
  const down = () => Date.now() < downUntil;
  return {
    async hostUpgrade() {
      await sleep(120);
      firstRead();
      if (down()) throw new Error("connect ECONNREFUSED 127.0.0.1:24270");
      return view();
    },
    async hostUpgradeCheck() {
      await sleep(600);
      revision++;
      return { ok: true as const, value: view() };
    },
    async hostUpgradeStart(request) {
      await sleep(300);
      const prev = receipts.get(request.requestId);
      if (prev && op?.operationId === prev) return { ok: true as const, value: { requestId: request.requestId, operationId: prev, revision } };
      if (op && !HOST_UPGRADE_TERMINAL.has(op.phase)) return { ok: false as const, error: { status: 409, code: "operation_active", message: "an upgrade is running", operationId: op.operationId } };
      if (request.planId !== view().planId) return { ok: false as const, error: { status: 409, code: "plan_changed", message: "the plan changed" } };
      if (HU_MODE === "unsent") throw new Error("socket hang up");
      op = newOp(request.requestId);
      receipts.set(request.requestId, op.operationId);
      changed();
      timer = setTimeout(advance, HU_MODE === "deferred" ? 5_000 : 2_500);
      if (HU_MODE === "conflict") return { ok: false as const, error: { status: 409, code: "request_id_conflict", message: "request id used with another body" } };
      if (HU_MODE === "error500") return { ok: false as const, error: { status: 500, code: "internal", message: "receipt write raced the answer" } };
      if (HU_MODE === "pending") {
        pendingUntil = Date.now() + 10_000;
        hideOpUntil = pendingUntil;
        throw new Error("socket hang up");
      }
      if (HU_MODE === "lost") {
        // The view does not list it for a while either: the desktop has to look the request up.
        hideOpUntil = Date.now() + 5_000;
        throw new Error("socket hang up");
      }
      return { ok: true as const, value: { requestId: request.requestId, operationId: op.operationId, revision } };
    },
    async hostUpgradeOperation(lookup) {
      // ?hostUpgrade=lost: a slow lookup, so the 「正在按原请求查询」 state can be seen.
      await sleep(HU_MODE === "gone" ? 8_000 : HU_MODE === "lost" ? 3_000 : 150);
      if (down()) throw new Error("connect ECONNREFUSED 127.0.0.1:24270");
      if (HU_MODE === "unknown") throw new Error("request timed out after 15 s (relay unreachable)");
      if (HU_MODE === "expired") return { ok: false as const, error: { status: 410, code: "operation_expired", message: "record past retention" } };
      if (Date.now() < pendingUntil) return { ok: false as const, error: { status: 202, code: "operation_pending", message: "pending" } };
      const found = op && ("operationId" in lookup ? op.operationId === lookup.operationId : op.requestId === lookup.requestId) ? op : null;
      return found ? { ok: true as const, value: structuredClone(found) } : { ok: false as const, error: { status: 404, code: "operation_not_found", message: "no such operation" } };
    },
    async hostUpgradeCancel(operationId) {
      await sleep(200);
      if (!op || op.operationId !== operationId) return { ok: false as const, error: { status: 404, code: "operation_not_found", message: "no such operation" } };
      if (!op.cancellable) return { ok: false as const, error: { status: 409, code: "not_cancellable", message: "switch started" } };
      if (timer) clearTimeout(timer);
      finish("cancelled", { result: null });
      return { ok: true as const, value: structuredClone(op) };
    },
  };
}

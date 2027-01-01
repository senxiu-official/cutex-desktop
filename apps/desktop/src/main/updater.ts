// Self-update for portable installs (<base>/releases/<release>/cutex[.exe], <base>/current link):
// periodically `git fetch` the source checkout the running release was built from; on request pull,
// pnpm install, build, package a new release next to the running one, repoint `current` and relaunch.
// The installation journal is written before changing current. It keeps both release launchers and
// the original managed entries until the new release renders or the predecessor is restored.
// A pull cut short (e.g. disk full mid-merge) is recovered by the next update (healInterruptedPull).
//
// A package copied to another machine (no source checkout there, git missing, or an update remote it
// cannot reach) reports state "unsupported" with a code instead of failing: no sidebar button, a quiet
// line in Settings → 更新与诊断, no noisy retries (an unreachable network remote backs off; a missing
// path remote is not checked again). `CUTEX_DESKTOP_UPDATE_REMOTE` / prefs `updateRemotes[channel]` /
// `updateRemote` fetch from another remote than the checkout's origin (resolveUpdateRemote).
// A CI release package records its `releasePage` (package-portable.mjs --release-page). Installed in the
// releases layout on the `release` channel (Linux / Windows / macOS), without a source checkout, it updates
// itself from the GitHub release of that page's repository (binary self-update, binaryUpdate.ts): the
// check asks GitHub's API for the latest release (at most hourly in the background, ETag-cached), the
// update downloads the platform package, verifies its minisign signature with the embedded release keys
// (minisign.ts) and its sha256 against the signed SHA256SUMS, unpacks it into <base>/releases/<version>
// and switches `current` like a source update (same relaunch, rollback and old-release housekeeping).
// macOS too: the release dir holds the ad-hoc signed Cutex.app (unpacked with ditto, quarantine mark
// stripped, `codesign --verify --deep --strict` required) and the launcher clone finds its release
// through a sidecar file (shared/releases.ts LAUNCHER_INSTALL_FILE) since the sealed bundle records none.
// Anywhere else (outside the releases layout, e.g. Cutex.app copied to /Applications by hand, or another
// channel) it reports code `releasePackage` and Settings links to that page (downloaded by hand).
//
// Channel: the branch an install follows — `main` (开发版, the owner's installs, default) or `release`
// (正式版) — from `<base>/channel`, else the packaged `channel`, else main (shared/update.ts
// resolveChannel). Settings switches it (setChannel writes `<base>/channel`). Ahead / offMain compare
// against that branch only; a channel whose branch does not exist on the remote yet is the quiet
// unsupported code `channelMissing`. After a switch to a channel whose head is older than the running
// build, that head is offered behind the update button (never installed by itself).
//
// macOS: each release has the matching portable application bundle and executable.
// New macOS release dirs are named `<hash>.noindex` (hidden from Spotlight); the visible app is the
// launcher clone `~/Applications/Cutex.app` (shared/releases.ts syncMacLauncher), refreshed before each
// relaunch so the Dock pin and the Apps picker entry keep one path.
//
// Old releases (releaseMaintenance.ts): once a release has rendered, everything but current's target and
// the previous release moves to <base>/old-releases; archived ones are deleted 30 days after the move
// or from Settings → 更新与诊断 (deleteOldReleases).
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { windowsBuildTools, type WindowsBuildTools } from "./windowsBuildTools";
import { appendFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { rotateUpdateLog, updateLogPath, writeFileAtomic } from "./fileWrites";
import { join } from "node:path";
import { app } from "electron";
import { binaryReleaseAllowed, cleanBinaryLeftovers, installBinaryRelease, LatestReleaseClient, ReleaseCheckError, type BinarySource } from "./binaryUpdate";
import { parsePublicKey, releaseKeyring } from "./minisign";
import { createUpdateNet, type UpdateNet, type UpdateProxyConfig } from "./updateNet";
import { envHasProxy, gitProxyArgs, proxyEnv, type Transport } from "./updateTransport";
import { effectiveUpdateCheckMinutes, GITHUB_API, GITHUB_WEB, githubRepoOf, isNewerVersion, launcherSegments, parseVersion, releasePlatform, updateAssets, usesRenamedLauncher, type LatestRelease } from "../shared/binaryUpdate";
import type { UpdateStatus, UpdateStep } from "../shared/ipc";
import { ReleaseMaintenance } from "./releaseMaintenance";
import { captureLauncherEntries, finalizeLauncherEntries, repairLauncherEntries } from "./launcherEntries";
import { AppArmorPolicyError, requireRenamedLauncherPolicy } from "./updateAppArmor";
import { startUpdateLaunchGuard, type GuardedLaunch } from "./updateLaunchGuard";
import { findMacLauncherRelease } from "./updateMacLauncher";
import { localSourceCommit } from "./updateProvenance";
import { cleanPendingTemps, clearPendingUpdate, currentTarget, pointCurrent, readPendingUpdate, releaseLayout, UPDATE_PENDING_FILE, writePendingUpdate, type PendingUpdate } from "./updateSwitch";
import { desktopEnv } from "../shared/productEnv";
import { OLD_RELEASE_MAX_AGE_DAYS, OLD_RELEASE_RESOURCES_PENDING, MAC_RELEASE_SUFFIX } from "../shared/releases";
import { backoffMinutes, buildSteps, builtChannel, CHANNEL_FILE, channelFileContent, checkoutPlan, displayRemote, fetchArgs, fetchFailure, interruptedPullHeal, isKnownChannel, resolveInstallLayout, isOwnClone, isPathRemote, parsePorcelainZ, parsePullMarker, parseReleaseInfo, pathRemotePath, PULL_MARKER_FILE, pullFailureMessage, releaseName, resolveChannel, resolveSourceDir, sourceDirtyCheck, spawnPlan, tail, updateOffer, updateRef, type InstallLayout, type PullMarker, type ReleaseInfo } from "../shared/update";

const WIN = process.platform === "win32";
const MAC = process.platform === "darwin";
const FIRST_CHECK_DELAY_MS = 30_000;
/** Old-release housekeeping waits this long after the first frame (startup work goes first). */
const MAINTENANCE_DELAY_MS = 15_000;
/** A freshly switched-to release must render its UI within this long, or it is rolled back. */
const READY_TIMEOUT_MS = 25_000;

interface UpdaterOptions {
  contained?: () => boolean;
  transport?: Transport;
  updateNet?: UpdateNet;
  downloadNet?: UpdateNet;
  proxy?: () => UpdateProxyConfig;
  registryPath?: () => Promise<string>;
  appArmorPolicy?: (base: string) => void;
  launchGuard?: (launch: GuardedLaunch) => Promise<void>;
}

export class Updater {
  private status: UpdateStatus;
  private info: (ReleaseInfo & { sourceDir: string }) | null = null;
  private layout: InstallLayout | null = null;
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private readyTimer: NodeJS.Timeout | null = null;
  private watchedUpdate: PendingUpdate | null = null;
  private launcherPendingId: string | null = null;
  private recoveryBlocked = false;
  /** recoverLaunch is running: a recovery that fails now already had its restart (manualRecovery). */
  private recovering = false;
  /** 退出并重开 was pressed: the process is exiting. */
  private restarting = false;
  private releaseVersion = "";
  private previousRelease: string | null = null;
  private minutes = 0;
  /** Unreachable-remote checks in a row (backs the background check off). */
  private failures = 0;
  /** The branch this install follows (resolveChannel). */
  private channel = "main";
  /** Old-release housekeeping (null: not a portable install). */
  private maintenance: ReleaseMaintenance | null = null;
  /** The housekeeping run in flight (one at a time). */
  private maintaining: Promise<void> | null = null;
  private maintenanceScheduled = false;
  private quitting = false;

  /** Release-package install updating from GitHub releases (null: source updates or none). */
  private binary: { source: BinarySource; client: LatestReleaseClient; version: string; release: LatestRelease | null } | null = null;

  /** The update remote for a channel (null = the checkout's origin); read at every check / update. */
  private readonly remoteFor: (channel: string) => string | null;

  /** Chromium-side network access (proxy resolution, transport); created on first use. */
  private netInstance: UpdateNet | null = null;
  /** Proxy environment for the build steps of the update in flight (source updates). */
  private buildProxyEnv: Record<string, string> = {};

  /**
   * `remote`: the update remote override, fixed or per channel (null = the checkout's origin).
   * `net.contained`: the agent-page / plugin network containment is engaged (pluginNetwork.ts): Chromium's
   * DNS is off for the rest of the run, transfers go through Node with Chromium's proxy decision
   * (updateNet.ts). `net.transport` / `net.updateNet`: replace the Chromium side (tests).
   */
  /** Runs before every relaunch's `app.exit` (which skips before-quit); must settle quickly (main/index.ts: bounded). */
  beforeExit: (() => Promise<void>) | null = null;
  /** Synchronous cleanup immediately before the process exits, including after the update notice. */
  beforeRelaunch: (() => void) | null = null;

  constructor(
    private readonly emit: (status: UpdateStatus) => void,
    remote: string | null | ((channel: string) => string | null) = null,
    private readonly options: UpdaterOptions = {},
  ) {
    this.remoteFor = typeof remote === "function" ? remote : () => remote;
    this.status = { state: "unsupported", code: "devRun", current: null, latest: null };
    if (!app.isPackaged) {
      this.status.reason = "dev run";
      return;
    }
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
    } catch {
      // reported below
    }
    const info = parseReleaseInfo(raw);
    // Launched through the `current` link: Windows keeps the junction in execPath, Linux resolves it.
    // macOS launcher clone: its recorded release stands in for the running one (resolveInstallLayout).
    const execPath = realExecPath();
    let layout = resolveInstallLayout(execPath, WIN ? "\\" : "/", MAC && !("reason" in info) ? info.releaseDir : null);
    if (MAC && "reason" in layout && !("reason" in info) && info.releasePage) {
      const clone = findMacLauncherRelease(execPath, raw);
      if (clone && "layout" in clone) {
        layout = clone.layout;
        this.launcherPendingId = clone.pendingId ?? null;
      } else if (clone) {
        layout = clone;
      }
    }
    // A stale clone (its release already moved to old-releases) still finds the install by its base.
    if (!("reason" in layout) && layout.launcherBundle && !existsSync(layout.currentLink)) layout = { reason: `the launcher's install ${layout.baseDir} has no current link` };
    if (!("reason" in info) && "reason" in layout && info.releasePage) {
      // A release package unpacked outside the releases layout (e.g. Cutex.app dragged to /Applications):
      // updates are downloaded by hand from its release page.
      this.status = { state: "unsupported", code: "releasePackage", reason: layout.reason, releasePage: info.releasePage, ...(info.channel ? { channel: info.channel } : {}), current: { commit: info.commit, committedAt: info.committedAt, ...(info.version ? { version: info.version } : {}) }, latest: null };
      return;
    }
    if ("reason" in info || "reason" in layout) {
      this.status.code = "reason" in info ? "noReleaseInfo" : "notPortable";
      this.status.reason = "reason" in info ? info.reason : (layout as { reason: string }).reason;
      return;
    }
    this.layout = layout;
    this.releaseVersion = info.version ?? "";
    this.maintenance = new ReleaseMaintenance(layout, (text) => this.log(text));
    this.channel = resolveChannel(readText(join(layout.baseDir, CHANNEL_FILE)), info.channel);
    const channel = this.channel;
    const current = { commit: info.commit, committedAt: info.committedAt, ...(info.version ? { version: info.version } : {}) };
    const sourceDir = resolveSourceDir(info.sourceDir, layout, WIN ? "\\" : "/", (dir) => existsSync(join(dir, ".git")));
    if (!sourceDir) {
      // Old-release maintenance above keeps running; only updating needs the checkout. A release package
      // (CI-built, no source) updates from its GitHub release when it can, else points at its page.
      const binary = info.releasePage ? binarySource(info, channel) : null;
      if (binary && !("reason" in binary)) {
        this.binary = { source: binary, client: new LatestReleaseClient(binary, this.transport()), version: info.version!, release: null };
        this.status = { state: "idle", channel, binary: true, releasePage: info.releasePage!, source: `github.com/${binary.repo.owner}/${binary.repo.repo}`, current: { ...current, version: info.version! }, latest: null };
        return;
      }
      this.status = info.releasePage
        ? { state: "unsupported", code: "releasePackage", reason: `release package without a source checkout${binary ? `: ${binary.reason}` : ""}`, releasePage: info.releasePage, channel, current: info.version ? { ...current, version: info.version } : current, latest: null }
        : { state: "unsupported", code: "noSource", reason: "no source checkout on this machine", channel, current, latest: null };
      return;
    }
    this.info = { ...info, sourceDir };
    this.status = { state: "idle", channel, canSwitchChannel: true, current, latest: null };
    void this.refreshSource();
  }

  /** The current channel's remote. */
  private get remote(): string | null {
    return this.remoteFor(this.channel);
  }

  /** Show where updates come from (credentials stripped). */
  private async refreshSource(): Promise<void> {
    const url = await this.remoteUrl();
    const source = url ? displayRemote(url) : undefined;
    if (source !== this.status.source) this.set({ source });
  }

  /**
   * Follow another channel (Settings → 更新与诊断): write `<base>/channel`, forget what the old channel
   * offered and check the new one. Switching to an older channel offers its head (updateOffer "switch").
   */
  async setChannel(channel: string): Promise<UpdateStatus> {
    const layout = this.layout;
    if (!this.info || !layout) throw new Error("this install cannot update itself");
    if (!isKnownChannel(channel)) throw new Error(`unknown update channel: ${channel}`);
    if (this.recoveryBlocked || this.watchedUpdate || this.status.state === "updating" || this.status.state === "ready") return this.state();
    if (channel !== this.channel) {
      writeFileAtomic(join(layout.baseDir, CHANNEL_FILE), channelFileContent(channel));
      this.log(`channel ${this.channel} -> ${channel}`);
      this.channel = channel;
    }
    await this.checking?.catch(() => {}); // a check of the old channel finishes first (it then leaves the state alone)
    this.failures = 0;
    this.set({ state: "idle", channel, latest: null, code: undefined, reason: undefined, retryable: undefined, error: undefined, step: undefined, appArmorBlocked: undefined });
    await this.refreshSource();
    const status = await this.check();
    this.schedule(this.minutes);
    return status;
  }

  /** The source checkout this install updates from (null: dev run / not a portable install / none on this machine). */
  sourceDir(): string | null {
    return this.info?.sourceDir ?? null;
  }

  /** The running release directory of a portable install (`<base>/releases/<release>`; null: dev run / not portable). */
  releaseDir(): string | null {
    return this.layout?.releaseDir ?? null;
  }

  state(): UpdateStatus {
    return structuredClone(this.status);
  }

  /** (Re)arm the periodic check; 0 minutes = off. The first check runs shortly after start. */
  schedule(minutes: number): void {
    this.minutes = minutes;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if ((!this.info && !this.binary) || minutes <= 0 || this.stopped()) return;
    // GitHub's unauthenticated API is shared by everyone behind one address: binary installs check hourly at most.
    minutes = effectiveUpdateCheckMinutes(minutes, !!this.binary);
    const loop = (delay: number) => {
      this.timer = setTimeout(() => {
        void this.check({ background: true }).finally(() => {
          if (!this.stopped()) loop(backoffMinutes(minutes, this.failures) * 60_000);
        });
      }, delay);
    };
    loop(this.status.checkedAt ? backoffMinutes(minutes, this.failures) * 60_000 : FIRST_CHECK_DELAY_MS);
  }

  /** Unsupported for good (not retryable): background checks stop. */
  private stopped(): boolean {
    return this.recoveryBlocked || !!this.watchedUpdate || (this.status.state === "unsupported" && !this.status.retryable);
  }

  /** The check in flight (setChannel waits for it before checking the new channel). */
  private checking: Promise<UpdateStatus> | null = null;

  check(opts: { background?: boolean } = {}): Promise<UpdateStatus> {
    if (opts.background && this.status.appArmorBlocked) return Promise.resolve(this.state());
    if (this.checking) return this.checking;
    const applying = this.busy;
    const run = this.checkOnce(opts);
    if (applying) return run;
    const tracked = run.finally(() => {
      if (this.checking === tracked) this.checking = null;
    });
    this.checking = tracked;
    return tracked;
  }

  private async checkOnce(opts: { background?: boolean }): Promise<UpdateStatus> {
    if (this.binary) return this.checkBinary(opts);
    const info = this.info;
    if (!info || this.busy || this.status.state === "updating" || this.status.state === "ready") return this.state();
    if (this.stopped()) return this.state();
    this.busy = true;
    const before = this.status.state;
    // A background re-check of an unreachable remote stays quiet (no 「检查中」 flicker).
    if (before !== "available" && !(opts.background && before === "unsupported")) this.set({ state: "checking" });
    const remote = this.remote;
    const channel = this.channel;
    try {
      try {
        await this.git([...(await this.fetchProxyArgs()), ...fetchArgs(remote, channel)]);
      } catch (error) {
        await this.unreachable(error, before);
        return this.state();
      }
      this.failures = 0;
      const head = (await this.git(["rev-parse", updateRef(remote, channel)])).trim();
      // Exported packages have a different Git identity from their private source tree. Never
      // classify an absent object as a genuine fork. The private mapping stays installation-local.
      const source = localSourceCommit(this.layout!, info) ?? info.commit;
      const comparable = await this.git(["cat-file", "-e", `${source}^{commit}`]).then(() => true, () => false);
      let latest: UpdateStatus["latest"] = null;
      if (!comparable || head !== source) {
        // Ahead: the usual update. Not on main at all (a release packaged by hand from another branch,
        // owner 2026-10-14: it then reported "up to date" forever): offer main too. A running build
        // newer than main (main is its ancestor) is never "updated" backwards — unless the owner switched
        // to this channel (the build was made for another one): then its head is offered as the switch.
        const ahead = comparable && await this.isAncestor(source, head);
        const offer = comparable ? updateOffer(ahead, !ahead && (await this.isAncestor(head, source)), builtChannel(info) !== channel) : "unknown";
        if (offer) {
          const [commit, committedAt, ...subject] = (await this.git(["log", "-1", "--format=%H%x09%cI%x09%s", head])).trim().split("\t");
          const count = ahead ? Number((await this.git(["rev-list", "--count", `${source}..${head}`])).trim()) || 1 : 0;
          latest = { commit: commit!, committedAt: committedAt!, subject: subject.join("\t"), count, sourceBuild: true,
            sourceComparison: comparable ? (ahead ? "ahead" : offer === "offMain" ? "diverged" : "switch") : "unknown",
            ...(!comparable && info.releasePage && info.version ? { installedReleaseVersion: info.version } : {}),
            ...(offer === "offMain" ? { offMain: true } : offer === "switch" ? { switchChannel: true } : {}) };
        }
      }
      if (channel !== this.channel) return this.state(); // switched meanwhile: setChannel checks again
      this.set({ state: latest ? "available" : "idle", latest, error: undefined, code: undefined, reason: undefined, retryable: undefined, checkedAt: new Date().toISOString(), appArmorBlocked: undefined });
    } catch (error) {
      // A failed background check is not worth a red button; keep what we knew and log it.
      this.log(`check failed: ${error instanceof Error ? error.message : String(error)}`);
      this.set({ state: before === "available" ? "available" : "idle", code: undefined, reason: undefined, retryable: undefined, checkedAt: new Date().toISOString() });
    } finally {
      this.busy = false;
      this.origin = null;
    }
    return this.state();
  }

  /**
   * The fetch failed: git missing → noGit (for good); a path remote that does not exist → for good;
   * anything else (network) → retryable, the background check backs off. An update already on offer
   * stays on offer (the remote may be back by the time the owner clicks). Resolves once the state is worded: the
   * check's promise holds the final status (it resolved while still "checking", the remote's state set afterwards).
   */
  private async unreachable(error: unknown, before: UpdateStatus["state"]): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const checkedAt = new Date().toISOString();
    const kind = fetchFailure(message, (error as NodeJS.ErrnoException)?.code);
    if (kind === "noGit") {
      this.log(`update check: git not found`);
      this.set({ state: "unsupported", code: "noGit", reason: "git not found", retryable: undefined, checkedAt });
      return;
    }
    if (kind === "channelMissing") {
      // The remote is fine; the channel's branch is not published yet (e.g. `release`). Quiet, checked
      // again at the normal interval (no backoff, no error), and nothing of the old offer stays.
      if (this.status.code !== "channelMissing") this.log(`update channel ${this.channel} has no branch on the update source yet`);
      this.failures = 0;
      this.set({ state: "unsupported", code: "channelMissing", reason: `no branch ${this.channel} on the update source`, retryable: true, latest: null, checkedAt });
      return;
    }
    this.failures++;
    if (this.failures === 1 || this.failures % 10 === 0) this.log(`update remote unreachable (${this.failures}x): ${message}`);
    if (before === "available") {
      this.set({ state: "available", checkedAt });
      return;
    }
    const url = await this.remoteUrl();
    const gone = url !== null && isPathRemote(url) && !existsSync(pathRemotePath(url));
    this.set({ state: "unsupported", code: "remoteUnreachable", reason: gone ? "the update source is a path that does not exist on this machine" : tail(message, 2), retryable: gone ? undefined : true, checkedAt });
    if (gone) this.schedule(this.minutes);
  }

  /**
   * Binary install: ask GitHub for the latest release; offer it when its version is newer than this
   * package's and it carries this platform's files. Unreachable / rate limited → quiet, retryable,
   * backing off like an unreachable git remote; no release yet → quiet `noRelease`.
   */
  private async checkBinary(opts: { background?: boolean }): Promise<UpdateStatus> {
    const b = this.binary!;
    if (this.busy || this.status.state === "updating" || this.status.state === "ready" || this.stopped()) return this.state();
    this.busy = true;
    const before = this.status.state;
    if (before !== "available" && !(opts.background && before === "unsupported")) this.set({ state: "checking" });
    const checkedAt = () => new Date().toISOString();
    try {
      const release = await b.client.latest();
      this.failures = 0;
      let latest: UpdateStatus["latest"] = null;
      if (isNewerVersion(release.version, b.version) && binaryReleaseAllowed(b.source, release.version)) {
        const assets = updateAssets(release, b.source.platform);
        if ("reason" in assets) {
          if (b.release?.tag !== release.tag) this.log(`release ${release.tag} not offered: ${assets.reason}`);
        } else {
          latest = { commit: "", committedAt: release.publishedAt ?? "", subject: release.name, count: 0, version: release.version };
        }
      }
      b.release = latest ? release : null;
      this.set({ state: latest ? "available" : "idle", latest, error: undefined, code: undefined, reason: undefined, retryable: undefined, checkedAt: checkedAt(), appArmorBlocked: undefined });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof ReleaseCheckError && error.kind === "noRelease") {
        if (this.status.code !== "noRelease") this.log(`update check: ${message}`);
        this.failures = 0;
        b.release = null;
        this.set({ state: "unsupported", code: "noRelease", reason: message, retryable: true, latest: null, checkedAt: checkedAt() });
      } else {
        this.failures++;
        if (this.failures === 1 || this.failures % 10 === 0) this.log(`update check failed (${this.failures}x): ${message}`);
        if (before === "available") this.set({ state: "available", checkedAt: checkedAt() });
        else this.set({ state: "unsupported", code: "remoteUnreachable", reason: tail(message, 2), retryable: true, checkedAt: checkedAt() });
      }
    } finally {
      this.busy = false;
    }
    return this.state();
  }

  /** Binary install: download, verify and unpack the release on offer, then switch and relaunch. */
  private async applyBinary(): Promise<UpdateStatus> {
    const b = this.binary!;
    const layout = this.layout;
    const release = b.release;
    if (!layout || !release || this.busy || this.status.state === "updating" || this.status.state === "ready") return this.state();
    this.busy = true;
    let step: UpdateStep = "switch";
    try {
      // Never backwards, even if the offer went stale.
      if (!isNewerVersion(release.version, b.version)) throw new Error(`release ${release.version} is not newer than ${b.version}`);
      // Let startup finish cloning the launcher before switching current.
      await this.maintaining?.catch(() => {});
      this.assertCanSwitch(layout);
      this.checkLauncherPolicy(layout, launcherSegments(process.platform, usesRenamedLauncher(release.version)));
      step = "download";
      this.set({ state: "updating", step, error: undefined, appArmorBlocked: undefined });
      this.log(`updating ${b.version} -> ${release.version} from github.com/${b.source.repo.owner}/${b.source.repo.repo}`);
      const dest = await installBinaryRelease({
        source: b.source,
        transport: this.transport(),
        release,
        baseDir: layout.baseDir,
        releasesDir: layout.releasesDir,
        suffix: MAC ? MAC_RELEASE_SUFFIX : "",
        onStep: (s) => {
          step = s;
          this.set({ step });
        },
        log: (text) => this.log(text),
      });
      step = "switch";
      this.set({ step });
      this.switchAndRelaunch(layout, dest.dir, dest.launcher, release.version);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(`update failed at ${step}: ${message}`);
      this.set({ state: "error", step, error: tail(message), appArmorBlocked: error instanceof AppArmorPolicyError ? true : undefined });
    } finally {
      this.busy = false;
    }
    return this.state();
  }

  private updateNet(): UpdateNet {
    const testProxy = this.binary?.source.testProxy;
    this.netInstance ??= this.options.updateNet ?? (testProxy ? undefined : this.options.downloadNet)
      ?? createUpdateNet({ contained: this.options.contained ?? (() => false), testProxy, proxy: this.options.proxy });
    return this.netInstance;
  }

  /** The binary updater's transport: the injected one (tests), else Chromium's (updateNet.ts). Also used
   *  for the known-issues list (knownIssues.ts): the same proxy-aware session. */
  transport(): Transport {
    if (this.options.transport) return this.options.transport;
    return (url, init) => this.updateNet().transport(url, init);
  }

  /**
   * git honours http.proxy / *_PROXY but not the OS proxy settings: for an http(s) remote with neither
   * set, pass the proxy Chromium resolves for it (`-c http.proxy=…`). ssh and path remotes: nothing.
   */
  private async fetchProxyArgs(): Promise<string[]> {
    try {
      const url = await this.remoteUrl();
      if (!url || !/^https?:\/\//i.test(url) || envHasProxy(process.env)) return [];
      if ((await this.git(["config", "--get", "http.proxy"]).catch(() => "")).trim()) return [];
      const args = gitProxyArgs(url, await this.updateNet().proxyFor(url));
      if (args.length) this.log(`git fetch uses the system proxy ${args[1]!.slice("http.proxy=".length)}`);
      return args;
    } catch {
      return [];
    }
  }

  /**
   * origin's URL, read once for a check or update and shared by its steps (the source line, the proxy
   * choice, the unreachable wording; the constructor's and setChannel's source line are read for the check
   * that follows): one `git remote get-url` instead of up to four. Dropped when the check / update ends, so
   * the next one sees an edited origin.
   */
  private origin: Promise<string | null> | null = null;

  /** The remote updates fetch from: the override, else origin's URL (null when unknown). */
  private remoteUrl(): Promise<string | null> {
    if (this.remote) return Promise.resolve(this.remote);
    this.origin ??= this.git(["remote", "get-url", "origin"]).then(
      (out) => out.trim() || null,
      () => null,
    );
    return this.origin;
  }

  async apply(): Promise<UpdateStatus> {
    if (this.recoveryBlocked || this.watchedUpdate) return this.state();
    if (this.binary) return this.applyBinary();
    const info = this.info;
    const layout = this.layout;
    if (!info || !layout || this.busy || this.status.state === "updating" || this.status.state === "ready") return this.state();
    this.busy = true;
    let step: UpdateStep = "switch";
    try {
      await this.maintaining?.catch(() => {});
      if (readPendingUpdate(layout)) throw new Error("finish recovering the previous update before starting another");
      step = "pull";
      this.set({ state: "updating", step, error: undefined, appArmorBlocked: undefined });
      // Only the install's own clone <base>/src gets its lockfile restored (or a half-written pull
      // discarded); a developer's tree is left alone.
      const ownClone = isOwnClone(realPath(info.sourceDir), { baseDir: realPath(layout.baseDir) }, WIN);
      await this.healInterruptedPull(layout, ownClone);
      const dirty = sourceDirtyCheck(await this.git(["status", "--porcelain", "--untracked-files=no"]), ownClone);
      if (dirty.state === "restore") {
        // Only the lockfile a previous install rewrote: put it back so the pull can proceed.
        this.log(`restoring ${dirty.files.join(", ")} rewritten by an earlier pnpm install`);
        await this.git(["checkout", "--", ...dirty.files]);
      }
      if (dirty.state === "dirty") throw new Error(`source checkout has uncommitted changes (${dirty.files.join(", ")}): ${info.sourceDir}`);
      const remote = this.remote;
      const channel = this.channel;
      const ref = updateRef(remote, channel);
      await this.git([...(await this.fetchProxyArgs()), ...fetchArgs(remote, channel)]);
      // Onto the channel branch at the fetched head (a channel switch changes branch; never drops commits).
      const headBranch = await this.git(["symbolic-ref", "--quiet", "--short", "HEAD"]).then((b) => b.trim() || null, () => null);
      const branchExists = await this.git(["show-ref", "--verify", "--quiet", `refs/heads/${channel}`]).then(() => true, () => false);
      const plan = checkoutPlan(channel, ref, { headBranch, branchExists, branchBehindRef: branchExists && (await this.isAncestor(`refs/heads/${channel}`, ref)) });
      if ("reason" in plan) throw new Error(`${plan.reason} (${info.sourceDir})`);
      // A pull cut short (disk full: git wrote part of the new commit's files and stopped) leaves HEAD
      // behind with those files dirty; the marker lets the next update recognise and discard them.
      this.writePullMarker(layout, {
        from: (await this.git(["rev-parse", "HEAD"])).trim(),
        to: (await this.git(["rev-parse", ref])).trim(),
        untracked: parsePorcelainZ(await this.git(["status", "--porcelain", "-z", "--untracked-files=all"])).filter((e) => e.code === "??").flatMap((e) => e.paths),
        at: new Date().toISOString(),
      });
      try {
        for (const args of plan) await this.git(args);
      } catch (error) {
        throw new Error(pullFailureMessage(error instanceof Error ? error.message : String(error)));
      }
      rmSync(this.pullMarkerPath(layout), { force: true });
      const commit = (await this.git(["rev-parse", "HEAD"])).trim();
      if (commit !== (await this.git(["rev-parse", ref])).trim()) throw new Error(`source checkout is not at the ${channel} head after the pull: ${info.sourceDir}`);
      const name = releaseName(commit, (n) => existsSync(join(layout.releasesDir, n)), MAC ? MAC_RELEASE_SUFFIX : "");
      const dest = join(layout.releasesDir, name);
      const steps = buildSteps(dest, channel);
      // pnpm / corepack / Electron's downloader reach the npm registry and GitHub: the system proxy too.
      this.buildProxyEnv = envHasProxy(process.env) ? {} : proxyEnv(await this.updateNet().proxyFor("https://registry.npmjs.org/"));
      if (Object.keys(this.buildProxyEnv).length) this.log(`build steps use the system proxy ${this.buildProxyEnv.HTTPS_PROXY}`);
      let tools: WindowsBuildTools | undefined;
      for (const s of ["install", "build", "package"] as const) {
        step = s;
        this.set({ step });
        if (WIN && s === "install") tools = await windowsBuildTools(info.nodeDir, process.env.PATH ?? "", this.options.registryPath);
        await this.run(steps[s].command, steps[s].args, join(info.sourceDir, steps[s].cwd), false, tools);
      }
      step = "switch";
      this.set({ step });
      const launchers = [false, true].map((renamed) => launcherSegments(process.platform, renamed))
        .filter((launcher) => existsSync(join(dest, ...launcher)));
      if (launchers.length !== 1) throw new Error(`expected one desktop launcher in ${dest}`);
      const launcher = launchers[0]!;
      const infoPath = MAC ? [launcher[0]!, "Contents", "Resources", "app", "package.json"] : ["resources", "app", "package.json"];
      const packageInfo = parseReleaseInfo(JSON.parse(readFileSync(join(dest, ...infoPath), "utf8")));
      if ("reason" in packageInfo) throw new Error(packageInfo.reason);
      this.switchAndRelaunch(layout, dest, launcher, packageInfo.version ?? "");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(`update failed at ${step}: ${message}`);
      this.set({ state: "error", step, error: tail(message), appArmorBlocked: error instanceof AppArmorPolicyError ? true : undefined });
    } finally {
      this.busy = false;
      this.origin = null;
    }
    return this.state();
  }

  private pullMarkerPath(layout: InstallLayout): string {
    return join(layout.baseDir, PULL_MARKER_FILE);
  }

  private writePullMarker(layout: InstallLayout, marker: PullMarker): void {
    writeFileAtomic(this.pullMarkerPath(layout), JSON.stringify(marker));
  }

  /**
   * An earlier update's pull was interrupted (its marker is still there): when HEAD is still where that
   * pull started and every dirty / untracked path is one the target commit changes (interruptedPullHeal),
   * discard them — `git reset --hard` plus removing exactly those untracked files, never a blanket clean —
   * so this update can pull again. Anything else is left alone (the dirty check then refuses as before).
   * Only the install's own clone; the marker goes once HEAD has moved on or the checkout is clean.
   */
  private async healInterruptedPull(layout: InstallLayout, ownClone: boolean): Promise<void> {
    const path = this.pullMarkerPath(layout);
    if (!existsSync(path)) return;
    let marker: PullMarker | null = null;
    try {
      marker = parsePullMarker(JSON.parse(readFileSync(path, "utf8")));
    } catch {
      // unreadable: dropped below
    }
    if (!marker || !ownClone) {
      this.log(`interrupted pull marker ignored (${marker ? "not the install's own clone" : "unreadable"})`);
      rmSync(path, { force: true });
      return;
    }
    const sourceDir = this.info!.sourceDir;
    const head = (await this.git(["rev-parse", "HEAD"])).trim();
    if (head !== marker.from) {
      // The pull went through (or the checkout was moved by hand): nothing to recover.
      rmSync(path, { force: true });
      return;
    }
    const porcelain = await this.git(["status", "--porcelain", "-z", "--untracked-files=all"]);
    if (!porcelain.replace(/\0/g, "").trim()) {
      rmSync(path, { force: true });
      return;
    }
    let changed: string[];
    try {
      changed = (await this.git(["diff", "--name-only", "-z", "--no-renames", marker.from, marker.to])).split("\0").filter(Boolean);
    } catch (error) {
      this.log(`interrupted pull ${marker.from.slice(0, 12)} -> ${marker.to.slice(0, 12)}: cannot list its files, not recovering: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const verdict = interruptedPullHeal(marker, head, porcelain, changed);
    if (!verdict.heal) {
      this.log(`interrupted pull ${marker.from.slice(0, 12)} -> ${marker.to.slice(0, 12)} left changes, not recovering: ${verdict.reason}`);
      return;
    }
    this.log(`recovering the interrupted pull ${marker.from.slice(0, 12)} -> ${marker.to.slice(0, 12)}: discarding ${verdict.dirty.join(", ")}`);
    await this.git(["reset", "--hard", "--quiet", "HEAD"]);
    for (const file of verdict.untracked) rmSync(join(sourceDir, ...file.split("/")), { force: true });
    rmSync(path, { force: true });
  }

  private assertCanSwitch(layout: InstallLayout): void {
    if (readPendingUpdate(layout)) throw new Error("finish recovering the previous update before starting another");
    const current = currentTarget(layout);
    if (!current || !samePath(current, layout.releaseDir)) {
      throw new Error(`restart this installation from ${layout.currentLink} before updating it`);
    }
  }

  private checkLauncherPolicy(from: InstallLayout, launcher: string[]): void {
    if (process.platform === "linux" && from.launcher[0] === "cutex" && launcher[0] === "tethys-une") {
      (this.options.appArmorPolicy ?? requireRenamedLauncherPolicy)(from.baseDir);
    }
  }

  private switchAndRelaunch(layout: InstallLayout, dest: string, launcher: string[], version: string): void {
    this.assertCanSwitch(layout);
    const from = { dir: layout.releaseDir, launcher: layout.launcher, version: this.releaseVersion };
    const to = { dir: dest, launcher, version };
    const previous = releaseLayout(layout, from, true);
    const next = releaseLayout(layout, to, true);
    this.checkLauncherPolicy(previous, launcher);
    const renamed = !samePath(from.launcher.join("/"), to.launcher.join("/"));
    const entries = renamed ? captureLauncherEntries(previous, next) : null;
    const pending = { id: randomUUID(), from, to, entries, phase: "switching" } satisfies PendingUpdate;
    writePendingUpdate(layout, pending, true);
    let path: string;
    try {
      path = this.finishSwitch(layout, pending);
    } catch (error) {
      this.rollbackUpdate(layout, pending, this.errorText(error));
      throw error;
    }
    this.set({ state: "ready" });
    this.restartUpdate(layout, pending, path, 2500);
  }

  private finishSwitch(layout: InstallLayout, pending: PendingUpdate): string {
    const from = releaseLayout(layout, pending.from);
    const to = releaseLayout(layout, pending.to, true);
    this.checkLauncherPolicy(from, to.launcher);
    pointCurrent(layout, pending, false);
    const path = this.relaunchPath(to, !!pending.entries);
    if (pending.entries) repairLauncherEntries(from, to, pending.to.version, pending.entries);
    writePendingUpdate(layout, { ...pending, phase: "launching" });
    this.log(`switched ${layout.currentLink} -> ${to.releaseDir}; relaunching ${path}`);
    return path;
  }

  /** Resume the installation journal before the primary process registers launch entries and starts services. */
  recoverLaunch(): boolean {
    this.recovering = true;
    try {
      return this.resumeJournal();
    } finally {
      this.recovering = false;
    }
  }

  private resumeJournal(): boolean {
    const layout = this.layout;
    if (!layout) return true;
    try {
      const journal = readPendingUpdate(layout);
      if (this.launcherPendingId && journal?.id !== this.launcherPendingId) {
        throw new Error("The macOS launcher update changed before recovery. Open the previous working launcher for this installation to recover the update.");
      }
      const pending = journal ?? this.adoptLegacyPending(layout);
      if (!pending) {
        if (this.binary) cleanBinaryLeftovers(layout.baseDir, layout.releasesDir);
        // Only with no record: a temporary file then belongs to no write in progress.
        if (!journal) cleanPendingTemps(layout.baseDir);
        return true;
      }
      const from = samePath(pending.from.dir, layout.releaseDir);
      const to = samePath(pending.to.dir, layout.releaseDir);
      if (!from && !to) throw new Error("another release is running while this installation has an unfinished update");
      if (pending.phase === "rollback" || pending.phase === "rolledBack") {
        return this.rollbackUpdate(layout, pending, pending.error ?? "startup was interrupted", true);
      }
      if (pending.phase === "confirmed") {
        this.assertCurrentRelease(layout, pending.to.dir);
        if (this.launcherPendingId && to) this.relaunchPath(releaseLayout(layout, pending.to, true), true);
        if (!to) {
          this.restartUpdate(layout, pending, this.relaunchPath(releaseLayout(layout, pending.to, true)));
          return false;
        }
        this.finishConfirmed(layout, pending);
        return true;
      }
      if (pending.phase === "starting" || (pending.phase === "launching" && from)) {
        return this.rollbackUpdate(layout, pending, "startup was interrupted", true);
      }
      if (pending.phase === "switching" || (pending.phase === "launching" && !!pending.entries)) {
        let path: string;
        try {
          path = this.finishSwitch(layout, pending);
        } catch (error) {
          return this.rollbackUpdate(layout, pending, this.errorText(error), true);
        }
        if (!to) {
          this.restartUpdate(layout, pending, path);
          return false;
        }
      }
      this.assertCurrentRelease(layout, pending.to.dir);
      const starting = { ...pending, phase: "starting" } as const;
      writePendingUpdate(layout, starting);
      this.watchedUpdate = starting;
    } catch (error) {
      this.recoveryError(error);
    }
    return true;
  }

  private assertCurrentRelease(layout: InstallLayout, expected: string): void {
    const current = currentTarget(layout);
    if (!current || !samePath(current, expected)) throw new Error(`the install link no longer points to ${expected}`);
  }

  private restartUpdate(layout: InstallLayout, pending: PendingUpdate, path: string, delay = 0): void {
    const report = this.runBeforeExit();
    const restart = () => {
      void report.then(async () => {
        try {
          if (pending.entries && pending.phase !== "confirmed" && pending.phase !== "rolledBack") {
            const guard = this.options.launchGuard ?? startUpdateLaunchGuard;
            await guard({
              journal: join(layout.baseDir, UPDATE_PENDING_FILE),
              id: pending.id,
              target: path,
              previous: join(pending.from.dir, ...pending.from.launcher),
              args: process.argv.slice(1),
            });
            this.cleanupForRelaunch();
            app.exit(0);
          } else {
            this.relaunchAndExit(path);
          }
        } catch (error) {
          if (pending.phase === "confirmed" || pending.phase === "rolledBack") {
            this.recoveryError(error);
          } else {
            this.rollbackUpdate(layout, pending, this.errorText(error));
          }
        }
      });
    };
    if (delay) setTimeout(restart, delay);
    else restart();
  }

  private rollbackUpdate(layout: InstallLayout, pending: PendingUpdate, why: string, startingUp = false): boolean {
    const rollback = { ...pending, phase: "rollback", error: why } as const;
    this.log(`restoring ${pending.from.dir} after update ${pending.id}: ${why}`);
    try {
      const from = releaseLayout(layout, pending.from, true);
      const to = releaseLayout(layout, pending.to);
      writePendingUpdate(layout, rollback);
      pointCurrent(layout, rollback, true);
      const path = this.relaunchPath(from, !!pending.entries);
      if (pending.entries) repairLauncherEntries(from, to, pending.to.version, pending.entries, true);
      const restored = { ...rollback, phase: "rolledBack" } as const;
      writePendingUpdate(layout, restored);
      const previousIsRunning = samePath(from.releaseDir, layout.releaseDir);
      if (pending.legacy || (previousIsRunning && !startingUp)) this.finishRollback(layout, restored);
      if (!previousIsRunning) {
        this.restartUpdate(layout, restored, path);
        return false;
      }
      if (pending.legacy) rmSync(this.legacyPendingPath(), { force: true });
      else if (startingUp) this.watchedUpdate = restored;
      this.set({ state: "error", step: "switch", error: `restored ${from.releaseDir}: ${why}` });
    } catch (error) {
      this.recoveryError(error);
    }
    return true;
  }

  watchLaunch(onRendererGone: (listener: () => void) => void): void {
    const layout = this.layout;
    if (!layout || this.watchedUpdate?.phase !== "starting") return;
    const rollback = (why: string) => {
      const pending = this.stopWatchingLaunch();
      if (pending) this.rollbackUpdate(layout, pending, why);
    };
    this.readyTimer = setTimeout(() => rollback("no UI after 25 s"), READY_TIMEOUT_MS);
    onRendererGone(() => rollback("renderer process gone"));
  }

  private stopWatchingLaunch(): PendingUpdate | null {
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    const pending = this.watchedUpdate;
    this.watchedUpdate = null;
    return pending;
  }

  private recoveryError(error: unknown): void {
    const message = this.errorText(error);
    this.recoveryBlocked = true;
    this.log(`update recovery needs attention: ${message}`);
    const appArmor = error instanceof AppArmorPolicyError;
    // A running switch resumes at the next start; a start that could not resume it needs the owner (update log).
    const manual = !appArmor && this.recovering;
    this.set({ state: "error", step: "switch", error: message, appArmorBlocked: appArmor ? true : undefined,
      restartToRecover: appArmor || manual ? undefined : true, manualRecovery: manual ? true : undefined });
  }

  /**
   * 退出并重开 (restartToRecover): exit this process completely (tray included: app.exit skips before-quit) and start
   * the release `current` points to, whose recoverLaunch resumes the journal. Electron starts the new process after
   * this one has exited, so the single-instance lock cannot hand the start back to it. The path is checked first: when
   * there is none to start, the failure needs the owner (manualRecovery) and this process keeps running.
   */
  async restartToRecover(): Promise<UpdateStatus> {
    const layout = this.layout;
    if (!layout || !this.recoveryBlocked || !this.status.restartToRecover || this.restarting) return this.state();
    let path: string;
    try {
      path = this.recoveryRelaunchPath(layout);
    } catch (error) {
      const message = this.errorText(error);
      this.log(`restart to resume the update is not possible: ${message}`);
      this.set({ restartToRecover: undefined, manualRecovery: true, error: tail(`${this.status.error ?? ""}\n${message}`.trim()) });
      return this.state();
    }
    this.restarting = true;
    this.log(`restarting through ${path} to resume the update`);
    this.set({ state: "ready" });
    await this.runBeforeExit();
    this.relaunchAndExit(path);
    return this.state();
  }

  /** The launcher of the release `current` points to, from the journal (or this release's name without one). */
  private recoveryRelaunchPath(layout: InstallLayout): string {
    const current = currentTarget(layout);
    if (!current) throw new Error(`${layout.currentLink} is missing`);
    const pending = readPendingUpdate(layout);
    if (!pending) {
      const path = join(layout.currentLink, ...layout.launcher);
      if (!existsSync(path)) throw new Error(`no launcher at ${path}`);
      return path;
    }
    const release = [pending.to, pending.from].find((r) => samePath(r.dir, current));
    if (!release) throw new Error(`${layout.currentLink} points to neither release of update ${pending.id}`);
    return this.relaunchPath(releaseLayout(layout, release, true));
  }

  private finishRollback(layout: InstallLayout, pending: PendingUpdate): void {
    this.assertCurrentRelease(layout, pending.from.dir);
    if (pending.entries) finalizeLauncherEntries(releaseLayout(layout, pending.from, true), releaseLayout(layout, pending.to), pending.entries, true);
    clearPendingUpdate(layout);
    this.previousRelease = pending.to.dir;
  }

  private errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private relaunchAndExit(relaunchPath: string): void {
    this.cleanupForRelaunch();
    app.relaunch({ execPath: relaunchPath, args: process.argv.slice(1) });
    app.exit(0);
  }

  private cleanupForRelaunch(): void {
    try {
      this.beforeRelaunch?.();
    } catch {
      // The updater can still restart if a cleanup hook fails.
    }
  }

  /** beforeExit, never rejecting. */
  private runBeforeExit(): Promise<void> {
    try {
      return (this.beforeExit?.() ?? Promise.resolve()).catch(() => undefined);
    } catch {
      return Promise.resolve();
    }
  }

  /** A consumer migrating data out of old releases may finish before archive/delete moves them. */
  beforeMaintenance?: () => Promise<void>;

  private async canDeleteOld(): Promise<boolean> {
    try {
      await this.beforeMaintenance?.();
      return true;
    } catch (error) {
      this.log(`old releases: keeping originals: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /** The renderer committed its first frame: a pending update is good; old releases are tidied up. */
  confirmReady(): void {
    const pending = this.stopWatchingLaunch();
    const layout = this.layout;
    if (pending && layout) {
      try {
        if (pending.phase === "rolledBack") {
          this.finishRollback(layout, pending);
        } else {
          this.assertCurrentRelease(layout, pending.to.dir);
          const confirmed = { ...pending, phase: "confirmed" } as const;
          writePendingUpdate(layout, confirmed);
          this.finishConfirmed(layout, confirmed);
        }
        this.schedule(this.minutes);
      } catch (error) {
        this.recoveryError(error);
      }
    }
    if (!this.maintenanceScheduled && this.maintenance && !this.recoveryBlocked) {
      this.maintenanceScheduled = true;
      // The release we came from (when this start follows an update) is the one to keep for rollback.
      setTimeout(() => void this.maintain(this.previousRelease), MAINTENANCE_DELAY_MS).unref();
    }
  }

  private finishConfirmed(layout: InstallLayout, pending: PendingUpdate): void {
    const from = releaseLayout(layout, pending.from);
    const to = releaseLayout(layout, pending.to, true);
    if (pending.entries) finalizeLauncherEntries(from, to, pending.entries);
    if (pending.legacy) rmSync(this.legacyPendingPath(), { force: true });
    clearPendingUpdate(layout);
    this.previousRelease = from.releaseDir;
    this.log(`release ${to.releaseDir} started fine (update ${pending.id})`);
  }

  /**
   * Housekeeping after a good start: macOS launcher clone on current, old releases moved to
   * old-releases/, archived ones older than 30 days deleted. Refresh an existing size on change.
   */
  private maintain(previous: string | null): Promise<void> {
    const m = this.maintenance;
    // Not while an update builds / switches (it relaunches; the next start tidies up). A check may run.
    if (this.quitting || !m || this.busy || this.recoveryBlocked || this.watchedUpdate ||
        this.status.state === "updating" || this.status.state === "ready") return Promise.resolve();
    return this.serialized(async () => {
      if (this.quitting) return;
      if (MAC && this.layout) {
        try {
          await m.syncLauncherAtStartup();
        } catch (error) {
          this.log(`launcher sync failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (this.quitting) return;
      const canDelete = await this.canDeleteOld();
      if (this.quitting) return;
      try {
        m.archive(previous);
      } catch (error) {
        this.log(`old releases: archive failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (canDelete) await m.deleteOld(false);
      if (!canDelete || this.status.oldReleases) await this.measureOld();
    });
  }

  stopLauncherAtQuit(): Promise<void> | null {
    this.quitting = true;
    return this.maintenance?.stopLauncherAtQuit() ?? null;
  }

  /** Defer the recursive walk until Settings opens. Reuse the first result across windows. */
  requestOldReleases(): Promise<void> {
    return this.serialized(async () => {
      if (!this.status.oldReleases) await this.measureOld();
    }, true);
  }

  /** Settings → 更新与诊断 → 删除旧版本: delete everything in old-releases/ now. */
  async deleteOldReleases(): Promise<UpdateStatus> {
    const m = this.maintenance;
    if (!m) throw new Error("this install has no old releases");
    await this.serialized(async () => {
      if (!await this.canDeleteOld()) throw new Error(OLD_RELEASE_RESOURCES_PENDING);
      let deleted = false;
      try {
        const { failed } = await m.deleteOld(true);
        if (failed.length) throw new Error("some old versions could not be removed");
        deleted = true;
      } finally {
        // A failed refresh has its own status and must neither mask nor manufacture a deletion failure.
        await this.measureOld(!deleted).catch(() => {});
      }
    }, true);
    return this.state();
  }

  private async measureOld(deleteFailed = this.status.oldReleasesIssue?.deleteFailed ?? false): Promise<void> {
    const m = this.maintenance;
    if (!m) return;
    let summary;
    try {
      summary = await m.measure();
    } catch (error) {
      const raw = (error as NodeJS.ErrnoException | null)?.code;
      const code = typeof raw === "string" && /^E[A-Z0-9_]{1,39}$/.test(raw) ? raw : undefined;
      this.set({ oldReleases: undefined, oldReleasesIssue: { code, deleteFailed } });
      throw error;
    }
    this.set({ oldReleases: { ...summary, autoDeleteDays: OLD_RELEASE_MAX_AGE_DAYS, dir: m.oldReleasesDir }, oldReleasesIssue: undefined });
  }

  private serialized(task: () => Promise<void>, reportFailure = false): Promise<void> {
    const run = (this.maintaining ?? Promise.resolve()).then(task, task).catch((error: unknown) => {
      this.log(`old releases: ${error instanceof Error ? error.message : String(error)}`);
      if (reportFailure) throw error;
    });
    this.maintaining = run;
    return run;
  }

  /**
   * The executable to relaunch after `current` moved: on macOS the launcher clone (refreshed onto the
   * new current first) when this install has one, so the Dock keeps one icon; else `current`'s.
   */
  private relaunchPath(layout: InstallLayout, migrating = false): string {
    const viaCurrent = join(layout.currentLink, ...layout.launcher);
    if (!MAC || !this.maintenance) return viaCurrent;
    try {
      const result = this.maintenance.syncLauncher(layout);
      if (result && (result.action === "created" || result.action === "refreshed" || result.action === "current")) return join(result.launcher, ...layout.launcher.slice(1));
      if (migrating && (result || this.maintenance.launcherDir())) {
        throw new Error(`could not prepare macOS launcher for ${layout.releaseDir}${result ? ` (${result.action})` : ""}`);
      }
    } catch (error) {
      if (migrating) throw error;
      this.log(`launcher sync failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return viaCurrent;
  }

  private legacyPendingPath(): string {
    return join(app.getPath("userData"), UPDATE_PENDING_FILE);
  }

  /** Old desktop builds wrote a userData record after switching. Claim it only from its target. */
  private adoptLegacyPending(layout: InstallLayout): PendingUpdate | null {
    const text = readText(this.legacyPendingPath());
    if (!text) return null;
    let legacy: { from?: string; to?: string } | null;
    try {
      legacy = JSON.parse(text) as { from?: string; to?: string } | null;
    } catch {
      return null;
    }
    if (!legacy || typeof legacy.from !== "string" || typeof legacy.to !== "string" || !samePath(layout.releaseDir, legacy.to)) return null;
    this.assertCurrentRelease(layout, legacy.to);
    const from = { dir: legacy.from, launcher: layout.launcher, version: "" };
    const to = { dir: legacy.to, launcher: layout.launcher, version: this.releaseVersion };
    releaseLayout(layout, from, true);
    releaseLayout(layout, to, true);
    if (samePath(from.dir, to.dir)) return null;
    const pending = { id: randomUUID(), from, to, entries: null, phase: "launching", legacy: true } as const;
    writePendingUpdate(layout, pending, true);
    return pending;
  }

  private set(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch };
    this.emit(this.state());
  }

  private async isAncestor(a: string, b: string): Promise<boolean> {
    try {
      await this.git(["merge-base", "--is-ancestor", a, b]);
      return true;
    } catch {
      return false;
    }
  }

  private git(args: string[]): Promise<string> {
    return this.run("git", ["-C", this.info!.sourceDir, ...args], this.info!.sourceDir, true);
  }

  /** Run a command; resolve stdout, reject with the output tail. Never shows a console window. */
  private run(command: string, args: string[], cwd: string, quiet = false, tools?: WindowsBuildTools): Promise<string> {
    const info = this.info!;
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("ELECTRON_")) delete env[key];
    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
    // The builder's node when it exists here (a release built on this machine), else PATH's.
    if (tools) env[pathKey] = tools.path;
    else if (!WIN && info.nodeDir && existsSync(info.nodeDir)) env[pathKey] = `${info.nodeDir}:${env[pathKey] ?? ""}`;
    env.COREPACK_ENABLE_DOWNLOAD_PROMPT = "0";
    // No "Update available 10 → 12" banner: the pinned pnpm (packageManager) is the one to use.
    env.npm_config_update_notifier = "false";
    Object.assign(env, this.buildProxyEnv);
    env.GIT_TERMINAL_PROMPT = "0";
    env.GIT_SSH_COMMAND ??= "ssh -o BatchMode=yes";
    // macOS: sign the next release with the identity this one was signed with (package-portable.mjs).
    if (info.codesignIdentity && desktopEnv(env, "CODESIGN_IDENTITY") === undefined) {
      env.CUTEX_DESKTOP_CODESIGN_IDENTITY = info.codesignIdentity;
    }
    if (!quiet) this.log(`$ ${command} ${args.join(" ")}  (in ${cwd})`);
    // No shell: arguments (e.g. a release path under a profile with a space) stay whole. corepack is a
    // .cmd shim on Windows: run its JS entry with node instead (spawnPlan).
    const plan = spawnPlan(command, args, WIN, tools?.entry ?? null);
    if ("reason" in plan) return Promise.reject(new Error(plan.reason));
    return new Promise((resolve, reject) => {
      const child = spawn(tools && plan.command === "node" ? tools.node : plan.command, plan.args, { cwd, env, shell: plan.shell, windowsHide: true });
      let out = "";
      let err = "";
      child.stdout.on("data", (d: Buffer) => (out += d.toString()));
      child.stderr.on("data", (d: Buffer) => (err += d.toString()));
      child.on("error", (e) => reject(e));
      child.on("close", (code) => {
        // A step that worked logs its tail; one that failed, everything (update.log rotates: rotateUpdateLog).
        if (!quiet) this.log(code === 0 ? tail(out + err, 40) : out + err);
        if (code === 0) resolve(out);
        else reject(new Error(`${command} ${args.slice(0, 3).join(" ")} exited ${code}\n${tail(err || out)}`));
      });
    });
  }

  private log(text: string): void {
    try {
      const file = updateLogPath(app.getPath("userData"));
      rotateUpdateLog(file);
      appendFileSync(file, `[${new Date().toISOString()}] ${text}\n`);
    } catch {
      // logging is best effort
    }
  }
}

/**
 * Where a release package installed in the releases layout updates from, or why it cannot update itself:
 * the `release` channel only, Linux / Windows x64 or macOS arm64 / x64, a github.com release page, a
 * semver package version. (A macOS Cutex.app copied by hand outside the layout never gets here: it has
 * no layout, so it keeps the Releases-page link.)
 *
 * Packages built with `--update-test-hooks` (local end-to-end tests, never CI) honour
 * CUTEX_DESKTOP_UPDATE_TEST_API (a loopback http://127.0.0.1:<port> standing in for both api.github.com and
 * github.com), CUTEX_DESKTOP_UPDATE_TEST_PUBKEY (one more trusted minisign key) and
 * CUTEX_DESKTOP_UPDATE_TEST_PROXY (a loopback http proxy replacing the system proxy, loopback not
 * bypassed). Any other package ignores all three.
 */
export function binarySource(info: ReleaseInfo, channel: string, env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, arch: string = process.arch): BinarySource | { reason: string } {
  if (channel !== "release") return { reason: `binary updates follow the release channel only (this install follows ${channel})` };
  const releasePlatformName = releasePlatform(platform, arch);
  if (!releasePlatformName) return { reason: `no release packages for ${platform}-${arch}` };
  const repo = githubRepoOf(info.releasePage);
  if (!repo) return { reason: "the release page is not a github.com repository" };
  if (!info.version || !parseVersion(info.version)) return { reason: "the package records no version" };
  const source: BinarySource = { repo, platform: releasePlatformName, apiBase: GITHUB_API, downloadBase: GITHUB_WEB, extraOrigins: [], keys: [...releaseKeyring()], testProxy: null };
  if (info.updateTestHooks) {
    const api = desktopEnv(env, "UPDATE_TEST_API");
    if (api && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(api)) Object.assign(source, { apiBase: api, downloadBase: api, extraOrigins: [api] });
    const proxy = desktopEnv(env, "UPDATE_TEST_PROXY");
    if (proxy && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(proxy)) source.testProxy = proxy;
    const key = desktopEnv(env, "UPDATE_TEST_PUBKEY");
    if (key) {
      try {
        source.keys.push(parsePublicKey(key));
      } catch {
        // not a key: ignored
      }
    }
  }
  return source;
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

export function realExecPath(): string {
  try {
    return realpathSync(process.execPath);
  } catch {
    return process.execPath;
  }
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/[\\/]+$/, "").replace(/\\/g, "/");
  return WIN ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

/** A small text file's content, or null when it cannot be read. */
function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

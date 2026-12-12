import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { app, shell } from "electron";
import { APP_ICON_BUILD_SIZES, APP_ICON_STYLES } from "../shared/appIcons";
import { CHANNEL_FILE, installLayout, PULL_MARKER_FILE, type InstallLayout } from "../shared/update";
import { UNINSTALL_SCHEMA, type UninstallIssue, type UninstallPath, type UninstallPreview,
  type UninstallResult, type UninstallSelection, type UninstallService } from "../shared/uninstall";
import { launcherSpec, startMenuShortcutPath, targetsInstall, taskbarPinDir } from "../shared/winShortcuts";
import { errorFields, logError } from "./errorLog";
import { DESKTOP_ENTRY_FILE, desktopIconName, entryLaunchesInstall } from "./linuxDesktopEntry";
import { realExecPath } from "./updater";
import powershellWorker from "./uninstallWorker.ps1?raw";
import bashWorker from "./uninstallWorker.sh?raw";

const command = promisify(execFile);
const PREVIEW_LIFETIME = 5 * 60_000;
const DESKTOP_ENTRIES = new Set(["current", "releases", "old-releases", CHANNEL_FILE, PULL_MARKER_FILE, "apparmor-cutex-desktop"]);
const OPTION_KEYS = ["removeBackend", "removeDesktopData", "removeBackendData"] as const;
const BACKEND_TIMEOUT = 120_000;

type Target = {
  path: string;
  dev: string;
  ino: string;
  created: number;
  directory: boolean;
  link: boolean;
};
type CleanupTarget = Target & { row: UninstallPath };
type Backend = { exe: string; planId: string; paths: UninstallPath[]; services: UninstallService[]; issues: UninstallIssue[] };
type Plan = {
  base?: Target;
  targets: CleanupTarget[];
  backend?: Backend;
  registryKey?: string;
  dataHome?: string;
  view: UninstallPreview;
  fingerprint: string;
};

const problem = (code: UninstallIssue["code"], area: UninstallIssue["area"], detail: string, blocking: boolean): UninstallIssue =>
  ({ code, area, detail, blocking });
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const result = (status: "blocked" | "failed", issue: UninstallIssue, receiptPath?: string): UninstallResult =>
  ({ status, issues: [issue], ...(receiptPath ? { receiptPath } : {}) });

function platformLayout(): InstallLayout | undefined {
  if (!app.isPackaged || !["win32", "linux"].includes(process.platform)) return undefined;
  const layout = installLayout(realExecPath(), process.platform === "win32" ? "\\" : "/");
  return "reason" in layout ? undefined : layout;
}

function pathKey(path: string): string {
  const value = normalize(path);
  return process.platform === "win32" ? value.toLowerCase() : value;
}
function inside(path: string, root: string): boolean {
  const rest = relative(pathKey(root), pathKey(path));
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
}
function overlaps(a: string, b: string): boolean {
  return inside(a, b) || inside(b, a);
}

async function inspect(path: string): Promise<Target | undefined> {
  const parent = dirname(path);
  if (!isAbsolute(path) || parent === path) throw new Error(`Invalid removal path: ${path}`);
  try {
    const info = await lstat(path, { bigint: true });
    if (pathKey(await realpath(parent)) !== pathKey(parent)) throw new Error(`Linked parent: ${parent}`);
    return { path, dev: String(info.dev), ino: String(info.ino), created: Number(info.birthtimeMs), directory: info.isDirectory(), link: info.isSymbolicLink() };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

async function estimateBytes(root: string): Promise<number | null> {
  const pending = [root];
  let bytes = 0;
  let visited = 0;
  while (pending.length) {
    const path = pending.pop()!;
    try {
      const entry = await lstat(path);
      if (++visited > 100_000) return null;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        for (const name of await readdir(path)) pending.push(join(path, name));
      } else {
        bytes += entry.size;
      }
    } catch { return null; }
  }
  return bytes;
}

function appDataRoot(): string | undefined {
  const scratch = process.env.CUTEX_DESKTOP_SHORTCUT_ROOT;
  if (scratch) return resolve(scratch);
  if (process.env.CUTEX_DESKTOP_USER_DATA || process.env.CUTEX_DESKTOP_MULTI_INSTANCE === "1") return undefined;
  return process.platform === "win32" ? process.env.APPDATA
    : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
}

export function windowsUninstallKey(base: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (process.platform !== "win32" || !env.APPDATA || env.CUTEX_DESKTOP_SHORTCUT_ROOT
      || env.CUTEX_DESKTOP_USER_DATA || env.CUTEX_DESKTOP_MULTI_INSTANCE === "1") return undefined;
  const key = createHash("sha256").update(pathKey(base)).digest("hex").slice(0, 20);
  return `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Cutex.${key}`;
}

function localBackendBase(): string | undefined {
  if (process.env.CUTEX_DESKTOP_USER_DATA || process.env.CUTEX_DESKTOP_MULTI_INSTANCE) {
    return process.env.CUTEX_DESKTOP_UNINSTALL_BACKEND_BASE;
  }
  return process.platform === "win32" ? process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "cutex")
    : join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "cutex");
}

export function uninstallRegistryValues(layout: InstallLayout, version: string) {
  const launcher = launcherSpec(layout);
  return {
    DisplayName: "Cutex", DisplayVersion: version, Publisher: "Cutex",
    InstallLocation: layout.baseDir, DisplayIcon: `${launcher.target},0`,
    UninstallString: `"${launcher.target}" --uninstall`,
  };
}

export function changedUninstallRegistryValues(desired: Record<string, string>, observed: string): [string, string][] {
  const values = new Map<string, string>();
  for (const line of observed.split(/\r?\n/)) {
    const [, name, value] = /^\s+(\S+)\s+REG_SZ\s+(.*)$/.exec(line) ?? [];
    if (name && value !== undefined) values.set(name.toLowerCase(), value);
  }
  return Object.entries(desired).filter(([name, value]) => values.get(name.toLowerCase()) !== value);
}

export async function registerWindowsUninstall(): Promise<void> {
  if (process.platform !== "win32") return;
  const layout = platformLayout();
  const key = layout && windowsUninstallKey(layout.baseDir);
  if (!layout || !key) return;
  try {
    const path = realExecPath();
    const current = await realpath(join(layout.currentLink, ...layout.launcher));
    if (pathKey(current) !== pathKey(path)) return;
    const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
    const currentValues = await command(exe, ["QUERY", key], { windowsHide: true, timeout: 10_000 })
      .then(({ stdout }) => stdout, (error: unknown) => {
        if ((error as { code?: unknown }).code === 1) return "";
        throw error;
      });
    const retryScript = /^\s*UninstallString\s+REG_SZ\s+.* -File "([^"]+)"\s*$/im.exec(currentValues)?.[1];
    if (retryScript && basename(retryScript) === "uninstall.ps1"
        && inside(retryScript, join(app.getPath("appData"), "Cutex Uninstall"))
        && await lstat(retryScript).then((file) => file.isFile(), () => false)) return;
    for (const [name, value] of changedUninstallRegistryValues(uninstallRegistryValues(layout, app.getVersion()), currentValues)) {
      await command(exe, ["ADD", key, "/v", name, "/t", "REG_SZ", "/d", value, "/f"], { windowsHide: true, timeout: 10_000 });
    }
  } catch (error) {
    logError({ source: "uninstall", method: "registration", ...errorFields(error) });
  }
}

export function blockedByRetainedPath(target: string, retained: readonly string[]): string | undefined {
  return retained.find((path) => inside(path, target));
}

async function readBackend(): Promise<Backend | undefined> {
  // Side instances may only call an explicitly bound private backend.
  const base = localBackendBase();
  if (!base || !isAbsolute(base)) return undefined;
  const install = await inspect(join(base, "install.json"));
  if (!install || install.link || install.directory) return undefined;
  const record = JSON.parse(await readFile(install.path, "utf8"));
  if (record.schema !== "cutex/install/v1" || record.os !== (process.platform === "win32" ? "windows" : "linux")) return undefined;
  const exe = join(base, process.platform === "win32" ? "bin/cutex.exe" : "current/cutex");
  const actual = await realpath(exe);
  if (!inside(actual, base) || basename(actual) !== (process.platform === "win32" ? "cutex.exe" : "cutex")) return undefined;
  const output = await runBackend(exe, ["--dry-run", "--json"]);
  if (!output || output.schema !== UNINSTALL_SCHEMA || output.scope !== "local" || !Array.isArray(output.paths)
      || !Array.isArray(output.services) || !Array.isArray(output.issues)) throw new Error("Unsupported backend uninstall response");
  return { exe, planId: typeof output.planId === "string" ? output.planId : "",
    paths: output.paths, services: output.services, issues: output.issues };
}

async function runBackend(exe: string, args: string[]) {
  const env = { ...process.env };
  delete env.CUTEX_INSTALL_BASE;
  delete env.CUTEX_HOME;
  if (process.env.CUTEX_DESKTOP_USER_DATA || process.env.CUTEX_DESKTOP_MULTI_INSTANCE) {
    const home = process.env.CUTEX_DESKTOP_HOME;
    if (!home || !isAbsolute(home)) throw new Error("No isolated backend home");
    env.HOME = home;
    env.CUTEX_TEST_PRIVATE_HOME = home;
  }
  const { stdout } = await command(exe, ["uninstall", ...args], { timeout: BACKEND_TIMEOUT, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env });
  return JSON.parse(stdout);
}

async function collectPlan(): Promise<Plan> {
  const view: UninstallPreview = { schema: UNINSTALL_SCHEMA, previewId: "", scope: "local", remoteHostsAffected: false,
    paths: [], services: [], issues: [], defaults: { removeBackend: false, removeBackendData: false, removeDesktopData: false } };
  const plan: Plan = { view, targets: [], fingerprint: "" };
  const layout = platformLayout();
  if (!layout) {
    const supported = ["win32", "linux"].includes(process.platform);
    view.issues.push(problem(supported ? "notPortable" : "unsupportedPlatform", "desktop",
      supported ? "This desktop process is not a packaged portable install." : "Use manual removal on this platform.", true));
    return plan;
  }
  plan.base = await inspect(layout.baseDir);
  const current = await inspect(layout.currentLink);
  const launcher = await realpath(join(layout.currentLink, ...layout.launcher));
  if (!plan.base?.directory || plan.base.link || !current?.link || !inside(launcher, layout.releasesDir)
      || pathKey(launcher) !== pathKey(realExecPath()) || inside(homedir(), layout.baseDir)) {
    view.issues.push(problem("notPortable", "desktop", "The active desktop installation could not be verified.", true));
    return plan;
  }
  const data = app.getPath("userData");
  try {
    plan.backend = await readBackend();
  } catch (error) {
    logError({ source: "uninstall", method: "backendPreview", ...errorFields(error) });
  }
  if (!plan.backend) {
    view.issues.push(problem("backendUnavailable", "backend", "A supported managed local backend was not found. Backend files are preserved.", false));
    const backendBase = localBackendBase();
    if (backendBase && await lstat(backendBase).catch(() => null)) {
      view.paths.push({ kind: "backendInstall", path: backendBase, bytes: null, disposition: "keep" });
    }
    const backendHome = process.env.CUTEX_DESKTOP_HOME || join(homedir(), ".cutex");
    if (await lstat(backendHome).catch(() => null)) {
      view.paths.push({ kind: "backendData", path: backendHome, bytes: null, disposition: "keep" });
    }
  } else {
    view.paths.push(...plan.backend.paths);
    view.services.push(...plan.backend.services);
    view.issues.push(...plan.backend.issues);
    view.defaults.removeBackend = !!plan.backend.planId && !plan.backend.issues.some((issue) => issue.blocking);
  }
  const protectedPaths = view.paths.filter((path) => path.disposition === "keep").map((path) => path.path);
  const add = async (pathname: string, kind: UninstallPath["kind"], option?: UninstallPath["option"]) => {
    const entry = await inspect(pathname);
    if (!entry) return;
    const conflict = blockedByRetainedPath(pathname, protectedPaths);
    const otherUnsafe = option === "removeDesktopData" && (entry.link || !entry.directory
      || inside(layout.baseDir, pathname) || inside(homedir(), pathname)
      || view.paths.some((row) => row.kind.startsWith("backend") && overlaps(pathname, row.path)));
    const disposition = conflict || otherUnsafe ? "keep" : option ? "optional" : "remove";
    const row: UninstallPath = { kind, path: pathname, bytes: disposition === "keep" ? null : await estimateBytes(pathname),
      disposition, ...(option && disposition !== "keep" ? { option } : {}) };
    view.paths.push(row);
    if (disposition === "keep") {
      view.issues.push(problem("protectedPathOverlap", "desktop", conflict ?? pathname, !option));
    } else {
      plan.targets.push({ ...entry, row });
    }
  };
  for (const name of (await readdir(layout.baseDir)).sort()) {
    const path = join(layout.baseDir, name);
    if (DESKTOP_ENTRIES.has(name) && !inside(data, path)) await add(path, "desktopInstall");
    else view.paths.push({ kind: "other", path, bytes: null, disposition: "keep" });
  }
  await add(data, "desktopData", "removeDesktopData");

  const location = appDataRoot();
  if (process.platform === "win32" && location) {
    const desktop = process.env.CUTEX_DESKTOP_SHORTCUT_ROOT ? join(location, "Desktop") : app.getPath("desktop");
    const links = [startMenuShortcutPath(location)];
    for (const dir of [desktop, taskbarPinDir(location)]) {
      const names = await readdir(dir).catch(() => []);
      links.push(...names.filter((name) => name.toLowerCase().endsWith(".lnk")).sort().map((name) => join(dir, name)));
    }
    for (const path of links) {
      let ours = false;
      try { ours = targetsInstall(shell.readShortcutLink(path).target, layout); } catch { /* absent or unreadable */ }
      if (ours) await add(path, "shortcut");
    }
    plan.registryKey = windowsUninstallKey(layout.baseDir);
    if (plan.registryKey) view.paths.push({ kind: "other", path: plan.registryKey, bytes: null, disposition: "remove" });
  } else if (process.platform === "linux" && location) {
    const entry = join(location, "applications", DESKTOP_ENTRY_FILE);
    const text = await readFile(entry, "utf8").catch(() => "");
    if (entryLaunchesInstall(text, layout)) {
      plan.dataHome = location;
      for (const size of APP_ICON_BUILD_SIZES) for (const style of APP_ICON_STYLES) {
        await add(join(location, "icons", "hicolor", `${size}x${size}`, "apps", `${desktopIconName(style.id)}.png`), "icon");
      }
      await add(entry, "desktopEntry");
    }
  }
  plan.fingerprint = JSON.stringify({ base: plan.base,
    targets: plan.targets.map(({ row, ...target }) => ({ ...target, option: row.option })),
    backendId: plan.backend?.planId, issues: view.issues, current, launcher });
  return plan;
}

export function parseUninstallSelection(input: unknown): UninstallSelection | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const value = input as UninstallSelection;
  const keys = Object.keys(value);
  if (keys.length !== OPTION_KEYS.length + 1 || !keys.includes("previewId") || typeof value.previewId !== "string"
      || OPTION_KEYS.some((key) => !keys.includes(key) || typeof value[key] !== "boolean")
      || (value.removeBackendData && !value.removeBackend)) return undefined;
  return value;
}

export class DesktopUninstall {
  private previewed?: { sender: number; validUntil: number; plan: Plan };
  private executing = false;

  constructor(private readonly updateBusy: () => boolean, private readonly quit: () => void) {}

  async preview(sender: number): Promise<UninstallPreview> {
    let plan: Plan;
    try { plan = await collectPlan(); }
    catch (error) {
      return { schema: UNINSTALL_SCHEMA, previewId: "", scope: "local", remoteHostsAffected: false, paths: [], services: [],
        issues: [problem("permissionDenied", "desktop", errorText(error), true)],
        defaults: { removeBackend: false, removeDesktopData: false, removeBackendData: false } };
    }
    if (this.updateBusy()) plan.view.issues.push(problem("serviceBusy", "desktop", "Wait for the desktop update to finish, then preview again.", true));
    plan.view.previewId = randomUUID();
    this.previewed = { sender, validUntil: Date.now() + PREVIEW_LIFETIME, plan };
    return plan.view;
  }

  async execute(sender: number, raw: unknown): Promise<UninstallResult> {
    const selection = parseUninstallSelection(raw);
    if (!selection) return result("blocked", problem("invalidRequest", "desktop", "Invalid uninstall selection", true));
    if (this.executing) return result("blocked", problem("alreadyRunning", "desktop", "An uninstall is already running", true));
    const previous = this.previewed;
    if (!previous || previous.sender !== sender || previous.validUntil < Date.now() || previous.plan.view.previewId !== selection.previewId) {
      return result("blocked", problem("installationChanged", "desktop", "Preview the uninstall again", true));
    }
    if (this.updateBusy()) return result("blocked", problem("serviceBusy", "desktop", "Wait for the desktop update to finish", true));
    this.executing = true;
    let scheduled = false;
    try {
      const plan = await collectPlan();
      if (plan.fingerprint !== previous.plan.fingerprint) {
        return result("blocked", problem("installationChanged", "desktop", "Preview the uninstall again", true));
      }
      const blockers = plan.view.issues.filter((issue) => issue.blocking && (issue.area === "desktop" || selection.removeBackend));
      if (blockers.length) return { status: "blocked", issues: blockers };
      if (!plan.base) return result("blocked", problem("notPortable", "desktop", "The active desktop installation could not be verified", true));
      if (selection.removeDesktopData && !plan.targets.some(({ row }) => row.option === "removeDesktopData")) {
        return result("blocked", problem("protectedPathOverlap", "desktop", "Desktop data could not be verified for removal", true));
      }
      if (selection.removeBackend && !plan.view.defaults.removeBackend) {
        return result("blocked", problem("backendUnavailable", "backend", "This local backend will be kept", true));
      }
      if (selection.removeBackendData && !plan.backend?.paths.some(({ option }) => option === "removeBackendData")) {
        return result("blocked", problem("protectedPathOverlap", "backend", "Backend data could not be verified for removal", true));
      }
      const worker = await prepareCleanup(plan, selection);
      let backendReceipt: string | undefined;
      if (selection.removeBackend && plan.backend) {
        const response = await runBackend(plan.backend.exe, ["--apply", "--json", "--expect-plan", plan.backend.planId,
          ...(selection.removeBackendData ? ["--remove-data"] : [])]);
        if (response.status !== "scheduled" || typeof response.receiptPath !== "string" || !isAbsolute(response.receiptPath)) {
          return { status: response.status === "blocked" ? "blocked" : "failed",
            issues: Array.isArray(response.issues) ? response.issues : [problem("cleanupFailed", "backend", "Backend cleanup could not be scheduled", true)],
            ...(typeof response.receiptPath === "string" ? { receiptPath: response.receiptPath } : {}) };
        }
        backendReceipt = response.receiptPath;
      }
      try { await worker.launch(backendReceipt); }
      catch (error) {
        const detail = backendReceipt
          ? `Backend cleanup was already scheduled. See ${backendReceipt}. Desktop cleanup could not start: ${errorText(error)}`
          : errorText(error);
        const savedReceipt = await lstat(worker.receiptPath).then((file) => file.isFile(), () => false);
        return { status: "failed", issues: [problem("cleanupLaunchFailed", "desktop", detail, true)],
          ...(savedReceipt ? { receiptPath: worker.receiptPath } : {}), ...(backendReceipt ? { backendReceiptPath: backendReceipt } : {}) };
      }
      scheduled = true;
      setTimeout(this.quit, 750).unref();
      return { status: "scheduled", receiptPath: worker.receiptPath };
    } catch (error) {
      return result("failed", problem("cleanupFailed", "desktop", errorText(error), true));
    } finally {
      if (!scheduled) this.executing = false;
    }
  }

  busy(): boolean { return this.executing; }
}

const quoteSh = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;

async function prepareCleanup(plan: Plan, selection: UninstallSelection) {
  const base = plan.base!;
  const id = randomUUID();
  const win = process.platform === "win32";
  const privateData = process.env.CUTEX_DESKTOP_USER_DATA;
  if (process.env.CUTEX_DESKTOP_MULTI_INSTANCE === "1" && !privateData) {
    throw new Error("A side instance needs its own desktop data directory");
  }
  const root = process.env.CUTEX_DESKTOP_SHORTCUT_ROOT || (privateData ? dirname(app.getPath("userData")) : app.getPath("appData"));
  const dir = join(root, "Cutex Uninstall", id);
  const targets = plan.targets.filter(({ row }) => !row.option || selection[row.option]).map(({ row: _, ...target }) => target);
  if ([base, ...targets].some((target) => inside(dir, target.path))) throw new Error("Receipt directory would be removed");
  if (pathKey(await realpath(root)) !== pathKey(root)) throw new Error("The receipt root is linked");
  const receiptRoot = dirname(dir);
  await mkdir(receiptRoot, { recursive: true, mode: 0o700 });
  if (pathKey(await realpath(receiptRoot)) !== pathKey(receiptRoot)) throw new Error("The receipt directory is linked");
  await mkdir(dir, { mode: 0o700 });
  if (pathKey(await realpath(dir)) !== pathKey(dir)) throw new Error("The receipt directory is linked");
  const worker = join(dir, win ? "uninstall.ps1" : "uninstall.sh");
  const receiptPath = join(dir, "receipt.json");
  await writeFile(worker, win ? powershellWorker : bashWorker, { mode: 0o700, flag: "wx" });
  const exe = win ? join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe") : "/bin/bash";
  const args = win ? ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", worker] : [worker];
  const common = { schema: UNINSTALL_SCHEMA, operationId: id, retry: [exe, ...args], completed: [], failure: null };
  return { receiptPath, async launch(backendReceipt?: string) {
    const receipt = { ...common, ...(backendReceipt ? { backendReceipt } : {}) };
    await writeFile(receiptPath, JSON.stringify({ ...receipt, status: "scheduled" }), { mode: 0o600, flag: "wx" });
    try {
      if (win) {
        const parentStart = Number((await command(exe, ["-NoProfile", "-NonInteractive", "-Command",
          `([DateTimeOffset] (Get-Process -Id ${process.pid}).StartTime).ToUnixTimeMilliseconds()`], { windowsHide: true, timeout: 10_000 })).stdout.trim());
        if (!Number.isSafeInteger(parentStart) || parentStart <= 0) throw new Error("Cannot verify the desktop process");
        const registryKey = plan.registryKey?.replace(/^HKCU\\/, "Registry::HKEY_CURRENT_USER\\");
        const registryRetryCommand = registryKey ? `"${exe}" ${args.slice(0, -1).join(" ")} "${worker}"` : undefined;
        await writeFile(join(dir, "plan.json"), JSON.stringify({ base, targets, parentPid: process.pid, parentStart, backendReceipt,
          registryKey, registryRetryCommand }), { flag: "wx" });
      } else {
        const stat = await readFile("/proc/self/stat", "utf8");
        const start = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
        if (!start || !/^\d+$/.test(start)) throw new Error("Cannot verify the desktop process");
        // /proc/self from fs is this process; cleanup runs under bash outside the app tree.
        const lines = [`wait_for_app ${process.pid} ${start}`, ...(backendReceipt ? [`wait_for_backend ${quoteSh(backendReceipt)}`] : []),
          `check_target ${quoteSh(base.path)} ${base.dev}:${base.ino}`, `check_app_stopped ${quoteSh(base.path)}`,
          ...targets.map((target, i) => `if [[ ! -e completed-${i} ]]; then check_target ${quoteSh(target.path)} ${target.dev}:${target.ino}; fi`),
          ...targets.map((target, i) => `clean_target ${quoteSh(target.path)} ${target.dev}:${target.ino} ${target.directory ? "dir" : "file"} ${i}`),
          `remove_empty_base ${quoteSh(base.path)} ${base.dev}:${base.ino}`,
          ...(plan.dataHome ? [`refresh_menus ${quoteSh(plan.dataHome)}`] : [])];
        await writeFile(join(dir, "plan.sh"), `${lines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
        await writeFile(join(dir, "failed.json"), JSON.stringify({ ...receipt, status: "failed", failure: { code: "cleanupFailed" },
          steps: targets.map((target, i) => ({ path: target.path, marker: `completed-${i}` })) }), { mode: 0o600, flag: "wx" });
        if (backendReceipt) {
          for (const code of ["backendCleanupPending", "backendCleanupFailed"]) {
            await writeFile(join(dir, `${code}.json`), JSON.stringify({ ...receipt, status: "failed", failure: { code } }), { mode: 0o600, flag: "wx" });
          }
        }
        await writeFile(join(dir, "completed.json"), JSON.stringify({ ...receipt, status: "completed", completed: targets.map((target) => target.path) }), { mode: 0o600, flag: "wx" });
      }
      await new Promise<void>((done, reject) => {
        const child = spawn(exe, args, { cwd: dir, detached: true, stdio: "ignore", windowsHide: true,
          ...(win ? { env: { ...process.env, TEMP: dir, TMP: dir } } : {}) });
        child.once("error", reject);
        child.once("spawn", () => { child.unref(); done(); });
      });
    } catch (error) {
      await writeFile(receiptPath, JSON.stringify({ ...receipt, status: "failed", failure: { code: "cleanupLaunchFailed", detail: errorText(error) } }));
      throw error;
    }
  } };
}

export function uninstallLaunchBase(): string | null {
  return platformLayout()?.baseDir ?? null;
}

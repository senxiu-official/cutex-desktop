import { findLocalBackend } from "./localBackend";
import { coreEnv, desktopEnv } from "../shared/productEnv";
import { spawn, type ChildProcess } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { win32 } from "node:path";
import { killTree } from "./ssh";

export const LOGIN_ARGS = ["human", "claude", "account", "login", "default"] as const;

/** Only the installed Windows backend and its standard, host-confirmed default home.
 * Never run a command, executable, home or argument taken from the login guide. */
export function localLoginPaths(data: string, home: string, config: string, install: "cutex" | "tethys-une-core" = "cutex") {
  if (![home, data].every(path => /^[a-z]:[\\/]/i.test(path))) return null;
  if (win32.join(home, "AppData", "Local").toLowerCase() !== data.toLowerCase()) return null;
  const expected = [".cutex", ".tethys-une"].map(dir => win32.join(home, dir, "claude-home"))
    .find(path => path.toLowerCase() === config.toLowerCase());
  if (!expected) return null;
  const base = win32.join(data, install);
  return { base, exe: win32.join(base, "bin", "cutex.exe"), expected };
}

export const LOGIN_TIMEOUT_MS = 5 * 60_000;

export function loginEnvironment(source: NodeJS.ProcessEnv) {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["SystemRoot", "WINDIR", "ComSpec", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP",
    "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "HOMEDRIVE", "HOMEPATH", "USERNAME", "PATH", "PATHEXT"]) {
    if (source[key]) env[key] = source[key];
  }
  for (const key of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "ALL_PROXY"]) {
    const value = source[key] ?? source[key.toLowerCase()];
    if (value) env[key] = value;
  }
  return env;
}

type Result = boolean | "timeout" | "backendRootConflict";

// Presence alone is enough to decline. Never follow either link to classify a conflict.
async function bothPresent(first: string, second: string): Promise<boolean> {
  try {
    await lstat(first);
    await lstat(second);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** One attempt per local connection, including the asynchronous host and install checks.
 * The CLI also spawns Claude, so cancelling just the wrapper would leave a live login. */
export class LocalClaudeLogin {
  private stop: ((reason: false | "timeout") => void) | null = null;

  cancel() { this.stop?.(false); }

  async start(getConfig: () => Promise<string | null>, current: () => boolean, instanceId?: string): Promise<Result> {
    if (this.stop || process.platform !== "win32" || coreEnv(process.env, "HOME") || coreEnv(process.env, "INSTALL_BASE") ||
      coreEnv(process.env, "MANAGEMENT_URL") || desktopEnv(process.env, "HOME") ||
      desktopEnv(process.env, "USER_DATA") || desktopEnv(process.env, "MULTI_INSTANCE")) return false;
    return new Promise<Result>(resolve => {
      let child: ChildProcess | undefined;
      const finish = (result: Result) => {
        if (this.stop !== stop) return;
        this.stop = null;
        clearTimeout(timer);
        resolve(result);
      };
      const stop = (reason: false | "timeout") => {
        if (this.stop !== stop) return;
        finish(reason);
        if (child) killTree(child);
      };
      this.stop = stop;
      const timer = setTimeout(() => stop("timeout"), LOGIN_TIMEOUT_MS);
      const launch = async () => {
        const config = await getConfig();
        if (!config || this.stop !== stop) return finish(false);
        const data = process.env.LOCALAPPDATA ?? "";
        const home = homedir();
        if (!localLoginPaths(data, home, config)) return finish(false);
        const programs = [win32.join(data, "cutex"), win32.join(data, "tethys-une-core")] as const;
        if (await bothPresent(...programs) || await bothPresent(win32.join(home, ".cutex"), win32.join(home, ".tethys-une"))) {
          return finish("backendRootConflict");
        }
        const backend = await findLocalBackend(programs);
        if (!backend || this.stop !== stop) return finish(false);
        const paths = localLoginPaths(data, home, config, backend.base === win32.join(data, "cutex") ? "cutex" : "tethys-une-core");
        if (!paths || paths.exe !== backend.exe) return finish(false);
        if (!instanceId && (win32.basename(backend.base) !== "cutex" || win32.basename(win32.dirname(paths.expected)) !== ".cutex")) return finish(false);
        if (instanceId) {
          const marker = win32.join(win32.dirname(paths.expected), "instance-id");
          if ((await realpath(marker)).toLowerCase() !== marker.toLowerCase() ||
            (await readFile(marker, "utf8")).trim() !== instanceId) return finish(false);
        }
        if ((await realpath(paths.expected)).toLowerCase() !== paths.expected.toLowerCase() ||
          this.stop !== stop || !current()) return finish(false);
        // Browser callback only. The card offers a separate interactive terminal flow.
        // No auth URLs, terminal output, pasted codes or proxy settings cross IPC.
        child = spawn(paths.exe, [...LOGIN_ARGS], {
          shell: false, windowsHide: true, stdio: "ignore", cwd: paths.base, env: loginEnvironment(process.env),
        });
        child.once("error", () => finish(false));
        child.once("exit", code => finish(code === 0));
      };
      void launch().catch(() => finish(false));
    });
  }
}

// 运行 a script file from its preview (owner 2026-12-07; modules/workspace/Preview ScriptRunButton): which files run on
// which host, and the line the host's terminal gets. The file itself runs in its own folder — never its content pasted —
// with the path quoted for the host's shell (cutex PTYs: PowerShell on Windows, a POSIX shell elsewhere). Nothing is added
// to get past an execution policy: a refusal stays in the terminal as the shell printed it. Pure; non-component file.
import type { HostPlatform } from "../../../shared/hosts";

/** The terminal component (modules/terminal): `{ create: true, run }` opens a new PTY of the binding's host and types `run`. */
export const TERMINAL_COMPONENT = "terminal.pty";

const WINDOWS_SCRIPTS = new Set(["ps1", "cmd", "bat"]);
const POSIX_SCRIPTS: Record<string, string> = { sh: "bash", bash: "bash", zsh: "zsh" };

const extOf = (path: string): string => {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

/** A script on some host (the preview mounts 运行 only for these; the host's platform decides). */
export function maybeScript(path: string): boolean {
  const ext = extOf(path);
  return WINDOWS_SCRIPTS.has(ext) || ext in POSIX_SCRIPTS;
}

/** A file at `path` runs on a host of `platform` (Windows: .ps1 / .cmd / .bat; Linux, macOS: .sh / .bash / .zsh; unknown OS: none). */
export function scriptRunnable(path: string, platform: HostPlatform | null): boolean {
  const ext = extOf(path);
  if (platform === "windows") return WINDOWS_SCRIPTS.has(ext);
  if (platform === "linux" || platform === "macos") return ext in POSIX_SCRIPTS;
  return false;
}

/** The folder of an absolute path (its own separator kept; a root stays itself). */
export function scriptFolder(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (cut < 0) return ".";
  const dir = path.slice(0, cut);
  // "C:\a.ps1" → "C:\"; "/a.sh" → "/".
  if (/^[A-Za-z]:$/.test(dir)) return `${dir}\\`;
  return dir || path.slice(0, 1);
}

/** PowerShell single-quoted literal ('' inside). */
const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
/** POSIX single-quoted word ('\'' inside). */
const shQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * The line that runs `path` (absolute, on the host) in its folder; null when it does not run there. PowerShell runs
 * .ps1 / .cmd / .bat with the call operator; POSIX shells run the file with bash (.sh, .bash) or zsh (.zsh).
 */
export function scriptCommand(path: string, platform: HostPlatform | null): string | null {
  if (!scriptRunnable(path, platform)) return null;
  const dir = scriptFolder(path);
  if (platform === "windows") return `Set-Location -LiteralPath ${psQuote(dir)}; & ${psQuote(path)}`;
  return `cd -- ${shQuote(dir)} && ${POSIX_SCRIPTS[extOf(path)]} ${shQuote(path)}`;
}

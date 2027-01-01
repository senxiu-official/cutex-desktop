import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { win32 } from "node:path";
import { promisify } from "node:util";
import { corepackEntryIn, MISSING_UPDATE_TOOLS } from "../shared/update";

/** Keep expansion independent of the registry so it can run against synthetic machine and user values. */
export const expandWindowsPath = String.raw`
    $paths = (Read-Value $machine 'Path'), (Read-Value $user 'Path') -join ';'
    $variable = '%([^%;]+)%'
    for ($i = 0; $i -lt 8 -and $paths -match $variable; $i++) {
      $paths = [regex]::Replace($paths, $variable, {
        param($m)
        $name = $m.Groups[1].Value
        if ($name -eq 'Path') { return '' }
        $value = Read-Value $user $name
        if ($null -eq $value) { $value = Read-Value $machine $name }
        if ($null -eq $value) { $value = [Environment]::GetEnvironmentVariable($name) }
        if ($null -eq $value) { return $m.Value }
        return $value
      })
    }
    [Console]::Write($paths)
`;

/** Only on a miss. Use the system PowerShell by absolute path, since PATH itself may be stale.
 * Read raw values so a changed %NODE_HOME% also wins over the desktop's inherited value.
 * Only the two expanded paths leave the child. Never interpret a registry value as a command. */
async function registryPath(): Promise<string> {
  const exe = win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = String.raw`
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $machine = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\Session Manager\Environment')
    $user = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')
    function Read-Value($key, $name) {
      if ($key) { $key.GetValue($name, $null, 'DoNotExpandEnvironmentNames') }
    }
    ${expandWindowsPath}
  `;
  const { stdout } = await promisify(execFile)(exe, ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, timeout: 5000, encoding: "utf8" });
  return stdout;
}

export interface WindowsBuildTools {
  node: string;
  entry: string | null;
  path: string;
}

/** Resolve once per update, including the node that will package the next release. */
export async function windowsBuildTools(
  recorded: string | null,
  inherited: string,
  readPath: () => Promise<string> = registryPath,
  isFile = (file: string) => stat(file).then((s) => s.isFile(), () => false),
): Promise<WindowsBuildTools> {
  let nodeDir: string | undefined;
  let corepackDir: string | undefined;
  let entry: string | null = null;
  const seen = new Set<string>();
  const search = async (parts: string[], builder = false) => {
    for (const part of parts) {
      const dir = part.trim().replace(/^"|"$/g, "");
      if (!win32.isAbsolute(dir) || seen.has(dir.toLowerCase())) continue;
      const node = await isFile(win32.join(dir, "node.exe"));
      if (builder && !node) continue;
      seen.add(dir.toLowerCase());
      if (node) nodeDir ??= dir;
      if (!entry) {
        const shim = await isFile(win32.join(dir, "corepack.cmd")) || await isFile(win32.join(dir, "corepack.exe"));
        if (!node && !shim) continue;
        const js = corepackEntryIn(dir, "\\");
        if (await isFile(js)) {
          entry = js;
          corepackDir = dir;
        } else if (shim) corepackDir ??= dir;
      }
      if (nodeDir && entry) break;
    }
  };
  if (recorded) await search([recorded], true);
  if (!nodeDir || !entry) await search(inherited.split(";"));
  let fresh = "";
  if (!nodeDir || !corepackDir) {
    fresh = await readPath().catch(() => "");
    await search(fresh.split(";"));
  }
  if (!nodeDir || !corepackDir) throw new Error(MISSING_UPDATE_TOOLS);
  // Preserve launcher overrides (e.g. portable git) ahead of newly discovered registry directories.
  const path = new Map<string, string>();
  for (const part of [nodeDir, corepackDir, ...inherited.split(";"), ...fresh.split(";")]) {
    const key = part.trim().replace(/^"|"$/g, "").toLowerCase();
    if (key && !path.has(key)) path.set(key, part);
  }
  return { node: win32.join(nodeDir, "node.exe"), entry, path: [...path.values()].join(";") };
}

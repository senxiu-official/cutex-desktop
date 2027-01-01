import { execFileSync } from "node:child_process";
import { win32 } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { expandWindowsPath, windowsBuildTools } from "../src/main/windowsBuildTools";
import { corepackEntryIn, MISSING_UPDATE_TOOLS } from "../src/shared/update";

const old = "D:\\Apps\\nodejs";
const fresh = "D:\\开发 工具\\nodejs-24";
const global = "C:\\Users\\test\\AppData\\Roaming\\npm";
const node = (dir: string) => win32.join(dir, "node.exe");
const entry = (dir: string) => corepackEntryIn(dir, "\\");
const files = (...paths: string[]) => async (file: string) => paths.includes(file);

describe("Windows source update tools", () => {
  it.runIf(process.platform === "win32")("expands later PATH entries after a literal percent in a directory", () => {
    const exe = win32.join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const script = String.raw`
      [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
      $machine = @{ Path = 'C:\50%off;C:\b;%NH%'; NH = 'C:\old'; ROOT_DIR = 'D:\工具' }
      $user = @{ Path = '%Path%;%CUTEX_UNDEFINED_PATH_TEST%'; NH = '%ROOT_DIR%\Node 24' }
      function Read-Value($key, $name) { $key[$name] }
      ${expandWindowsPath}
    `;
    const output = execFileSync(exe, ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 5000, encoding: "utf8", env: { SystemRoot: process.env.SystemRoot } });
    expect(output).toBe("C:\\50%off;C:\\b;D:\\工具\\Node 24;;%CUTEX_UNDEFINED_PATH_TEST%");
  });

  it("prefers a usable recorded install and never reads the registry on a hit", async () => {
    const read = vi.fn(async () => "");
    const tools = await windowsBuildTools(old, fresh, read, files(node(old), entry(old), node(fresh), entry(fresh)));
    expect(tools).toEqual({ node: node(old), entry: entry(old), path: old + ";" + fresh });
    expect(read).not.toHaveBeenCalled();
  });

  it("ignores a stale recorded directory even if it still has a corepack.js", async () => {
    const read = vi.fn(async () => "");
    const tools = await windowsBuildTools(old, '"' + fresh + '"', read, files(old, entry(old), node(fresh), entry(fresh)));
    expect(tools.node).toBe(node(fresh));
    expect(tools.entry).toBe(entry(fresh));
    expect(read).not.toHaveBeenCalled();
  });

  it("recovers from a stale process PATH and keeps both refreshed and inherited tools for children", async () => {
    const inherited = old + ";C:\\git";
    const read = vi.fn(async () => 'C:\\system;"' + fresh + '";C:\\GIT;C:\\user');
    const tools = await windowsBuildTools(old, inherited, read, files(old, entry(old), node(fresh), entry(fresh)));
    expect(tools.node).toBe(node(fresh));
    expect(tools.entry).toBe(entry(fresh));
    expect(tools.path.split(";")).toEqual([fresh, old, "C:\\git", "C:\\system", "C:\\user"]);
    expect(read).toHaveBeenCalledOnce();
  });

  it("can pair node with a global corepack installation found in the user path", async () => {
    const tools = await windowsBuildTools(null, fresh + ";C:\\git", async () => global + ";C:\\user",
      files(node(fresh), win32.join(global, "corepack.cmd"), entry(global)));
    expect(tools).toMatchObject({ node: node(fresh), entry: entry(global) });
    expect(tools.path.split(";")).toEqual([fresh, global, "C:\\git", "C:\\user"]);
  });

  it("preserves the .cmd fallback only when a real shim exists", async () => {
    const read = vi.fn(async () => "");
    expect(await windowsBuildTools(null, fresh, read, files(node(fresh), win32.join(fresh, "corepack.cmd"))))
      .toMatchObject({ node: node(fresh), entry: null });
    expect(read).not.toHaveBeenCalled();
  });

  it("reports missing node or corepack even if the registry lookup fails", async () => {
    await expect(windowsBuildTools(old, old, async () => "", files(old))).rejects.toThrow(MISSING_UPDATE_TOOLS);
    await expect(windowsBuildTools(null, fresh, async () => { throw new Error("unavailable"); }, files(node(fresh))))
      .rejects.toThrow(MISSING_UPDATE_TOOLS);
    await expect(windowsBuildTools(null, global, async () => "", files(win32.join(global, "corepack.cmd"))))
      .rejects.toThrow(MISSING_UPDATE_TOOLS);
  });
});

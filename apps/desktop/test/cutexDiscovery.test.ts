import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { cutexCandidateLabels, cutexDiscoveryCommand, cutexWindowsDiscoveryCommands, issueTokenFindingCutex, parseCutexDiscovery, type RemoteRunner, type SshErrorView } from "../src/shared/hosts";

const TOKEN_JSON = JSON.stringify({ tokenId: "ct_01", label: "desktop-HOST-A", token: "secret", createdAt: "2026-10-08T00:00:00Z" });
const toError = (e: unknown): SshErrorView => ({ code: "exited", detail: String(e) });
const notFound = { code: 127, stdout: "", stderr: "bash: line 1: cutex: command not found\n" };

/** Fake ssh: `cutex …` at `installed` succeeds, other paths are "command not found"; the discovery
 *  script answers with `discovery`. Records every command. */
function fakeSsh(installed: string, discovery: string | Error, windows?: string | ((command: string) => string)): RemoteRunner & { calls: string[] } {
  const calls: string[] = [];
  const run = (async (command: string) => {
    calls.push(command);
    if (command.startsWith("sh -c ")) {
      if (discovery instanceof Error) throw discovery;
      // A Windows host (cmd.exe) has no sh.
      if (windows !== undefined) return { code: 1, stdout: "", stderr: "'sh' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n" };
      return { code: 0, stdout: discovery, stderr: "" };
    }
    if (command.startsWith("cmd /d /c ")) return { code: 0, stdout: typeof windows === "function" ? windows(command) : (windows ?? ""), stderr: "" };
    return command.startsWith(`${installed} management client-token issue`) ? { code: 0, stdout: TOKEN_JSON, stderr: "" } : notFound;
  }) as RemoteRunner & { calls: string[] };
  run.calls = calls;
  return run;
}

describe("finding cutex on the remote", () => {
  it("uses the configured path without probing when it works", async () => {
    const run = fakeSsh("cutex", "");
    const r = await issueTokenFindingCutex(run, "cutex", "desktop-HOST-A", toError);
    expect(r).toMatchObject({ ok: true, cutexPath: "cutex", token: { tokenId: "ct_01" } });
    expect(run.calls).toHaveLength(1);
  });

  it("falls back to the login shell / well-known paths and returns the absolute path (Workstation)", async () => {
    const run = fakeSsh("/home/sam/Resources/Shortcuts/cutex", "try 0\ntry 1\nfound 1 /home/sam/Resources/Shortcuts/cutex\n");
    const r = await issueTokenFindingCutex(run, "cutex", "desktop-HOST-A", toError);
    expect(r).toMatchObject({ ok: true, cutexPath: "/home/sam/Resources/Shortcuts/cutex" });
    expect(run.calls).toHaveLength(3);
    expect(run.calls[2]).toBe("/home/sam/Resources/Shortcuts/cutex management client-token issue --label desktop-HOST-A");
  });

  it("lists every place tried when nothing is found", async () => {
    const tried = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => `try ${i}`).join("\n");
    const r = await issueTokenFindingCutex(fakeSsh("/nowhere", tried), "cutex", "x", toError);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("cutexNotFound");
    expect(r.error.tried).toEqual(cutexCandidateLabels("cutex"));
    expect(r.error.tried?.[3]).toBe("~/Resources/Shortcuts/cutex");
    expect(r.error.tried?.slice(4)).toEqual([
      "~/.local/bin/cutex", "~/.local/bin/tethys-une-core",
      "~/.local/share/tethys-une-core/current/tethys-une-core", "~/.local/share/tethys-une-core/current/cutex",
      "~/.local/share/cutex/current/tethys-une-core", "~/.local/share/cutex/current/cutex",
      "~/.cargo/bin/cutex", "%LOCALAPPDATA%\\tethys-une-core\\bin\\cutex.exe", "%LOCALAPPDATA%\\cutex\\bin\\cutex.exe",
    ]);
  });

  // 0.3.0 installs into %LOCALAPPDATA%\tethys-une-core, older ones into %LOCALAPPDATA%\cutex (backend upgrade/layout.rs).
  const NEW_EXE = "C:\\Users\\sam\\AppData\\Local\\tethys-une-core\\bin\\cutex.exe";
  const OLD_EXE = "C:\\Users\\sam\\AppData\\Local\\cutex\\bin\\cutex.exe";
  /** cmd.exe on a host where `present` exist: each probe answers for its own path only. */
  const cmdHost = (...present: string[]) => (command: string) => {
    const [probe] = cutexWindowsDiscoveryCommands().filter((p) => p.command === command);
    if (!probe) return "";
    const exe = probe.candidate === 11 ? NEW_EXE : OLD_EXE;
    return present.includes(exe) ? `found ${probe.candidate} ${exe}\r\n` : "";
  };
  const [probeNew, probeOld] = cutexWindowsDiscoveryCommands().map((p) => p.command);

  it("Windows host (no sh): finds a 0.3.0 install under tethys-une-core with one probe", async () => {
    const run = fakeSsh(NEW_EXE, "", cmdHost(NEW_EXE));
    const r = await issueTokenFindingCutex(run, "cutex", "desktop-HOST-A", toError);
    expect(r).toMatchObject({ ok: true, cutexPath: NEW_EXE });
    expect(run.calls).toEqual([
      "cutex management client-token issue --label desktop-HOST-A",
      cutexDiscoveryCommand("cutex"),
      probeNew,
      `${NEW_EXE} management client-token issue --label desktop-HOST-A`,
    ]);
  });

  it("Windows host: an install from before 0.3.0 is still found after the new base", async () => {
    const run = fakeSsh(OLD_EXE, "", cmdHost(OLD_EXE));
    const r = await issueTokenFindingCutex(run, "cutex", "desktop-HOST-A", toError);
    expect(r).toMatchObject({ ok: true, cutexPath: OLD_EXE });
    expect(run.calls).toEqual([
      "cutex management client-token issue --label desktop-HOST-A",
      cutexDiscoveryCommand("cutex"),
      probeNew,
      probeOld,
      `${OLD_EXE} management client-token issue --label desktop-HOST-A`,
    ]);
  });

  it("Windows host with both bases: the 0.3.0 one wins and the older one is not probed", async () => {
    const run = fakeSsh(NEW_EXE, "", cmdHost(NEW_EXE, OLD_EXE));
    const r = await issueTokenFindingCutex(run, "cutex", "desktop-HOST-A", toError);
    expect(r).toMatchObject({ ok: true, cutexPath: NEW_EXE });
    expect(run.calls).not.toContain(probeOld);
  });

  it("reports both Windows places tried when neither install is there", async () => {
    const r = await issueTokenFindingCutex(fakeSsh("/nowhere", "", ""), "cutex", "x", toError);
    expect(r).toMatchObject({ ok: false, error: { code: "cutexNotFound", tried: ["cutex", "%LOCALAPPDATA%\\tethys-une-core\\bin\\cutex.exe", "%LOCALAPPDATA%\\cutex\\bin\\cutex.exe"] } });
  });

  it("also probes Windows when a Git sh answered the POSIX probe without a hit", async () => {
    const tried = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => `try ${i}`).join("\n");
    const run = fakeSsh(OLD_EXE, tried, cmdHost(OLD_EXE));
    const r = await issueTokenFindingCutex(run, "cutex", "x", toError);
    expect(r).toMatchObject({ ok: true, cutexPath: OLD_EXE });
  });

  it("the Windows probes are plain cmd syntax without PowerShell metacharacters", () => {
    expect(cutexWindowsDiscoveryCommands()).toEqual([
      { candidate: 11, command: 'cmd /d /c if exist "%LOCALAPPDATA%\\tethys-une-core\\bin\\cutex.exe" echo found 11 %LOCALAPPDATA%\\tethys-une-core\\bin\\cutex.exe' },
      { candidate: 12, command: 'cmd /d /c if exist "%LOCALAPPDATA%\\cutex\\bin\\cutex.exe" echo found 12 %LOCALAPPDATA%\\cutex\\bin\\cutex.exe' },
    ]);
    for (const { command } of cutexWindowsDiscoveryCommands()) expect(command).not.toMatch(/[()&|;$`']/);
    expect(parseCutexDiscovery(`found 12 ${OLD_EXE}\r\n`, "cutex")).toEqual({ path: OLD_EXE, tried: [] });
  });

  it("keeps the original error when the probe itself fails", async () => {
    const r = await issueTokenFindingCutex(fakeSsh("/nowhere", new Error("ssh died")), "/opt/cutex", "x", toError);
    expect(r).toMatchObject({ ok: false, error: { code: "cutexNotFound", tried: ["/opt/cutex"] } });
  });

  it("does not probe for other failures", async () => {
    const calls: string[] = [];
    const run: RemoteRunner = async (c) => (calls.push(c), { code: 2, stdout: "", stderr: "error: unrecognized subcommand 'client-token'" });
    const r = await issueTokenFindingCutex(run, "cutex", "x", toError);
    expect(r).toMatchObject({ ok: false, error: { code: "cutexTooOld" } });
    expect(calls).toHaveLength(1);
  });

  it("parses only well-formed absolute hits", () => {
    expect(parseCutexDiscovery("motd\ntry 0\nfound 0 relative/cutex\ntry 3\nfound 3 /h/cutex\n", "cutex")).toEqual({ path: "/h/cutex", tried: ["cutex", "~/Resources/Shortcuts/cutex"] });
    expect(parseCutexDiscovery("found 13 /x\n", "cutex")).toEqual({ path: null, tried: [] });
  });
});

// The script itself, against a fake home (POSIX sh only; skipped where there is none). The whole command runs as
// the remote login shell would run it: `sh -c` with the generated `sh -c '…'`.
const sh = spawnSync("sh", ["-c", "echo ok"], { encoding: "utf8" });
const posix = process.platform !== "win32" && sh.stdout?.trim() === "ok";
describe.skipIf(!posix)("discovery script (real sh)", () => {
  const home = mkdtempSync(join(tmpdir(), "cutex-disc-"));
  afterAll(() => rmSync(home, { recursive: true, force: true }));
  const runIn = (h: string, configured = "cutex", env: Record<string, string> = {}) =>
    parseCutexDiscovery(spawnSync("sh", ["-c", cutexDiscoveryCommand(configured)], {
      encoding: "utf8", env: { HOME: h, PATH: "/usr/bin:/bin", SHELL: "/bin/sh", ...env },
    }).stdout, configured);

  it("finds ~/Resources/Shortcuts/cutex as a symlink to a release binary, without dereferencing it", () => {
    const release = join(home, "releases", "r202");
    mkdirSync(release, { recursive: true });
    writeFileSync(join(release, "cutex"), "#!/bin/sh\n");
    chmodSync(join(release, "cutex"), 0o755);
    mkdirSync(join(home, "Resources", "Shortcuts"), { recursive: true });
    symlinkSync(join(release, "cutex"), join(home, "Resources", "Shortcuts", "cutex"));
    expect(runIn(home).path).toBe(join(home, "Resources", "Shortcuts", "cutex"));
  });

  /**
   * A managed install `<data>/<base>/current -> releases/<version>` with only the programs that release really has
   * (backend upgrade/program_pair.rs): `cutex` + `cutex-mcp` before 0.3.1, `tethys-une-core` + `cutex-mcp` from it.
   * Returns the main program through `current`.
   */
  const managed = (data: string, base: string, version: "0.3.0" | "0.3.2") => {
    const main = version === "0.3.2" ? "tethys-une-core" : "cutex";
    const release = join(data, base, "releases", version);
    mkdirSync(release, { recursive: true });
    for (const name of [main, "cutex-mcp"]) {
      writeFileSync(join(release, name), "#!/bin/sh\n");
      chmodSync(join(release, name), 0o755);
    }
    symlinkSync(release, join(data, base, "current"));
    return join(data, base, "current", main);
  };
  const share = (h: string) => join(h, ".local", "share");

  it("0.3.0 without CLI entries: the tethys-une-core base, the older cutex base, and the first when both exist", () => {
    const fresh = mkdtempSync(join(home, "new-"));
    const freshPath = managed(share(fresh), "tethys-une-core", "0.3.0");
    expect(runIn(fresh).path).toBe(freshPath);
    const old = mkdtempSync(join(home, "old-"));
    const oldPath = managed(share(old), "cutex", "0.3.0");
    expect(runIn(old)).toMatchObject({ path: oldPath });
    expect(runIn(old).tried).toEqual(expect.arrayContaining(["~/.local/share/tethys-une-core/current/tethys-une-core", "~/.local/share/tethys-une-core/current/cutex", "~/.local/share/cutex/current/tethys-une-core"]));
    const both = mkdtempSync(join(home, "both-"));
    managed(share(both), "cutex", "0.3.0");
    const bothPath = managed(share(both), "tethys-une-core", "0.3.0");
    expect(runIn(both).path).toBe(bothPath);
  });

  it("0.3.2: a release with only tethys-une-core and cutex-mcp is found under either base", () => {
    const fresh = mkdtempSync(join(home, "r031-"));
    const freshPath = managed(share(fresh), "tethys-une-core", "0.3.2");
    expect(freshPath).toMatch(/current\/tethys-une-core$/);
    expect(runIn(fresh).path).toBe(freshPath);
    const upgraded = mkdtempSync(join(home, "r031-old-"));
    const upgradedPath = managed(share(upgraded), "cutex", "0.3.2");
    expect(runIn(upgraded).path).toBe(upgradedPath);
  });

  it("an absolute $XDG_DATA_HOME is searched and named in what was tried; a relative one is ignored", () => {
    const xdg = mkdtempSync(join(home, "xdg-"));
    const data = join(xdg, "data");
    mkdirSync(data);
    const missing = runIn(xdg, "cutex", { XDG_DATA_HOME: data });
    expect(missing.path).toBeNull();
    expect(missing.tried).toContain(`${data}/tethys-une-core/current/tethys-une-core`);
    expect(missing.tried).toContain(`${data}/cutex/current/cutex`);
    expect(missing.tried.filter((label) => label.startsWith("~/.local/share"))).toEqual([]);
    const custom = managed(data, "tethys-une-core", "0.3.2");
    expect(runIn(xdg, "cutex", { XDG_DATA_HOME: data }).path).toBe(custom);
    const relative = runIn(xdg, "cutex", { XDG_DATA_HOME: "data" });
    expect(relative.path).toBeNull();
    expect(relative.tried).toContain("~/.local/share/tethys-une-core/current/tethys-une-core");
  });

  it("the CLI entries in ~/.local/bin come first; an entry to a program the release lacks is passed over", () => {
    const h = mkdtempSync(join(home, "entries-"));
    const main = managed(share(h), "tethys-une-core", "0.3.2");
    const bin = join(h, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    // As the backend writes them: both names into current; 0.3.1 has no current/cutex.
    symlinkSync(join(share(h), "tethys-une-core", "current", "cutex"), join(bin, "cutex"));
    symlinkSync(main, join(bin, "tethys-une-core"));
    expect(runIn(h).path).toBe(join(bin, "tethys-une-core"));
    const old = mkdtempSync(join(home, "entries-old-"));
    const oldMain = managed(share(old), "tethys-une-core", "0.3.0");
    mkdirSync(join(old, ".local", "bin"), { recursive: true });
    symlinkSync(oldMain, join(old, ".local", "bin", "cutex"));
    expect(runIn(old).path).toBe(join(old, ".local", "bin", "cutex"));
  });

  it("takes the binary inside a configured directory", () => {
    expect(runIn(home, "~/releases/r202").path).toBe(join(home, "releases", "r202", "cutex"));
  });
});

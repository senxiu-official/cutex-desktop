import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { macLauncherFile } from "../src/shared/releases";
import { installLayout, type InstallLayout } from "../src/shared/update";
import { captureMacEntries, finalizeMacEntries, repairMacEntries, verifyMacLauncherClone } from "../src/main/macLauncherEntries";

vi.mock("electron", () => ({ app: {} }));
vi.mock("node:child_process", () => ({
  execFileSync(exe: string, args: string[]) {
    if (exe === "/usr/bin/codesign" && args[0] === "--verify") return "";
    if (exe !== "/usr/bin/plutil") throw new Error("Unexpected system call");
    return args[1] === "CFBundleIdentifier" ? "dev.cutex.desktop" : args.at(-1)!.includes("Cutex.app") ? "Cutex" : "TethysUNE";
  },
}));

describe("macOS clone retirement, with simulated signatures and plist", () => {
  let root: string;
  let apps: string;
  let from: InstallLayout;
  let to: InstallLayout;
  const folder = (l: InstallLayout) => join(apps, l.launcher[0]!);
  const receipt = (l: InstallLayout) => join(apps, macLauncherFile(l.launcher[0]!));
  function release(name: string, version: string) {
    const dir = join(root, "base", "releases", version + ".noindex", name + ".app", "Contents");
    for (const sub of ["Resources/app", "MacOS", "_CodeSignature"]) mkdirSync(join(dir, sub), { recursive: true });
    const exe = join(dir, "MacOS", name);
    writeFileSync(exe, name);
    writeFileSync(join(dir, "_CodeSignature", "CodeResources"), version);
    writeFileSync(join(dir, "Resources", "app", "package.json"), JSON.stringify({ version, releasePage: "https://example.org", commit: name }));
    // Host paths access the fixture files. The simulated bundle layout is
    // always macOS, even when the host uses a drive letter and backslashes.
    const layout = installLayout(exe, "/");
    if ("reason" in layout) throw new Error(layout.reason);
    return layout;
  }
  function clone(l: InstallLayout, suffix = "") {
    cpSync(join(l.releaseDir, l.launcher[0]!), folder(l), { recursive: true });
    writeFileSync(receipt(l) + suffix, JSON.stringify({ releaseDir: l.releaseDir }));
  }
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "launcher-clones-")));
    apps = join(root, "Applications");
    vi.stubEnv("TETHYS_UNE_DESKTOP_SHORTCUT_ROOT", apps);
    from = release("Cutex", "0.3.0");
    to = release("TethysUNE", "0.3.1");
    clone(from);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps both clones through replay and removes only the previous one after confirmation", () => {
    const snapshot = captureMacEntries(from, to);
    clone(to);
    repairMacEntries(from, to, snapshot, false);
    repairMacEntries(from, to, snapshot, false);
    expect(existsSync(folder(from))).toBe(true);
    finalizeMacEntries(from, to, snapshot, false);
    finalizeMacEntries(from, to, snapshot, false);
    expect([folder(from), receipt(from), folder(to), receipt(to)].map(p => existsSync(p))).toEqual([false, false, true, true]);
  });

  it("rolls back an interrupted sidecar commit without removing the original", () => {
    const snapshot = captureMacEntries(from, to);
    clone(to, ".pending");
    repairMacEntries(from, to, snapshot, true);
    finalizeMacEntries(from, to, snapshot, true);
    expect([folder(from), receipt(from), folder(to), receipt(to) + ".pending"].map(p => existsSync(p))).toEqual([true, true, false, false]);
  });

  it("verifies only the selected receipt and the actual signed clone's program", () => {
    clone(to, ".pending");
    const boot = { ...to, launcherBundle: folder(to) };
    expect(verifyMacLauncherClone(boot, "pending")).toBe(true);
    expect(() => verifyMacLauncherClone(boot, "committed")).toThrow(/ownership mismatch/);
    expect(verifyMacLauncherClone({ ...boot, launcherBundle: join(root, "Other", to.launcher[0]!) }, "pending")).toBe(false);
    writeFileSync(receipt(to), JSON.stringify({ releaseDir: from.releaseDir }));
    expect(verifyMacLauncherClone(boot, "pending")).toBe(true);
    writeFileSync(join(apps, ...to.launcher), "replaced executable");
    expect(() => verifyMacLauncherClone(boot, "pending")).toThrow(/not a clone/);
  });

  it("does not retire a replaced bundle whose identifier and metadata still match", () => {
    const snapshot = captureMacEntries(from, to);
    clone(to);
    writeFileSync(join(apps, ...from.launcher), "some other binary");
    expect(() => finalizeMacEntries(from, to, snapshot, false)).toThrow(/not a clone/);
    expect(existsSync(folder(from))).toBe(true);
  });
});

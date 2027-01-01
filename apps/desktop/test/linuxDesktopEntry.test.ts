// syncDesktopEntryIn (main/linuxDesktopEntry.ts) against an in-memory file system standing in for $XDG_DATA_HOME and
// the release's resources: the 外观 → 应用图标 style reaches this install's cutex-desktop.desktop as an icon-theme name,
// only its Icon= line changes, other entries are left alone, and the menus are refreshed only with tools the host has.
import { describe, expect, it, vi } from "vitest";
import { installLayout, type InstallLayout } from "../src/shared/update";

vi.mock("electron", () => ({ app: {} }));
vi.mock("../src/main/errorLog", () => ({ logError: () => {}, errorFields: (e: unknown) => ({ message: String(e) }) }));
vi.mock("../src/main/updater", () => ({ realExecPath: () => "" }));

const { syncDesktopEntryIn, withIcon, execProgram, desktopIconName, DESKTOP_ENTRY_FILE } = await import("../src/main/linuxDesktopEntry");

const BASE = "/home/user/Applications/cutex-desktop";
const layout = installLayout(`${BASE}/releases/7422695/cutex`, "/") as InstallLayout;
const DATA = "/home/user/.local/share";
const RES = `${BASE}/releases/7422695/resources/app/resources`;
const ENTRY = `${DATA}/applications/${DESKTOP_ENTRY_FILE}`;
const norm = (p: string) => p.replace(/\\/g, "/");

function fakeIo(files: Record<string, string>, tools: string[] = []) {
  const fs = new Map(Object.entries(files));
  const ran: string[] = [];
  const writes: string[] = [];
  const logs: Record<string, unknown>[] = [];
  const io = {
    readText: (p: string) => fs.get(norm(p)) ?? null,
    writeText: (p: string, t: string) => {
      writes.push(norm(p));
      fs.set(norm(p), t);
    },
    same: (a: string, b: string) => fs.has(norm(b)) && fs.get(norm(a)) === fs.get(norm(b)),
    copy: (a: string, b: string) => {
      writes.push(norm(b));
      fs.set(norm(b), fs.get(norm(a))!);
    },
    exists: (p: string) => fs.has(norm(p)),
    has: (c: string) => tools.includes(c),
    run: async (c: string, args: string[]) => void ran.push([c, ...args.map(norm)].join(" ")),
    log: (e: Record<string, unknown>) => void logs.push(e),
  };
  return { io, fs, ran, writes, logs };
}

/** The release's PNGs: the default style has 512 too; another style 16–256. */
function resources(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of [16, 24, 32, 48, 64, 128, 256, 512]) out[`${RES}/icons/icon-${s}.png`] = `luodian-${s}`;
  for (const s of [16, 24, 32, 48, 64, 128, 256]) out[`${RES}/app-icons/ink/icon-${s}.png`] = `ink-${s}`;
  return out;
}

const deployed = [
  "[Desktop Entry]",
  "Type=Application",
  "Name=TethysUNE",
  `Exec="${BASE}/current/cutex"`,
  `Icon=${BASE}/current/resources/app/resources/icons/icon-256.png`,
  "Terminal=false",
  "Categories=Development;",
  "",
].join("\n");
const where = { dataHome: DATA, iconResources: RES };

describe("Linux app-menu entry follows 应用图标", () => {
  it("renames the legacy menu without replacing a custom icon or editing somebody else's theme", () => {
    const legacy = deployed.replace("Name=TethysUNE", "Name=Cutex");
    const old = fakeIo({ ...resources(), [ENTRY]: legacy });
    syncDesktopEntryIn(old.io, where, layout, "ink");
    expect(old.fs.get(ENTRY)).toBe(deployed.replace(/^Icon=.*$/m, "Icon=cutex-desktop-ink"));
    for (const text of [legacy.replace(/^Icon=.*$/m, "Icon=/personal/icon.png"), legacy.replace(BASE, "/another"),
      legacy.replace("Name=Cutex", "Name=Cutex Desktop"), legacy + "[Desktop Action Project]\nName=Mine\n"]) {
      const other = fakeIo({ ...resources(), [ENTRY]: text });
      syncDesktopEntryIn(other.io, where, layout, "ink");
      expect(other.writes).toEqual([]);
    }
  });

  it("installs every size under the style's own theme name and changes only the Icon= line; refreshes with the tools present", async () => {
    const { io, fs, ran } = fakeIo({ ...resources(), [ENTRY]: deployed }, ["update-desktop-database", "kbuildsycoca6", "kbuildsycoca5"]);
    const r = syncDesktopEntryIn(io, where, layout, "ink");
    expect(r.count).toBe(1);
    await r.refreshed;
    for (const s of [16, 24, 32, 48, 64, 128, 256]) expect(fs.get(`${DATA}/icons/hicolor/${s}x${s}/apps/cutex-desktop-ink.png`)).toBe(`ink-${s}`);
    expect(fs.has(`${DATA}/icons/hicolor/512x512/apps/cutex-desktop-ink.png`)).toBe(false);
    expect(fs.get(ENTRY)).toBe(deployed.replace(/^Icon=.*$/m, "Icon=cutex-desktop-ink"));
    // kbuildsycoca6 when present, never both.
    expect(ran).toEqual([`update-desktop-database ${DATA}/applications`, "kbuildsycoca6"]);
  });

  it("takes over the hand-edited Remote entry (theme name, .bak beside it): a new style changes its name; nothing else", async () => {
    const hand = deployed.replace(/^Icon=.*$/m, "Icon=cutex-desktop-luodian");
    const bak = `${ENTRY}.bak-20261209`;
    const { io, fs, writes } = fakeIo({ ...resources(), [ENTRY]: hand, [bak]: deployed }, ["kbuildsycoca5"]);
    // The default style, already installed by hand with the same bytes: nothing written, nothing run.
    for (const s of [16, 24, 32, 48, 64, 128, 256, 512]) fs.set(`${DATA}/icons/hicolor/${s}x${s}/apps/cutex-desktop-luodian.png`, `luodian-${s}`);
    const same = fakeIo(Object.fromEntries(fs), ["kbuildsycoca5"]);
    const r0 = syncDesktopEntryIn(same.io, where, layout, "luodian");
    await r0.refreshed;
    expect([r0.count, same.writes, same.ran]).toEqual([1, [], []]);
    const r = syncDesktopEntryIn(io, where, layout, "ink");
    await r.refreshed;
    expect(fs.get(ENTRY)).toBe(deployed.replace(/^Icon=.*$/m, "Icon=cutex-desktop-ink"));
    expect(fs.get(bak)).toBe(deployed);
    expect(writes.filter((w) => w.endsWith(".desktop") || w.includes(".bak"))).toEqual([ENTRY]);
  });

  it("never creates an entry and leaves one that launches another install alone", async () => {
    const none = fakeIo(resources(), ["update-desktop-database"]);
    const r = syncDesktopEntryIn(none.io, where, layout, "ink");
    expect(r.count).toBe(0);
    expect(none.fs.has(ENTRY)).toBe(false);
    const other = deployed.replace(BASE, "/opt/other-cutex");
    const o = fakeIo({ ...resources(), [ENTRY]: other });
    expect(syncDesktopEntryIn(o.io, where, layout, "ink").count).toBe(0);
    expect(o.fs.get(ENTRY)).toBe(other);
    // The release itself (not current) is another target too.
    const pinned = deployed.replace(`${BASE}/current/cutex`, `${BASE}/releases/7422695/cutex`);
    const p = fakeIo({ ...resources(), [ENTRY]: pinned });
    expect(syncDesktopEntryIn(p.io, where, layout, "ink").count).toBe(0);
  });

  it("no refresh tools: entry still updated, nothing run; a failing write is logged, not thrown", async () => {
    const { io, ran, fs } = fakeIo({ ...resources(), [ENTRY]: deployed });
    await syncDesktopEntryIn(io, where, layout, "ink").refreshed;
    expect(ran).toEqual([]);
    expect(fs.get(ENTRY)).toContain("Icon=cutex-desktop-ink");
    const bad = fakeIo({ ...resources(), [ENTRY]: deployed });
    bad.io.writeText = () => {
      throw new Error("EACCES");
    };
    expect(syncDesktopEntryIn(bad.io, where, layout, "ink").count).toBe(0);
    expect(bad.logs[0]).toMatchObject({ source: "desktopEntry", method: "write", message: "Error: EACCES" });
  });

  it("an unknown style id falls back to the default style's name and pictures", () => {
    expect(desktopIconName("../x")).toBe("cutex-desktop-luodian");
    const { io, fs } = fakeIo({ ...resources(), [ENTRY]: deployed });
    syncDesktopEntryIn(io, where, layout, "../x");
    expect(fs.get(`${DATA}/icons/hicolor/512x512/apps/cutex-desktop-luodian.png`)).toBe("luodian-512");
  });
});

describe("desktop entry text", () => {
  it("Exec's program: quoted (with escapes) or the first word; field codes and arguments ignored", () => {
    expect(execProgram(`"${BASE}/current/cutex" %U`)).toBe(`${BASE}/current/cutex`);
    expect(execProgram(`${BASE}/current/cutex --flag`)).toBe(`${BASE}/current/cutex`);
    expect(execProgram(`"/a b/\\"c\\"/cutex"`)).toBe(`/a b/"c"/cutex`);
    expect(execProgram("")).toBeNull();
  });
  it("Icon= replaced in [Desktop Entry] only (localised keys, actions and CRLF kept); added when missing", () => {
    const text = ["# comment", "[Desktop Entry]", "Name=Cutex", "Icon=/x.png", "Icon[zh_CN]=/y.png", "", "[Desktop Action new]", "Icon=/z.png"].join("\r\n");
    expect(withIcon(text, "cutex-desktop-ink")).toBe(text.replace("Icon=/x.png", "Icon=cutex-desktop-ink"));
    const noIcon = ["[Desktop Entry]", "Name=Cutex", "", "[Desktop Action new]", "Name=New"].join("\n");
    expect(withIcon(noIcon, "n")).toBe(["[Desktop Entry]", "Name=Cutex", "Icon=n", "", "[Desktop Action new]", "Name=New"].join("\n"));
    expect(withIcon("Name=x", "n")).toBeNull();
  });
});

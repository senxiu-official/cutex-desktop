// 项目看板 retired (owner 2026-12-21, docs/slim-install.md 旧看板退役清单): no window, no module, no tray entry or app
// channel; the id stays reserved; a device that used the old window hears once where its projects are (lib/boardRetired).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfNotice: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: {} }));

const { BOARD_RETIRED_KEY, BOARD_RETIRED_NOTICE_MS, noticeBoardRetired, primeBoardRetired } = await import("../src/renderer/src/lib/boardRetired");
const { forgetRetiredModules } = await import("../src/renderer/src/lib/retiredModules");
const { BUILT_IN_MODULE_IDS, RESERVED_MODULE_IDS, RETIRED_MODULE_IDS } = await import("../src/shared/modulePacks");
const { DESKTOP_CHOICES, DESKTOP_INSTALL_TIERS } = await import("../src/shared/desktopInstall");
const { GROUPED_MODULE_IDS } = await import("../src/shared/moduleGroups");
const { moduleMetadata } = await import("../src/shared/moduleMetadata");
const { trayMenuLabels } = await import("../src/shared/shell");

const memory = (init: Record<string, string> = {}) => {
  const data = new Map(Object.entries(init));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null };
};
const prefs = (enabled: Record<string, boolean>) => JSON.stringify({ v: 1, enabled, place: {} });
const SRC = join(__dirname, "../src");

describe("the old window and module are gone", () => {
  it("project-board is a retired, reserved id outside every list a user can pick from", () => {
    expect(RETIRED_MODULE_IDS).toContain("project-board");
    expect(BUILT_IN_MODULE_IDS).not.toContain("project-board");
    expect(RESERVED_MODULE_IDS).toContain("project-board");
    expect(RESERVED_MODULE_IDS).toEqual(expect.arrayContaining([...BUILT_IN_MODULE_IDS]));
    expect(DESKTOP_CHOICES).not.toContain("project-board");
    expect(DESKTOP_INSTALL_TIERS.retired).toEqual(["project-board"]);
    expect([...GROUPED_MODULE_IDS]).not.toContain("project-board");
    expect(moduleMetadata("project-board")).toBeUndefined();
    expect(existsSync(join(SRC, "renderer/src/modules/project-board"))).toBe(false);
  });

  it("no board window, preload, page, app channel or tray entry is built", () => {
    for (const file of ["main/board.ts", "main/boardDemo.ts", "main/boardSchedule.ts", "preload/board.ts", "renderer/board.html", "renderer/src/board"]) {
      expect(existsSync(join(SRC, file)), file).toBe(false);
    }
    const vite = readFileSync(join(__dirname, "../electron.vite.config.ts"), "utf8");
    expect(vite).not.toMatch(/board/);
    const ipc = readFileSync(join(SRC, "shared/ipc.ts"), "utf8");
    expect(ipc).not.toMatch(/openBoard|setBoardModule|boardOpenOnLaunch|setBoardOpenOnLaunch|boardOpen:/);
    expect(Object.keys(trayMenuLabels("zh-CN"))).toEqual(["show", "newChat", "quit"]);
  });
});

describe("the one-time note", () => {
  it("a saved module switch is noted before the retired switches are forgotten, then said once", async () => {
    const s = memory({ "cutex-desktop.modules": prefs({ "project-board": true, nci: true }) });
    primeBoardRetired(s);
    forgetRetiredModules(s);
    expect(JSON.parse(s.data.get("cutex-desktop.modules")!).enabled).toEqual({ nci: true });
    const show = vi.fn();
    const wasUsed = vi.fn(async () => false);
    const openProjects = vi.fn();
    await noticeBoardRetired({ storage: s, wasUsed, openProjects, show });
    expect(wasUsed).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith("boardRetired.notice", expect.objectContaining({ label: "boardRetired.open" }), { ms: BOARD_RETIRED_NOTICE_MS, wrap: true });
    show.mock.calls[0]![1].run();
    expect(openProjects).toHaveBeenCalledTimes(1);
    await noticeBoardRetired({ storage: s, wasUsed, openProjects, show });
    primeBoardRetired(s);
    expect(show).toHaveBeenCalledTimes(1);
    expect(s.data.get(BOARD_RETIRED_KEY)).toBe("done");
  });

  it("0.2.12 and earlier (no switch): main finding the old window's prefs file decides", async () => {
    const used = memory();
    const show = vi.fn();
    await noticeBoardRetired({ storage: used, wasUsed: async () => true, openProjects: () => {}, show });
    expect(show).toHaveBeenCalledTimes(1);

    const never = memory({ "cutex-desktop.modules": prefs({ "project-board": false }) });
    primeBoardRetired(never);
    const quiet = vi.fn();
    await noticeBoardRetired({ storage: never, wasUsed: async () => false, openProjects: () => {}, show: quiet });
    expect(quiet).not.toHaveBeenCalled();
    expect(never.data.get(BOARD_RETIRED_KEY)).toBe("done");
  });

  it("no answer from main (older preload, preview, error) writes nothing: asked again next start", async () => {
    const s = memory();
    const show = vi.fn();
    await noticeBoardRetired({ storage: s, wasUsed: () => undefined, openProjects: () => {}, show });
    await noticeBoardRetired({ storage: s, wasUsed: () => Promise.reject(new Error("unknown shell op")), openProjects: () => {}, show });
    expect(s.data.has(BOARD_RETIRED_KEY)).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });

  it("unreadable module prefs leave the decision to main", () => {
    const s = memory({ "cutex-desktop.modules": "{not json" });
    expect(() => primeBoardRetired(s)).not.toThrow();
    expect(s.data.has(BOARD_RETIRED_KEY)).toBe(false);
  });
});

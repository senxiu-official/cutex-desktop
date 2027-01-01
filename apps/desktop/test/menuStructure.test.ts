import { describe, expect, it, vi } from "vitest";
import type { MenuAction, MenuEntry } from "../src/renderer/src/lib/contextMenu";
import { toolMenu } from "../src/renderer/src/lib/menus";
import { menuSnapshot } from "./menuStructure";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, onEvent: () => () => {} }));

const action = (label: string): MenuAction => ({ label, onSelect: vi.fn() });

describe("object menus (docs/ui/menu §8)", () => {
  it("checks the rendered groups after optional rows and separators collapse", () => {
    const command = { type: "commandExecution", command: "echo ok", aggregatedOutput: "ok" };
    expect(menuSnapshot(toolMenu(command, [{ path: "log.txt" }], (key) => key))).toEqual([
      "menu.copyCommand, menu.copyOutput",
      "log.txt",
    ]);
    expect(menuSnapshot(toolMenu({ type: "other" }, [], (key) => key))).toEqual([]);
  });

  it("checks action and group limits independently of conditional and sidebar groups", () => {
    const groups = Array.from({ length: 7 }, (_, index) => action(String(index)));
    const entries = groups.flatMap<MenuEntry>((item) => [item, "separator"]);
    expect(() => menuSnapshot(entries)).toThrow("six groups");
    expect(menuSnapshot(entries, { conditional: ["0"] })).toHaveLength(7);
    expect(() => menuSnapshot(groups.slice(0, 5))).toThrow("four actions");
    const archive = { ...action("archive"), danger: true };
    const misplaced: MenuEntry[] = [archive, "separator", action("sidebar")];
    expect(() => menuSnapshot(misplaced)).toThrow("Danger");
    const stop = { ...action("menu.stop"), actionKey: "agent.stopRuntime", danger: true };
    expect(() => menuSnapshot([stop, ...misplaced])).toThrow("Danger before last group: archive");
    expect(menuSnapshot(misplaced, { footer: ["sidebar"] })).toEqual(["!archive", "sidebar"]);
  });

  it("requires the rendered info for a disabled action even in a submenu, but skips notes", () => {
    const disabled = { ...action("fork"), disabled: true };
    const parent = { ...action("more"), submenu: [disabled] };
    expect(() => menuSnapshot([parent])).toThrow("Missing disabled reason: fork");
    expect(menuSnapshot([{ ...disabled, note: true }, { ...disabled, title: "offline" }, { ...disabled, info: "busy" }])).toEqual(["-fork, -fork"]);
  });
});

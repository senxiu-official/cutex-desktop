// @vitest-environment jsdom
// A settings row shows its colour as one button; the palette opens from it (owner 2026-12-29: the whole range lay on the
// page). components/ColorPopover is the one such control: 编辑信息's badge colour and every settings row use it.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }), translate: (k: string) => k }));
import { ColorChoices } from "../src/renderer/src/components/ColorChoices";
import { ColorPopover } from "../src/renderer/src/components/ColorPopover";
import { hasSettingsDrafts, settingsControlChanged, watchSettingsEdits } from "../src/renderer/src/lib/settingsDrafts";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const trigger = () => host.querySelector<HTMLButtonElement>("[data-color-popover-trigger]")!;
const panel = () => document.querySelector<HTMLElement>("[data-color-popover]");
const escape = () => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });

it("only the button on the page; the palette stays open while colours are tried, Escape closes it and drops the preview", () => {
  const picked: string[] = [];
  const pointed: (string | null)[] = [];
  act(() => root.render(<ColorPopover color="#112233" label="Colour" state="Auto" mark="A"><ColorChoices value={null} onChange={(c) => picked.push(c)} onPreview={(c) => pointed.push(c)} /></ColorPopover>));
  expect(host.querySelectorAll("[data-color-swatch]")).toHaveLength(0);
  expect(trigger().getAttribute("aria-label")).toBe("Colour · Auto");
  expect(trigger().textContent).toBe("A");
  act(() => trigger().click());
  const swatches = panel()!.querySelectorAll<HTMLButtonElement>("[data-color-swatch]");
  expect(swatches.length).toBeGreaterThan(20);
  expect(panel()!.contains(document.activeElement)).toBe(true);
  act(() => swatches[1]!.click());
  act(() => swatches[2]!.focus());
  expect(picked).toHaveLength(1);
  expect(panel()).not.toBeNull();
  expect(pointed.at(-1)).not.toBeNull();
  escape();
  expect(panel()).toBeNull();
  expect(pointed.at(-1)).toBeNull();
  expect(document.activeElement).toBe(trigger());
});

it("Escape closes the popover alone: nothing behind it hears it, from a swatch, the button or the hex field (编辑主页 left its edit mode)", () => {
  const behind = vi.fn();
  window.addEventListener("keydown", behind);
  try {
    act(() => root.render(<ColorPopover color="red" label="c"><ColorChoices value={null} onChange={() => {}} /></ColorPopover>));
    for (const from of [() => panel()!.querySelector<HTMLElement>("[data-color-swatch]")!, () => trigger(), () => panel()!.querySelector<HTMLElement>("input:not([type=color])")!]) {
      act(() => trigger().click());
      act(() => from().focus());
      escape();
      expect(panel()).toBeNull();
      expect(behind).not.toHaveBeenCalled();
    }
    // Closed: the next Escape is the page's again.
    escape();
    expect(behind).toHaveBeenCalledTimes(1);
  } finally { window.removeEventListener("keydown", behind); }
});

it("a colour picked in the popover counts as its row's change: a card there becomes unsaved, a save that fails too", async () => {
  const page = document.createElement("div");
  host.append(page);
  const stop = watchSettingsEdits(page);
  const inner = createRoot(page);
  const draw = (card: boolean, result?: Promise<boolean>) => act(() => inner.render(
    <div key={String(card)} {...(card ? { "data-settings-card": "" } : {})}><ColorPopover color="red" label="c"><ColorChoices value={null} onChange={(_c, el) => settingsControlChanged(el, result)} /></ColorPopover></div>));
  const pick = async () => {
    act(() => page.querySelector<HTMLButtonElement>("[data-color-popover-trigger]")!.click());
    await act(async () => panel()!.querySelector<HTMLButtonElement>("[data-color-swatch]")!.click());
  };
  draw(false, Promise.resolve(true));
  await pick();
  expect(hasSettingsDrafts()).toBe(false);
  escape();
  draw(false, Promise.resolve(false));
  await pick();
  expect(hasSettingsDrafts()).toBe(true);
  escape();
  draw(true);
  await pick();
  expect(hasSettingsDrafts()).toBe(true);
  act(() => inner.unmount());
  stop();
});

it("every settings row with the shared range opens it from the button", () => {
  const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");
  for (const file of ["components/settings/ProfileAppearance.tsx", "components/settings/newProfile/NameStep.tsx", "components/settings/HostGroupsSection.tsx", "components/settings/AccentPicker.tsx",
    "modules/users/UsersPage.tsx", "modules/chat-bubbles/Colors.tsx", "modules/home/InkSettings.tsx"]) {
    const text = src(file);
    expect(text.match(/<ColorChoices\b/g)!.length, file).toBe(text.match(/<ColorPopover\b/g)!.length);
  }
  for (const file of ["modules/projects/ProjectsPage.tsx", "modules/agent-config/NewAgentPage.tsx"]) expect(src(file), file).not.toContain("<ProjectColorPicker");
});

// @vitest-environment jsdom
// Settings → 通用 → 性能 → 后台页面保留 (owner 2026-12-06; components/settings/KeepAliveSettings): one choice with (i), a
// folded 自定义 with each class's pages and minutes, the shared memory and 持续保持加载的标签上限 (moved from the Shelf
// page), 已自定义 when any line differs from the tier, and 恢复默认. The test runs in English.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/modules/Outlet", async (importOriginal) => ({ ...(await importOriginal<object>()), SettingsSections: () => null }));

const { getUiPrefs, setUiPref } = await import("../src/renderer/src/lib/prefs");
const { keepAliveTesting } = await import("../src/renderer/src/lib/keepAliveState");
const { reportResident } = await import("../src/renderer/src/lib/keepManaged");

const setInput = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  input.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
};

describe("Settings → 通用 → 性能 → 后台页面保留", () => {
  let root: ReturnType<typeof createRoot>;
  let host: HTMLDivElement;
  let GeneralPage!: typeof import("../src/renderer/src/components/settings/AppSettings")["GeneralPage"];
  let I18nProvider!: typeof import("../src/renderer/src/i18n")["I18nProvider"];

  beforeAll(async () => {
    ({ GeneralPage } = await import("../src/renderer/src/components/settings/AppSettings"));
    ({ I18nProvider } = await import("../src/renderer/src/i18n"));
  }, 30_000);

  beforeEach(() => {
    setUiPref("keepAliveTier", "auto");
    setUiPref("keepAliveCustom", {});
    keepAliveTesting.set({ totalMB: 96 * 1024, freeMB: 60 * 1024, pressure: false, away: false });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); keepAliveTesting.set(null); });

  it("shows 自动 with the tier this machine gets (96 GiB: 宽松) and the (i) words; the old Shelf rows are gone from here", async () => {
    await act(async () => root.render(h(I18nProvider, null, h(GeneralPage))));
    const card = host.querySelector("#settings-performance")!;
    expect(card.textContent).toContain("Keep background pages");
    expect(card.textContent).toContain("Automatic (by memory: Generous)");
    expect(card.innerHTML).toContain("Pages being edited, transferring or playing stay.");
    expect(card.querySelector("[data-keep-customized]")).toBeNull();
  });

  it("自定义 lists each class with the tier's values and what is kept now; a changed line is stored and marks 已自定义; 恢复默认 clears it", async () => {
    reportResident("test", { site: { pages: 3, memoryMB: 420 } });
    await act(async () => root.render(h(I18nProvider, null, h(GeneralPage))));
    const card = host.querySelector("#settings-performance")!;
    const toggle = [...card.querySelectorAll<HTMLButtonElement>("[data-settings-disclosure] button[aria-expanded]")][0]!;
    await act(async () => toggle.click());
    const lines = [...card.querySelectorAll<HTMLElement>("[data-keep-line]")].map((l) => l.dataset.keepLine);
    expect(lines).toEqual(["native", "site", "tab", "service", "preview"]);
    expect(card.textContent).toContain("3 kept now, about 420 MiB");
    const site = card.querySelector<HTMLInputElement>("[data-keep-line=site] input")!;
    expect(site.value).toBe("10");
    await act(async () => setInput(site, "4"));
    expect(getUiPrefs().keepAliveCustom).toEqual({ classes: { site: { pages: 4 } } });
    expect(card.querySelector("[data-keep-customized]")).not.toBeNull();
    // Back to the tier's own value: no override left.
    await act(async () => setInput(card.querySelector<HTMLInputElement>("[data-keep-line=site] input")!, "10"));
    expect(getUiPrefs().keepAliveCustom).toEqual({});
    await act(async () => setInput(card.querySelector<HTMLInputElement>("[data-keep-line=tab] input")!, "2"));
    const reset = [...card.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Reset")!;
    await act(async () => reset.click());
    expect(getUiPrefs().keepAliveCustom).toEqual({});
    expect(card.textContent).toContain("Tabs held loaded at most");
  });

  it("a chosen tier is shown by name", async () => {
    setUiPref("keepAliveTier", "save");
    await act(async () => root.render(h(I18nProvider, null, h(GeneralPage))));
    expect(host.querySelector("#settings-performance")!.textContent).toContain("Save memory");
  });
});

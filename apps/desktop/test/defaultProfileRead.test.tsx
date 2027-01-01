// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PreloadBridge } from "../src/shared/ipc";

type Api = PreloadBridge["api"];
const fx = vi.hoisted(() => ({ api: null as unknown as Api, host: "local", features: new Set<string>() }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({
    t: (key: string, vars?: Record<string, unknown>) => key === "unknownCode.with" ? `${vars?.words} (${vars?.code})` : key,
    locale: "en",
  }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {}, platform: "win32" }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTargetHostId: () => fx.host,
  useTargetApi: () => fx.api,
  useTargetFeatures: () => fx.features,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { DefaultsPage } = await import("../src/renderer/src/components/settings/GlobalSettings");
const { installMockBridge } = await import("../src/renderer/src/dev/mockBridge");
let div: HTMLDivElement, root: Root;
beforeEach(() => {
  installMockBridge();
  fx.host = "local";
  fx.api = (window as unknown as { cutex: PreloadBridge }).cutex.api;
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });
const render = () => act(async () => root.render(h(DefaultsPage)));
const row = () => div.querySelector<HTMLElement>("#settings-newAgent [data-setting-row]")!;
const picker = () => row().querySelector<HTMLButtonElement>('[role="combobox"]')!;
const retry = () => [...row().querySelectorAll("button")].find((b) => b.textContent === "settings.cardRetry");
const hint = () => row().querySelector('[role="status"]')?.textContent;

it("keeps the saved account through a pending read, rejection, unavailable list, empty list and recovery", async () => {
  const api = fx.api;
  const settings = { ...await api.getSettings(), defaultProfile: "Saved" };
  let reject!: (e: Error) => void;
  const listProfiles = vi.fn(api.listProfiles.bind(api))
    .mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }))
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ defaultProfile: null, profiles: [] });
  const patchSettings = vi.fn(api.patchSettings.bind(api));
  fx.api = { ...api, getSettings: async () => settings, listProfiles, patchSettings };
  await render();
  expect(hint()).toBe("common.loading");
  expect(picker().dataset.tip).toBe(hint());
  expect(picker().disabled).toBe(true);
  expect(picker().textContent).toContain("Saved");
  expect(retry()).toBeUndefined();
  await act(async () => reject(new Error("private host text")));
  expect(row().textContent).not.toContain("private");
  for (const reason of ["agent-config.profiles.loadFailed", "agent-config.defaults.noProfileList", "agent-config.profiles.none"]) {
    expect(hint()).toBe(reason);
    expect(picker().dataset.tip).toBe(reason);
    expect(picker().disabled).toBe(true);
    expect(picker().textContent).toContain("Saved");
    expect(document.getElementById(picker().getAttribute("aria-describedby")!)?.textContent).toBe(reason);
    expect(div.querySelector<HTMLButtonElement>('#settings-newAgent [role="switch"]')?.disabled).toBe(false);
    await act(async () => retry()!.click());
  }
  expect(picker().disabled).toBe(false);
  expect(picker().textContent).toContain("Saved");
  expect(hint()).toBeUndefined();
  expect(retry()).toBeUndefined();
  expect(listProfiles).toHaveBeenCalledTimes(4);
  expect(patchSettings).not.toHaveBeenCalled();
});

it("shows just the read code in both places, keeps the saved value and clears the issue on retry", async () => {
  const api = fx.api;
  const settings = { ...await api.getSettings(), defaultProfile: "Saved" };
  const listProfiles = vi.fn(api.listProfiles.bind(api))
    .mockRejectedValueOnce(new Error("Error invoking remote method 'desktop': Error: host_unavailable: PRIVATE /private/file"))
    .mockRejectedValueOnce(new Error("x_" + "a".repeat(64) + ": PRIVATE"));
  const patchSettings = vi.fn(api.patchSettings.bind(api));
  fx.api = { ...api, getSettings: async () => settings, listProfiles, patchSettings };
  await render();
  for (const text of ["agent-config.profiles.loadFailed (host_unavailable)", "agent-config.profiles.loadFailed"]) {
    expect(hint()).toBe(text);
    expect(picker().dataset.tip).toBe(text);
    expect(picker().disabled).toBe(true);
    expect(picker().textContent).toContain("Saved");
    expect(row().outerHTML).not.toMatch(/PRIVATE|private\/file|Error invoking remote method|x_aaaa/);
    await act(async () => retry()!.click());
  }
  expect(hint()).toBeUndefined();
  expect(picker().disabled).toBe(false);
  expect(picker().dataset.tip).toBe("Saved");
  expect(listProfiles).toHaveBeenCalledTimes(3);
  expect(patchSettings).not.toHaveBeenCalled();
});

it("also explains a disabled native select when no account was saved", async () => {
  const api = fx.api;
  const settings = { ...await api.getSettings(), defaultProfile: null };
  const listProfiles = vi.fn(api.listProfiles.bind(api)).mockRejectedValueOnce(new Error("profile_list_failed: PRIVATE"));
  const patchSettings = vi.fn(api.patchSettings.bind(api));
  fx.api = { ...api, getSettings: async () => settings, listProfiles, patchSettings };
  await render();
  const select = row().querySelector("select")!;
  expect(select.disabled).toBe(true);
  expect(select.value).toBe("");
  expect(hint()).toBe("agent-config.profiles.loadFailed (profile_list_failed)");
  expect(select.dataset.tip).toBe(hint());
  expect(row().outerHTML).not.toContain("PRIVATE");
  await act(async () => retry()!.click());
  expect(picker().disabled).toBe(false);
  expect(row().outerHTML).not.toContain("profile_list_failed");
  expect(patchSettings).not.toHaveBeenCalled();
});

it("discards the previous host's late list and retries only the active host", async () => {
  const api = fx.api;
  const settings = await api.getSettings();
  const saved = await api.listProfiles();
  let finish!: () => void;
  const oldRead = vi.fn(() => new Promise<typeof saved>((resolve) => { finish = () => resolve(saved); }));
  fx.api = { ...api, getSettings: async () => ({ ...settings, defaultProfile: "Old" }), listProfiles: oldRead };
  await render();
  expect(picker().textContent).toContain("Old");
  fx.host = "other";
  const newRead = vi.fn(api.listProfiles.bind(api)).mockResolvedValueOnce(null);
  fx.api = { ...api, getSettings: async () => ({ ...settings, defaultProfile: "Current" }), listProfiles: newRead };
  await render();
  await act(async () => finish());
  expect(hint()).toBe("agent-config.defaults.noProfileList");
  expect(picker().textContent).toContain("Current");
  await act(async () => retry()!.click());
  expect(picker().disabled).toBe(false);
  expect(oldRead).toHaveBeenCalledOnce();
  expect(newRead).toHaveBeenCalledTimes(2);
});

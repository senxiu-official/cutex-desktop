// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderAfterLayout } from "../src/renderer/src/components/BootWindow";

const control = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/bridge", () => ({
  bridge: { window: { nativeControls: null, control } },
}));
vi.mock("../src/renderer/src/lib/appearance", () => ({ getAppearance: () => ({ zoom: 100 }) }));
vi.mock("../src/renderer/src/i18n", () => ({
  I18nProvider: ({ children }: { children: React.ReactNode }) => children,
  useI18n: () => ({ t: (key: string) => key }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.innerHTML = '<div id="root"><div id="boot-splash"></div></div>';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("allows window actions during a slow layout read without mounting the workspace or reporting ready early", async () => {
  const splash = document.getElementById("boot-splash");
  let release!: () => void;
  const layout = new Promise<void>(resolve => { release = resolve; });
  const startWorkspace = vi.fn();
  const appRoot = document.getElementById("root")!;
  const boot = renderAfterLayout(appRoot, layout, Promise.resolve(), Promise.resolve(), startWorkspace);
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(document.getElementById("boot-splash")).toBe(splash);
  const maximize = appRoot.querySelector<HTMLButtonElement>('[data-boot-window] [data-window-button="maximize"]');
  expect(maximize).not.toBeNull();
  act(() => maximize!.click());
  expect(control).toHaveBeenCalledWith("toggleMaximize", undefined);
  expect(startWorkspace).not.toHaveBeenCalled();
  await act(async () => { release(); await boot; });
  expect(document.querySelector("[data-boot-window]")).toBeNull();
  expect(startWorkspace).toHaveBeenCalledOnce();
});

it("never flashes controls on the fast fallback or renders ahead of the locale or cover", async () => {
  let language!: () => void, cover!: () => void;
  const locale = new Promise<void>(resolve => { language = resolve; });
  const backdrop = new Promise<void>(resolve => { cover = resolve; });
  const render = vi.fn();
  const boot = renderAfterLayout(document.getElementById("root")!, Promise.reject(Error("unavailable")), backdrop, locale, render);
  await vi.advanceTimersByTimeAsync(500);
  expect(document.querySelector("[data-boot-window]")).toBeNull();
  language();
  await vi.advanceTimersByTimeAsync(10);
  expect(render).not.toHaveBeenCalled();
  cover();
  await boot;
  await vi.advanceTimersByTimeAsync(500);
  expect(document.querySelector("[data-boot-window]")).toBeNull();
  expect(render).toHaveBeenCalledOnce();
});

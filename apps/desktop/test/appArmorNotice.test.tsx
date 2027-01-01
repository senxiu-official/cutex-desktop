// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { UpdateStatus } from "../src/shared/ipc";
import { UpdatesPage } from "../src/renderer/src/components/settings/AppSettings";

const fx = vi.hoisted(() => ({ status: null as UpdateStatus | null, apply: vi.fn(), confirm: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, apiFor: () => ({}), cleanIpcMessage: (value: string) => value,
  bridge: { on: () => () => {}, shell: { state: async () => ({ prefs: {} }) }, update: { apply: fx.apply } },
}));
vi.mock("../src/renderer/src/lib/update", async original => ({ ...await original<object>(), useUpdateStatus: () => fx.status }));
vi.mock("../src/renderer/src/lib/contextMenu", async original => ({ ...await original<object>(), confirmDialog: fx.confirm }));
vi.mock("../src/renderer/src/modules/Outlet", () => ({ SettingsSections: () => null }));
vi.mock("../src/renderer/src/i18n", async original => ({
  ...await original<object>(), useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));

it("shows selectable local AppArmor guidance and keeps the confirmed retry action", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const error = "AppArmor: profile missing\n<install path>\nreload the profile";
  const blocked: UpdateStatus = {
    state: "error", error, appArmorBlocked: true, binary: true, current: null,
    latest: { version: "0.3.2", subject: "Release", count: 0, commit: "", committedAt: "" },
  };
  const render = (status: UpdateStatus) => act(async () => {
    fx.status = status;
    root.render(createElement(UpdatesPage));
  });
  try {
    await render({ ...blocked, appArmorBlocked: undefined });
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("details p")?.textContent).toBe(error);
    expect(host.querySelector("details")?.open).toBe(false);
    await render(blocked);
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe(error);
    expect(alert?.classList.contains("select-text")).toBe(true);
    expect(alert?.classList.contains("whitespace-pre-wrap")).toBe(true);
    const retry = host.querySelector<HTMLButtonElement>("button[data-update-button]")!;
    expect(retry.textContent).toContain("update.retry");
    expect(fx.apply).not.toHaveBeenCalled();
    fx.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await act(async () => retry.click());
    expect(fx.apply).not.toHaveBeenCalled();
    await act(async () => retry.click());
    expect(fx.apply).toHaveBeenCalledOnce();
    await render({ ...blocked, state: "checking" });
    expect(host.textContent).not.toContain(error);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

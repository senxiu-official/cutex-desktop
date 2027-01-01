// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpenAtLoginRow } from "../src/renderer/src/components/settings/OpenAtLoginRow";
import type { LoginItemState } from "../src/shared/loginItem";

const shell = vi.hoisted(() => ({ loginItem: vi.fn(), setLoginItem: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { shell } }));
vi.mock("../src/renderer/src/i18n", () => ({
  hasMessage: () => true,
  useI18n: () => ({ t: (key: string, vars?: { path?: string }) => vars?.path ? key + " " + vars.path : key }),
}));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  SettingRow: ({ children, hint }: { children: ReactNode; hint?: ReactNode }) => createElement("div", {}, hint, children),
  Toggle: ({ checked, disabled, reason, onChange }: { checked: boolean; disabled: boolean; reason?: string; onChange: (v: boolean) => void }) =>
    createElement("button", { disabled, "data-tip": reason, onClick: () => onChange(!checked) }),
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  shell.loginItem.mockReset();
  shell.setLoginItem.mockReset();
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function render(state: LoginItemState) {
  shell.loginItem.mockResolvedValueOnce(state);
  await act(async () => root.render(createElement(OpenAtLoginRow, { trayAvailable: true })));
}

it.each(["unmanagedEntry", "staleLauncher"] as const)("disables both controls with a translated %s reason", async blocked => {
  await render({ blocked, enabled: true, startHidden: true });
  const buttons = [...host.querySelectorAll("button")];
  expect(buttons).toHaveLength(2);
  expect(buttons.every(button => button.disabled)).toBe(true);
  expect(host.textContent).toContain("shell.openAtLogin.block." + blocked);
  expect(host.textContent).not.toContain("shell.openAtLogin.pointsElsewhere");
  expect(shell.setLoginItem).not.toHaveBeenCalled();
});

it("shows the other installation's root in the hint and disabled switch tooltip", async () => {
  const path = "D:\\Apps\\另一 安装";
  await render({ enabled: false, startHidden: false, blocked: "otherInstallation", otherInstallationPath: path });
  const message = "shell.openAtLogin.block.otherInstallation " + path;
  expect(host.textContent).toContain(message);
  expect(host.querySelector("[data-open-at-login]")?.getAttribute("title")).toBe(message);
  expect(host.querySelector("button")?.dataset.tip).toBe(message);
  expect(host.querySelector("button")?.disabled).toBe(true);
  expect(shell.setLoginItem).not.toHaveBeenCalled();
});

it("falls back to the unmanaged reason when a partial response lacks the verified path", async () => {
  await render({ enabled: false, startHidden: false, blocked: "otherInstallation" });
  expect(host.querySelector("button")?.dataset.tip).toBe("shell.openAtLogin.block.unmanagedEntry");
  expect(host.querySelector("button")?.disabled).toBe(true);
});

it("allows verified repair and replaces a stale offer with the system's new blocking reason", async () => {
  await render({ blocked: null, enabled: false, startHidden: true, pointsElsewhere: true });
  const button = host.querySelector("button")!;
  expect(button.disabled).toBe(false);
  expect(host.textContent).toContain("shell.openAtLogin.pointsElsewhere");
  shell.setLoginItem.mockRejectedValueOnce(new Error("login_item_blocked: unmanagedEntry"));
  shell.loginItem.mockResolvedValueOnce({ blocked: "unmanagedEntry", enabled: false, startHidden: false });
  await act(async () => button.click());
  expect(shell.setLoginItem).toHaveBeenCalledWith(true, true);
  expect(button.disabled).toBe(true);
  expect(host.textContent).toContain("shell.openAtLogin.block.unmanagedEntry");
  expect(host.textContent).not.toContain("shell.openAtLogin.failed");
});

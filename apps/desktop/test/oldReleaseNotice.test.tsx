// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { OLD_RELEASE_RESOURCES_PENDING } from "../src/shared/releases";
import type { UpdateStatus } from "../src/shared/ipc";
import { zhCN } from "../src/renderer/src/modules/updater/i18n";
import { OldReleasesRow, OldReleasesSection } from "../src/renderer/src/components/settings/AppSettings";

const remove = vi.hoisted(() => vi.fn());
const measure = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, apiFor: () => ({}), cleanIpcMessage: (value: string) => value,
  bridge: { on: () => () => {}, update: { deleteOldReleases: remove, requestOldReleases: measure } },
}));
vi.mock("../src/renderer/src/lib/contextMenu", async original => ({ ...await original<object>(), confirmDialog: async () => true }));
vi.mock("../src/renderer/src/i18n", async original => ({
  ...await original<object>(), useI18n: () => ({ t: (key: string, vars?: Record<string, string>) =>
    key === "unknownCode.with" ? `${vars?.words}（${vars?.code}）` : zhCN[key as keyof typeof zhCN] ?? key, locale: "zh-CN" }),
}));

it("shows a non-destructive placeholder, offers retry on failure and hides an empty result", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  let fail!: () => void;
  // SettingRow's label includes its own local-scope help button. Check every action outside the label.
  const actions = () => [...host.querySelectorAll("button")].filter(button => !button.closest("[data-setting-label-line]"));
  measure.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(Error("private path")); }))
    .mockResolvedValueOnce(undefined);
  try {
    await act(async () => root.render(createElement(OldReleasesSection, { status: null })));
    expect(host.querySelector('[role="status"]')?.textContent).toBe(zhCN["updater.oldReleases.measuring"]);
    expect(actions()).toHaveLength(0);
    expect(host.textContent).not.toContain(zhCN["updater.oldReleases.delete"]);
    await act(async () => fail());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(zhCN["updater.oldReleases.measureFailed"]);
    expect(actions().map(button => button.textContent)).toEqual([zhCN["updater.updateCheck.retry"]]);
    expect(host.textContent).not.toContain(zhCN["updater.oldReleases.delete"]);
    await act(async () => actions()[0]!.click());
    expect(measure).toHaveBeenCalledTimes(2);
    expect(remove).not.toHaveBeenCalled();
    expect(host.textContent).toBe("");
    const status = { state: "idle", oldReleases: { count: 1, bytes: 1024, dir: "mock", autoDeleteDays: 30 } } as UpdateStatus;
    await act(async () => root.render(createElement(OldReleasesSection, { status })));
    expect(actions().map(button => button.textContent)).toEqual([zhCN["updater.oldReleases.delete"]]);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("replaces stale figures with both failures and marks incomplete totals after a read-only retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = (status: Partial<UpdateStatus>) => act(async () => {
    root.render(createElement(OldReleasesSection, { status: { state: "idle", ...status } as UpdateStatus }));
  });
  const previous = { count: 2, bytes: 1024, dir: "mock", autoDeleteDays: 30 };
  try {
    await show({ oldReleases: previous });
    expect(host.textContent).toContain(zhCN["updater.oldReleases.summary"]);
    await show({ oldReleasesIssue: { code: "EACCES", deleteFailed: true } });
    expect(host.textContent).not.toContain(zhCN["updater.oldReleases.summary"]);
    expect(host.textContent).toContain(zhCN["updater.oldReleases.deleteFailed"]);
    expect(host.textContent).toContain(zhCN["updater.oldReleases.measureFailed"] + "（EACCES）");
    measure.mockClear().mockResolvedValueOnce(undefined);
    await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === zhCN["updater.updateCheck.retry"])!.click());
    expect(measure).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    await show({ oldReleases: { ...previous, partialCode: "EPERM" } });
    expect(host.textContent).toContain(zhCN["updater.oldReleases.partial"] + "（EPERM）");
    expect(host.textContent).toContain(zhCN["updater.oldReleases.summary"]);
    expect(host.textContent).not.toContain(zhCN["updater.oldReleases.measureFailed"]);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("explains why cleanup was blocked, suggests recovery and clears the notice after a successful retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const status = { state: "idle", oldReleases: { count: 1, bytes: 1024, dir: "mock", autoDeleteDays: 30 } } as UpdateStatus;
  const click = () => act(async () => {
    [...host.querySelectorAll("button")].find(button => button.textContent === zhCN["updater.oldReleases.delete"])!.click();
  });
  try {
    act(() => root.render(createElement(OldReleasesRow, { status })));
    remove.mockRejectedValueOnce(Error(`IPC: ${OLD_RELEASE_RESOURCES_PENDING}`)).mockRejectedValueOnce(Error("busy")).mockResolvedValueOnce(status);
    await click();
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/已保留旧版本.*重启.*重试/);
    await click();
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/关闭.*重试/);
    await click();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

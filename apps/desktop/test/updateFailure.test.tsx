// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { MISSING_UPDATE_TOOLS, updateButtonVisible } from "../src/shared/update";
import { UpdateFailure } from "../src/renderer/src/components/settings/UpdateFailure";
import { UpdateButton } from "../src/renderer/src/components/UpdateButton";
import type { UpdateStatus } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  status: null as UpdateStatus | null,
  restartToRecover: vi.fn(async () => ({})),
  apply: vi.fn(async () => ({})),
  confirm: vi.fn(async (_text: string) => true),
  openSettings: vi.fn(),
}));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { update: { restartToRecover: fx.restartToRecover, apply: fx.apply } } }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: (text: string) => fx.confirm(text) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: { openSettings: typeof fx.openSettings }) => unknown) => select({ openSettings: fx.openSettings }) }));
vi.mock("../src/renderer/src/lib/update", async (importOriginal) => ({ ...(await importOriginal<object>()), useUpdateStatus: () => fx.status }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const t = (key: keyof typeof zhCN) => zhCN[key];
  return { useI18n: () => ({ t }), translate: t };
});

it("shows the failed step and a selectable reason before the expandable output", () => {
  const html = renderToStaticMarkup(
    <UpdateFailure status={{ state: "error", current: null, latest: null, step: "build", error: "build exited 1\nerror TS2304" }} />,
  );
  expect(html).toMatch(/构建失败.*select-text">build exited 1<.*<details><summary/);
  expect(html).toContain("error TS2304");
  expect(html).not.toContain("title=");
});

it("uses the translated prerequisite message without exposing an internal error token", () => {
  const html = renderToStaticMarkup(
    <UpdateFailure status={{ state: "error", current: null, latest: null, error: MISSING_UPDATE_TOOLS }} />,
  );
  expect(html).toContain("更新未完成");
  expect(html).toContain("corepack");
  expect(html).not.toContain(MISSING_UPDATE_TOOLS);
});

// Owner 2026-12-30: a switch this process cannot recover showed 重试更新, which did nothing (recoveryBlocked).
const blocked: UpdateStatus = {
  state: "error", step: "switch", restartToRecover: true, current: null,
  latest: { commit: "beeda97", committedAt: "2026-12-30T22:00:00Z", subject: "Next", count: 1 },
  error: "EPERM: operation not permitted, rename 'update-pending.json.tmp' -> 'update-pending.json'",
};
const manual: UpdateStatus = { ...blocked, latest: null, restartToRecover: undefined, manualRecovery: true, error: "the install link no longer points to D:\\x\\releases\\b" };

async function mount(status: UpdateStatus, iconOnly = false): Promise<HTMLButtonElement> {
  fx.status = status;
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(<UpdateButton iconOnly={iconOnly} />));
  return box.querySelector<HTMLButtonElement>("[data-update-button]")!;
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => { button.click(); await Promise.resolve(); });
}

async function press(status: UpdateStatus, iconOnly = false): Promise<HTMLButtonElement> {
  const button = await mount(status, iconOnly);
  await click(button);
  return button;
}

// Review P3-5: a restart is reversible, so 退出并重开 is the in-place click-twice (like 重启运行时), never a dialog.
it("a switch only the next start can resume offers 退出并重开: the first click arms it, the second quits and reopens", async () => {
  fx.confirm.mockClear(); fx.restartToRecover.mockClear(); fx.apply.mockClear();
  const button = await mount(blocked);
  expect(button.textContent).toContain("退出并重开");
  expect(button.textContent).not.toContain("重试更新");
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(button.getAttribute("data-tip")).toBe("左键点击「退出并重开」：应用（含托盘）完全退出后重新打开，会自动接着完成；仍不成功会退回原来的版本。");
  await click(button);
  expect(button.hasAttribute("data-armed")).toBe(true);
  expect(button.getAttribute("aria-label")).toBe("再左键点击一次退出并重开");
  expect(button.getAttribute("data-tip")).toBeNull();
  expect(fx.restartToRecover).not.toHaveBeenCalled();
  await click(button);
  expect(fx.restartToRecover).toHaveBeenCalledOnce();
  expect(button.hasAttribute("data-armed")).toBe(false);
  expect(fx.confirm).not.toHaveBeenCalled();
  expect(fx.apply).not.toHaveBeenCalled();
  fx.restartToRecover.mockClear();
  vi.useFakeTimers();
  try {
    const icon = await press(blocked, true);
    expect(icon.getAttribute("data-armed")).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(6000); });
    expect(icon.hasAttribute("data-armed")).toBe(false);
    expect(icon.getAttribute("aria-label")).toBe("退出并重开");
    await click(icon);
    expect(fx.restartToRecover).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
  const failure = renderToStaticMarkup(<UpdateFailure status={blocked} />);
  expect(failure).toContain("切换版本失败");
  expect(failure).toContain("左键点击「退出并重开」");
  expect(failure).toContain("EPERM");
});

it("a start that could not resume it says it needs manual handling; the press opens 设置 › 更新 (update log)", async () => {
  fx.openSettings.mockClear(); fx.restartToRecover.mockClear();
  expect(updateButtonVisible(manual)).toBe(true);
  const button = await press(manual);
  expect(button.textContent).toContain("更新需要处理");
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("data-tip")).toBe("重新打开后仍没能恢复这次更新，需要手动处理。请查看更新日志。");
  expect(fx.openSettings).toHaveBeenCalledWith("updates");
  expect(fx.restartToRecover).not.toHaveBeenCalled();
  const failure = renderToStaticMarkup(<UpdateFailure status={manual} />);
  expect(failure).toContain("需要手动处理");
  expect(failure).not.toContain("退出并重开");
});

it("an ordinary failed update still offers 重试更新, and only with something newer to install", () => {
  fx.status = { ...blocked, restartToRecover: undefined };
  const button = renderToStaticMarkup(<UpdateButton />);
  expect(button).toContain("重试更新");
  expect(button).not.toContain("aria-disabled");
  expect(renderToStaticMarkup(<UpdateFailure status={fx.status} />)).not.toContain("退出并重开");
  expect(updateButtonVisible({ ...fx.status, latest: null })).toBe(false);
});

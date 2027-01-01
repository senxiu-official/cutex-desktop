// @vitest-environment jsdom
// 「Profile」 → 「账号」 (owner 2026-12-15): Settings → 账号 says so once on an upgraded device, until closed; a fresh
// install (no desktop setting stored before this version's first run) never sees it.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const notice = await import("../src/renderer/src/lib/accountRenameNotice");
const { AccountRenameNotice } = await import("../src/renderer/src/components/settings/AccountRenameNotice");
const { zhCN, en } = await import("../src/renderer/src/lib/accountRenameMessages");

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(h(AccountRenameNotice)));
  return { host, done: () => { act(() => root.unmount()); host.remove(); } };
}

beforeEach(() => { localStorage.clear(); notice.resetAccountRenameNoticeForTest(); });

describe("the 「Profile」 → 「账号」 note", () => {
  it("shows on an upgraded device until closed, and stays closed after a restart", () => {
    localStorage.setItem("cutex-desktop.locale", "zh-CN");
    notice.primeAccountRenameNotice();
    const view = mount();
    expect(view.host.querySelector("[data-account-rename-notice]")?.textContent).toContain("accountRename.notice");
    act(() => view.host.querySelector<HTMLButtonElement>("button[aria-label='accountRename.dismiss']")!.click());
    expect(view.host.querySelector("[data-account-rename-notice]")).toBeNull();
    view.done();
    notice.resetAccountRenameNoticeForTest();
    const again = mount();
    expect(again.host.querySelector("[data-account-rename-notice]")).toBeNull();
    again.done();
  });

  it("never shows on a fresh install, even after its first settings are stored", () => {
    notice.primeAccountRenameNotice();
    localStorage.setItem("cutex-desktop.locale", "en");
    const view = mount();
    expect(view.host.querySelector("[data-account-rename-notice]")).toBeNull();
    view.done();
  });

  it("says it in both languages with the wording the owner gave", () => {
    expect(zhCN["accountRename.notice"]).toBe("「Profile」已改名为「账号」：这个叫法对{{agent}}更自然，功能不变。");
    expect(en["accountRename.notice"]).toContain("“Account”");
  });
});

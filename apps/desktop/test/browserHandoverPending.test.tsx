// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const controller = vi.hoisted(() => ({
  agents: vi.fn(async () => [{ sessionId: "agent-1", name: "Moth" }]),
  grant: vi.fn<() => Promise<boolean>>(),
  cancel: vi.fn(),
}));
vi.mock("../src/renderer/src/modules/browser/ownerController", () => ({ browserOwnerController: controller }));
vi.mock("../src/renderer/src/modules/browser/hosts", () => ({ useBrowserHostEpoch: () => "epoch" }));
vi.mock("../src/renderer/src/modules/browser/tabs", () => ({
  useBrowserEnabled: () => true,
  useBrowserView: () => ({ status: "attached", pool: "agent", guestId: "guest" }),
}));
vi.mock("../src/renderer/src/modules/browser/controlSettings", () => ({ useBrowserControlSettings: () => [{}] }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (state: object) => unknown) => select({}), sidebarOf: () => null }));
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));

import { BrowserMaidRow } from "../src/renderer/src/modules/browser/BrowserControls";

it("disables the picker during handover without flashing a busy error and restores the normal tip on cancellation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  let finish!: (granted: boolean) => void;
  controller.grant.mockReturnValue(new Promise<boolean>(resolve => { finish = resolve; }));
  try {
    await act(async () => root.render(createElement(BrowserMaidRow, { hostId: "host", tabKey: "tab" })));
    const picker = div.querySelector<HTMLButtonElement>('[data-browser-agent-select="grant"]')!;
    expect(picker.dataset.tip).toBe("browser.maid.handOverTip");
    await act(async () => picker.click());
    await act(async () => document.querySelector<HTMLElement>("[data-picker-index='0']")!.click());
    expect(controller.grant).toHaveBeenCalledOnce();
    expect(picker.disabled).toBe(true);
    expect(picker.getAttribute("aria-busy")).toBe("true");
    expect(picker.hasAttribute("data-tip")).toBe(false);
    expect(picker.hasAttribute("aria-description")).toBe(false);
    await act(async () => picker.click());
    expect(controller.agents).toHaveBeenCalledOnce();
    await act(async () => finish(false));
    expect(picker.disabled).toBe(false);
    expect(picker.hasAttribute("aria-busy")).toBe(false);
    expect(picker.dataset.tip).toBe("browser.maid.handOverTip");
  } finally {
    act(() => root.unmount());
    div.remove();
    if (scroll) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scroll);
    else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    vi.unstubAllGlobals();
  }
});

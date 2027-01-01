// @vitest-environment jsdom
// 置顶 for message popouts (owner 2026-12-14), renderer side (components/WindowControls PinOnTopButton): a toggle button
// named by its action (置顶 / 取消置顶), pressed and accent-filled while on; main's answer confirms it, a refusal puts it
// back; nothing in full screen or with a preload that cannot pin.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fx = vi.hoisted(() => ({ calls: [] as [string, boolean][], answer: true, listeners: new Map<string, (e: unknown) => void>() }));
vi.mock("../src/renderer/src/bridge", () => ({
  bridge: {
    on: (channel: string, fn: (e: unknown) => void) => (fx.listeners.set(channel, fn), () => {}),
    window: {
      nativeControls: null,
      control: async () => {},
      state: async () => ({ maximized: false, fullscreen: false, onTop: false }),
      desk: { setOnTop: async (deskId: string, on: boolean) => (fx.calls.push([deskId, on]), fx.answer) },
    },
  },
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string) => ({ "window.pinOnTop": "置顶", "window.unpinOnTop": "取消置顶" })[k] ?? k }) }));

const { PinOnTopButton } = await import("../src/renderer/src/components/WindowControls");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fx.calls = [];
  fx.answer = true;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const pin = () => host.querySelector<HTMLButtonElement>("[data-window-button=pin]");
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("PinOnTopButton", () => {
  it("toggles 置顶: the name says the action, aria-pressed says the state, main is asked for this popout", async () => {
    await act(async () => root.render(<PinOnTopButton deskId="p000000000001" />));
    await flush();
    expect([pin()!.getAttribute("aria-label"), pin()!.getAttribute("aria-pressed"), pin()!.dataset.tip]).toEqual(["置顶", "false", "置顶"]);
    await act(async () => pin()!.click());
    await flush();
    expect(fx.calls).toEqual([["p000000000001", true]]);
    expect([pin()!.getAttribute("aria-label"), pin()!.getAttribute("aria-pressed")]).toEqual(["取消置顶", "true"]);
    expect(pin()!.hasAttribute("data-on-top")).toBe(true);
    // main's state event agrees (or a later unpin from elsewhere): the button follows it.
    act(() => fx.listeners.get("deskWindow")!({ deskId: "p000000000001", kind: "state", maximized: false, fullscreen: false, onTop: false }));
    expect(pin()!.getAttribute("aria-pressed")).toBe("false");
  });

  it("main refuses: the pin goes back", async () => {
    fx.answer = false;
    await act(async () => root.render(<PinOnTopButton deskId="p000000000002" />));
    await flush();
    await act(async () => pin()!.click());
    await flush();
    expect(pin()!.getAttribute("aria-pressed")).toBe("false");
  });

  it("no pin until main says onTop (Linux Wayland and older mains never do)", async () => {
    await act(async () => root.render(<PinOnTopButton deskId="p000000000004" />));
    await flush();
    expect(pin()).not.toBeNull();
    act(() => fx.listeners.get("deskWindow")!({ deskId: "p000000000005", kind: "state", maximized: false, fullscreen: false }));
    await act(async () => root.render(<PinOnTopButton deskId="p000000000005" />));
    expect(pin()).toBeNull();
  });

  it("nothing in full screen", async () => {
    await act(async () => root.render(<PinOnTopButton deskId="p000000000003" />));
    await flush();
    act(() => fx.listeners.get("deskWindow")!({ deskId: "p000000000003", kind: "state", maximized: false, fullscreen: true }));
    expect(pin()).toBeNull();
  });
});

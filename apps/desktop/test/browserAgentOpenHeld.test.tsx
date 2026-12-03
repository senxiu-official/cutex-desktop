// @vitest-environment jsdom
// An agent's browser_open lands in a card the shell holds mounted (side.openHeld) while it is off screen, until the
// card's first open reaches main (2026-11-29: the Body's watch / bgplay hold reasons ran keepMounted(false) on mount,
// released that pre-hold, the card unmounted before mounting, and every off-screen agent open failed with
// target_closed at mount_wait). The shell here drops an off-screen card when its hold is released, as the real one does.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostsState } from "../src/shared/hosts";

const fakes = vi.hoisted(() => {
  const pending = () => new Promise<never>(() => {});
  const hostApi = { open: vi.fn(pending), close: vi.fn(async () => {}), list: vi.fn(async () => []), navigate: vi.fn(pending), back: vi.fn(pending), forward: vi.fn(pending),
    reload: vi.fn(pending), stop: vi.fn(pending), holdReady: vi.fn(async () => {}), releaseLease: vi.fn(async () => {}), setZoom: vi.fn(async () => {}) };
  const browser = { setEnabled: vi.fn(async () => {}), forHost: vi.fn((_host: string) => hostApi), subscribe: vi.fn(() => () => {}) };
  return { hostApi, browser, state: { hosts: null as HostsState | null }, bridge: { browser: browser as typeof browser | undefined, api: { openExternal: vi.fn() } } };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: fakes.bridge }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/modules/react", () => ({ useModulePref: (_id: string, _key: string, fallback: unknown) => [fallback, vi.fn()] }));
vi.mock("../src/renderer/src/store", () => ({
  sidebarOf: () => null,
  useApp: Object.assign((select: (state: typeof fakes.state) => unknown) => select(fakes.state), { getState: () => fakes.state, subscribe: () => () => {} }),
}));

import { browserCache } from "../src/renderer/src/modules/browser/browserCache";
import { browserActivation } from "../src/renderer/src/modules/browser/activation";
import { BrowserBody } from "../src/renderer/src/modules/browser/BrowserBody";
import { BROWSER_TAB, SERVICE_TAB, type BrowserState } from "../src/renderer/src/modules/browser/browserState";
import type { SideBodyProps } from "../src/renderer/src/modules/slots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const hosts = (): HostsState => ({ active: "local", hosts: [{ id: "local", conn: { epoch: "epoch-a" } }] }) as never;
let TAB_KEY = "";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  fakes.state = { hosts: hosts() };
  browserCache.clear();
  TAB_KEY = crypto.randomUUID();
  browserActivation.complete(browserActivation.begin());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

/** The held card of a pending agent open, as side.openHeld leaves it (agent binding, pendingOpen, pre-hold taken). */
function agentOpenProps(kind: string, url: string, visible: boolean, keepMounted: (hold: boolean) => boolean): SideBodyProps<BrowserState> {
  return { hostId: "local", sessionId: "pa-1", instance: { id: "side-1", kind, binding: { kind: "agent", hostId: "local", sessionId: "pa-1" },
    state: { url, title: "", tabKey: TAB_KEY, pendingOpen: "call-1", agentOpened: true }, pinned: true }, setState: vi.fn(), visible, active: visible, mode: "normal",
    where: "card", revealed: 0, close: vi.fn(), open: vi.fn(), keepMounted, held: true, keep: vi.fn() } as never;
}

describe("a held agent-open card", () => {
  it.each([
    ["web, off screen", BROWSER_TAB, "https://example.com/", false],
    ["cutex:service/, off screen", SERVICE_TAB, "cutex:service/demo-app/", false],
    ["web, on screen", BROWSER_TAB, "https://example.com/", true],
    ["cutex:service/, on screen", SERVICE_TAB, "cutex:service/demo-app/", true],
  ] as const)("%s: never releases the pre-hold on mount and asks main to mount (open, never close)", async (_name, kind, url, visible) => {
    const released: boolean[] = [];
    // The shell: an off-screen card whose hold is released is unmounted (sideKeep drops it).
    const keepMounted = vi.fn((hold: boolean) => {
      if (!hold) released.push(hold);
      if (!hold && !visible) queueMicrotask(() => act(() => root.render(null)));
      return hold;
    });
    act(() => root.render(h(BrowserBody, agentOpenProps(kind, url, visible, keepMounted))));
    await flush();
    expect(keepMounted).not.toHaveBeenCalledWith(false);
    expect(released).toEqual([]);
    expect(fakes.hostApi.close).not.toHaveBeenCalled();
    expect(fakes.hostApi.open).toHaveBeenCalledTimes(1);
    expect(fakes.hostApi.open).toHaveBeenCalledWith(TAB_KEY, url, undefined, expect.objectContaining({ agentOpened: true, pendingOpen: "call-1" }));
  });

  it("the shell model above does close the card when a hold is released off screen (the 2026-11-29 failure)", async () => {
    const keepMounted = vi.fn((hold: boolean) => hold);
    act(() => root.render(h(BrowserBody, agentOpenProps(BROWSER_TAB, "https://example.com/", false, keepMounted))));
    // What the regression did: the pre-hold released before the first open ran.
    act(() => root.render(null));
    await flush();
    expect(fakes.hostApi.open).not.toHaveBeenCalled();
    expect(fakes.hostApi.close).toHaveBeenCalledWith(TAB_KEY, { unmount: true });
  });
});

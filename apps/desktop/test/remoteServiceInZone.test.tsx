// @vitest-environment jsdom
// Another host's service (owner 2026-12-05, 公共区 plan A + across hosts: 「开服务偶尔还会被带到服务负责人那边去」): it opens
// in this window's 公共区 — the tab bound to its own host, the selected agent unchanged, the focus left in the
// conversation — from every entry point: the 服务 page / lines / cards (openService), a home pin (openPin), ⌘K
// (planOpen → runOpen), an agent's reveal card (openRevealed), a service link (openServiceRef) and a service
// notification. Until 12-05 the app switched to an agent of that host first (openOnItsHost, Director 2026-11-24).
// Never the system browser for a remote host; the browser module off keeps the window-wide toast. lib/services.ts.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({ shown: "local", sideOpen: vi.fn(), openService: vi.fn(), openExternal: vi.fn(), openAgent: vi.fn() }));

vi.mock("../src/renderer/src/bridge", () => ({
  api: { openService: (...a: unknown[]) => m.openService(...a), openExternal: (...a: unknown[]) => m.openExternal(...a) },
  apiFor: () => ({ openService: (...a: unknown[]) => m.openService(...a), openExternal: (...a: unknown[]) => m.openExternal(...a) }),
  bridge: {},
  onEvent: () => () => {},
  cleanIpcMessage: (s: string) => s,
}));
vi.mock("../src/renderer/src/modules/app", () => ({
  services: {
    side: { open: (...a: unknown[]) => m.sideOpen(...a) },
    ui: { notice: () => {} },
    refs: { open: async () => ({ status: "unavailable", reason: "gone" }) },
    panes: { open: () => ({ status: "unavailable", reason: "module-off" }) },
  },
}));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: (hostId: string) => hostId === m.shown }));

import { openService, openServiceExternal, openServiceTab } from "../src/renderer/src/lib/services";
import { useShelfToast } from "../src/renderer/src/lib/shelves";
import { ShelfToast } from "../src/renderer/src/components/side/ShelfToast";
import { I18nProvider } from "../src/renderer/src/i18n";
import { useApp } from "../src/renderer/src/store";
import { useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { emptyLayout, type SideLayout } from "../src/renderer/src/lib/sideLayout";
import type { ItemId } from "../src/renderer/src/modules/types";
import { openPin, openFailedText } from "../src/renderer/src/modules/home/open";
import { planOpen } from "../src/renderer/src/modules/quick-switch/model";
import { runOpen } from "../src/renderer/src/modules/quick-switch/open";
import { openRevealed } from "../src/renderer/src/modules/services/live";
import { openServiceRef } from "../src/renderer/src/modules/services/refTarget";
import { openServiceNotification } from "../src/renderer/src/modules/service-notify/open";
import { LOCAL_HOST_ID } from "../src/shared/hosts";

const REMOTE = "ssh-eva";
const SHELF = "s1";
let host: HTMLDivElement;
let root: Root;
const toastOnScreen = () => document.querySelector("[data-shelf-toast]")?.textContent ?? null;
const flush = async (fn: () => unknown) => {
  await act(async () => {
    await fn();
    await new Promise((r) => setTimeout(r, 0));
  });
};

/** The window's Shelf: the conversation's own page p1 (a local pane). */
function shelf(): SideLayout {
  const base = emptyLayout();
  return {
    ...base, open: true, seq: 100,
    pages: [{ id: "p1", groups: [], shelf: SHELF, cards: [{ id: "c1", kind: "browser.tab" as ItemId, tabs: ["i1"], active: "i1", size: 1, collapsed: false }] }],
    instances: { i1: { kind: "browser.tab" as ItemId, binding: { kind: "host", hostId: LOCAL_HOST_ID }, key: null, state: {} as never, v: 1, pinned: true, lastActiveAt: 0 } },
    shelves: [{ id: SHELF, side: "right", width: 400, active: "p1", options: { allowMixing: false, railPlacement: "outer" } } as never],
    activePage: "p1",
  };
}
/** What side.open does with a service tab: a page of its own at the end of the private zone, in view. */
function placeTab(_kind: string, params: { url: string }, opts: { binding: { kind: "host"; hostId: string } }) {
  const l = useSide.getState().layout;
  useSide.setState({
    layout: {
      ...l,
      pages: [...l.pages, { id: "p2", groups: [], shelf: SHELF, cards: [{ id: "c2", kind: "browser.service" as ItemId, tabs: ["i2"], active: "i2", size: 1, collapsed: false }] }],
      instances: { ...l.instances, i2: { kind: "browser.service" as ItemId, binding: opts.binding, key: params.url, state: {} as never, v: 1, pinned: true, lastActiveAt: 1 } },
      shelves: [{ ...l.shelves![0]!, active: "p2" }],
      activePage: "p2",
    },
  });
  return { status: "opened", where: "card", instanceId: "i2", pageId: "p2", reused: false };
}
const tabPage = () => useSide.getState().layout.pages.find((p) => p.cards.some((c) => c.tabs.includes("i2")));

beforeEach(() => {
  m.shown = LOCAL_HOST_ID;
  m.sideOpen.mockReset().mockImplementation(placeTab);
  m.openService.mockReset().mockResolvedValue({ slug: "board", url: "http://host-a:26180/", localUrl: "http://127.0.0.1:26180/" });
  m.openExternal.mockReset().mockResolvedValue(undefined);
  m.openAgent.mockReset();
  useApp.setState({ selectedId: "here", selectedHost: LOCAL_HOST_ID, view: { kind: "conversation" }, openAgent: m.openAgent, hosts: { active: LOCAL_HOST_ID, hosts: [{ id: REMOTE, label: "EVA" }] } as never });
  useSide.setState({ layout: shelf(), mode: null, focusedCard: null });
  act(() => useShelfToast.setState({ toast: null }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(h(I18nProvider, null, h(ShelfToast))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  act(() => useShelfToast.setState({ toast: null }));
});

/** Opened in the 公共区, bound to its host; the selected agent and the focus stay; nothing else. */
function inZone(url = "cutex:service/board/") {
  expect(m.sideOpen).toHaveBeenCalledWith("browser.service", { url }, expect.objectContaining({ binding: { kind: "host", hostId: REMOTE }, focus: false }));
  expect(tabPage()?.shared).toBe(true);
  expect(useSide.getState().layout.pages.find((p) => p.id === "p1")?.shared).toBeUndefined();
  expect(m.openAgent).not.toHaveBeenCalled();
  expect(useApp.getState().selectedId).toBe("here");
  expect(useApp.getState().selectedHost).toBe(LOCAL_HOST_ID);
  expect(m.openService).not.toHaveBeenCalled();
  expect(m.openExternal).not.toHaveBeenCalled();
  expect(toastOnScreen()).toBeNull();
}

describe("another host's service opens in the 公共区; the selected agent does not change", () => {
  it("the 服务 page / lines / cards (openService)", async () => {
    await flush(() => openService({ slug: "board" }, REMOTE));
    inZone();
  });

  it("a home pin of a host out of view", async () => {
    await flush(() => openPin({ hostId: REMOTE, kind: "service", key: "board" }, openFailedText));
    inZone();
  });

  it("⌘K (a service row of another host)", async () => {
    const plan = planOpen({ kind: "service", hostId: REMOTE, slug: "board" }, false, (id) => id === m.shown);
    expect(plan).toEqual({ via: "serviceTab", hostId: REMOTE, slug: "board" });
    let outcome: unknown;
    await flush(async () => {
      outcome = await runOpen(plan, { panesOpen: () => ({ status: "opened" }) as never, refsOpen: async () => ({ status: "stale" }), openServiceTab: async (slug, hostId) => void (await openServiceTab({ slug }, hostId)), openShelfPage: () => false, openRef: async () => false });
    });
    expect(outcome).toEqual({ ok: true });
    inZone();
  });

  it("an agent's reveal card", async () => {
    await flush(() => openRevealed({ services: { side: { open: (...a: unknown[]) => m.sideOpen(...a) }, ui: { notice: () => {} } }, t: (k: string) => k } as unknown as Parameters<typeof openRevealed>[0], { hostId: REMOTE, slug: "board", path: "/r/a.html" }));
    inZone("cutex:service/board/r/a.html");
  });

  it("a service link in an agent's reply", async () => {
    let r: unknown;
    await flush(async () => {
      r = await openServiceRef({ hostId: REMOTE, kind: "service", key: "board/x", title: "board", params: {} }, "auto");
    });
    expect(r).toEqual({ status: "opened", where: "card" });
    inZone("cutex:service/board/x");
  });

  it("a service notification", async () => {
    let r: unknown;
    await flush(async () => {
      r = await openServiceNotification({ hostId: REMOTE, slug: "board", path: "/" } as never, { open: () => ({ status: "opened" }) as never });
    });
    expect(r).toBe("other-host");
    inZone();
  });

  it("the Shelf's own host: the private zone as before, with the focus", async () => {
    m.shown = REMOTE;
    await flush(() => openService({ slug: "board" }, REMOTE));
    expect(m.sideOpen).toHaveBeenCalledWith("browser.service", { url: "cutex:service/board/" }, expect.objectContaining({ focus: true }));
    expect(tabPage()?.shared).toBeUndefined();
    expect(m.openAgent).not.toHaveBeenCalled();
  });

  it("already in the 公共区: it stays where it is", async () => {
    await flush(() => openService({ slug: "board" }, REMOTE));
    const before = useSide.getState().layout;
    m.sideOpen.mockImplementation(() => ({ status: "opened", where: "card", instanceId: "i2", pageId: "p2", reused: true }));
    await flush(() => openService({ slug: "board" }, REMOTE));
    expect(useSide.getState().layout).toBe(before);
  });
});

describe("fallbacks", () => {
  it("the browser module is off: the toast says so; no switch, never the system browser", async () => {
    m.sideOpen.mockReturnValue({ status: "unavailable", reason: "module-off" });
    await flush(() => openService({ slug: "board", displayName: "看板" } as never, REMOTE));
    expect(m.openAgent).not.toHaveBeenCalled();
    expect(m.openExternal).not.toHaveBeenCalled();
    expect(toastOnScreen()).toContain("看板");
  });

  it("「在系统浏览器中打开」 asked for a remote host's service: the in-app tab in the 公共区 instead", async () => {
    let opened: boolean | undefined;
    await flush(async () => {
      opened = await openServiceExternal({ slug: "board" }, REMOTE, "/");
    });
    expect(opened).toBe(true);
    inZone();
  });

  it("this machine's service out of view keeps the system browser (its loopback URL)", async () => {
    m.shown = REMOTE;
    await flush(() => openServiceExternal({ slug: "board" }, LOCAL_HOST_ID, "/"));
    expect(m.openAgent).not.toHaveBeenCalled();
    expect(m.openExternal).toHaveBeenCalledWith("http://127.0.0.1:26180/");
  });
});

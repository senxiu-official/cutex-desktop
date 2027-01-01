// @vitest-environment jsdom
// One tab per service (owner 2026-12-09, 「很不错！」; lib/serviceTabReuse, lib/services tabOpen): opening a service that
// already has a tab this window shows reveals that tab in place instead of opening another — the conversation's private
// zone first, then the 公共区; never a tab only another agent's private zone holds (not in this window's layout: a new
// tab, no notice), one an agent opened or holds, or another host's tab of the same name. A plain open leaves the page
// where it is; a deep link goes there in that tab. Middle click / Ctrl(Cmd)+click / 「在新标签页打开」 and the per-service
// 打开方式 「每次新开」 open a new tab.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({ shown: "local", sideOpen: vi.fn(), reveal: vi.fn(), openService: vi.fn(), openExternal: vi.fn(), notice: vi.fn() }));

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
    ui: { notice: (...a: unknown[]) => m.notice(...a) },
    refs: { open: async () => ({ status: "unavailable", reason: "gone" }) },
    panes: { open: () => ({ status: "unavailable", reason: "module-off" }) },
  },
}));
vi.mock("../src/renderer/src/lib/sideServices", () => ({
  sideShowsHost: (hostId: string) => hostId === m.shown,
  sideRevealInstance: (...a: unknown[]) => m.reveal(...a),
}));
// The side view of the conversation "here" on the host the Shelf shows; every kind registered.
vi.mock("../src/renderer/src/lib/sideComponents", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/sideComponents")>()),
  sideViewNow: () => ({ hostId: m.shown, sessionId: "here", workspaceKey: null, available: () => true }),
}));

import { openService, openServiceTab } from "../src/renderer/src/lib/services";
import { findServiceTab, forcesNewTab, isDeepPath, serviceOpenMode, serviceSlugOfUrl, setServiceOpenMode, setServiceTabHooks } from "../src/renderer/src/lib/serviceTabReuse";
import { getUiPrefs, setUiPref } from "../src/renderer/src/lib/prefs";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import { useApp } from "../src/renderer/src/store";
import { useSide } from "../src/renderer/src/lib/sideLayoutStore";
import { emptyLayout, type SideLayout } from "../src/renderer/src/lib/sideLayout";
import type { SideBinding } from "../src/renderer/src/modules/slots";
import type { ItemId } from "../src/renderer/src/modules/types";
import { LOCAL_HOST_ID } from "../src/shared/hosts";

const REMOTE = "ssh-eva";
const SHELF = "s1";
const KIND = "browser.service" as ItemId;

interface Tab {
  id: string;
  page: "own" | "public";
  url?: string;
  hostId?: string;
  binding?: SideBinding;
  at?: number;
  agentOpened?: boolean;
  pendingOpen?: boolean;
}

/** The window's Shelf: the conversation's own page p1 (private zone) and a 公共区 page p9, holding `tabs`. */
function shelf(tabs: Tab[]): SideLayout {
  const base = emptyLayout();
  const card = (t: Tab) => ({ id: `c-${t.id}`, kind: KIND, tabs: [t.id], active: t.id, size: 1, collapsed: false });
  return {
    ...base,
    open: true,
    seq: 100,
    pages: [
      { id: "p1", groups: [], shelf: SHELF, cards: tabs.filter((t) => t.page === "own").map(card) },
      { id: "p9", groups: [], shelf: SHELF, shared: true, cards: tabs.filter((t) => t.page === "public").map(card) },
    ],
    instances: Object.fromEntries(
      tabs.map((t) => [
        t.id,
        {
          kind: KIND,
          binding: t.binding ?? { kind: "host", hostId: t.hostId ?? LOCAL_HOST_ID },
          key: null,
          state: { url: t.url ?? "cutex:service/board/", tabKey: `tk-${t.id}`, ...(t.agentOpened ? { agentOpened: true } : {}), ...(t.pendingOpen ? { pendingOpen: true } : {}) } as never,
          v: 1,
          pinned: true,
          lastActiveAt: t.at ?? 0,
        },
      ]),
    ),
    shelves: [{ id: SHELF, side: "right", width: 400, active: "p1", options: { allowMixing: false, railPlacement: "outer" } } as never],
    activePage: "p1",
  };
}

const held = new Set<string>();
const navigate = vi.fn();
const reopen = vi.fn();
let unhook: () => void;
const flush = async (fn: () => unknown) => {
  await act(async () => {
    await fn();
    await new Promise((r) => setTimeout(r, 0));
  });
};
const seed = (tabs: Tab[]) => useSide.setState({ layout: shelf(tabs), mode: null, focusedCard: null });
/** A new tab was opened (side.open), nothing reused. */
const openedNew = (hostId = LOCAL_HOST_ID, url = "cutex:service/board/") => {
  expect(m.sideOpen).toHaveBeenCalledWith(KIND, { url }, expect.objectContaining({ binding: { kind: "host", hostId } }));
  expect(m.reveal).not.toHaveBeenCalled();
};
/** Tab `id` was shown in place (focus when the Shelf shows its host), no new tab. */
const reused = (id: string, focus = true) => {
  expect(m.reveal).toHaveBeenCalledWith(id, focus);
  expect(m.sideOpen).not.toHaveBeenCalled();
};

beforeEach(() => {
  m.shown = LOCAL_HOST_ID;
  m.sideOpen.mockReset().mockReturnValue({ status: "opened", where: "card", instanceId: "new", pageId: "p1", reused: false });
  m.reveal.mockReset().mockImplementation((id: string) => ({ status: "revealed", instanceId: id, pageId: "p1" }));
  m.openService.mockReset();
  m.openExternal.mockReset();
  m.notice.mockReset();
  navigate.mockReset().mockReturnValue(true);
  reopen.mockReset();
  held.clear();
  unhook = setServiceTabHooks({ heldByAgent: (hostId, tabKey) => held.has(`${hostId}|${tabKey}`), navigate, reopen });
  setUiPref("serviceOpenNew", []);
  useApp.setState({ selectedId: "here", selectedHost: LOCAL_HOST_ID, view: { kind: "conversation" }, hosts: { active: LOCAL_HOST_ID, hosts: [{ id: REMOTE, label: "EVA" }] } as never });
});
afterEach(() => unhook());

describe("opening a service that has a tab in this window shows that tab", () => {
  it("in the conversation's private zone", async () => {
    seed([{ id: "a", page: "own" }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    reused("a");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("in this window's 公共区, shown there (not moved to the private zone)", async () => {
    seed([{ id: "a", page: "public" }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    reused("a");
    const page = useSide.getState().layout.pages.find((p) => p.cards.some((c) => c.tabs.includes("a")));
    expect(page?.shared).toBe(true);
  });

  it("the private zone first when both have one, then the tab used last", async () => {
    seed([
      { id: "pub", page: "public", at: 50 },
      { id: "old", page: "own", at: 1 },
      { id: "recent", page: "own", at: 9 },
    ]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    reused("recent");
  });

  it("another host's service in the 公共区: shown without taking the focus", async () => {
    seed([{ id: "r", page: "public", hostId: REMOTE }]);
    await flush(() => openServiceTab({ slug: "board" }, REMOTE));
    reused("r", false);
  });

  it("the same for openServiceTab (links, reveal cards, notifications, ⌘K)", async () => {
    seed([{ id: "a", page: "own" }]);
    expect(await openServiceTab({ slug: "board" }, LOCAL_HOST_ID)).toBe("opened");
    reused("a");
  });
});

describe("a new tab opens instead", () => {
  it("the service's only tab is in another agent's private zone (not in this window's layout): no notice", async () => {
    seed([{ id: "x", page: "own", url: "cutex:service/notes/" }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
    expect(m.notice).not.toHaveBeenCalled();
  });

  it("a tab of this host bound to another agent's private zone is not visible here", async () => {
    seed([{ id: "x", page: "own", binding: { kind: "agent", hostId: LOCAL_HOST_ID, sessionId: "other" } }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
  });

  it("the tab was opened by an agent", async () => {
    seed([{ id: "a", page: "own", agentOpened: true }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
  });

  it("an agent holds the tab now (its browser lease)", async () => {
    seed([{ id: "a", page: "own" }]);
    held.add(`${LOCAL_HOST_ID}|tk-a`);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
  });

  it("the tab is still being opened", async () => {
    seed([{ id: "a", page: "own", pendingOpen: true }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
  });

  it("across hosts: another host's tab of the same service name is not this host's service", async () => {
    seed([{ id: "r", page: "public", hostId: REMOTE }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
    m.sideOpen.mockClear();
    seed([{ id: "l", page: "public" }]);
    await flush(() => openService({ slug: "board" }, REMOTE));
    openedNew(REMOTE);
  });

  it("forced: 「在新标签页打开」, middle click, Ctrl+click", async () => {
    seed([{ id: "a", page: "own" }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID, "/", { newTab: true }));
    openedNew();
    m.sideOpen.mockClear();
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID, "/", { newTab: forcesNewTab({ button: 0, ctrlKey: true }, false) }));
    openedNew();
    m.sideOpen.mockClear();
    await flush(() => openServiceTab({ slug: "board" }, LOCAL_HOST_ID, "/", { newTab: forcesNewTab({ button: 1 }, false) }));
    openedNew();
  });

  it("the service's 打开方式 is 「每次新开」 (per host and service, kept on this computer)", async () => {
    seed([{ id: "a", page: "own" }]);
    setServiceOpenMode(LOCAL_HOST_ID, "board", "new");
    expect(getUiPrefs().serviceOpenNew).toEqual([hostKey(LOCAL_HOST_ID, "board")]);
    expect(serviceOpenMode(LOCAL_HOST_ID, "board")).toBe("new");
    expect(serviceOpenMode(REMOTE, "board")).toBe("reuse");
    expect(serviceOpenMode(LOCAL_HOST_ID, "notes")).toBe("reuse");
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    openedNew();
    m.sideOpen.mockClear();
    setServiceOpenMode(LOCAL_HOST_ID, "board", "reuse");
    expect(getUiPrefs().serviceOpenNew).toEqual([]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID));
    reused("a");
  });
});

describe("deep links", () => {
  it("a path goes there in the reused tab", async () => {
    seed([{ id: "a", page: "own" }]);
    await flush(() => openServiceTab({ slug: "board" }, LOCAL_HOST_ID, "/inbox/42?x=1"));
    reused("a");
    expect(navigate).toHaveBeenCalledWith(LOCAL_HOST_ID, "tk-a", "cutex:service/board/inbox/42?x=1");
    expect(reopen).not.toHaveBeenCalled();
  });

  it("a plain open (no path, or /) leaves the page where it is", async () => {
    seed([{ id: "a", page: "own", url: "cutex:service/board/inbox/7" }]);
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID, "/"));
    await flush(() => openService({ slug: "board" }, LOCAL_HOST_ID, ""));
    expect(m.reveal).toHaveBeenCalledTimes(2);
    expect(navigate).not.toHaveBeenCalled();
    expect(reopen.mock.calls).toEqual([[LOCAL_HOST_ID, "tk-a"], [LOCAL_HOST_ID, "tk-a"]]);
  });

  it("a new tab with a path opens at that path", async () => {
    seed([]);
    await flush(() => openServiceTab({ slug: "board" }, LOCAL_HOST_ID, "/inbox/42"));
    openedNew(LOCAL_HOST_ID, "cutex:service/board/inbox/42");
  });

  it("the tab cannot be shown: a new tab opens at the path", async () => {
    seed([{ id: "a", page: "own" }]);
    m.reveal.mockReturnValue({ status: "unavailable", reason: "gone" });
    await flush(() => openServiceTab({ slug: "board" }, LOCAL_HOST_ID, "/inbox/42"));
    expect(m.sideOpen).toHaveBeenCalledWith(KIND, { url: "cutex:service/board/inbox/42" }, expect.anything());
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("the pure rules", () => {
  const all = () => true;
  const none = () => false;
  it("findServiceTab: same host, same slug, visible, not agent-opened / held / pending", () => {
    const layout = shelf([
      { id: "other-slug", page: "own", url: "cutex:service/boards/" },
      { id: "other-host", page: "own", hostId: REMOTE },
      { id: "hidden", page: "own" },
      { id: "ok", page: "public", url: "cutex:service/board/x" },
    ]);
    expect(findServiceTab(layout, "board", LOCAL_HOST_ID, (id) => id !== "hidden", none)).toBe("ok");
    expect(findServiceTab(layout, "board", LOCAL_HOST_ID, all, (_h, key) => key === "tk-ok")).toBe("hidden");
    expect(findServiceTab(layout, "board", REMOTE, all, none)).toBe("other-host");
    expect(findServiceTab(layout, "nope", LOCAL_HOST_ID, all, none)).toBeNull();
  });

  it("serviceSlugOfUrl / isDeepPath", () => {
    expect(serviceSlugOfUrl("cutex:service/board")).toBe("board");
    expect(serviceSlugOfUrl("cutex:service/board/a/b?q")).toBe("board");
    expect(serviceSlugOfUrl("cutex:service/board?q")).toBe("board");
    expect(serviceSlugOfUrl("https://example.com/")).toBeNull();
    expect(serviceSlugOfUrl(undefined)).toBeNull();
    expect(isDeepPath("/")).toBe(false);
    expect(isDeepPath("")).toBe(false);
    expect(isDeepPath("//")).toBe(false);
    expect(isDeepPath(null)).toBe(false);
    expect(isDeepPath("/inbox")).toBe(true);
    expect(isDeepPath("inbox")).toBe(true);
  });

  it("forcesNewTab: middle click; Ctrl elsewhere, Cmd on macOS; a plain click never", () => {
    expect(forcesNewTab({ button: 1 }, false)).toBe(true);
    expect(forcesNewTab({ button: 1 }, true)).toBe(true);
    expect(forcesNewTab({ button: 0, ctrlKey: true }, false)).toBe(true);
    expect(forcesNewTab({ button: 0, ctrlKey: true }, true)).toBe(false);
    expect(forcesNewTab({ button: 0, metaKey: true }, true)).toBe(true);
    expect(forcesNewTab({ button: 0, metaKey: true }, false)).toBe(false);
    expect(forcesNewTab({ button: 0 }, false)).toBe(false);
  });
});

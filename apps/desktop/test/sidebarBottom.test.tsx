// @vitest-environment jsdom
// 侧栏底部 (owner 2026-12-05 「侧栏最底下东西太多」): 分开 (as before) · 合并 (更早的项目 inside 未分组; every host's
// 独立智能体 under one row, a host sub-header each only with more than one host) · 紧凑一行 (one row of icon + number,
// a click opens the group in place, again or Esc closes). Default 合并; older stored prefs read as 合并.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useOpenPage: () => null,
  usePageOf: () => null,
  useSlot: () => [],
}));

import type { SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../src/shared/ipc";
import { getUiPrefs, hostListKeys, readSidebarBottom, setUiPref, uiPrefDefault } from "../src/renderer/src/lib/prefs";
import { bottomPlan, compactItemOf, independentTotals, opensOnSelect } from "../src/renderer/src/lib/sidebarBottom";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { Sidebar } from "../src/renderer/src/components/Sidebar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe("the plan of each mode (pure)", () => {
  const base = { ungrouped: true, older: 3, independentHosts: 2, chats: 2, searching: false };

  it("分开: as before — nothing moves", () => {
    expect(bottomPlan({ ...base, mode: "separate" })).toEqual({ mode: "separate", olderInUngrouped: false, hostLayer: false, compact: [] });
  });

  it("合并: 更早的项目 inside 未分组, a host layer only with more than one host", () => {
    expect(bottomPlan({ ...base, mode: "merged" })).toEqual({ mode: "merged", olderInUngrouped: true, hostLayer: true, compact: [] });
    expect(bottomPlan({ ...base, mode: "merged", independentHosts: 1 }).hostLayer).toBe(false);
    // No 未分组 row (no folders): 更早的项目 keeps its own row; none older: nothing to fold in.
    expect(bottomPlan({ ...base, mode: "merged", ungrouped: false }).olderInUngrouped).toBe(false);
    expect(bottomPlan({ ...base, mode: "merged", older: 0 }).olderInUngrouped).toBe(false);
  });

  it("紧凑一行: one icon per group that has something; while searching, shown merged", () => {
    expect(bottomPlan({ ...base, mode: "compact" }).compact).toEqual(["ungrouped", "independent", "chats"]);
    expect(bottomPlan({ ...base, mode: "compact", ungrouped: false }).compact).toEqual(["older", "independent", "chats"]);
    expect(bottomPlan({ ...base, mode: "compact", ungrouped: false, older: 0, chats: 0 }).compact).toEqual(["independent"]);
    expect(bottomPlan({ ...base, mode: "compact", searching: true })).toMatchObject({ mode: "merged", compact: [] });
  });

  it("totals, the open-on-select rule and the compact holder", () => {
    expect(independentTotals([{ onlineCount: 2, runningCount: 1, needsYouCount: 0 }, { onlineCount: 3, runningCount: 0, needsYouCount: 2 }])).toEqual({ online: 5, running: 1, needs: 2 });
    expect(opensOnSelect(false, true, false)).toBe(true);
    expect(opensOnSelect(true, true, false)).toBe(false); // folded by hand while it holds the selection: stays folded
    expect(opensOnSelect(false, true, true)).toBe(false);
    expect(opensOnSelect(false, false, false)).toBe(false);
    expect(compactItemOf({ independent: true }, ["ungrouped", "independent"])).toBe("independent");
    expect(compactItemOf({ chats: true }, ["ungrouped", "independent"])).toBeNull();
  });

  it("the pref: default 合并; unknown or missing stored values read as 合并", () => {
    expect(uiPrefDefault("sidebarBottom")).toBe("merged");
    expect(readSidebarBottom(undefined)).toBe("merged");
    expect(readSidebarBottom("bogus")).toBe("merged");
    expect(readSidebarBottom("separate")).toBe("separate");
    expect(readSidebarBottom("compact")).toBe("compact");
  });
});

function session(id: string, name: string, project: string): SessionResource {
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  return { cutexSessionId: id, displayName: name, formalAgentName: name, registrationClass: null, lifecycle: "active", cwd: `/srv/${project}`, note: null, avatar: null, createdAt: null, activity: { lastConversationAt: at }, native: { threadId: `t-${id}`, schema: null }, runtime: { status: "online", activeTurnId: null } } as unknown as SessionResource;
}
function snapshot(host: string, agents: [string, string, string | null][]): SidebarSnapshot {
  return {
    active: agents.map(([id, n, p]) => session(id, n, p ?? "none")),
    retired: [],
    hostRows: Object.fromEntries(agents.map(([id, n, p]) => [id, { id, name: n, kind: "Agent", hostId: host, profile: null, cwd: null, state: "online", generation: 1, nativeId: null, projectId: p, projectName: null }])),
    projects: { projects: [{ project_id: "home", director_cutex_session_id: null, presentation: { display_name: "Home", badge_label: "H", color: "cyan" } }] },
  } as unknown as SidebarSnapshot;
}
const LOCAL = snapshot("local", [["l1", "Lumen", "home"], ["li", "Ivo", null]]);
const ALPHA = snapshot("alpha", [["ai", "Zeta", null], ["aj", "Yarrow", null]]);

let root: Root;
let container: HTMLElement;
function hosts(two: boolean) {
  useApp.setState({
    hosts: {
      active: "local",
      scope: two ? { kind: "all" } : { kind: "host", id: "local" },
      hosts: [
        { id: "local", kind: "local", label: "This PC", conn: { epoch: 1, daemon: { kind: "connected" } } },
        ...(two ? [{ id: "alpha", kind: "dev-direct", label: "alpha", conn: { epoch: 1, daemon: { kind: "connected" } } }] : []),
      ],
    } as never,
    daemon: { kind: "connected" } as never,
    selectedId: null,
    sidebar: LOCAL,
    byHost: two ? ({ alpha: { epoch: "a1", daemon: { kind: "connected" }, features: new Set(), featuresKnown: true, sidebar: ALPHA, approvals: null, services: null, waiting: {} } } as never) : ({} as never),
  });
}
async function render() {
  await act(async () => root.render(h(I18nProvider, null, h(Sidebar))));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const merged = () => container.querySelector<HTMLElement>("section[data-independent-merged]");
const hostGroups = () => [...container.querySelectorAll<HTMLElement>("section[data-independent-host]")];
const independentSections = () => [...container.querySelectorAll<HTMLElement>('section[data-group-key*="__independent__"]')];
const names = () => [...container.querySelectorAll<HTMLElement>("[data-row-selectable]")].map((r) => r.textContent ?? "");
const has = (name: string) => names().some((n) => n.includes(name));

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  setUiPref("sidebarLayout", "roster");
  setUiPref("foldedProjects", []);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setUiPref("sidebarBottom", "merged");
  setUiPref("foldedProjects", []);
});

describe("独立智能体 at the bottom", () => {
  it("分开: one row per host, as before", async () => {
    setUiPref("sidebarBottom", "separate");
    hosts(true);
    await render();
    expect(merged()).toBeNull();
    expect(independentSections()).toHaveLength(2);
  });

  it("合并, two hosts: one row over a light sub-header per host, each folding on its own (its old fold key)", async () => {
    setUiPref("sidebarBottom", "merged");
    hosts(true);
    await render();
    const row = merged()!;
    expect(row).not.toBeNull();
    expect(row.querySelector("[data-standalone-header]")!.textContent).toMatch(/3/); // 3 online over both hosts
    expect(hostGroups()).toHaveLength(2);
    expect(has("Zeta") && has("Ivo")).toBe(true);
    // Fold alpha's sub-group only.
    const alpha = hostGroups().find((s) => (s.dataset.groupKey ?? "").includes("alpha"))!;
    await act(async () => alpha.querySelector<HTMLElement>("button[aria-expanded]")!.click());
    expect(has("Zeta")).toBe(false);
    expect(has("Ivo")).toBe(true);
    expect(hostListKeys("foldedProjects", ["alpha"]).length).toBe(1); // the host group's own key, as before
    // Fold the whole row: both hosts go.
    await act(async () => row.querySelector<HTMLElement>("[data-standalone-header]")!.click());
    expect(has("Ivo")).toBe(false);
    expect(getUiPrefs().foldedProjects).toContain("__independent__");
    // Unfold both again (the host keys live past this test).
    await act(async () => merged()!.querySelector<HTMLElement>("[data-standalone-header]")!.click());
    await act(async () => hostGroups().find((s) => (s.dataset.groupKey ?? "").includes("alpha"))!.querySelector<HTMLElement>("button[aria-expanded]")!.click());
    expect(has("Zeta")).toBe(true);
  });

  it("合并 folded / 紧凑一行 closed: the group holding the conversation being viewed opens when the selection moves in", async () => {
    setUiPref("sidebarBottom", "merged");
    hosts(true);
    await render();
    await act(async () => merged()!.querySelector<HTMLElement>("[data-standalone-header]")!.click());
    expect(has("Zeta")).toBe(false);
    await act(async () => useApp.setState({ view: { kind: "conversation" } as never, selectedId: "ai", selectedHost: "alpha" } as never));
    expect(has("Zeta")).toBe(true);
    expect(getUiPrefs().foldedProjects).not.toContain("__independent__");
    await act(async () => useApp.setState({ selectedId: null } as never));

    setUiPref("sidebarBottom", "compact");
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(has("Zeta")).toBe(false);
    await act(async () => useApp.setState({ selectedId: "ai", selectedHost: "alpha" } as never));
    expect(has("Zeta")).toBe(true);
    expect(container.querySelector('[data-compact-item="independent"]')!.getAttribute("aria-pressed")).toBe("true");
    await act(async () => useApp.setState({ selectedId: null, selectedHost: null } as never));
    // The open panel is kept for the run: close it again.
    await act(async () => container.querySelector<HTMLElement>('[data-compact-item="independent"]')!.click());
  });

  it("合并, one host: no host layer — its group as before", async () => {
    setUiPref("sidebarBottom", "merged");
    hosts(false);
    await render();
    expect(merged()).toBeNull();
    expect(hostGroups()).toHaveLength(0);
    expect(independentSections()).toHaveLength(1);
    expect(has("Ivo")).toBe(true);
  });

  it("紧凑一行: icons with numbers; a click opens the group above the row, again or Esc closes", async () => {
    setUiPref("sidebarBottom", "compact");
    hosts(true);
    await render();
    const bar = container.querySelector<HTMLElement>("[data-compact-bar]")!;
    expect(bar).not.toBeNull();
    const item = bar.querySelector<HTMLElement>('[data-compact-item="independent"]')!;
    expect(item.textContent).toContain("3");
    expect(has("Zeta")).toBe(false);
    await act(async () => item.click());
    expect(item.getAttribute("aria-pressed")).toBe("true");
    expect(has("Zeta") && has("Ivo")).toBe(true);
    // The panel sits above the bar.
    const panel = merged()!;
    expect(panel.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => item.click());
    expect(has("Zeta")).toBe(false);
    await act(async () => item.click());
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(has("Zeta")).toBe(false);
    // Projects in no folder (no folders here) stay above as before.
    expect(has("Lumen")).toBe(true);
  });
});

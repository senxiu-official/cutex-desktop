// Ctrl+K finds an artifact on a host the Shelf does not show (review 0005c0c1 P1·2: the ref path answered
// `host-changed`). Real chain: directArtifactItems → planOpen → runOpen → lib/workspaces openRef → services.refs.open
// (lib/refServices refsOpen) → the artifact kind's `ref.target`. The workspace showing that host's agent is focused
// first (its agent's host lands a moment later); with no such workspace the open says `other-host`.
import { beforeEach, describe, expect, it, vi } from "vitest";

const X = "ssh-aaaa1111";
const m = vi.hoisted(() => ({
  opened: [] as unknown[],
  focusDelay: 20,
  focused: [] as string[],
  layout: null as unknown,
  host: {
    modules: [] as unknown[],
    entries: { "ref.target": [] as unknown[] } as Record<string, unknown[]>,
    statuses: () => new Map(),
    snapshot(slot: string): unknown[] {
      return this.entries[slot] ?? [];
    },
  },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/lib/sideComponents", () => ({ sideRegistry: () => new Map(), sideViewNow: () => ({ hostId: "local", sessionId: null, workspaceKey: null }), specFrom: () => null }));
vi.mock("../src/renderer/src/modules/app", () => ({ appModules: () => m.host, services: {} }));
// The panes: `main` shows a local agent, `p2` an agent of X. Focusing p2 selects its agent (its host lands later).
vi.mock("../src/renderer/src/lib/paneStore", async () => {
  const { useApp } = await import("../src/renderer/src/store");
  return {
    usePanes: { getState: () => ({ layout: m.layout }), setState: () => {}, subscribe: () => () => {} },
    focusConversationPane: (paneId: string) => {
      m.focused.push(paneId);
      setTimeout(() => useApp.setState({ selectedHost: paneId === "p2" ? X : null } as never), m.focusDelay);
    },
    closeConversationPane: () => {},
    openAgentBeside: () => {},
    setPaneLayout: () => {},
  };
});

const { useApp } = await import("../src/renderer/src/store");
const { defaultLayout } = await import("../src/renderer/src/lib/paneLayout");
const { planOpen } = await import("../src/renderer/src/modules/quick-switch/model");
const { runOpen } = await import("../src/renderer/src/modules/quick-switch/open");
const { directArtifactItems } = await import("../src/renderer/src/modules/quick-switch/direct");
const { artifactIdQuery } = await import("../src/renderer/src/lib/artifactIdQuery");
const { refsOpen } = await import("../src/renderer/src/lib/refServices");
const { openRef } = await import("../src/renderer/src/lib/workspaces");
const { sideShowsHost } = await import("../src/renderer/src/lib/sideServices");

function twoPanes(): unknown {
  const base = defaultLayout({ sidebarOpen: true, sidebarWidth: 240, hostId: "local", sessionId: "a1" }) as unknown as Record<string, any>;
  return {
    ...base,
    focus: "main",
    cols: [...base.cols, { w: 1, rows: [{ pane: "p2", h: 1 }] }],
    panes: { ...base.panes, p2: { tabs: ["p2"], active: "p2", at: 0 } },
    instances: { ...base.instances, p2: { ...base.instances.main, binding: { kind: "agent", hostId: X, sessionId: "b1" } } },
  };
}

describe("an artifact found on another host opens there", () => {
  const query = artifactIdQuery(`cutex:artifact/af-b4b1545a57ae4b0a88e07aaef8740c0f@4`)!;
  const [row] = directArtifactItems(query, [{ hostId: X, state: "done", item: { ref: query.ref, ok: true, artifactId: query.artifactId, name: "remote.md", kind: "report", version: 4, latestVersion: 6, mediaType: "text/markdown", archived: false } }], (k) => k);
  const deps = { refsOpen: (ref: never) => refsOpen(ref), openRef: (ref: never, mode: never, opts: never) => openRef(ref, mode, opts) } as never;
  beforeEach(() => {
    m.opened = [];
    m.focused = [];
    m.layout = twoPanes();
    m.host.entries = { "ref.target": [{ mode: "show", item: { kind: "artifact", open: async (ref: unknown) => (m.opened.push(ref), { status: "opened", where: "card" }) } }] };
    useApp.setState({ hosts: { active: "local", scope: { kind: "all" }, hosts: [{ id: "local", kind: "local" }, { id: X, kind: "ssh" }] }, selectedHost: null } as never);
  });

  it("through the workspace showing that host's agent: the exact version on that host", async () => {
    const paneOfHost = (h: string) => (h === X ? "p2" : h === "local" ? "main" : null);
    expect(sideShowsHost(X)).toBe(false);
    const plan = planOpen(row!.target, false, sideShowsHost, row!.title, paneOfHost);
    expect(plan).toMatchObject({ via: "workspace", mode: "replace", paneId: "p2", ref: { kind: "artifact", hostId: X, key: `${query.artifactId}@4` } });
    // Before the fix: the ref path, refused as another host's.
    expect(await runOpen(planOpen(row!.target, false, sideShowsHost, row!.title), deps)).toEqual({ ok: false, reason: "host-changed" });
    expect(await runOpen(plan, deps)).toEqual({ ok: true });
    expect(m.focused).toEqual(["p2"]);
    expect(m.opened).toEqual([expect.objectContaining({ hostId: X, kind: "artifact", key: `${query.artifactId}@4` })]);
  });
  it("beside too: the workspace of its host, not the other one", () => {
    expect(planOpen(row!.target, true, sideShowsHost, row!.title, () => "p2")).toMatchObject({ via: "workspace", paneId: "p2" });
  });
  it("no workspace of that host: a reason, nothing opened", async () => {
    const plan = planOpen(row!.target, false, sideShowsHost, row!.title, () => null);
    expect(plan).toEqual({ via: "fail", reason: "other-host" });
    expect(await runOpen(plan, deps)).toEqual({ ok: false, reason: "other-host" });
    expect(m.opened).toEqual([]);
  });
  it("a shown host keeps the Shelf open as before", () => {
    expect(planOpen({ ...row!.target, hostId: "local" } as never, false, sideShowsHost, row!.title, () => "main")).toMatchObject({ via: "panes" });
  });
});

// @vitest-environment jsdom
// A delegation's text links into its author's workspace when its source is known (owner 2026-12-21, review of f79a51f3c
// P3-1; lib/delegationTextSource, components/DelegationMarkdown): both parties agents of the record's host, the author a
// known one. The selected conversation never redirects a link, nothing is read before a click, and a text of unknown
// source (a paired host's mirror, a peer, an old host) stays inert.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  isDir: vi.fn(async (..._args: unknown[]) => false),
  open: vi.fn((..._args: unknown[]) => ({ status: "opened", instanceId: "i", where: "card", pageId: null, reused: false })),
  read: vi.fn(() => new Promise(() => {})),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/pathKind", () => ({ isWorkspaceDir: (...args: unknown[]) => fx.isDir(...(args as [])), isHostDir: async () => false }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideOpen: (...args: unknown[]) => fx.open(...(args as [])), sideShowsHost: () => true }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: {}, refs: { open: vi.fn() } } }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, value: unknown) => [value, () => {}], useModuleStatuses: () => new Map() }));
// Any host read (a thumbnail, a `cutex:` look-up, a host home) would go through hostApi.
vi.mock("../src/renderer/src/store", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, hostApi: vi.fn(() => ({ fsFile: fx.read, hostFile: fx.read, browseDirs: fx.read, home: fx.read })) };
});

import { hostApi, useApp } from "../src/renderer/src/store";
import { DelegationMarkdown } from "../src/renderer/src/components/DelegationMarkdown";
import { delegationTextSource, pairedAuthor } from "../src/renderer/src/lib/delegationTextSource";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sidebar = (rows: [string, string][]) => ({ hostRows: {}, projects: null, active: rows.map(([id, cwd]) => ({ cutexSessionId: id, cwd, displayName: id })), retired: [] });
const TEXT = "See [the log](logs/run.txt) and ![shot](shots/progress.png) and [notes](cutex:artifact/notes-1).";
let node: HTMLDivElement, root: Root;
beforeEach(() => {
  fx.isDir.mockClear(); fx.open.mockClear(); fx.read.mockClear(); vi.mocked(hostApi).mockClear();
  useApp.setState({
    hosts: null, selectedId: "selected-agent", selectedHost: "local", sidebar: sidebar([["selected-agent", "/selected"]]),
    features: new Set(["workspace-fs", "fs-file-read"]),
    byHost: { remote: { epoch: "r1", daemon: { kind: "connected" }, features: new Set(["workspace-fs", "fs-file-read"]), featuresKnown: true, sidebar: sidebar([["helper", "/helper"], ["lead", "/lead"]]), approvals: null, services: null, waiting: {} } },
  } as never);
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); });

async function draw(source: { hostId: string; sessionId: string } | null) {
  await act(async () => root.render(h(DelegationMarkdown, { text: TEXT, source })));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const fileLink = () => [...node.querySelectorAll<HTMLElement>('a[role="link"]')].find((a) => a.textContent?.includes("the log")) ?? null;
const opened = () => fx.open.mock.calls.at(-1) as unknown as [string, { path: string; scope: unknown }, { binding?: unknown }];

describe("which agent a delegation text belongs to", () => {
  const known = (id: string) => id === "lead" || id === "helper";
  const local = { requester: { kind: "agent" as const, cutexSessionId: "lead" }, target: "helper", remote: undefined, crossHost: undefined };
  it("both agents of the record's host: the brief is the requester's, the rest the handler's", () => {
    expect(delegationTextSource(local, "remote", "requester", known)).toEqual({ hostId: "remote", sessionId: "lead" });
    expect(delegationTextSource(local, "remote", "handler", known)).toEqual({ hostId: "remote", sessionId: "helper" });
    // Asked by the owner: the handler's words bind, the owner's brief has no workspace.
    const owner = { ...local, requester: { kind: "owner" as const } };
    expect(delegationTextSource(owner, "remote", "handler", known)).toEqual({ hostId: "remote", sessionId: "helper" });
    expect(delegationTextSource(owner, "remote", "requester", known)).toBeNull();
  });
  it("paired authors follow the receipt direction and a connected host identity, never a label", () => {
    const crossHost = { direction: "outbound", peer: { instanceId: "ci-" + "a".repeat(32), label: "machine" }, receipt: { state: "queued", reason: null, confirmedAt: null } } as const;
    const mirror = { ...local, remote: { label: "machine" } as never, crossHost };
    expect(pairedAuthor(mirror, "h1", "handler", "h2")).toEqual({ hostId: "h2", sessionId: "helper" });
    expect(pairedAuthor(mirror, "h1", "requester", "h2")).toEqual({ hostId: "h1", sessionId: "lead" });
    expect(pairedAuthor(mirror, "h1", "handler", null)).toBeNull();
    expect(pairedAuthor(mirror, "h1", "handler", "h1")).toBeNull();
    const incoming = { ...local, requester: { kind: "peer", peerId: "p", cutexSessionId: "other", label: "machine" }, crossHost: { ...crossHost, direction: "inbound" } } as const;
    expect(pairedAuthor(incoming, "h1", "requester", "h2")).toEqual({ hostId: "h2", sessionId: "other" });
    expect(pairedAuthor(incoming, "h1", "handler", "h2")).toEqual({ hostId: "h1", sessionId: "helper" });
    expect(pairedAuthor({ ...incoming, crossHost }, "h1", "requester", "h2")).toBeNull();
  });
  it("no source: a paired host's mirror, a peer requester, an old host's record without a requester, an unknown agent", () => {
    expect(delegationTextSource({ ...local, remote: { label: "Remote" } as never }, "remote", "handler", known)).toBeNull();
    expect(delegationTextSource({ ...local, requester: { kind: "peer", peerId: "p", cutexSessionId: "lead", label: "T" } }, "remote", "handler", known)).toBeNull();
    expect(delegationTextSource({ ...local, requester: undefined as never }, "remote", "handler", known)).toBeNull();
    expect(delegationTextSource({ ...local, target: "stranger" }, "remote", "handler", known)).toBeNull();
    expect(delegationTextSource({ ...local, requester: { kind: "agent", cutexSessionId: "stranger" } }, "remote", "handler", known)).toBeNull();
    expect(delegationTextSource(local, null, "handler", known)).toBeNull();
  });
});

describe("a delegation text with a known source", () => {
  it("a file link opens in the author's workspace on the record's host; nothing is read before the click", async () => {
    await draw({ hostId: "remote", sessionId: "helper" });
    expect(hostApi).not.toHaveBeenCalled();
    expect(fx.read).not.toHaveBeenCalled();
    expect(node.querySelector("img")).toBeNull();
    await act(async () => fileLink()!.click());
    expect(fx.isDir.mock.calls[0]?.slice(1, 3)).toEqual(["remote", { kind: "session", id: "helper" }]);
    expect(opened()[1]).toEqual({ path: "logs/run.txt", line: null, scope: { kind: "session", id: "helper" } });
    expect(opened()[2].binding).toEqual({ kind: "agent", hostId: "remote", sessionId: "helper" });
  });

  it("selecting another agent does not redirect it", async () => {
    await draw({ hostId: "remote", sessionId: "helper" });
    await act(async () => useApp.setState({ selectedId: "lead", selectedHost: "remote" } as never));
    await draw({ hostId: "remote", sessionId: "helper" });
    expect(hostApi).not.toHaveBeenCalled();
    await act(async () => fileLink()!.click());
    expect(opened()[1].scope).toEqual({ kind: "session", id: "helper" });
    expect(opened()[2].binding).toEqual({ kind: "agent", hostId: "remote", sessionId: "helper" });
  });

  it("no source (a remote delegation): inert, and this computer's host is never read", async () => {
    await draw(null);
    expect(fileLink()).toBeNull();
    expect(node.textContent).toContain("the log");
    expect(hostApi).not.toHaveBeenCalled();
    expect(fx.isDir).not.toHaveBeenCalled();
  });
});

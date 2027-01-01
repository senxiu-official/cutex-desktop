// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";
import { requestHostOf } from "../src/renderer/src/modules/personal-assistants/requestHost";

const fx = vi.hoisted(() => ({ picture: vi.fn(), prefetch: vi.fn(), open: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/directorAvatars", () => ({ useDirectorAvatarUrl: () => null }));
vi.mock("../src/renderer/src/lib/avatarStylePreview", () => ({ useStyleAssignmentPreview: () => null }));
vi.mock("../src/renderer/src/lib/portraitPacks", () => ({ usePortraitPacks: () => ({ index: null }), portraitRefOf: () => null, portraitFor: () => null, usePortraitImage: () => null }));
vi.mock("../src/renderer/src/lib/agentPictureRemote", async original => ({
  ...await original<object>(), useRemotePicture: (host: string, id: string, version: string) => {
    if (version) fx.picture(host, id, version);
    return null;
  },
}));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({
  useConvHost: () => "ssh", useConvSession: () => "self", useConvScope: () => null, convFeaturesOf: () => new Set(),
}));
vi.mock("../src/renderer/src/lib/conversationPrefetch", () => ({
  usePrefetchIntent: (target: unknown) => target ? { onFocus: () => fx.prefetch(target) } : {},
}));
vi.mock("../src/renderer/src/lib/useArchivedAgents", () => ({ archivedUnread: () => false }));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create(() => ({ openAgent: fx.open, pinned: new Set(), hosts: { active: "local" } })),
    sidebarOf: (s: { sidebar: unknown; byHost: Record<string, { sidebar: unknown }> }, host: string) => host === "local" ? s.sidebar : s.byHost[host]?.sidebar,
    featuresOf: () => new Set(), pinnedOn: () => new Set() };
});
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({
  sessionName: (host: PaHost | undefined, id: string) => host?.names.get(id) ?? id,
}));
vi.mock("../src/renderer/src/modules/TimelineRowFallback", () => ({ TimelineRowFallback: () => null }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ contextMenu: () => () => {} }));
vi.mock("../src/renderer/src/lib/menus", () => ({ copyText: () => {} }));
vi.mock("../src/renderer/src/lib/userLayoutToggle", () => ({ useUserLayoutToggle: () => (action: () => void) => action() }));
vi.mock("../src/renderer/src/lib/wakeBusyWaitView", () => ({ useWakeHint: () => null }));
vi.mock("../src/renderer/src/components/MessageSettlementControl", () => ({ MessageSettlementControl: () => null }));
vi.mock("../src/renderer/src/components/PeerAvatar", () => ({ PeerAvatar: () => h("span", { "data-directory": "" }) }));

import { useApp } from "../src/renderer/src/store";
import { BusMessage } from "../src/renderer/src/components/BusMessage";
import { noteProfileLooks, resetProfileLooksForTest } from "../src/renderer/src/lib/profileLooks";
import { AgentName } from "../src/renderer/src/modules/personal-assistants/PaMentions";
import { RequestUpdateView } from "../src/renderer/src/modules/personal-assistants/RequestUpdateRow";

const id = "cutex.aaaaaaaa-0000-4000-8000-000000fe61cc";
const paHost: PaHost = {
  hostId: "ssh", label: "Station", look: null, online: true, instanceId: "station", supported: true,
  features: { recurring: false, qualifiedRefs: true, ownerViews: true, crossHost: true, readiness: false },
  projects: [], names: new Map([[id, "Remote Director"]]),
};
const member = (displayName: string, model: string, version: string) => ({
  cutexSessionId: id, displayName, lifecycle: "active", runtimeDefaults: { model }, profile: null,
  runtime: { backend: "codex" }, native: {}, avatar: { kind: "picture", value: version.repeat(64) },
});
const remote = member("Remote Director", "claude-opus-4", "b");
const local = member("Local twin", "gpt-5", "a");
const snap = (active: unknown[]) => ({ active, retired: [], hostRows: {}, projects: null });
const replace = (active: unknown[], cached = false) => useApp.setState({ byHost: { ssh: { sidebar: { ...snap(active), cached } } } } as never);
let node: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useApp.setState({ sidebar: snap([local]) } as never);
  replace([remote]);
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); resetProfileLooksForTest(); vi.unstubAllGlobals(); });
const draw = (el: ReturnType<typeof h>) => act(() => root.render(el));
const frame = () => node.querySelector("[data-avatar-frame]")?.getAttribute("data-avatar-frame");
const link = () => node.querySelector<HTMLElement>('[role="link"]');

it("uses the request host for the director's photo, frame, prefetch and navigation", () => {
  draw(h(AgentName, { host: paHost, sessionId: id }));
  expect(node.textContent).toContain("Remote Director");
  expect(frame()).toBe("claude");
  expect(fx.picture).toHaveBeenCalledWith("ssh", id, "b".repeat(64));
  act(() => { link()!.focus(); link()!.click(); });
  expect(fx.prefetch).toHaveBeenCalledWith({ hostId: "ssh", sessionId: id });
  expect(fx.open).toHaveBeenCalledExactlyOnceWith(id, "ssh");
  act(() => replace([]));
  expect(link()).toBeNull();
  expect(node.textContent).toContain("Remote Director");
  expect(fx.picture.mock.calls.every(([host]) => host === "ssh")).toBe(true);
  draw(h(AgentName, { host: undefined, sessionId: id }));
  expect(link()).toBeNull();
  expect(node.querySelector("[data-avatar]")).toBeNull();
});

it("keeps a historical update name after access is lost and never links its local twin", () => {
  draw(h(RequestUpdateView, { update: { senderName: "Recorded", senderId: id, detail: "", requestId: "r", state: "clarification", kind: "clarify" } as never }));
  expect(link()?.dataset.agentLinkHost).toBe("ssh");
  act(() => replace([{ ...remote, visible: false }]));
  expect(link()).toBeNull();
  expect(node.textContent).toContain("Recorded");
  expect(node.textContent).not.toContain("Local twin");
  expect(node.querySelector("[data-avatar]")).toBeNull();
});

it("resolves an explicit foreign project only on a unique matching instance", () => {
  const home = { ...paHost, instanceId: "home", hostId: "local" };
  const request = { projectRef: { projectId: "p", instanceId: "station" } };
  expect(requestHostOf({}, home, [home, paHost])).toBe(home);
  expect(requestHostOf(request, home, [home, paHost])).toBe(paHost);
  expect(requestHostOf(request, home, [home])).toBeUndefined();
  expect(requestHostOf(request, home, [paHost, { ...paHost, hostId: "alias" }])).toBeUndefined();
});

const message = (props: Partial<Parameters<typeof BusMessage>[0]> = {}) => h(BusMessage, {
  direction: "in", senderId: id, sourceKind: "agent", name: "Recorded", text: "Note", mode: null,
  receivingHost: "ssh", onContextMenu: () => {}, ...props,
});
const sender = () => node.querySelector<HTMLElement>('[data-testid="bus-message-name"]')!;
it("uses only the receiving host for ordinary history, including a stale click and reappearance", () => {
  draw(message());
  expect(sender().textContent).toBe("Remote Director");
  expect(frame()).toBe("claude");
  expect(fx.picture).toHaveBeenCalledWith("ssh", id, "b".repeat(64));
  act(() => { sender().click(); });
  expect(fx.open).toHaveBeenCalledExactlyOnceWith(id, "ssh");
  const stale = sender();
  act(() => { replace([]); stale.click(); });
  expect(fx.open).toHaveBeenCalledTimes(1);
  for (const rows of [[], [{ ...remote, visible: false }]]) {
    act(() => replace(rows));
    expect(sender().textContent).toBe("Recorded");
    expect(sender().getAttribute("title")).toBe("Recorded");
    expect(link()).toBeNull();
    expect(frame()).not.toBe("openai");
  }
  act(() => replace([remote], true));
  expect(link()).toBeNull();
  act(() => replace([{ ...remote, displayName: "Returned" }]));
  expect(sender().textContent).toBe("Returned");
  act(() => { sender().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(fx.open).toHaveBeenCalledTimes(2);
  expect(fx.open).toHaveBeenLastCalledWith(id, "ssh");
  expect(fx.picture.mock.calls.every(([host]) => host === "ssh")).toBe(true);
  draw(message({ receivingHost: "local" }));
  expect(sender().textContent).toBe("Local twin");
  expect(frame()).toBe("openai");
  expect(fx.picture).toHaveBeenCalledWith("local", id, "a".repeat(64));
});

it("uses the verified direct peer session model with no profile or a model-less profile", () => {
  const instanceId = "ci-" + "a".repeat(32);
  const daemon = { kind: "connected", instanceId };
  const hosts = { active: "local", scope: { kind: "all" }, hosts: [{ id: "local" }, { id: "ssh", label: "Station", conn: { epoch: "ssh-1", daemon } }] };
  useApp.setState({ hosts } as never);
  noteProfileLooks("ssh", [{ id: "p", name: "shared", model: "", cliKind: "codex", appearance: {} } as never]);
  draw(message({ receivingHost: "local", sourceKind: "peer", peerInstanceId: instanceId }));
  expect(frame()).toBe("claude");
  expect(fx.picture).toHaveBeenCalledWith("ssh", id, "b".repeat(64));
  act(() => replace([{ ...remote, profile: "shared", runtimeDefaults: { model: "gemini-2.5-pro" } }]));
  expect(frame()).toBe("gemini");
  expect(link()).not.toBeNull();
  expect(fx.picture.mock.calls.every(([host]) => host === "ssh")).toBe(true);
  fx.picture.mockClear();
  act(() => replace([{ ...remote, visible: false }]));
  expect(node.querySelector("[data-directory]")).not.toBeNull();
  expect(link()).toBeNull();
  expect(fx.picture).not.toHaveBeenCalled();
});

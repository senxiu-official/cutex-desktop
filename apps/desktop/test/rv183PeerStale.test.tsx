// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PEER_AGENT_AVATAR_FEATURE, PEER_POLICY_DEFAULT, type PeerAgents, type PeerView } from "../src/shared/peers";

const fx = vi.hoisted(() => ({
  agents: vi.fn(),
  picture: vi.fn(),
  listeners: new Map<string, Set<(event: unknown) => void>>(),
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {},
  apiFor: (host: string) => ({
    peerAgents: (id: string) => fx.agents(host, id),
    peerAgentAvatarPicture: (peerId: string, id: string, version: string) => fx.picture(host, peerId, id, version),
    peerAudit: async () => [],
    peerInflight: async () => [],
  }),
  bridge: { on: (name: string, listener: (event: unknown) => void) => {
    const listeners = fx.listeners.get(name) ?? new Set();
    listeners.add(listener);
    fx.listeners.set(name, listeners);
    return () => listeners.delete(listener);
  } },
  onEvent: () => () => {},
  cleanIpcMessage: (message: string) => message,
}));
vi.mock("../src/renderer/src/i18n", async original => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
vi.mock("../src/renderer/src/components/settings/OwnerDevices", () => ({ useOwnerLocalLock: () => ({ locked: false, hint: null }) }));

const { useApp } = await import("../src/renderer/src/store");
const { TargetHostContext } = await import("../src/renderer/src/lib/targetHost");
const { PeerDetail } = await import("../src/renderer/src/modules/peers/PeerDetail");
const { resetRemotePictures } = await import("../src/renderer/src/lib/agentPictureRemote");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("RV183 healthy online peer: own directory read bumps lastSeenAt, worker emits peers/changed", async () => {
  const id = `ci-${"c".repeat(32)}`;
  const host = "receiver";
  const epoch = "receiver-1";
  const base: PeerView = { id, label: "fixture", hostId: "fixture", platform: "linux", urls: [], enabled: true, state: "online", lastSeenAt: "2026-12-30T01:00:00.000Z", policy: structuredClone(PEER_POLICY_DEFAULT) };
  base.policy.outbound.visibility = "all";
  const rows: PeerAgents["agents"] = [
    { cutexSessionId: "emoji", name: "Emoji agent", short: "emoji", status: "idle", runtime: "codex", avatar: { kind: "emoji", value: "🦉" }, presentation: { providerCategory: "codex", badgeColor: "#115588" } },
  ];
  // routes.rs refresh_directory: fetchedAt = now(), then last_seen_at = now() (ms precision).
  fx.agents.mockResolvedValueOnce({ fetchedAt: "2026-12-30T01:01:00.000Z", stale: false, agents: rows })
    .mockResolvedValueOnce({ fetchedAt: "2026-12-30T01:02:00.000Z", stale: false, agents: rows });
  const initial = useApp.getState();
  useApp.setState({
    hosts: { active: "local", hosts: [{ id: "local", kind: "local" }, { id: host, kind: "ssh", conn: { epoch } }] },
    byHost: { [host]: { features: new Set([PEER_AGENT_AVATAR_FEATURE]), daemon: { kind: "connected" } } },
  } as never);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const roster = () => container.querySelector("[data-testid=\"peer-agents\"]");
  const face = () => roster()?.querySelector("[data-avatar], [data-peer-presentation], img") ?? null;
  const reload = () => roster()?.closest("section")?.querySelector<HTMLButtonElement>("button[aria-label=\"settings.reload\"]");
  const render = (peer: PeerView) => root.render(h(TargetHostContext.Provider, { value: host }, h(PeerDetail, { peer, onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
  const changed = () => { for (const l of fx.listeners.get("hostEvent") ?? []) l({ hostId: host, epoch, envelope: { cutex: { method: "cutex/peers/changed", params: { peerId: id, reason: "state" } } } }); };
  const out: string[] = [];
  const note = (step: string) => out.push(`${step}: face=${!!face()} cachedWarn=${container.textContent?.includes("peers.agentsCached")} fetchedOk=${container.textContent?.includes("peers.agentsFetched")}`);
  try {
    await act(async () => render(base));
    note("1 open (fetched 01:01:00, lastSeen 01:00:00)");
    // the same refresh then set lastSeenAt 01:01:00.004; the worker loop (1 s) sees the peer view key change and publishes peers/changed
    await act(async () => { changed(); render({ ...base, lastSeenAt: "2026-12-30T01:01:00.004Z" }); });
    note("2 ~1s later: peers/changed(state) + list reload");
    await act(async () => reload()!.click());
    note("3 owner presses reload (fetched 01:02:00)");
    await act(async () => { changed(); render({ ...base, lastSeenAt: "2026-12-30T01:02:00.003Z" }); });
    note("4 ~1s later again");
    await act(async () => render({ ...base, lastSeenAt: "2026-12-30T01:02:00.003Z" }));
    console.log("RV183\n" + out.join("\n"));
  } finally {
    act(() => root.unmount());
    container.remove();
    useApp.setState({ hosts: initial.hosts, byHost: initial.byHost });
    resetRemotePictures();
  }
});

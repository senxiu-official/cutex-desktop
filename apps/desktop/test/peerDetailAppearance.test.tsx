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
  useI18n: () => ({ t: (key: string, params?: { t?: string }) => params?.t ? `${key} ${params.t}` : key, locale: "en" }),
}));
vi.mock("../src/renderer/src/components/settings/OwnerDevices", () => ({ useOwnerLocalLock: () => ({ locked: false, hint: null }) }));

const { useApp } = await import("../src/renderer/src/store");
const { TargetHostContext } = await import("../src/renderer/src/lib/targetHost");
const { PeerDetail } = await import("../src/renderer/src/modules/peers/PeerDetail");
const { resetRemotePictures } = await import("../src/renderer/src/lib/agentPictureRemote");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const authorityChanges = Object.entries<Partial<PeerView> | "updated" | "hostResync" | "accessChanged">({
  "peer update event": "updated",
  "host resync": "hostResync",
  "host access change": "accessChanged",
  "disabled peer": { enabled: false },
  "offline peer": { state: "unreachable" },
  "default none still lists exports and invalidates on change to all": { policy: { ...PEER_POLICY_DEFAULT, outbound: { visibility: "all" } } },
  "visibility switched off": { policy: { ...PEER_POLICY_DEFAULT, outbound: { visibility: "none" } } },
  "policy revision": { policyRevision: 2 },
  "assignee scope": { userId: "member" },
  "pairing epoch": { ownerPairEpoch: "fixture-new-pair" },
  "negotiated capabilities": { features: { declared: ["fixture"], negotiated: ["fixture"] } },
});

it.each(authorityChanges)("drops old appearances and pending replies on %s", async (_case, change) => {
  vi.useFakeTimers();
  fx.agents.mockReset();
  fx.picture.mockReset();
  const id = `ci-${"c".repeat(32)}`;
  const host = "receiver";
  const epoch = "receiver-1";
  const version = "c".repeat(64);
  const pictureUrl = "data:image/png;base64,cGVlcg==";
  const peer: PeerView = { id, label: "fixture", hostId: "fixture", platform: "linux", urls: [], enabled: true, state: "online", policy: structuredClone(PEER_POLICY_DEFAULT) };
  if (_case.startsWith("default none")) expect(peer.policy.outbound.visibility).toBe("none");
  else peer.policy.outbound.visibility = "all";
  const rows: PeerAgents["agents"] = [
    { cutexSessionId: "emoji", name: "Emoji agent", short: "emoji", status: "idle", runtime: "codex", avatar: { kind: "emoji", value: "🦉" }, presentation: { providerCategory: "codex", badgeColor: "#115588" } },
    { cutexSessionId: "picture", name: "Picture agent", short: "pic", status: "idle", runtime: "claude", avatarPicture: { kind: "picture", value: version, version }, presentation: { providerCategory: "claude", badgeColor: "#883C35" } },
    { cutexSessionId: "badge", name: "Badge agent", short: "badge", status: "idle", runtime: "codex", presentation: { providerCategory: "kimi", badgeColor: "#116699" } },
  ];
  let settleOldRead!: (directory: PeerAgents) => void;
  const oldRead = new Promise<PeerAgents>(resolve => { settleOldRead = resolve; });
  const fresh = { fetchedAt: "2026-12-30T01:01:00Z", stale: false, agents: rows };
  fx.agents.mockResolvedValueOnce(fresh).mockReturnValueOnce(oldRead)
    .mockResolvedValueOnce({ ...fresh, stale: true })
    .mockResolvedValueOnce({ fetchedAt: null, stale: true, agents: [] });
  fx.picture.mockResolvedValue({ dataUrl: pictureUrl });
  const initial = useApp.getState();
  useApp.setState({
    hosts: { active: "local", hosts: [{ id: "local", kind: "local" }, { id: host, kind: "ssh", conn: { epoch } }] },
    byHost: { [host]: { features: new Set([PEER_AGENT_AVATAR_FEATURE]), daemon: { kind: "connected" } } },
  } as never);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const roster = () => container.querySelector('[data-testid="peer-agents"]');
  const find = (name: string) => [...roster()!.querySelectorAll("li")].find(row => row.textContent?.includes(name));
  const directory = () => [...container.querySelectorAll("h3")].find(title => title.textContent === "peers.agents")?.closest("section");
  const reload = () => [...(directory()?.querySelectorAll("button") ?? [])]
    .find(button => button.getAttribute("aria-label") === "settings.reload" || button.textContent === "settings.reload");
  const render = (value: PeerView) => act(async () => root.render(h(TargetHostContext.Provider, { value: host }, h(PeerDetail, {
    peer: value, onBack: () => {}, onChanged: () => {}, onDeleted: () => {},
  }))));
  const emit = (event: string, reason?: string) => {
    for (const listener of fx.listeners.get(event) ?? []) {
      listener({ hostId: host, epoch, envelope: { cutex: { method: "cutex/peers/changed", params: { peerId: id, reason } } } });
    }
  };
  try {
    await render(peer);
    expect(find("Emoji agent")?.querySelector('[data-avatar-frame="openai"] img[alt="owl"]')).not.toBeNull();
    expect(find("Badge agent")?.querySelector('[data-peer-badge-color="#116699"]')).not.toBeNull();
    expect(find("Picture agent")?.querySelector('[data-avatar-frame="claude"] img')?.getAttribute("src")).toBe(pictureUrl);
    expect(fx.picture.mock.calls).toEqual([[host, id, "picture", version]]);

    await act(async () => { emit("hostEvent", "state"); await vi.advanceTimersByTimeAsync(1200); });
    await render({ ...peer, lastSeenAt: "2026-12-30T01:01:00.004Z" });
    expect(find("Badge agent")?.querySelector("[data-peer-badge-color]")).not.toBeNull();
    expect(directory()?.textContent).not.toContain("peers.agentsCached");
    expect(directory()?.textContent).toContain("peers.agentsFetched ");
    expect(directory()?.textContent).not.toContain(fresh.fetchedAt);
    expect(fx.agents).toHaveBeenCalledTimes(1);

    await act(async () => reload()!.click());
    if (typeof change === "string") await act(async () => { emit(change === "updated" ? "hostEvent" : change, change); });
    else await render({ ...peer, ...change });
    expect(roster()).toBeNull();
    if (_case === "disabled peer") {
      expect(reload()?.getAttribute("aria-disabled")).toBe("true");
      expect(reload()?.getAttribute("data-tip")).toContain("peers.enable");
      expect(directory()?.textContent).not.toContain("peers.agentsNone");
      await act(async () => reload()!.click());
      expect(fx.agents).toHaveBeenCalledTimes(2);
    }
    await render(peer);
    await act(async () => { settleOldRead(fresh); await vi.advanceTimersByTimeAsync(1200); });
    expect(roster()).toBeNull();
    expect(reload()?.textContent).toBe("settings.reload");
    expect(fx.agents).toHaveBeenCalledTimes(2);
    await act(async () => reload()!.click());
    expect(roster()?.textContent).toContain("Emoji agent");
    expect(roster()?.querySelector("[data-avatar], [data-peer-presentation]")).toBeNull();
    expect(directory()?.textContent).toContain("peers.agentsCached");
    expect(directory()?.textContent).not.toContain(fresh.fetchedAt);
    await act(async () => reload()!.click());
    expect(roster()).toBeNull();
    expect(container.textContent).toContain("peers.agentsNone");
    expect(fx.agents.mock.calls).toEqual(Array.from({ length: 4 }, () => [host, id]));
    expect(fx.picture).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    useApp.setState({ hosts: initial.hosts, byHost: initial.byHost });
    resetRemotePictures();
    vi.useRealTimers();
  }
});

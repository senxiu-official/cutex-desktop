// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  events: new Map<string, Set<(event: unknown) => void>>(),
  peers: vi.fn(),
  agents: vi.fn(),
  picture: vi.fn(),
}));

vi.mock("../src/renderer/src/bridge", () => ({
  apiFor: (hostId: string) => ({
    peers: () => fixture.peers(hostId),
    peerAgents: (peerId: string) => fixture.agents(hostId, peerId),
    peerAgentAvatarPicture: (peerId: string, sessionId: string, version: string) => fixture.picture(hostId, peerId, sessionId, version),
  }),
  bridge: {
    on: (type: string, listener: (event: unknown) => void) => {
      const listeners = fixture.events.get(type) ?? new Set();
      fixture.events.set(type, listeners);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
}));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return {
    useApp: create(() => ({ hosts: { active: "inbox", hosts: [{ id: "inbox", conn: { epoch: "epoch-1" } }] } })),
    featuresOf: () => new Set(["peers-v2", "peer-agent-avatar-pictures"]),
  };
});
vi.mock("../src/renderer/src/lib/hostScope", () => ({
  hostDaemon: () => ({ kind: "connected", instanceId: "ci-" + "0".repeat(32) }),
}));
vi.mock("../src/renderer/src/components/Avatar", () => ({
  Avatar: ({ seed, picture, avatar, agent }: { seed: string | null; picture: string | null; avatar: { value: string } | null; agent?: { tint?: string } }) =>
    h("div", { "data-face": picture ?? avatar?.value ?? "letters", "data-local-seed": seed ?? "", "data-tint": agent?.tint }),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/components/Parties", () => ({ WhoHost: ({ host }: { host: string }) => h("span", null, host) }));

import { PeerAvatar } from "../src/renderer/src/components/PeerAvatar";
import { PeerParty } from "../src/renderer/src/components/PeerParty";
import { resetRemotePictures } from "../src/renderer/src/lib/agentPictureRemote";
import { peerSideOf } from "../src/renderer/src/lib/delegations";
import { usePeerCatalogue } from "../src/renderer/src/lib/peerDirectory";
import { useApp } from "../src/renderer/src/store";

const PEER = "ci-" + "a".repeat(32);
const OTHER = "ci-" + "b".repeat(32);
const AGENT = "cutex.00000000-0000-0000-0000-000000000001";
const VERSION = "e".repeat(64);
const peer = (id: string) => ({ id, label: id, enabled: true, state: "online", policy: { outbound: { visibility: "all" } } });
const agent = { cutexSessionId: AGENT, name: "Shared", avatar: { kind: "emoji", value: "🦉" } };
const pictured = { ...agent, avatarPicture: { kind: "picture", value: VERSION, version: VERSION } };
const url = "data:image/png;base64,UEVFUg==";
let root: Root;
let el: HTMLDivElement;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function face(peerId = PEER, sessionId = AGENT) {
  return h(PeerAvatar, { hostId: "inbox", peerId, sessionId, name: "Shared@somewhere" });
}
function values(container: ParentNode = el) {
  return Array.from(container.querySelectorAll<HTMLElement>("[data-face]")).map(node => [node.dataset.face, node.dataset.localSeed]);
}
function changed() {
  for (const listener of fixture.events.get("hostEvent") ?? []) listener({
    hostId: "inbox", epoch: "epoch-1", envelope: { cutex: { method: "cutex/peers/changed" } },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetRemotePictures();
  fixture.peers.mockReset().mockResolvedValue({ peers: [peer(PEER), peer(OTHER)] });
  fixture.agents.mockReset().mockResolvedValue({ agents: [pictured] });
  fixture.picture.mockReset().mockResolvedValue({ dataUrl: url });
  el = document.createElement("div");
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("peer sender faces", () => {
  it("shares the candidate directory with visible faces and drops a withdrawn peer in both", async () => {
    const Catalogue = () => h("div", { "data-catalogue": usePeerCatalogue("inbox", true).map(dir => dir.peerId).join(" ") });
    await act(async () => root.render(h("div", null, h(Catalogue), face())));
    const catalogue = () => el.querySelector<HTMLElement>("[data-catalogue]")?.dataset.catalogue;
    expect(catalogue()).toBe(`${PEER} ${OTHER}`);
    expect(fixture.peers.mock.calls).toEqual([["inbox"]]);
    expect(fixture.agents.mock.calls.filter(([, id]) => id === PEER)).toHaveLength(1);
    expect(values()).toEqual([[url, ""]]);
    fixture.peers.mockResolvedValue({ peers: [peer(OTHER)] });
    act(changed);
    expect(catalogue()).toBe("");
    expect(values()).toEqual([["letters", ""]]);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(catalogue()).toBe(OTHER);
    expect(values()).toEqual([["letters", ""]]);
  });

  it("shares one directory and image read for repeated rows, and never borrows another peer's face", async () => {
    fixture.agents.mockImplementation(async (_host, id) => ({
      agents: id === PEER ? [pictured] : [{ ...agent, avatar: { kind: "emoji", value: "🐙" } }],
    }));
    await act(async () => root.render(h("div", null, face(), face(), face(OTHER), face(OTHER, "cutex.other"))));
    expect(fixture.peers.mock.calls).toEqual([["inbox"]]);
    expect(fixture.agents.mock.calls).toEqual([["inbox", PEER], ["inbox", OTHER]]);
    expect(fixture.picture.mock.calls).toEqual([["inbox", PEER, AGENT, VERSION]]);
    expect(values()).toEqual([[url, ""], [url, ""], ["🐙", ""], ["letters", ""]]);
    expect(el.querySelector("[data-peer-presentation], [data-tint]")).toBeNull();
  });

  it("uses separate profiles for equal session ids and removes the withdrawn or stale presentation", async () => {
    const east = { accountDisplayName: "Studio North", badgeColor: "#315EB7", providerCategory: "codex" };
    const west = { accountDisplayName: "Studio West", badgeColor: "#946BC0", providerCategory: "zai" };
    fixture.agents.mockImplementation(async (_host, id) => ({
      agents: [{ ...agent, runtime: "claude", presentation: id === PEER ? east : west }],
    }));
    const appearance = () => Array.from(el.querySelectorAll<HTMLElement>("[data-peer-presentation]")).map(node => ({
      account: node.title,
      color: node.querySelector("[data-peer-badge-color]")?.getAttribute("data-peer-badge-color"),
      tint: node.querySelector("[data-tint]")?.getAttribute("data-tint"),
    }));
    await act(async () => root.render(h("div", null, face(), face(OTHER))));
    expect(appearance()).toEqual([
      { account: "Studio North", color: "#315EB7", tint: "openai" },
      { account: "Studio West", color: "#946BC0", tint: "glm" },
    ]);
    expect(fixture.agents.mock.calls).toEqual([["inbox", PEER], ["inbox", OTHER]]);
    fixture.peers.mockResolvedValue({ peers: [peer(OTHER)] });
    act(changed);
    expect(appearance()).toEqual([]);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(appearance()).toEqual([{ account: "Studio West", color: "#946BC0", tint: "glm" }]);
    expect(fixture.agents.mock.calls).toEqual([["inbox", PEER], ["inbox", OTHER], ["inbox", OTHER]]);
    fixture.agents.mockResolvedValue({ stale: true, agents: [{ ...agent, presentation: west }] });
    act(changed);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(appearance()).toEqual([]);
    expect(el.querySelector("[data-tint]")).toBeNull();
  });

  it("clears a visible avatar on a peer change, with no retry of the directory once unpaired", async () => {
    await act(async () => root.render(face()));
    expect(values()).toEqual([[url, ""]]);
    fixture.peers.mockResolvedValue({ peers: [peer(OTHER)] });
    act(changed);
    expect(values()).toEqual([["letters", ""]]);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(fixture.agents).toHaveBeenCalledTimes(1);
    expect(values()).toEqual([["letters", ""]]);
  });

  it("gives inbound and outbound delegations with the same session id their respective faces", async () => {
    const inbound = peerSideOf({
      requester: { kind: "peer", peerId: PEER, cutexSessionId: AGENT, name: "Shared", label: "east" },
      target: "cutex.ag-local", targetName: null, remote: null,
    })!;
    const outbound = peerSideOf({
      requester: { kind: "owner" }, target: AGENT, targetName: null,
      remote: { peerId: OTHER, label: "west", targetName: "Shared", syncState: "synced" },
    })!;
    expect(inbound.side).toBe("requester");
    expect(outbound.side).toBe("target");
    fixture.agents.mockImplementation(async (_host, id) => ({
      agents: [id === PEER ? agent : { ...agent, avatar: { kind: "emoji", value: "🐙" } }],
    }));
    const party = (d: NonNullable<ReturnType<typeof peerSideOf>>) => h(PeerParty, {
      text: d.name, label: d.label, hostId: "inbox", peerId: d.peerId, sessionId: d.sessionId,
    });
    await act(async () => root.render(h("div", null, party(inbound), party(outbound))));
    const [from, to] = Array.from(el.querySelectorAll('[data-testid="peer-party"]'));
    expect(values(from!)).toEqual([["🦉", ""]]);
    expect(values(to!)).toEqual([["🐙", ""]]);
    expect(fixture.peers).toHaveBeenCalledExactlyOnceWith("inbox");
    expect(fixture.agents.mock.calls).toEqual([["inbox", PEER], ["inbox", OTHER]]);
    fixture.peers.mockResolvedValue({ peers: [peer(OTHER)] });
    act(changed);
    expect(values(from!)).toEqual([]);
    expect(from!.querySelector('svg')).not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(values(from!)).toEqual([]);
    expect(values(to!)).toEqual([["🐙", ""]]);
    expect(fixture.agents.mock.calls).toEqual([["inbox", PEER], ["inbox", OTHER], ["inbox", OTHER]]);
  });

  it("uses account and provider decoration for authorized parties with no configured avatar", async () => {
    fixture.agents.mockImplementation(async (_host, id) => ({ agents: [{
      cutexSessionId: AGENT,
      name: "Shared",
      presentation: id === PEER
        ? { accountDisplayName: "Studio North", badgeColor: "#315EB7", providerCategory: "codex" }
        : { badgeColor: "#946BC0", providerCategory: "zai" },
    }] }));
    const party = (peerId: string, sessionId = AGENT) => h(PeerParty, {
      text: "Shared", label: "same label", hostId: "inbox", peerId, sessionId,
    });
    await act(async () => root.render(h("div", null, party(PEER), party(OTHER), party(PEER, "cutex.unknown"))));
    const [named, unnamed, unknown] = [...el.querySelectorAll('[data-testid="peer-party"]')];
    const appearance = (node: Element) => node.querySelector("[data-peer-presentation]")?.getAttribute("title");
    expect(values(named!)).toEqual([["letters", ""]]);
    expect(named!.querySelector("[data-tint]")?.getAttribute("data-tint")).toBe("openai");
    expect(appearance(named!)).toBe("Studio North");
    expect(values(unnamed!)).toEqual([["letters", ""]]);
    expect(unnamed!.querySelector("[data-tint]")?.getAttribute("data-tint")).toBe("glm");
    expect(unnamed!.querySelector("[data-peer-badge-color]")?.getAttribute("data-peer-badge-color")).toBe("#946BC0");
    expect(appearance(unnamed!)).toBe("info.badgeTint");
    expect(values(unknown!)).toEqual([]);
    expect(unknown!.querySelector("svg")).not.toBeNull();
    expect(fixture.picture).not.toHaveBeenCalled();

    fixture.peers.mockResolvedValue({ peers: [peer(OTHER)] });
    act(changed);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(appearance(named!)).toBeUndefined();
    expect(named!.querySelector("svg")).not.toBeNull();
    expect(appearance(unnamed!)).toBe("info.badgeTint");
  });

  it("drops a directory reply that arrives after a revocation", async () => {
    let reply!: (value: { agents: typeof pictured[] }) => void;
    fixture.agents.mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    await act(async () => root.render(face()));
    expect(fixture.agents).toHaveBeenCalledWith("inbox", PEER);
    fixture.peers.mockResolvedValue({ peers: [] });
    act(changed);
    await act(async () => { reply({ agents: [pictured] }); await vi.advanceTimersByTimeAsync(100); });
    expect(values()).toEqual([["letters", ""]]);
    expect(fixture.picture).not.toHaveBeenCalled();
  });

  it("does not redisplay cached appearance when the refresh did not advance", async () => {
    fixture.agents.mockResolvedValue({ fetchedAt: "2026-12-30T00:00:00Z", agents: [pictured] });
    await act(async () => root.render(face()));
    expect(values()).toEqual([[url, ""]]);
    act(changed);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(values()).toEqual([["letters", ""]]);
    expect(fixture.picture).toHaveBeenCalledTimes(1);
  });

  it("reads again from a replacement connection and never renders the previous epoch", async () => {
    await act(async () => root.render(face()));
    expect(values()).toEqual([[url, ""]]);
    fixture.peers.mockResolvedValue({ peers: [] });
    await act(async () => useApp.setState({
      hosts: { active: "inbox", hosts: [{ id: "inbox", conn: { epoch: "epoch-2" } }] },
    } as never));
    expect(values()).toEqual([["letters", ""]]);
    expect(fixture.peers).toHaveBeenCalledTimes(2);
    expect(fixture.agents).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    root = createRoot(el);
    useApp.setState({ hosts: { active: "inbox", hosts: [{ id: "inbox", conn: { epoch: "epoch-1" } }] } } as never);
  });
});

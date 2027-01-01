// @vitest-environment jsdom
// 打开互联策略 (lib/peerLinksNav, owner 2026-12-16): the shared way into a host's 跨机协作 — Settings host, the 跨机协作
// sub-page, the list revealed — and, given a linked host, its details open once the list has it (the ask is then spent).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ list: null as unknown[] | null, openSettings: vi.fn(), host: vi.fn(), reveal: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/settingsHost", async (original) => ({ ...(await original<object>()), setSettingsHost: fx.host }));
vi.mock("../src/renderer/src/lib/settingsSearchView", async (original) => ({ ...(await original<object>()), requestSettingsReveal: fx.reveal }));
vi.mock("../src/renderer/src/modules/peers/hooks", () => ({
  usePeers: () => ({ list: fx.list, error: null, unsupported: false, put: () => {}, drop: () => {}, load: async () => {} }),
  usePeersSettings: () => ({ value: null, setValue: () => {}, error: null, setError: () => {} }),
  usePeerWrite: () => async () => null,
  usePeerWrites: () => ({ readOnly: false }),
}));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({ ...(await original<object>()), useTargetHostId: () => "host-a" }));
vi.mock("../src/renderer/src/modules/peers/PeerDetail", () => ({ PeerDetail: ({ peer }: { peer: { label: string } }) => h("div", { "data-peer-detail": peer.label }) }));
vi.mock("../src/renderer/src/modules/peers/PeerParts", () => ({ CopyButton: () => null, CopyInviteButton: () => null, ReadOnlyNotice: () => null, StateBadge: () => null }));

const { openPeerLinks, usePeerLinksFocus } = await import("../src/renderer/src/lib/peerLinksNav");
const { PeersPage } = await import("../src/renderer/src/modules/peers/PeersPage");
const { useApp } = await import("../src/renderer/src/store");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let node: HTMLDivElement;
beforeEach(() => {
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  useApp.setState({ openSettings: fx.openSettings } as never);
  usePeerLinksFocus.setState({ hostId: null, peerId: null, nonce: 0, spent: 0 });
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});
const peer = (id: string, label: string) => ({ id, label, hostId: label.toUpperCase(), platform: "linux", urls: [], enabled: true, state: "connected" });

it("opens the host's 跨主机设置 sub-page (协作 › 跨主机) with its list revealed, then the asked host's details once the list has it", async () => {
  openPeerLinks("host-a", "ci-b");
  expect(fx.host).toHaveBeenCalledWith("host-a");
  expect(fx.openSettings).toHaveBeenCalledWith("collab", { sub: "peers" });
  expect(fx.reveal).toHaveBeenCalledWith("peers-list");
  fx.list = null;
  await act(async () => root.render(h(PeersPage)));
  expect(node.querySelector("[data-peer-detail]")).toBeNull();
  fx.list = [peer("ci-a2", "lab"), peer("ci-b", "workstation")];
  await act(async () => root.render(h(PeersPage)));
  expect(node.querySelector("[data-peer-detail]")!.getAttribute("data-peer-detail")).toBe("workstation");
  const { nonce, spent } = usePeerLinksFocus.getState();
  expect(spent).toBe(nonce);
  // Astra review 2026-12-16 §1: a later link to the list closes the open record (it never stays on the old one).
  await act(async () => openPeerLinks("host-a", null));
  expect(node.querySelector("[data-peer-detail]")).toBeNull();
  // The same record asked again opens again.
  await act(async () => openPeerLinks("host-a", "ci-b"));
  expect(node.querySelector("[data-peer-detail]")?.getAttribute("data-peer-detail")).toBe("workstation");
  // A link to another host waits for that host (the page shows host-a here).
  await act(async () => openPeerLinks("host-b", null));
  expect(node.querySelector("[data-peer-detail]")?.getAttribute("data-peer-detail")).toBe("workstation");
});

it("a host the list does not have: the list stays, and the ask is spent", async () => {
  fx.list = [peer("ci-a2", "lab")];
  openPeerLinks("host-a", "ci-zz");
  await act(async () => root.render(h(PeersPage)));
  expect(node.querySelector("[data-peer-detail]")).toBeNull();
  const { nonce, spent } = usePeerLinksFocus.getState();
  expect(spent).toBe(nonce);
});

// @vitest-environment jsdom
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  state: {} as { hosts?: unknown; daemon?: unknown; byHost?: unknown; sidebars?: Record<string, unknown> },
}));

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: { host?: string }) =>
  vars?.host ? `${key} ${vars.host}` : key }) }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: (selector: (state: typeof fixture.state) => unknown) => selector(fixture.state),
  sidebarOf: (state: typeof fixture.state, hostId: string) => state.sidebars?.[hostId] ?? null,
}));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({
  useConvHost: () => "local",
  useConvScope: () => null,
  convFeaturesOf: () => ({ has: () => false }),
}));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ agentMessages: "compact" }) }));
vi.mock("../src/renderer/src/lib/userLayoutToggle", () => ({ useUserLayoutToggle: () => (action: () => void) => action() }));
vi.mock("../src/renderer/src/lib/wakeBusyWaitView", () => ({ useWakeHint: () => null }));
vi.mock("../src/renderer/src/lib/agentMessageStore", () => ({ useAgentMessage: () => null }));
vi.mock("../src/renderer/src/components/MessageSettlementControl", () => ({ MessageSettlementControl: () => null }));
vi.mock("../src/renderer/src/lib/viewHost", () => ({
  useSenderName: (id: string | null, name: string) => ({ name: id ? "Wrong local identity" : name, real: null }),
  viewRow: () => ({ displayName: "Wrong local identity" }),
}));
vi.mock("../src/renderer/src/lib/agentPictureRemote", () => ({ pictureVersionOf: () => null, useRemotePicture: () => null }));
vi.mock("../src/renderer/src/components/Avatar", () => ({
  Avatar: ({ avatar, hostId, seed }: { avatar: { value: string } | null; hostId: string; seed: string }) =>
    h("span", { "data-direct-face": avatar?.value, "data-direct-host": hostId, "data-direct-id": seed }),
}));
vi.mock("../src/renderer/src/components/PeerAvatar", () => ({
  useVisiblePeerAgent: () => null,
  PeerDirectoryAvatar: () => h("span", { "data-directory": "" }),
  PeerAvatar: ({ hostId, peerId, sessionId }: { hostId: string; peerId: string | null; sessionId: string }) =>
    h("span", { "data-peer": peerId ?? "", "data-recipient-host": hostId, "data-sender": sessionId }),
}));
vi.mock("../src/renderer/src/components/SystemAvatar", () => ({
  SystemAvatar: () => h("span", { "data-system-avatar": "cutex" }),
  SenderAvatar: () => h("span", { "data-testid": "sender-avatar", className: "shrink-0" }),
}));

const { PeerNoticeSender } = await import("../src/renderer/src/components/PeerNoticeRow");
const { BusMessage } = await import("../src/renderer/src/components/BusMessage");
afterEach(() => { fixture.state = {}; });

const render = (name: string, text: string, props: Partial<Parameters<typeof BusMessage>[0]> = {}) => renderToStaticMarkup(h(BusMessage, {
  direction: "in",
  name,
  mode: null,
  text,
  onContextMenu: () => {},
  ...props,
}));

describe("BusMessage compact row layout", () => {
  it("keeps the sender name whole and gives remaining width to the preview", () => {
    const html = render("Kittiwake", "r266 desktop：实现/修复 artifact path copy and make sure the long preview collapses");
    const name = html.match(/<span[^>]*data-testid="bus-message-name"[^>]*>/)![0];
    const preview = html.match(/<span[^>]*data-testid="bus-message-preview"[^>]*>/)![0];

    expect(name).toContain('title="Kittiwake"');
    expect(name).toContain('class="min-w-0 max-w-[16em] shrink-0 truncate whitespace-nowrap font-semibold text-foreground"');
    expect(html).toContain(">Kittiwake</span>");
    expect(preview).toContain('class="min-w-0 flex-1 truncate text-subtle"');
    expect(html).not.toContain("message-body");
  });

  it("keeps a paired sender separate from a local session with the same id", () => {
    const id = "cutex.01a2b1d3-0000-4000-8000-000000000001";
    const peerId = `ci-${"a".repeat(32)}`;
    const props = { senderId: id, sourceKind: "peer" };
    const html = render("Orbit@east", "note", { ...props, peerInstanceId: peerId, receivingHost: "inbox" });
    expect(html).toContain(`data-peer="${peerId}" data-recipient-host="inbox" data-sender="${id}"`);
    expect(html).toContain(">Orbit@east</span>");
    expect(html).not.toContain("Wrong local identity");
    expect(html).not.toContain('role="link"');
    expect(render("Orbit@older", "note", props)).toContain('data-peer=""');
  });

  it("uses only the visible session of a unique directly connected peer", () => {
    const id = "cutex.01a2b1d3-0000-4000-8000-000000000001";
    const peerId = `ci-${"a".repeat(32)}`;
    const daemon = { kind: "connected", instanceId: peerId };
    const remote = { id: "east", label: "East", conn: { epoch: "east-1", daemon } };
    const local = { id: "local", label: "In this view" };
    const hosts = [local, remote];
    const remoteSession = { cutexSessionId: id, displayName: "Remote sender", avatar: { kind: "emoji", value: "🦉" } };
    const localSession = { cutexSessionId: id, displayName: "Local twin", avatar: { kind: "emoji", value: "🦊" } };
    const remoteSidebar = { active: [remoteSession], retired: [] };
    fixture.state = {
      hosts: { active: "local", scope: { kind: "all" }, hosts },
      daemon: { kind: "connected", instanceId: `ci-${"b".repeat(32)}` }, byHost: { east: { daemon } },
      sidebars: { local: { active: [localSession], retired: [] }, east: remoteSidebar },
    };
    const draw = () => render("Orbit@east", "note", { senderId: id, sourceKind: "peer", peerInstanceId: peerId, receivingHost: "local" });
    const notice = (hostId = "local", hostLabel: string | null = "Paired") => renderToStaticMarkup(h(PeerNoticeSender, {
      hostId, source: { instanceId: peerId, sessionId: id, hostLabel, displayName: "FarPA" },
    }));
    const receipt = (hostId = "local", hostLabel: string | null = "Paired") => renderToStaticMarkup(h(PeerNoticeSender, {
      hostId, source: { instanceId: peerId, sessionId: null, hostLabel, displayName: null },
    }));
    expect(notice()).toContain("systemNotice.peerFrom East");
    expect(notice()).not.toContain("Paired");
    expect(receipt()).toContain('data-tip="systemNotice.peerOrigin East"');
    expect(receipt()).toContain(">systemNotice.peerSystem<");
    expect(receipt()).not.toMatch(/Paired|role="link"/);
    expect(receipt("east")).toContain(">systemTip.notice<");
    expect(receipt("east")).not.toMatch(/data-tip|East|Paired/);
    expect(notice()).toContain('data-direct-face="🦉" data-direct-host="east"');
    expect(notice()).toContain('data-agent-link-host="east"');
    expect(notice()).not.toContain("🦊");
    expect(notice("east")).toContain("systemTip.notice");
    expect(notice("east", null)).not.toMatch(/peerFrom|role="link"|data-directory|data-direct-face/);
    expect(notice("east")).not.toMatch(/role="link"|data-direct-face|data-directory|systemNotice.peerFrom/);
    const html = draw();
    expect(html).toContain('data-direct-face="🦉" data-direct-host="east"');
    expect(html).toContain(`data-direct-id="${id}"`);
    expect(html).toContain('role="link"');
    expect(html).not.toContain("🦊");

    const expectDirectoryOnly = () => {
      expect(notice()).not.toMatch(/role="link"|data-direct-face/);
      const markup = draw();
      expect(markup).toContain(`data-peer="${peerId}" data-recipient-host="local"`);
      expect(markup).not.toContain('role="link"');
      expect(markup).not.toContain("data-direct-face");
    };
    fixture.state.hosts = { active: "local", scope: { kind: "all" }, hosts: [...hosts, { ...remote, id: "alias" }] };
    expectDirectoryOnly();
    expect(receipt("east")).not.toMatch(/data-tip|East|Paired/);
    fixture.state.hosts = { active: "local", scope: { kind: "host", id: "local" }, hosts };
    expectDirectoryOnly();
    fixture.state.hosts = { active: "local", scope: { kind: "all" }, hosts };
    fixture.state.sidebars!.east = { ...remoteSidebar, cached: true };
    expectDirectoryOnly();
    fixture.state.sidebars!.east = { ...remoteSidebar, active: [{ ...remoteSession, visible: false }] };
    expectDirectoryOnly();
    fixture.state.sidebars!.east = remoteSidebar;
    fixture.state.byHost = { east: { daemon: { kind: "unreachable" } } };
    expectDirectoryOnly();
    expect(notice()).toContain("systemNotice.peerFrom Paired");
    const unlabelled = notice("local", null);
    expect(unlabelled).toContain("systemNotice.peerFromOther");
    expect(unlabelled).toContain("data-directory");
    expect(unlabelled).not.toMatch(/role="link"|data-direct-face|data-system-avatar|🦊|ci-/);
    expect(receipt()).toContain('data-tip="systemNotice.peerOrigin Paired"');
    expect(receipt("local", null)).not.toMatch(/data-tip|ci-/);
    fixture.state = { hosts: { active: "east" }, daemon };
    expect(receipt("east")).not.toMatch(/data-tip|East|Paired/);
    expect(receipt("local")).toContain('data-tip="systemNotice.peerOrigin Paired"');
  });

  it("caps an absurd sender name with a tooltip", () => {
    const name = "K".repeat(80);
    const html = render(name, "short preview");
    const tag = html.match(/<span[^>]*data-testid="bus-message-name"[^>]*>/)![0];
    expect(tag).toContain(`title="${name}"`);
    expect(tag).toContain("max-w-[16em]");
  });
});

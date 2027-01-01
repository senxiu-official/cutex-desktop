// @vitest-environment jsdom
// Cross-host notes (peers `agent_tell to="name@host"`) in the 待读留言 section: the sender shows as
// `name@host` with a small 另一台主机 tag (never as a cutex service), and the owner's 唤醒 is offered
// for an idle agent like for any passive note.
import { createElement as h } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { AgentMessageRecord } from "../src/renderer/src/lib/legacyDelivery/agentMessages";

const fx = vi.hoisted(() => ({ actions: [] as [string, string][] }));

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => {
  const state = {
    notify: () => {},
    sidebar: null,
    pinned: [],
    byHost: {},
    hosts: { active: "local" },
    features: new Set<string>(),
    sessionAction: async (sessionId: string, method: string) => {
      fx.actions.push([sessionId, method]);
    },
  };
  return {
    ...(await importOriginal<object>()),
    selectedSidebar: () => null,
    useApp: Object.assign((select: (s: unknown) => unknown) => select(state), { getState: () => state, setState: () => {}, subscribe: () => () => {} }),
  };
});
vi.mock("../src/renderer/src/lib/viewHost", async (importOriginal) => ({ ...(await importOriginal<object>()), rowsOf: () => [] }));

const { PendingMessagesSection } = await import("../src/renderer/src/components/PendingMessagesSection");

const remoteNote: AgentMessageRecord = {
  messageId: "ptell-1",
  from: "worker@alpha",
  to: "cutex.b",
  sourceKind: null,
  timing: null,
  remote: { host: "alpha", peerId: "ci-0123456789abcdef0123456789abcdef", senderId: "cutex.remote" },
  senderName: "worker@alpha",
  recipientName: null,
  kind: "note",
  downgraded: false,
  body: "see /tmp/x",
  state: "pending",
  sentAt: 1,
  deliveredAt: null,
  turnId: null,
  error: null,
  failedLive: false,
};

describe("PendingMessagesSection: a note from another host", () => {
  it("names name@host with the another-host tag and offers 唤醒 on an idle agent", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(h(PendingMessagesSection, { sessionId: "cutex.b", messages: [remoteNote], busy: false })));
    const row = el.querySelector('[data-testid="pending-message"]')!;
    expect(row.textContent).toContain("worker@alpha");
    expect(row.textContent).not.toContain("system.cutex");
    const tag = el.querySelector('[data-testid="pending-message-remote"]')!;
    expect(tag.textContent).toBe("agentMsg.remote");
    expect(tag.getAttribute("title")).toBe('agentMsg.remoteHint:{"host":"alpha"}');
    const wake = el.querySelector<HTMLButtonElement>('[data-testid="wake-notes"]')!;
    expect(wake).not.toBeNull();
    await act(async () => wake.click());
    expect(fx.actions).toEqual([["cutex.b", "cutex/agentBus/wake"]]);
    // A local agent's note carries no tag.
    await act(async () => root.render(h(PendingMessagesSection, { sessionId: "cutex.b", messages: [{ ...remoteNote, remote: null, from: "cutex.a", senderName: "Alpha" }], busy: false })));
    expect(el.querySelector('[data-testid="pending-message-remote"]')).toBeNull();
    root.unmount();
  });

  it("older cutex (< 0.1.5, no remote): a ptell- row names name@host with the tag, not Cutex 系统", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const el = document.createElement("div");
    const root = createRoot(el);
    // Even a record that still says service (seeded before the ptell- rule) shows as the agent.
    const legacy: AgentMessageRecord = { ...remoteNote, messageId: "ptell-9", remote: null, senderName: null, sourceKind: "service", body: "" };
    await act(async () => root.render(h(PendingMessagesSection, { sessionId: "cutex.b", messages: [legacy], busy: false })));
    const row = el.querySelector('[data-testid="pending-message"]')!;
    expect(row.textContent).toContain("worker@alpha");
    expect(row.textContent).not.toContain("system.cutex");
    expect(el.querySelector('[data-testid="pending-message-remote"]')!.getAttribute("title")).toBe('agentMsg.remoteHint:{"host":"alpha"}');
    // A non-ptell service row keeps its system name and no tag.
    await act(async () => root.render(h(PendingMessagesSection, { sessionId: "cutex.b", messages: [{ ...legacy, messageId: "svc-1", from: "cutex-peers" }], busy: false })));
    expect(el.querySelector('[data-testid="pending-message"]')!.textContent).toContain("system.cutex");
    expect(el.querySelector('[data-testid="pending-message-remote"]')).toBeNull();
    root.unmount();
  });
});

// Owner 2026-12-28: five edits to a service's settings left five raw `{"actor":…,"type":"SERVICE_CHANGED"}` rows here and in
// their hover. A cutex-services note reads as one line; its full text lists the changes; never the JSON.
describe("PendingMessagesSection: cutex system notes", () => {
  const SERVICE = JSON.stringify({
    schemaVersion: 1, type: "SERVICE_CHANGED", service: { slug: "gift-pick", name: "Gift pick" }, actor: { kind: "owner", name: "owner", id: null },
    changes: [{ action: "update", at: "2026-12-28T01:00:00Z", before: { idleStopPreset: "forever" }, after: { idleStopPreset: "24h" } }],
  });
  const note = (from: string, body: string): AgentMessageRecord => ({ ...remoteNote, messageId: `svc-${from}`, from, remote: null, senderName: null, sourceKind: "service", body });
  const rowOf = async (record: AgentMessageRecord) => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(h(PendingMessagesSection, { sessionId: "cutex.b", messages: [record], busy: false })));
    const row = el.querySelector('[data-testid="pending-message"]')!;
    return { text: row.textContent ?? "", html: row.innerHTML, unmount: () => root.unmount() };
  };

  it("a SERVICE_CHANGED note from cutex-services: one sentence, the changes in its full text", async () => {
    const row = await rowOf(note("cutex-services", SERVICE));
    expect(row.text).toContain("serviceNotice.set:");
    expect(row.text).not.toContain("schemaVersion");
    expect(row.html).toContain("serviceNotice.detail.set");
    expect(row.html).not.toContain("&quot;schemaVersion&quot;");
    row.unmount();
  });

  it("another cutex service's typed JSON: 系统消息 · TYPE, the JSON only in its full text; plain text as written", async () => {
    const typed = await rowOf(note("cutex-peers", '{"type":"PEER_LINKED","host":"alpha"}'));
    expect(typed.text).toContain('systemTip.typed:{"type":"PEER_LINKED"}');
    expect(typed.text).not.toContain('"host"');
    typed.unmount();
    const plain = await rowOf(note("cutex-peers", "Peer alpha linked."));
    expect(plain.text).toContain("Peer alpha linked.");
    plain.unmount();
  });
});

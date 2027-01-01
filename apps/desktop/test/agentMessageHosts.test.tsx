// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { agentMessagesOn, applyAgentMessageOn, resetAgentMessages, useAgentMessage, usePendingMessages } from "../src/renderer/src/lib/agentMessageStore";

function Conversation({ host }: { host: string }) {
  const rows = usePendingMessages(host, "same", () => false, 0);
  const record = useAgentMessage("shared", host);
  return h("div", { id: host }, rows.map(m => m.body).join(","), "/", record?.body ?? "");
}

it("subscribes before first delivery and follows only its own host through dismissal and reconnect", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("main");
  const root = createRoot(node);
  const fail = (host: string, body: string, messageId = "shared") => applyAgentMessageOn(host, {
    contractVersion: 2, hostId: "instance", cutexSessionId: "same", source: "cutex", correlation: {}, sensitivity: "owner",
    eventId: messageId, cursor: "1", streamId: "synthetic", sequence: 1, receivedAt: "2026-11-17T09:00:00Z",
    cutex: { method: "cutex/agentBus/messageFailed", params: { messageId, body, fromCutexSessionId: "sender", toCutexSessionId: "same" } },
  });
  const contents = () => Array.from(node.children, el => el.textContent);
  try {
    act(() => root.render([h(Conversation, { key: "l", host: "local" }), h(Conversation, { key: "r", host: "ssh" })]));
    act(() => fail("local", "one"));
    expect(contents()).toEqual(["one/one", "/"]);
    act(() => fail("ssh", "two"));
    expect(contents()).toEqual(["one/one", "two/two"]);
    act(() => agentMessagesOn("ssh").getState().dismiss("shared"));
    expect(contents()).toEqual(["one/one", "/two"]);
    act(() => resetAgentMessages("ssh"));
    expect(contents()).toEqual(["one/one", "/"]);
    act(() => {
      fail("ssh", "replay");
      fail("ssh", "fresh", "new");
    });
    expect(contents()).toEqual(["one/one", "fresh/replay"]);
  } finally {
    act(() => root.unmount());
    localStorage.clear();
    resetAgentMessages();
    vi.unstubAllGlobals();
  }
});

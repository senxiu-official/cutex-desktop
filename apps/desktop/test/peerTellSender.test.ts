// Owner 2026-12-29: a cross-host agent_tell from reviewer@remote showed as the system sender · 只能回复 with the app logo.
// cutex frames every peer tell as the cutex-peers service (`peer_message`, no agent-message view; cutex
// app_server/bus_bridge_external.rs) and names the remote agent only in its Sender header (agent_bus/peer_tell.rs
// model_text). The timeline reads that header; cutex-peers' own notices (a link change, a reconnect) stay the system sender.
import { APP_NAME } from "../src/shared/brand";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { catalogText } from "./catalogText";
import { describe, expect, it } from "vitest";
import { parseExternalInput } from "../src/renderer/src/lib/timeline";
import { peerDisplayName, peerTellSender } from "../src/renderer/src/lib/legacyDelivery/agentMessages";
import { senderLabel, systemSender } from "../src/renderer/src/lib/systemSenders";

const ID = "cutex.00000001-0000-4000-8000-000000000001";
const PEER = "ci-0123456789abcdef0123456789abcdef";
// cutex peer_tell::model_text, as delivered on r362 (Claude runtime) and Codex runtimes alike.
const peerText = (wake = false) => [
  "Message Type: MESSAGE",
  `Sender: reviewer@remote (an agent on another host, remote; its id there: ${ID})`,
  `Origin: remote (${PEER}). Paths and ids in this note refer to that host, not this machine.`,
  ...(wake ? ["Wake: reviewer@remote, an agent on another host, started this turn"] : []),
  `Reply: agent_tell to="reviewer@remote" (works only if that host lets you reach it)`,
  "Payload:",
  "已收到更新说明。",
].join("\n");
const item = (body: Record<string, unknown>, view?: unknown) => ({ type: "functionCallOutput", id: "x1", name: "external_event", namespace: "external", output: JSON.stringify(body), ...(view ? { externalInputView: view } : {}) });
const t = catalogText(zhCN, "zh-CN");

// The Claude runtime's timeline item, as the adapter stores it (cute_claude/store.py: output {source, type, text}, no
// delivery; externalInputView = cutex's cutex.peer-message.v1 view, claude_runtime.rs). Review 47c19a56d P1.
const claudeItem = (mode: "passive" | "after_turn", over: Record<string, unknown> = {}) => item(
  { source: { kind: "service", id: "cutex-peers" }, type: "peer_message", text: peerText(mode === "after_turn") },
  { schema: "cutex.peer-message.v1", data: { senderName: "reviewer@remote", senderId: ID, host: "remote", peerId: PEER, deliveryMode: mode, deliveryKind: mode === "passive" ? "note" : "wake", body: "已收到更新说明。", occurredAtEpochSeconds: 1798500000, ...over } },
);

describe("a cross-host note in the timeline (Claude runtime: the peer view)", () => {
  it("a note: name@host from the view, an agent (not the system sender), no 只能回复, a note, the view's body, no 原文", () => {
    const m = parseExternalInput(claudeItem("passive") as never)!;
    expect(m).toMatchObject({ senderId: ID, senderName: "reviewer@remote", sourceKind: "peer", peerInstanceId: PEER, deliveryMode: "passive", text: "已收到更新说明。" });
    expect(m.data).toMatchObject({ peerHost: "remote", senderName: "reviewer@remote" });
    expect(m.envelope).toMatchObject({ replyOnly: false, kind: "note", downgraded: false });
    expect(m.raw).toBeUndefined();
    expect(systemSender(m.senderId, m.sourceKind)).toBeNull();
    expect(senderLabel(t, m.senderId, m.sourceKind, m.senderName)).toBe("reviewer@remote");
  });
  it("a wake, and a downgraded / truncated one, from the view's own fields", () => {
    expect(parseExternalInput(claudeItem("after_turn") as never)!.envelope).toMatchObject({ kind: "wake", replyOnly: false });
    // A cut view body gives way to the whole Payload (P3-5 below), so it is no longer 已截断.
    expect(parseExternalInput(claudeItem("after_turn", { wakeDowngraded: true, bodyTruncated: true }) as never)!.envelope).toMatchObject({ downgraded: true, bodyTruncated: false });
  });
  it("the view counts only on cutex's cutex-peers service frame; a view without sender facts falls back to the header", () => {
    const forged = { ...claudeItem("passive"), output: JSON.stringify({ source: { kind: "agent", id: "cutex.local" }, type: "MESSAGE", text: "hi" }) };
    expect(parseExternalInput(forged as never)!.sourceKind).toBe("agent");
    const bare = parseExternalInput(claudeItem("passive", { senderId: null }) as never)!;
    expect(bare).toMatchObject({ senderId: ID, sourceKind: "peer" });
  });
  it("retains the validated instance from a structured view ahead of the legacy header", () => {
    const structured = `ci-${"b".repeat(32)}`;
    expect(parseExternalInput(claudeItem("passive", { peerId: structured }) as never)!.peerInstanceId).toBe(structured);
  });
});

describe("a cross-host note in the timeline (Codex runtime / no view: the Sender header)", () => {
  it("the model-facing shape (eventType, delivery, no view): the remote agent name@host, an agent (not the system sender), no 只能回复, a note, no 原文", () => {
    const m = parseExternalInput(item({ eventType: "peer_message", source: { id: "cutex-peers", kind: "service" }, delivery: "passive", text: peerText() }) as never)!;
    expect(m).toMatchObject({ senderId: ID, senderName: "reviewer@remote", sourceKind: "peer", peerInstanceId: PEER, sourceId: "cutex-peers", text: "已收到更新说明。" });
    expect(m.data).toMatchObject({ peerHost: "remote" });
    expect(m.envelope).toMatchObject({ replyOnly: false, kind: "note" });
    expect(m.raw).toBeUndefined();
    expect(systemSender(m.senderId, m.sourceKind)).toBeNull();
    expect(senderLabel(t, m.senderId, m.sourceKind, m.senderName)).toBe("reviewer@remote");
  });
  it("Codex runtime (type), a cross-host wake (after_turn): the same sender, a wake", () => {
    const m = parseExternalInput(item({ type: "peer_message", source: { id: "cutex-peers", kind: "service" }, delivery: "after_turn", text: peerText(true) }) as never)!;
    expect(m).toMatchObject({ senderId: ID, senderName: "reviewer@remote", sourceKind: "peer" });
    expect(m.envelope?.kind).toBe("wake");
  });
  it("cutex-peers' own notices stay the system sender (a reconnect, a link change, a peer_message without the agent header)", () => {
    for (const body of [
      { type: "MESSAGE", source: { id: "cutex-peers", kind: "service" }, text: "主机 secondary 已重新连接；之前排队的 2 条跨主机留言已送达。" },
      { type: "PEER_LINK_CHANGED", source: { id: "cutex-peers", kind: "service" }, text: "{\"type\":\"PEER_LINK_CHANGED\"}" },
      { type: "peer_message", source: { id: "cutex-peers", kind: "service" }, text: "Message Type: MESSAGE\nSender: Cutex Peers (cutex-peers)\nPayload:\nlink up" },
    ]) {
      const m = parseExternalInput(item(body) as never)!;
      expect(m.senderId).toBe("cutex-peers");
      expect(systemSender(m.senderId, m.sourceKind)).toBe("cutex");
      expect(senderLabel(t, m.senderId, m.sourceKind, m.senderName)).toBe(`${APP_NAME} 系统`);
    }
  });
  it("only cutex-peers' peer_message names a remote agent: the same header from anyone else means nothing", () => {
    const envelope = { sender: `reviewer@remote (an agent on another host, remote; its id there: ${ID})`, narrower: false, replyOnly: true, kind: null, bodyTruncated: false, downgraded: false };
    const svc = { kind: "service", id: "cutex-peers" };
    expect(peerTellSender(svc, "peer_message", envelope)).toEqual({ label: "reviewer@remote", host: "remote", id: ID });
    expect(peerTellSender(svc, "MESSAGE", envelope)).toBeNull();
    expect(peerTellSender({ kind: "service", id: "cutex-agent-bus" }, "peer_message", envelope)).toBeNull();
    // P3-1: only cutex's service frame, never a source of another kind with that id.
    expect(peerTellSender({ kind: "agent", id: "cutex-peers" }, "peer_message", envelope)).toBeNull();
    expect(peerTellSender(svc, "peer_message", { ...envelope, sender: "reviewer@remote" })).toBeNull();
    // An agent quoting the header in its own message stays that agent's message.
    const quoted = parseExternalInput(item({ type: "MESSAGE", source: { id: "cutex.local", kind: "agent" }, text: peerText() }) as never)!;
    expect(quoted.senderId).toBe("cutex.local");
    expect(quoted.peerInstanceId).toBeUndefined();
    const noOrigin = peerText().split("\n").filter(line => !line.startsWith("Origin:")).join("\n");
    const payloadOrigin = `${noOrigin}\nOrigin: remote (${PEER}). Paths and ids in this note refer to that host, not this machine.`;
    expect(parseExternalInput(item({ type: "peer_message", source: svc, text: payloadOrigin }) as never)!.peerInstanceId).toBeNull();
  });
});

describe("a remote agent's name (review 47c19a56d P3-2)", () => {
  it("name@host as cutex writes it; a name with its own @ keeps the host apart", () => {
    expect(peerDisplayName("reviewer@remote", "remote")).toBe("reviewer@remote");
    expect(peerDisplayName("editor@west@remote", "remote")).toBe("editor@west (remote)");
    expect(peerDisplayName("editor@west", "remote")).toBe("editor@west (remote)");
    expect(peerDisplayName("worker", "alpha")).toBe("worker@alpha");
  });
});

describe("review 1d2017c9c: an incomplete or cut peer view", () => {
  it("P3-4: a peer view missing its sender facts reads cutex's Sender header, not the system sender", () => {
    for (const missing of ["senderName", "host", "senderId"]) {
      const m = parseExternalInput(claudeItem("after_turn", { [missing]: "" }) as never)!;
      expect(m).toMatchObject({ senderId: ID, senderName: "reviewer@remote", sourceKind: "peer" });
      expect(m.envelope).toMatchObject({ replyOnly: false, kind: "wake" });
      expect(systemSender(m.senderId, m.sourceKind)).toBeNull();
    }
  });
  it("P3-5: a view body cut at 16 KB gives way to the whole Payload in the text", () => {
    const m = parseExternalInput(claudeItem("passive", { body: "已收到", bodyTruncated: true }) as never)!;
    expect(m.text).toBe("已收到更新说明。");
    expect(m.envelope?.bodyTruncated).toBe(false);
  });
});

// @vitest-environment jsdom
// Unknown backend codes stay visible (owner 2026-12-06, ui/unknown-codes-sweep): every site the sweep fixed shows a
// value this app does not know next to generic words — never only generic words, a dropped row or an i18n key path.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t, locale: "en" }) }));

/** Keys and their vars, so a test reads which words and which code a line has. */
const t = (k: string, vars?: Record<string, unknown>) => (vars && Object.keys(vars).length ? `${k}(${Object.entries(vars).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
const T = t as never;
const coded = (words: string, code: string) => `unknownCode.with(words=${words},code=${code})`;

const { knownOr, withCode, knownCode, codeText, recurringCauseWords, shortError } = await import("../src/renderer/src/lib/unknownCode");
const { hasMessage } = await import("../src/renderer/src/i18n");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { entryFromItem, KNOWN_ITEM_TYPES } = await import("../src/renderer/src/lib/timeline");
const { segmentEntries } = await import("../src/renderer/src/lib/workGroups");
const { UnknownItemRow } = await import("../src/renderer/src/components/UnknownItemRow");
const { runtimeStatusCode, rowStatusWords } = await import("../src/renderer/src/lib/sidebar");
const { asRecord, asSafetyBlock, canReply, isPending, isAlerting, unknownNotifyCodes, knownBlockState } = await import("../src/shared/ownerNotify");
const { noticeWords, parseTerminalActor } = await import("../src/renderer/src/lib/delegationTerminal");
const { standardToolRow } = await import("../src/renderer/src/lib/standardToolRows");
const { settlementWords, stuckState } = await import("../src/renderer/src/modules/agent-bus/cleanupText");
const { runtimeStopOf } = await import("../src/renderer/src/lib/runtimeStops");
const { runtimePruneReasonWords } = await import("../src/renderer/src/lib/runtimePruneView");
const { interruptBatchLines } = await import("../src/renderer/src/lib/inputLedger/interruptBatchView");
const { relayPairingReasonWords } = await import("../src/renderer/src/lib/relayPairingModel");
const { reasonWords } = await import("../src/renderer/src/lib/claudeSkillsImport");
const { retentionText } = await import("../src/renderer/src/modules/storage/model");
const { delegationStatus } = await import("../src/renderer/src/lib/delegations");
const { statusWords } = await import("../src/renderer/src/lib/delegationsView");
const { jobStatus } = await import("../src/renderer/src/lib/jobs");
const { projectNextUp } = await import("../src/renderer/src/lib/inputLedger/nextUpRegistry");
const { peerErrorText } = await import("../src/renderer/src/modules/peers/model");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("the helper", () => {
  it("knownOr: the words when the key exists, else generic words with the code; never a key path", () => {
    expect(hasMessage("goal.status.active")).toBe(true);
    expect(hasMessage("goal.status.snoozed")).toBe(false);
    expect(knownOr(T, "goal.status", "active", "goal.status.other")).toBe("goal.status.active");
    expect(knownOr(T, "goal.status", "snoozed", "goal.status.other")).toBe(coded("goal.status.other", "snoozed"));
    expect(knownOr(T, "goal.status", null, "goal.status.other")).toBe(coded("goal.status.other", "null"));
    expect(knownCode("goal.status", "")).toBe(false);
    expect(codeText("")).toBe('""');
    expect(codeText({ a: 1 })).toBe('{"a":1}');
    expect(withCode(T, "w", "c")).toBe(coded("w", "c"));
    expect(shortError("a\n  b".repeat(80), 20)).toHaveLength(20);
  });
  it("「words（code）」 in Chinese, 'words (code)' in English", () => {
    expect((zhCN as Record<string, string>)["unknownCode.with"]).toBe("{words}（{code}）");
    expect((en as Record<string, string>)["unknownCode.with"]).toBe("{words} ({code})");
  });
});

describe("A1 timeline: an item type this app does not know keeps a row", () => {
  it("KNOWN_ITEM_TYPES is the generated protocol's ThreadItem union", () => {
    const src = readFileSync(resolve(__dirname, "../../../packages/protocol/src/codex/v2/ThreadItem.ts"), "utf8");
    const types = [...new Set([...src.matchAll(/"type": "(\w+)"/g)].map((m) => m[1]!))].sort();
    expect([...KNOWN_ITEM_TYPES].sort()).toEqual(types);
  });
  it("an unknown type is an `other` entry marked unknown; a known one without a row is not", () => {
    expect(entryFromItem({ type: "holoDeck", id: "x" } as never, "t")).toMatchObject({ kind: "other", unknown: true });
    expect(entryFromItem({ type: "sleep", id: "s" } as never, "t")).not.toHaveProperty("unknown");
  });
  it("work groups keep it (a known media-less item is still skipped)", () => {
    const entries = [entryFromItem({ type: "holoDeck", id: "x" } as never, "t"), entryFromItem({ type: "sleep", id: "s" } as never, "t")];
    const ids = JSON.stringify(segmentEntries(entries, {} as never));
    expect(ids).toContain('"id":"x"');
    expect(ids).not.toContain('"id":"s"');
  });
  it("the row says 未知条目（type） and opens to the raw JSON", () => {
    const box = document.createElement("div");
    const root = createRoot(box);
    act(() => root.render(h(UnknownItemRow, { item: { type: "holoDeck", id: "x", payload: 7 } as never })));
    expect(box.textContent).toBe(coded("timeline.unknownItem", "holoDeck"));
    act(() => (box.querySelector("button") as HTMLButtonElement).click());
    expect(box.querySelector("pre")?.textContent).toContain('"payload": 7');
    act(() => root.unmount());
  });
});

describe("A2 sidebar: a runtime status this app does not know", () => {
  const session = (status: string, lifecycle = "active") => ({ runtime: { status }, lifecycle }) as never;
  it("is still not online (safe side) but its words keep the code, not 离线", () => {
    expect(runtimeStatusCode(session("hibernating"))).toBe("hibernating");
    expect(runtimeStatusCode(session("offline"))).toBeNull();
    expect(runtimeStatusCode(session("hibernating", "retired"))).toBeNull();
    expect(runtimeStatusCode(session("starting"))).toBeNull(); // cutex RuntimeStatus starting (lib/runtimeStart) is known
    expect(rowStatusWords(T, { status: "offline", session: session("hibernating") })).toBe(coded("status.runtimeOther", "hibernating"));
    expect(rowStatusWords(T, { status: "offline", session: session("offline") })).toBe("status.offline");
  });
});

describe("A3 owner notifications", () => {
  const raw = (over: Record<string, unknown>) => ({ notificationId: "ntf-1", agentId: "a", text: "hi", level: "info", state: "open", needsReply: true, channels: ["desktop"], ...over });
  it("an unknown level is shown at info, with its code kept", () => {
    const r = asRecord(raw({ level: "critical" }))!;
    expect(r).not.toBeNull();
    expect(r.level).toBe("info");
    expect(unknownNotifyCodes(r)).toEqual({ level: "critical" });
  });
  it("an unknown state is kept quiet (acknowledged: listed, no alert) and offers no reply", () => {
    const r = asRecord(raw({ state: "snoozed" }))!;
    expect(r.state).toBe("acknowledged");
    expect(unknownNotifyCodes(r)).toEqual({ state: "snoozed" });
    expect(canReply(r)).toBe(false);
    expect(isAlerting(r)).toBe(false);
    expect(asRecord(raw({}))).not.toHaveProperty("unknownCodes");
  });
  it("an unknown safety-block state keeps the block, offers no decision and does not count as pending (fail safe)", () => {
    const block = { blockId: "b", threadId: "th", command: "rm", toolName: "Bash", state: "escalated" };
    const b = asSafetyBlock(block)!;
    expect(b.state).toBe("escalated");
    expect(knownBlockState(b.state)).toBe(false);
    const r = { ...asRecord(raw({ origin: "system", needsReply: false }))!, safetyBlock: b };
    expect(isPending(r)).toBe(false);
  });
});

describe("A4–A8 and the rest of A: codes on the line", () => {
  it("delegation ending: an unknown closure / execution says 已结束（code）; an unknown actor kind keeps it", () => {
    expect(noticeWords({ ref: "terminal@1", execution: null, closed: "archived" } as never, T, {})).toBe(coded("delegation.status.ended", "archived"));
    expect(noticeWords({ ref: "terminal@1", execution: "answered", closed: "completed" } as never, T, {})).toBe("delegation.status.answered");
    expect(parseTerminalActor({ kind: "robot" })).toEqual({ kind: "unknown", code: "robot" });
    expect(parseTerminalActor(null)).toEqual({ kind: "unknown" });
  });
  it("action_status: a receipt status this app does not know keeps its code", () => {
    const item = { type: "mcpToolCall", server: "cutex", tool: "action_status", id: "i", status: "completed", arguments: { tool: "agent_delegate", action_id: "a-1" }, result: { structuredContent: { schema: "cutex.tool-action-receipt.v1", ok: true, tool: "agent_delegate", action_id: "a-1", status: "parked" } } };
    expect(standardToolRow(item as never)).toMatchObject({ kind: "actionStatus", state: undefined, stateCode: "parked" });
  });
  it("settlement and stuck message states", () => {
    expect(settlementWords("closed", T)).toBe("agent-bus.settlement.closed");
    expect(settlementWords("outcome_unknown", T)).toBe("agent-bus.settlement.unknown");
    expect(settlementWords("bounced", T)).toBe(coded("agent-bus.settlement.unknown", "bounced"));
    expect(stuckState({ state: "parked" } as never, T)).toBe(coded("agent-bus.stuck.state.other", "parked"));
  });
  it("turn stop: a reason without words is kept as a reason with its code", () => {
    const env = { cutexSessionId: "s", receivedAt: new Date().toISOString(), cutex: { method: "", params: { reason: "package_run" } } };
    const methods = readFileSync(resolve(__dirname, "../src/renderer/src/lib/runtimeStops.ts"), "utf8").match(/STOP_METHODS = new Set\(\[([^\]]+)\]/)![1]!.match(/"([^"]+)"/)![1]!;
    const features = new Set([readFileSync(resolve(__dirname, "../src/renderer/src/lib/runtimeStops.ts"), "utf8").match(/RUNTIME_STOP_REQUESTED_BY_FEATURE = "([^"]+)"/)?.[1] ?? ""]);
    env.cutex.method = methods;
    expect(runtimeStopOf(env as never, features)?.by).toEqual({ kind: "reason", code: "package_run" });
  });
  it("runtime cleanup reasons", () => {
    expect(runtimePruneReasonWords(T, "pinned")).toBe("runtimes.prune.pinned");
    expect(runtimePruneReasonWords(T, "in_quarantine")).toBe(coded("runtimes.prune.unknown", "in_quarantine"));
    expect(runtimePruneReasonWords(T, undefined)).toBe("runtimes.prune.unknown");
  });
  it("an interrupt batch held for a reason without words says so with its code", () => {
    const record = { kind: "owner", state: "held", reason: "hostBusy", attempt: 1, details: { interruptBatch: { attempt: 1, deferred: true, notSubmittedReason: "gpu_cooldown" } } };
    expect(interruptBatchLines(T, record as never)).toEqual([coded("interruptBatch.heldOther", "gpu_cooldown")]);
  });
  it("relay pairing, skill import, storage retention and PA recurring causes", () => {
    expect(relayPairingReasonWords(T, "bind_unavailable")).toBe("users.relayPairing.reason.bind_unavailable");
    expect(relayPairingReasonWords(T, "dns_failed")).toBe(coded("users.relayPairing.reason.other", "dns_failed"));
    expect(reasonWords(T, "tooLarge")).toBe("claudeSkillsImport.reason.tooLarge");
    expect(reasonWords(T, "quarantined")).toBe(coded("claudeSkillsImport.reason.other", "quarantined"));
    expect(retentionText({ rule: "tiered" } as never, T as never)).toBe(coded("storage.retention.unknown", "tiered"));
    expect(recurringCauseWords(T, "submit:mystery")).toBe(coded("personal-assistants.recurringFailed.cause.other", "submit:mystery"));
  });
  it("every generic key the sweep added has words in zh-CN and en", () => {
    for (const key of ["timeline.unknownItem", "status.runtimeOther", "ownerNotify.level.other", "ownerNotify.state.other", "safetyBlock.state.other", "sub.status.other", "stopIdle.reason.other", "goal.status.other"]) {
      expect((zhCN as Record<string, string>)[key], key).toBeTruthy();
      expect((en as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});

describe("B: codes on the line, not only in the hover", () => {
  it("a delegation execution / hold / blocker this app does not know carries its code into the words", () => {
    const base = { askId: "ask-1", target: "mika", status: "open", execution: "teleporting", closed: null } as never;
    const s = delegationStatus(base);
    expect(s.code).toBe("teleporting");
    expect(statusWords(T, s, "Mika")).toBe(coded("delegation.status.unknown(name=Mika,n=,host=)", "teleporting"));
    const held = delegationStatus({ askId: "ask-2", target: "mika", status: "open", execution: "queued", closed: null, hold: { reason: "solarFlare" } } as never);
    expect(held.code).toBe("solarFlare");
    const blocked = delegationStatus({ askId: "ask-3", target: "mika", status: "open", execution: "queued", closed: null, hold: { reason: "blocked", by: "moonPhase" } } as never);
    expect(blocked.code).toBe("moonPhase");
  });
  it("a job state this app does not know is marked unrecognized with its raw state (useJobWord adds it to the word)", () => {
    expect(jobStatus({ jobId: "j", state: "hibernating" } as never)).toMatchObject({ unrecognized: true, raw: "hibernating" });
    expect(readFileSync(resolve(__dirname, "../src/renderer/src/lib/jobsView.ts"), "utf8")).toMatch(/status\.unrecognized && status\.raw \? withCode/);
  });
  it("Next Up state 14 keeps field:code (InputStatus puts it on the label)", () => {
    expect(projectNextUp({ kind: "owner", state: "teleported", reason: null, stage: null, details: {} } as never)).toMatchObject({ state: "unknown", unknown: { field: "state", code: "teleported" } });
    expect(readFileSync(resolve(__dirname, "../src/renderer/src/components/InputStatus.tsx"), "utf8")).toMatch(/state === "unknown" && unknownCode \? withCode\(t, stateWords, unknownCode\)/);
  });
  it("a peer error code without words is on the line", () => {
    const r = peerErrorText({ code: "quantum_drift", message: "x", at: new Date().toISOString() } as never, t as never);
    expect(r?.text).toContain("quantum_drift");
  });
});

describe("A3 read twice", () => {
  it("a record read again keeps the codes it was read with (main → renderer, store merges)", async () => {
    const { asRecord, unknownNotifyCodes } = await import("../src/shared/ownerNotify");
    const once = asRecord({ notificationId: "ntf-2", agentId: "a", text: "x", level: "critical", state: "open" })!;
    expect(unknownNotifyCodes(asRecord(JSON.parse(JSON.stringify(once)))!)).toEqual({ level: "critical" });
  });
});

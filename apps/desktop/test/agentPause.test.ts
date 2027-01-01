// 暂停智能体 (cutex agent-pause, lib/agentPause): parsing the session resource's state, the kept newer state, the
// menu row (worded apart from 暂停新委托), hidden on hosts without the capability, and 继续并发送's two steps.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentPauseOf, parseAgentPause, type AgentPause } from "../src/shared/agentPause";
import { normalizeEntries, type MenuAction } from "../src/renderer/src/lib/contextMenu";
// The store and the menus at the top (bridge mocked — vi.mock is hoisted), like asksPause.test.
import { useApp } from "../src/renderer/src/store";
import { agentMenu } from "../src/renderer/src/lib/menus";
import { agentPauseTimingOf, agentPauseWords, agentPausingWords, agentToolGateNow, agentToolGateState, agentPauseNow, noteAgentPause, resumeAgentAndQueue, resumeAndSend, shownAgentPause, useAgentPauses } from "../src/renderer/src/lib/agentPause";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import { translate } from "../src/renderer/src/i18n";

const PAUSED: AgentPause = { cutexSessionId: "a", phase: "paused", requestedAt: "2026-10-25T01:00:00Z", pausedAt: "2026-10-25T01:00:05Z", by: "owner" };
const api = vi.hoisted(() => ({
  agentPause: vi.fn(async () => ({ agentPause: { cutexSessionId: "a", phase: "pausing", requestedAt: "2026-10-25T01:00:00Z", by: "owner" }, changed: true })),
  agentResume: vi.fn(async (): Promise<unknown> => ({ agentPause: null, changed: true })),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, onEvent: () => () => {} }));

const t = (key: string) => key;
const session = { cutexSessionId: "a", displayName: "A", lifecycle: "active", runtime: { activeTurnId: null } } as never;

function seed(features: string[], agentPause: AgentPause | null = null) {
  const resource = { cutexSessionId: "a", displayName: "A", lifecycle: "active", revision: 1, agentPause };
  useApp.setState({ features: new Set(features), sidebar: { active: [resource], hostRows: {} } as never });
  useAgentPauses.setState({ byKey: {} });
  return resource;
}

describe("Next Up: one action for two pauses", () => {
  it.each(["success", "agent", "queue", "still-paused", "reconnect"])("waits for agent resume and reports the remaining hold: %s", async (step) => {
    const original = useApp.getState();
    seed(["agent-pause"], PAUSED);
    const notify = vi.fn();
    const resumePaused = vi.fn(async () => {
      if (step === "queue") throw new Error("queue refused");
    });
    useApp.setState({ sessions: { "local\na": {} } as never, resumePaused, notify });
    let finish!: () => void;
    api.agentResume.mockImplementationOnce(() => new Promise((resolve, reject) => {
      finish = () => step === "agent" ? reject(new Error("agent refused")) : resolve({ agentPause: step === "still-paused" ? PAUSED : null, changed: true });
    }));
    try {
      const pending = resumeAgentAndQueue("local", "a");
      expect(api.agentResume).toHaveBeenLastCalledWith("a");
      expect(resumePaused).not.toHaveBeenCalled();
      if (step === "reconnect") fireHostReset("local");
      finish();
      await pending;
      if (step === "success" || step === "queue") {
        expect(resumePaused).toHaveBeenCalledExactlyOnceWith("a", "local");
        expect(agentPauseNow("local", "a")).toBeNull();
      } else {
        expect(resumePaused).not.toHaveBeenCalled();
        expect(agentPauseNow("local", "a")).toEqual(PAUSED);
      }
      if (step === "success" || step === "reconnect") expect(notify).not.toHaveBeenCalled();
      else {
        const hint = translate(step === "queue" ? "agentPause.sendingStillPaused" : "agentPause.bothStillPaused");
        expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(hint), "error", { hostId: "local", sessionId: "a" });
        if (step !== "still-paused") expect(notify.mock.calls[0]?.[0]).toContain(`${step} refused`);
      }
    } finally {
      useApp.setState(original, true);
      useAgentPauses.setState({ byKey: {} });
    }
  });
});

describe("agent pause state", () => {
  it("parses the contract's object, null otherwise", () => {
    expect(parseAgentPause(PAUSED)).toEqual(PAUSED);
    expect(parseAgentPause({ ...PAUSED, by: "director", byCutexSessionId: "eva" })?.byCutexSessionId).toBe("eva");
    expect(parseAgentPause({ ...PAUSED, phase: "stopped" })).toBeNull();
    expect(parseAgentPause(null)).toBeNull();
    expect(parseAgentPause("paused")).toBeNull();
    expect(agentPauseOf({ agentPause: PAUSED })).toEqual(PAUSED);
    expect(agentPauseOf({})).toBeNull();
  });

  it("a kept newer state wins only over the resource it was noted against", () => {
    const resource = { agentPause: null };
    expect(shownAgentPause(resource, { pause: PAUSED, base: resource })).toEqual(PAUSED);
    // A newer snapshot: cutex's own value again.
    expect(shownAgentPause({ agentPause: null }, { pause: PAUSED, base: resource })).toBeNull();
    expect(shownAgentPause({ agentPause: PAUSED }, undefined)).toEqual(PAUSED);
  });

  it("an event / answer shows before the next snapshot; hosts without agent-pause show nothing", () => {
    seed(["agent-pause"]);
    expect(agentPauseNow("local", "a")).toBeNull();
    noteAgentPause("local", "a", PAUSED);
    expect(agentPauseNow("local", "a")).toEqual(PAUSED);
    seed([], PAUSED);
    expect(agentPauseNow("local", "a")).toBeNull();
  });
});

describe("agent menu", () => {
  const labels = () => normalizeEntries(agentMenu(session, t as never, "local")).map((e) => (e === "separator" ? "|" : (e as MenuAction).label));

  it("leaves incoming review to the revert page even on a host that supports it", () => {
    seed(["agent-pause"]);
    expect(labels()).not.toContain("conversation.incoming.title");
    seed(["incoming-review-v1"]);
    expect(labels()).not.toContain("conversation.incoming.title");
    seed(["agent-pause", "incoming-review-v1"], PAUSED);
    expect(labels()).toContain("agentPause.resume");
    expect(labels()).not.toContain("conversation.incoming.title");
    expect(labels()).not.toContain("conversation.incoming.open");
  });

  it("暂停智能体 / 继续智能体 beside 暂停新委托, only with the capability", () => {
    seed(["agent-pause", "asks-pause-v2"]);
    expect(labels()).toContain("agentPause.pause");
    expect(labels()).toContain("menu.asksPause");
    expect(labels().indexOf("agentPause.pause")).toBeLessThan(labels().indexOf("menu.asksPause"));
    seed(["agent-pause", "asks-pause-v2"], PAUSED);
    expect(labels()).toContain("agentPause.resume");
    expect(labels()).not.toContain("agentPause.pause");
    seed(["asks-pause-v2"], PAUSED);
    expect(labels().some((l) => l.startsWith("agentPause."))).toBe(false);
  });
});

describe("继续并发送", () => {
  beforeEach(() => {
    api.agentResume.mockClear();
  });

  it("sends only after resuming worked", async () => {
    seed(["agent-pause"], PAUSED);
    const order: string[] = [];
    api.agentResume.mockImplementationOnce(async () => (order.push("resume"), { agentPause: null, changed: true }));
    const send = vi.fn(async () => void order.push("send"));
    expect(await resumeAndSend("local", "a", send)).toBe(true);
    expect(order).toEqual(["resume", "send"]);
    expect(agentPauseNow("local", "a")).toBeNull();
  });

  it("opens the correct inbox on revert_review_active without sending the draft", async () => {
    seed(["agent-pause", "incoming-review-v1"], PAUSED);
    const incoming = await import("../src/renderer/src/lib/incomingReview");
    const open = vi.spyOn(incoming, "openIncoming").mockResolvedValue(undefined);
    try {
      for (const err of [new Error("Error invoking remote method: revert_review_active: see review"), { code: "revert_review_active" }]) {
        api.agentResume.mockRejectedValueOnce(err);
        const send = vi.fn(async () => {});
        expect(await resumeAndSend("local", "a", send)).toBe(false);
        expect(send).not.toHaveBeenCalled();
        expect(open).toHaveBeenLastCalledWith("local", "a");
      }
      expect(open).toHaveBeenCalledTimes(2);
    } finally { open.mockRestore(); }
  });

  it("keeps the draft when resuming failed", async () => {
    seed(["agent-pause"], PAUSED);
    api.agentResume.mockImplementationOnce(async () => {
      throw new Error("agent_not_found");
    });
    const send = vi.fn(async () => {});
    expect(await resumeAndSend("local", "a", send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(agentPauseNow("local", "a")).toEqual(PAUSED);
  });
});

it("retains reported tool-gate knowledge for the same runtime only, including after resume", () => {
 const resource = seed(["agent-pause"], PAUSED) as unknown as { runtime: { runtimeGeneration: number; activeTurnId?: string; status?: string } };
 resource.runtime = { runtimeGeneration: 1, activeTurnId: "turn-1", status: "online" };
 noteAgentPause("local", "a", {...PAUSED,toolGate:true});
 noteAgentPause("local", "a", null);
 expect(agentToolGateNow("local", "a")).toBe(true);
 // A running turn on a tool-gated runtime: the row says when (owner 2026-12-26).
 const item=normalizeEntries(agentMenu(session,t as never,"local")).find(e=>e!=="separator"&&e.label==="agentPause.pauseBeforeTool") as MenuAction;
 expect(item.info).toBe("agentPause.pauseHintToolGate");
 delete resource.runtime.activeTurnId;
 const idle=normalizeEntries(agentMenu(session,t as never,"local")).find(e=>e!=="separator"&&e.label==="agentPause.pause") as MenuAction;
 expect(idle.info).toBe("agentPause.pauseHintNow");
 resource.runtime.runtimeGeneration = 2;
 expect(agentToolGateNow("local", "a")).toBe(false);
 resource.runtime.runtimeGeneration = 1;
 useApp.setState({sidebar:{active:[{cutexSessionId:"a",runtime:{runtimeGeneration:1},agentPause:null}],hostRows:{}} as never});
 expect(agentToolGateNow("local", "a")).toBe(true);
 useApp.setState({sidebar:{active:[{cutexSessionId:"a",runtime:{runtimeGeneration:2},agentPause:null}],hostRows:{}} as never});
 expect(agentToolGateNow("local", "a")).toBe(false);
 seed(["agent-pause"], {...PAUSED,toolGate:false});
 expect(agentToolGateNow("local", "a")).toBe(false);
 expect(agentToolGateState("local", "a")).toBe(false);
 seed([], {...PAUSED,toolGate:true});
 expect(agentToolGateNow("local", "a")).toBe(false);
 expect(agentToolGateState("local", "a")).toBeUndefined();
});

describe("when 暂停 takes effect (owner 2026-12-26: the words never claim an immediate pause)", () => {
  const running = (extra: Record<string, unknown> = {}) => ({ runtime: { activeTurnId: "turn-1", status: "online", ...extra } });
  it("idle or offline is now; a running turn follows the tool gate, the reported boundary, or an ACP runtime", () => {
    expect(agentPauseTimingOf({ runtime: { status: "online" } }, true)).toBe("now");
    expect(agentPauseTimingOf({ runtime: { activeTurnId: "turn-1", status: "offline" } }, undefined)).toBe("now");
    expect(agentPauseTimingOf(running(), true)).toBe("beforeTool");
    expect(agentPauseTimingOf(running(), false)).toBe("afterTurn");
    expect(agentPauseTimingOf(running(), undefined, "toolBoundary")).toBe("beforeTool");
    expect(agentPauseTimingOf(running(), undefined, "turnEnd")).toBe("afterTurn");
    // DSH / Kimi / Gemini have no tool gate (cutex tool_gate.rs): known to stop at the turn end.
    expect(agentPauseTimingOf(running({ backend: "dsh" }), undefined)).toBe("afterTurn");
    expect(agentPauseTimingOf({ ...running(), native: { schema: { protocol: "antigravity-acp-subset" } } }, undefined)).toBe("afterTurn");
    // A runtime that has not said yet: the general words, not a guess.
    expect(agentPauseTimingOf(running(), undefined)).toBe("unknown");
  });
  it("labels and in-progress words per timing; 已暂停 only once it took effect", () => {
    expect(agentPauseWords("now")).toEqual({ label: "agentPause.pause", hint: "agentPause.pauseHintNow" });
    expect(agentPauseWords("unknown")).toEqual({ label: "agentPause.pause", hint: "agentPause.pauseHint" });
    expect(agentPauseWords("beforeTool").label).toBe("agentPause.pauseBeforeTool");
    expect(agentPauseWords("afterTurn").label).toBe("agentPause.pauseAfterTurn");
    expect(agentPausingWords("beforeTool").tag).toBe("agentPause.tag.pausingBeforeTool");
    expect(agentPausingWords("afterTurn").tag).toBe("agentPause.tag.pausingAfterTurn");
    expect(agentPausingWords("unknown").tag).toBe("agentPause.tag.pausingUnknown");
    expect(agentPausingWords("now").tag).toBe("agentPause.tag.pausing");
    for (const timing of ["now", "beforeTool", "afterTurn", "unknown"] as const) expect(agentPausingWords(timing).tag).not.toBe("agentPause.tag.paused");
  });
});

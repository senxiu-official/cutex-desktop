// 停止 holds everything (cutex stop-holds-ridealongs): which ride-alongs are held and why, how the
// asks pause reads (已随中断暂停 vs 暂停委托) and which resume it offers, and the words in both locales.
import { describe, expect, it } from "vitest";
import type { AdmissionNextStep, AsksPause } from "@cutex-desktop/protocol";
import { asksPauseKind, asksPausedKeys, heldKeys, rideAlongHeld, splitHeld, stopHeld } from "../src/renderer/src/lib/stopHold";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const step = (id: string, deliveryKind: string, held?: AdmissionNextStep["held"]): AdmissionNextStep => ({ id, deliveryKind, enqueuedAt: "2026-10-12T00:00:00Z", ...(held ? { held } : {}) });
const pause = (origin: AsksPause["origin"], stopHold?: boolean): AsksPause => ({ since: "2026-10-12T00:00:00Z", by: "owner", origin, ...(stopHold === undefined ? {} : { stopHold }) });

describe("stop hold state", () => {
  it("older cutex (no fields): nothing held, an explicit pause reads as before", () => {
    expect(stopHeld(null)).toBe(false);
    expect(stopHeld(pause("ownerPause"))).toBe(false);
    expect(stopHeld(pause("legacy"))).toBe(false);
    expect(asksPauseKind(pause("ownerPause"))).toBe("owner");
    expect(asksPauseKind(pause("legacy"))).toBe("owner");
    expect(asksPauseKind(null)).toBeNull();
    const items = [step("a", "answer"), step("b", "bus")];
    expect(splitHeld(items, {})).toEqual({ free: items, held: [] });
    expect(splitHeld(items, null)).toEqual({ free: items, held: [] });
  });

  it("a stop hold: origin ownerStop, or stopHold on an explicit pause", () => {
    expect(stopHeld(pause("ownerStop", true))).toBe(true);
    expect(stopHeld(pause("ownerStop"))).toBe(true);
    expect(stopHeld(pause("ownerPause", true))).toBe(true);
    expect(asksPauseKind(pause("ownerStop", true))).toBe("stop");
    // A stop on an explicit 暂停委托 keeps reading as 暂停委托 (queue resume ends only the stop hold).
    expect(asksPauseKind(pause("ownerPause", true))).toBe("owner");
  });

  it("held ride-alongs: their own `held`, else the snapshot-wide stop hold", () => {
    expect(rideAlongHeld(step("a", "answer", "ownerPause"), {})).toBe("ownerPause");
    expect(rideAlongHeld(step("b", "bus"), { ridealongsHeld: "ownerStop" })).toBe("ownerStop");
    expect(rideAlongHeld(step("c", "alarm", "ownerStop"), {})).toBe("ownerStop");
    expect(rideAlongHeld(step("d", "tell"), {})).toBeUndefined();
  });

  it("splits free / held, stop group before the delegation-pause group, order kept", () => {
    const items = [step("p1", "answer", "ownerPause"), step("f1", "bus"), step("s1", "tell", "ownerStop"), step("s2", "alarm", "ownerStop"), step("f2", "alarm")];
    const { free, held } = splitHeld(items, {});
    expect(free.map((i) => i.id)).toEqual(["f1", "f2"]);
    expect(held.map((g) => [g.reason, g.items.map((i) => i.id)])).toEqual([
      ["ownerStop", ["s1", "s2"]],
      ["ownerPause", ["p1"]],
    ]);
  });
});

describe("labels", () => {
  it("held groups: 已随中断暂停 / 新委托已暂停", () => {
    expect(zhCN[heldKeys("ownerStop").strip]).toBe("已随中断暂停");
    expect(zhCN[heldKeys("ownerPause").strip]).toBe("新委托已暂停");
    expect(en[heldKeys("ownerStop").strip]).toBe("Held by interrupt");
    expect(zhCN[heldKeys("ownerStop").hint]).toContain("继续发送");
  });

  it("the asks-paused section: a stop hold offers 继续发送 (queue resume); 暂停新委托 offers 继续 (asks resume)", () => {
    const stop = asksPausedKeys(pause("ownerStop", true));
    expect(stop.resume).toBe("queue");
    expect(zhCN[stop.title]).toBe("新委托已随中断暂停");
    expect(zhCN[stop.button]).toBe("继续发送");
    expect(zhCN[stop.buttonHint]).toContain("全部");
    const owner = asksPausedKeys(pause("ownerPause"));
    expect(owner).toMatchObject({ title: "asksPause.title", hint: "asksPause.titleHint", button: "asksPause.resumeShort", resume: "asks" });
    expect(asksPausedKeys(pause("ownerPause", true)).hint).toBe("asksPause.titleHintStop");
  });

  it("a closed runtime gate (runtime-gate-pause): 已暂停：上一回合被中断，工具效果不确定 · 恢复 (asks resume)", () => {
    const gate = pause("runtimeGate", false);
    expect(asksPauseKind(gate)).toBe("gate");
    expect(stopHeld(gate)).toBe(false);
    const keys = asksPausedKeys(gate);
    expect(keys.resume).toBe("asks");
    expect(zhCN[keys.title]).toBe("输入已暂停：上一回合的工具操作结果未确认");
    expect(zhCN[keys.button]).toBe("恢复");
    expect(en[keys.title]).toBe("Input paused · effects of the previous turn’s tools are unconfirmed");
    expect(en[keys.button]).toBe("Resume");
  });
});

// cutex stop-answer-admission-v1: each delegation item carries `eligible` / `held`; a runnable ANSWER is not held even
// while the snapshot says ridealongsHeld, QUESTION / STATE stay held by their own field. Items without `eligible`
// (older hosts, other sources) keep the snapshot-wide fallback.
describe("per-item admission (stop-answer-admission-v1)", () => {
  const stopped = { ridealongsHeld: "ownerStop" as const };
  it("an eligible answer with held null is free under a stop; question / state keep their own hold", () => {
    expect(rideAlongHeld({ ...step("ans", "askAnswer"), eligible: true, held: null }, stopped)).toBeUndefined();
    expect(rideAlongHeld({ ...step("q", "askQuestion"), eligible: false, held: "ownerStop" }, stopped)).toBe("ownerStop");
    expect(rideAlongHeld({ ...step("st", "askState"), eligible: false, held: null }, stopped)).toBeUndefined();
    const { free, held } = splitHeld([{ ...step("ans", "askAnswer"), eligible: true, held: null }, { ...step("q", "askQuestion"), eligible: false, held: "ownerStop" }, step("tell", "tell")], stopped);
    expect(free.map((i) => i.id)).toEqual(["ans"]);
    expect(held).toEqual([{ reason: "ownerStop", items: [expect.objectContaining({ id: "q" }), expect.objectContaining({ id: "tell" })] }]);
  });
  it("without `eligible` nothing changes", () => {
    expect(rideAlongHeld(step("ans", "askAnswer"), stopped)).toBe("ownerStop");
    expect(rideAlongHeld({ ...step("ans", "askAnswer"), held: null }, stopped)).toBe("ownerStop");
    expect(rideAlongHeld(step("ans", "askAnswer"), null)).toBeUndefined();
  });
});

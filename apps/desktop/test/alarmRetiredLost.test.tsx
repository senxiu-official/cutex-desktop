// @vitest-environment jsdom
// 闹钟 `retired_lost` (cutex r47 fix/alarm-retire-lost): a queued alarm whose Bus record was lost, retired by the owner
// or a Director. Its label, who / when / why on hover and expanded, and a neutral label for a state a later host adds.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlarmView } from "../src/shared/alarms";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string, vars?: Record<string, unknown>) => (vars && Object.keys(vars).length ? `${k}(${Object.entries(vars).map(([a, b]) => `${a}=${b}`).join(",")})` : k), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/viewHost", async (original) => ({ ...(await original<object>()), useViewRows: () => [{ cutexSessionId: "cutex.director-alice", displayName: "Alice" }] }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: () => ({}), ui: { notice: () => {} } } }));

const { agentAlarms, alarmStateKey, retirementOf } = await import("../src/renderer/src/modules/alarms/model");
const { AlarmsBody, AlarmLine } = await import("../src/renderer/src/modules/alarms/AlarmsStatus");
const zh = (await import("../src/renderer/src/modules/alarms/i18n")).zhCN as Record<string, string>;
const en = (await import("../src/renderer/src/modules/alarms/i18n.en")).en as Record<string, string>;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const alarm = (extra: Partial<AlarmView>): AlarmView => ({
  id: "alarm-1", alarmId: "rollback", ownerKind: "agent", ownerCutexSessionId: "eva", ownerName: "Eva", targetCutexSessionId: "mika", targetName: "Mika",
  at: iso(NOW - 3 * 86_400_000), delaySeconds: null, state: "retired_lost", attempts: 1, lastAttemptAt: null, lastError: null,
  messagePreview: "check the rollback", messageChars: 18, messageTruncated: false, ...extra,
});
const retired = (actor: string, reason = "queued_without_durable_bus_record") => alarm({ retirement: { at: iso(NOW - 2 * 3_600_000), actor, reason } });

let root: Root | undefined;
let box: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); });
const render = (node: ReturnType<typeof h>) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  act(() => root!.render(node));
  return box;
};
const body = (list: AlarmView[]) => {
  const out = render(h(AlarmsBody, { sessionId: "eva", data: { ...agentAlarms(list, Date.now()), hostId: "local", error: null } }));
  act(() => (out.querySelector("button[aria-expanded]") as HTMLButtonElement).click()); // the recent fold
  return out;
};

describe("retired_lost: the label", () => {
  it("has words in zh-CN and en; the row says them, never the raw key", () => {
    expect(zh["alarms.state.retired_lost"]).toBe("已清退（丢失）");
    expect(en["alarms.state.retired_lost"]).toBe("Retired (lost)");
    expect(alarmStateKey("retired_lost")).toBe("alarms.state.retired_lost");
    const out = body([retired("owner")]);
    expect(out.textContent).toContain("alarms.state.retired_lost");
  });
  it("a lost alarm retired today is in the fold though it went off days ago", () => {
    expect(agentAlarms([retired("owner")], NOW).recent).toHaveLength(1);
    expect(agentAlarms([alarm({ retirement: null })], NOW).recent).toHaveLength(0);
  });
});

describe("retired_lost: who, when and why", () => {
  it("the owner, a Director by name, an unknown id short; the reason in words or its code", () => {
    expect(retirementOf(retired("owner"))).toMatchObject({ owner: true, agentId: null, reasonKey: "alarms.retiredReason.queued_without_durable_bus_record" });
    expect(retirementOf(retired("cutex.director-alice"))).toMatchObject({ owner: false, agentId: "cutex.director-alice" });
    expect(retirementOf(retired("owner", "future_reason"))?.reasonKey).toBeNull();
    expect(retirementOf(alarm({ state: "queued" }))).toBeNull();
  });
  it("hover and the expanded part say when, by whom (the Director's name) and why", () => {
    const out = body([retired("cutex.director-alice")]);
    const row = out.querySelector("li [data-tip]") as HTMLElement;
    const tip = row.getAttribute("data-tip") ?? "";
    expect(tip).toMatch(/alarms\.retiredBy\(at=.+,actor=Alice\)/);
    expect(tip).toContain("alarms.retiredReason.queued_without_durable_bus_record");
    expect(tip).not.toContain("cutex.director-alice");
    act(() => row.click());
    const detail = out.querySelector("[data-alarm-retirement]")?.textContent ?? "";
    expect(detail).toContain("actor=Alice");
    expect(detail).toContain("alarms.retiredReason.queued_without_durable_bus_record");
  });
  it("the owner reads as the owner; an unknown reason keeps its code in the words", () => {
    const tip = body([retired("owner", "future_reason")]).querySelector("li [data-tip]")?.getAttribute("data-tip") ?? "";
    expect(tip).toContain("actor=alarms.owner");
    expect(tip).toContain("alarms.retiredReason.other(reason=future_reason)");
  });
});

describe("a state a later host adds", () => {
  it("reads 其他状态（code） on the row and the line: the code stays visible (owner 2026-12-06, debugging)", () => {
    expect(alarmStateKey("snoozed")).toBe("alarms.state.other");
    expect(zh["alarms.state.other"]).toBe("其他状态（{state}）");
    expect(en["alarms.state.other"]).toBe("Other state ({state})");
    const future = alarm({ state: "snoozed" as AlarmView["state"], at: iso(NOW - 60_000) });
    const out = body([future]);
    expect(out.textContent).toContain("alarms.state.other(state=snoozed)");
    expect(out.textContent).not.toContain("alarms.state.snoozed");
    act(() => root!.unmount()); root = undefined; box.remove();
    const line = render(h(AlarmLine, { data: { ...agentAlarms([future], Date.now()), hostId: "local", error: null } }));
    expect(line.textContent).toContain("alarms.state.other(state=snoozed)");
  });
  it("an unknown retirement reason keeps its code in the words", () => {
    expect(zh["alarms.retiredReason.other"]).toContain("{reason}");
    expect(en["alarms.retiredReason.other"]).toContain("{reason}");
  });
  it("every word the row uses exists in zh-CN and en", () => {
    for (const key of ["alarms.state.other", "alarms.retiredBy", "alarms.retiredUnknownActor", "alarms.retiredReason.queued_without_durable_bus_record", "alarms.retiredReason.other"]) {
      expect(zh[key], key).toBeTruthy();
      expect(en[key], key).toBeTruthy();
    }
  });
});

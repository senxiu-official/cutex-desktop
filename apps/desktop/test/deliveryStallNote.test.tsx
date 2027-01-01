// @vitest-environment jsdom
// 接下来 for the idle queue without progress (cutex r359 idle-priority-stall, 12-28 Griffin): the stuck ride-along says it
// is stuck and points to the row's own 暂缓这条; the delegation request / owner message behind it says what it waits for.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdmissionNextStep, InputRecord } from "@cutex-desktop/protocol";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => vars ? `${key}${JSON.stringify(vars)}` : key }) }));
// The shared 30 s clock reads Date.now() at import; this test pins its own now.
vi.mock("../src/renderer/src/lib/time", async (importOriginal) => ({ ...(await importOriginal<object>()), useClock: () => Date.now() }));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({ sessions: {} as Record<string, { admission?: { nextStep: AdmissionNextStep[] } }> }));
  return { useApp, viewOf: (s: { sessions: Record<string, unknown> }, host: string, session: string) => s.sessions[`${host}\n${session}`] };
});
import { DeliveryStallNote } from "../src/renderer/src/components/DeliveryStallNote";
import { blockingStall, stallOf, stallStageKey, stalledMinutes } from "../src/renderer/src/lib/deliveryStall";
import { useApp } from "../src/renderer/src/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.parse("2026-12-28T12:39:00Z");
const stuck = (bypassed = false): AdmissionNextStep => ({
  id: "ctask-2809", deliveryKind: "bus", enqueuedAt: "2026-12-28T12:21:16Z", from: "Claude Task",
  preview: "Your background subagent stopped: FP32 vs FP64 solver benchmark",
  deliveryStall: { stage: "admissionStale", since: "2026-12-28T12:23:51Z", bypassed },
});
const rec = (over: Partial<InputRecord>) => ({ inputId: "ctask-2809", kind: "systemNotice", state: "waiting", ...over }) as Pick<InputRecord, "inputId" | "kind" | "state">;
let root: ReturnType<typeof createRoot>;
let el: HTMLDivElement;
const seed = (nextStep: AdmissionNextStep[]) => act(() => useApp.setState({ sessions: { "h\ncutex.s": { admission: { nextStep, revision: 1, items: [] } } } } as never));
const draw = (record: ReturnType<typeof rec>) => act(() => root.render(h(DeliveryStallNote, { record, sessionId: "cutex.s", hostId: "h" })));

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW);
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); vi.useRealTimers(); });

describe("deliveryStall lib", () => {
  it("finds the row's stall, the first one still going first, and names known stages", () => {
    const quiet: AdmissionNextStep = { id: "tell-1", deliveryKind: "tell", enqueuedAt: "2026-12-28T12:30:00Z" };
    expect(stallOf([quiet, stuck()], "ctask-2809")?.stage).toBe("admissionStale");
    expect(stallOf([quiet], "tell-1")).toBeNull();
    expect(blockingStall([quiet, stuck()])?.id).toBe("ctask-2809");
    expect(blockingStall([quiet, stuck(true)])).toBeNull();
    expect(stallStageKey("ownerPriority")).toBe("queue.stall.stage.ownerFirst");
    expect(stallStageKey("fromANewerCutex")).toBeNull();
    expect(stalledMinutes(stuck().deliveryStall!, NOW)).toBe(15);
    expect(stalledMinutes({ stage: "x", since: "bad" }, NOW)).toBe(1);
  });

  it("names every stage cutex reports (delivery_stall::STAGES)", () => {
    const stages = [
      "maintenance", "notSubmittable", "adapterCapability", "projectionBlocked", "nativeOnly",
      "jobBatch", "alarmCommit", "projectionFailed", "operationNotice", "disposal", "automaticBatch", "orderedAutomatic",
      "ownerCarry", "taskCapture", "continuationHeld", "busyHold", "nativeWithheld", "nativeReconcile", "pauseGate",
      "authorization", "ownerHeld", "admissionUnavailable", "fenceBusy", "admissionStale", "paused",
      "lease", "stopHold", "ownerFirst", "ownerPriority", "notEligible", "unobserved",
    ];
    expect(stages.filter((stage) => stallStageKey(stage) === null)).toEqual([]);
  });
});

describe("DeliveryStallNote", () => {
  it("the stuck ride-along: minutes and the stage in its tooltip; the row's own hold is the fix (no second button)", () => {
    seed([stuck()]);
    draw(rec({}));
    const note = el.querySelector<HTMLElement>('[data-testid="delivery-stall"]')!;
    expect(note.dataset.stage).toBe("admissionStale");
    expect(note.textContent).toBe('queue.stall.own{"n":15}');
    expect(note.querySelector("[title]")!.getAttribute("title")).toBe('queue.stall.ownHint{"stage":"queue.stall.stage.admissionStale"}');
    expect(el.querySelector("button")).toBeNull();
  });

  it("an unknown stage shows its code", () => {
    seed([{ ...stuck(), deliveryStall: { stage: "fromANewerCutex", since: "2026-12-28T12:38:00Z" } }]);
    draw(rec({}));
    expect(el.querySelector("[title]")!.getAttribute("title")).toContain("fromANewerCutex");
  });

  it("bypassed: says the others go first", () => {
    seed([stuck(true)]);
    draw(rec({}));
    expect(el.querySelector('[data-testid="delivery-stall"]')!.textContent).toBe("queue.stall.ownBypassed");
  });

  it("a waiting delegation request or owner message behind it names what it waits for", () => {
    seed([stuck()]);
    for (const kind of ["delegationRequest", "owner"] as const) {
      draw(rec({ inputId: `${kind}-1`, kind }));
      const blocked = el.querySelector<HTMLElement>('[data-testid="delivery-stall-blocked"]')!;
      expect(blocked.dataset.blocker).toBe("ctask-2809");
      expect(blocked.getAttribute("title")).toContain("FP32 vs FP64");
    }
    // Sent, or another kind of row: nothing.
    draw(rec({ inputId: "ask-1", kind: "delegationRequest", state: "sending" }));
    expect(el.innerHTML).toBe("");
    draw(rec({ inputId: "tell-1", kind: "agentMessage" }));
    expect(el.innerHTML).toBe("");
    // Bypassed: nothing holds them back any more.
    seed([stuck(true)]);
    draw(rec({ inputId: "owner-1", kind: "owner" }));
    expect(el.innerHTML).toBe("");
  });
});

// @vitest-environment jsdom
// Rows from cutex itself show their system mark, never a 留言 envelope (owner 2026-12-05: 「接下来」 drew Cutex Alarm with
// the plain-message envelope). One rule (lib/systemSenders SYSTEM_SENDER_EVENT / ledgerSystemSender) for 接下来, 历史 and
// 待读留言: 闹钟 the alarm clock, 委托系统 the delegation-state icon, 作业 the task icon, Cutex 系统 the app logo. Decided by
// the record's sender kind / the event's source id and kind, never by its text.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdmissionNextStep, InputRecord } from "@cutex-desktop/protocol";

const fixture = vi.hoisted(() => ({ inputs: {} as Record<string, { records: ReadonlyMap<string, InputRecord> }> }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: vi.fn(), bridge: {}, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (state: unknown) => unknown) => select({ hosts: { active: "h" }, inputs: fixture.inputs }), { getState: () => ({}) }),
  agentState: (map: typeof fixture.inputs, host: string, session: string) => map[`${host}\n${session}`],
  featuresOf: () => new Set(), selectedFeatures: () => new Set(), agentHost: () => "h",
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/delegationsView", () => ({ useAgentHost: () => "h", useAgentNames: () => (id: string) => id }));
vi.mock("../src/renderer/src/lib/time", () => ({ useClock: () => 0, useNow: () => 0, formatWhen: () => "", formatAbsolute: () => "" }));
import { NextStepRow } from "../src/renderer/src/components/AdmissionRows";
import { ledgerSystemSender, SYSTEM_SENDER_EVENT } from "../src/renderer/src/lib/systemSenders";
import { record } from "../src/renderer/src/lib/inputLedger/testkit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const item = (patch: Partial<AdmissionNextStep>): AdmissionNextStep => ({ id: "n1", deliveryKind: "bus", enqueuedAt: "2000-01-01T00:00:00Z", preview: "[Project routing approval] review", ...patch });
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { fixture.inputs = {}; container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });
const render = (i: AdmissionNextStep, sessionId?: string) => { act(() => root.render(h(NextStepRow, { item: i, running: false, sessionId }))); return container; };

describe("system sender marks", () => {
  it("each system sender has one mark: alarm clock, delegation state, task, app logo", () => {
    expect(SYSTEM_SENDER_EVENT).toEqual({ alarm: "alarm", delegation: "delegationState", job: "task", cutex: null });
  });

  it("a ledger record's sender kind decides; unknown kinds fall back to its id, then the record kind — never an agent", () => {
    expect(ledgerSystemSender({ kind: "alarm", id: "x" }, "agentMessage")).toBe("alarm");
    expect(ledgerSystemSender({ kind: "jobService" }, "agentMessage")).toBe("job");
    for (const kind of ["management", "cutex", "approval"]) expect(ledgerSystemSender({ kind }, "systemNotice"), kind).toBe("cutex");
    expect(ledgerSystemSender({ kind: "somethingNew", id: "Cutex Alarm" }, "agentMessage")).toBe("alarm");
    expect(ledgerSystemSender({ kind: "somethingNew", id: "cutex-delegations" }, "agentMessage")).toBe("delegation");
    expect(ledgerSystemSender({ kind: "somethingNew", id: null }, "alarm")).toBe("alarm");
    expect(ledgerSystemSender({ kind: "somethingNew", id: null }, "systemNotice")).toBe("cutex");
    for (const kind of ["owner", "agent", "peer"]) expect(ledgerSystemSender({ kind, id: "Cutex Alarm" }, "alarm"), kind).toBeNull();
  });

  it("接下来: a message from Cutex Alarm shows the alarm clock and 闹钟, not the envelope", () => {
    const row = render(item({ from: "Cutex Alarm" }));
    const mark = row.querySelector("[data-system-mark]");
    expect(mark?.getAttribute("data-system-mark")).toBe("alarm");
    expect(mark?.querySelector("svg.lucide-alarm-clock")).not.toBeNull();
    expect(row.querySelector("svg.lucide-mail")).toBeNull();
    expect(row.querySelector("[data-testid=queue-kind-icon]")).toBeNull();
    expect(row.querySelector("[data-testid=ride-along-from]")?.textContent).toBe("system.alarm");
  });

  it("接下来: an alarm delivery and a delegation-system message show their marks", () => {
    expect(render(item({ deliveryKind: "alarm", from: null })).querySelector("[data-system-mark]")?.getAttribute("data-system-mark")).toBe("alarm");
    const row = render(item({ from: "cutex-delegations" }));
    expect(row.querySelector("[data-system-mark]")?.getAttribute("data-event-icon")).toBe("delegationState");
    expect(row.querySelector("[data-testid=ride-along-from]")?.textContent).toBe("system.delegation");
  });

  it("uses a matching PA system record for the bus delivery and hides its private carrier", () => {
    const sessionId = "cutex.s1";
    const bus = item({ deliveryKind: "bus", from: "cutex-personal-assistants", preview: "private carrier" });
    const auth = record(bus.id, { cutexSessionId: sessionId, kind: "systemNotice",
      sender: { kind: "cutex", id: "cutex-personal-assistants", name: "Cutex", host: null, cutexSessionId: null },
      details: { notice: { kind: "remoteRevisionResult", code: "personal_assistant_cross_host_notice",
        state: "applied", source: { role: "service", instanceId: "ci-" + "a".repeat(32), hostLabel: "Remote" } } } });
    const show = (r: InputRecord) => {
      fixture.inputs["h\ncutex.s1"] = { records: new Map([[bus.id, r]]) };
      return render(bus, sessionId);
    };
    expect(show({ ...auth, cutexSessionId: "cutex.other" }).textContent).not.toContain("systemNotice.peerSystem");
    expect(show({ ...auth, sender: { ...auth.sender, id: "cutex-other" } }).textContent).not.toContain("systemNotice.peerSystem");
    const row = show(auth);
    expect(row.textContent).toContain("systemNotice.peerSystem");
    expect(row.textContent).toContain("taskrow.memberChange.applied");
    expect(row.innerHTML).not.toContain("private carrier");
    expect(row.querySelector("[role=link]")).toBeNull();
  });

  it("uses the exact recipient's PA notice for an attached alarm, including its full-text preview", () => {
    const sessionId = "cutex.s1";
    const alarm = item({
      deliveryKind: "alarm", preview: "Personal Assistant request update v1",
      label: 'Personal Assistant request update v1 {"requestId":"dr-hidden"',
    });
    const auth = record(alarm.id, {
      cutexSessionId: sessionId, kind: "alarm",
      sender: { kind: "alarm", id: "Cutex Alarm", name: "Cutex Alarm", host: null, cutexSessionId: null },
      details: { notice: { kind: "paRequestUpdate", code: "personal_assistant_request_update",
        projectName: "Demo", title: "Review build", update: { kind: "withdrawal" } } },
    });
    const withRecord = (value: InputRecord) => ({ records: new Map([[alarm.id, value]]) });
    fixture.inputs = { [`other\n${sessionId}`]: withRecord(auth), [`h\n${sessionId}`]: withRecord({ ...auth, cutexSessionId: "cutex.other" }) };
    const preview = () => render(alarm, sessionId).querySelector('[data-testid="row-text"]')!;
    expect(preview().textContent).toBe("systemNotice.paRequestUpdate");
    expect(preview().getAttribute("data-tip")).not.toContain("dr-hidden");

    fixture.inputs[`h\n${sessionId}`] = withRecord(auth);
    const shown = preview();
    expect(shown.textContent).toBe("systemNotice.paRequestUpdate · personal-assistants.notice.state.cancelled · Demo · Review build");
    expect(shown.getAttribute("data-tip")).not.toContain("dr-hidden");
    expect(shown.querySelector('a,[role="link"]')).toBeNull();
  });

  it("接下来: an agent's message keeps the 留言 icon (no envelope) and its own name", () => {
    const row = render(item({ deliveryKind: "tell", from: "Lead" }));
    expect(row.querySelector("[data-system-mark]")).toBeNull();
    expect(row.querySelector("[data-testid=queue-kind-icon] svg.lucide-message-square-text")).not.toBeNull();
    expect(row.querySelector("[data-testid=ride-along-from]")?.textContent).toBe("Lead");
    // The message text never decides: an agent quoting the alarm stays an agent.
    expect(render(item({ from: "Lead", preview: "Cutex Alarm: wake up" })).querySelector("[data-system-mark]")).toBeNull();
  });
});

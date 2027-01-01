// @vitest-environment jsdom
// r303 request results on the desktop (owner defaults 2026-11-29):
// - the reader keeps acceptanceCriteria / evidenceToReturn, reportOutcome + reportedAt, the assistant's verification,
//   stopRequested / stopReceipt and waitingOn / nextCheckAt; a malformed part is dropped, old records get nothing;
// - `completed` reads 已回报, never 成功, unless the Director's outcome says so;
// - a stop replaces the state while it waits (已请求停止 / 已请求停止（暂无主管）) and after its receipt on a cancelled
//   request (已停止 / 已停止（部分已发生）); a report or decline that came first keeps its state, the receipt in the card;
// - 撤回 is an in-card confirmation that calls the cancel route; while a stop waits there is no second 撤回 and 改… is
//   greyed;
// - a host without the capabilities shows none of it.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPaRequestPage, type PaAssistant, type PaCapabilities, type PaRequest, type PaView } from "../src/shared/personalAssistants";

const calls: { method: string; args: unknown[] }[] = [];
let cancelReply: (r: PaRequest) => PaRequest = (r) => r;
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
const current = new Map<string, PaRequest>();
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({
    paRequest: (_a: string, rid: string) => Promise.resolve({ request: current.get(rid), currentDirector: { sessionId: "dir", epoch: 1 }, currentAssistantRevision: 3, projectIssue: null, needsReview: false }),
    paCancel: (a: string, rid: string, input: unknown) => {
      calls.push({ method: "paCancel", args: [a, rid, input] });
      const next = cancelReply(current.get(rid)!);
      current.set(rid, next);
      return Promise.resolve(next);
    },
    paGet: () => new Promise(() => {}),
    paRequests: () => Promise.resolve({ items: [], nextCursor: null }),
  }),
  openHostAgent: () => Promise.resolve(),
  hostDataNow: () => null,
}));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: () => {}, toast: () => {}, notice: () => {} }, side: { open: () => {}, list: () => [] }, panes: { open: () => {} } } }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { rowStatus, stopPending, withdrawable } from "../src/renderer/src/lib/personalAssistants";
import { resetPaStore, usePa, type HostPa } from "../src/renderer/src/lib/personalAssistantStore";
import { InFlightList } from "../src/renderer/src/modules/personal-assistants/ShelfToday";
import { RequestCard } from "../src/renderer/src/modules/personal-assistants/RequestCard";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T0 = "2026-11-28T09:00:00Z";
const wire = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
  id, assistantId: "pa-1", projectId: "desktop", outcome: `做 ${id}`, constraints: "", sourceRef: "", director: { sessionId: "dir", epoch: 1 },
  assistantRevision: 3, state, revision: 4, updatedAt: T0, detail: null, ...extra,
});
/** The reader over these rows, typed as one request per row. */
const read = <T extends ReturnType<typeof wire>[]>(...items: T) => readPaRequestPage({ items, nextCursor: null }).items as { [K in keyof T]: PaRequest };
const ALL_CAPS: PaCapabilities = { requestAcceptanceEvidence: true, requestReportOutcomes: true, requestVerification: true, requestStopReceipts: true, requestFollowup: true };
const stop = (extra: Record<string, unknown> = {}) => ({ requestedAt: T0, source: { origin: "owner", actor: "owner", actionId: "act-1" }, recipient: { sessionId: "dir", epoch: 1 }, ...extra });
const receipt = (outcome: string) => ({ outcome, detail: "改过的没有改回去", acknowledgedAt: T0, acknowledgedBy: "dir" });
const verification = { check: { method: "returnedEvidence", outcome: "passed", detail: "两台设备各一次", sources: ["提交 4f2c19a"] }, checkedAt: T0, checkedBy: "pa-1-s" };

const a: PaAssistant = { id: "pa-1", revision: 3, enabled: true, sessionId: "pa-1-s", coordinationProjectId: "pa-pa-1", grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "生活助理", profile: "claude", homeInstanceId: "inst-a", projectIds: ["desktop"] } } as PaAssistant;
const host = { hostId: "a", look: null, label: "EVA", online: true, instanceId: "inst-a", supported: true, features: { recurring: true, qualifiedRefs: true, ownerViews: false, crossHost: false, readiness: true }, featureSet: new Set(), projects: [{ project_id: "desktop", presentation: { display_name: "cutex-desktop" } }], names: new Map([["dir", "小侦探"]]) } as unknown as PaHost;
const seed = (capabilities: PaCapabilities, requests: PaRequest[]) => {
  for (const r of requests) current.set(r.id, r);
  usePa.setState({ byHost: { a: { instanceId: "inst-a", assistants: [a], views: { "pa-1": { assistant: a, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: "claude", capabilities } as PaView }, requests: { "pa-1": requests }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } as HostPa } });
};

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
const click = async (el: HTMLElement | null) => {
  await act(async () => el!.click());
  await settle();
};
function Rows() {
  const rows = usePa((s) => s.byHost.a?.requests["pa-1"] ?? []);
  return h(InFlightList, { items: rows.map((request) => ({ hostId: "a", assistant: a, request })), hosts: [host], readOnly: () => false });
}
const card = (r: PaRequest, extra: Record<string, unknown> = {}) => h(RequestCard, { hostId: "a", assistant: a, request: r, host, readOnly: false, ...extra });
const row = (id: string) => $(`[data-pa-shelf-request=${id}]`);
const statusOf = (id: string) => row(id)?.querySelector("[data-pa-state]")?.textContent;

beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.length = 0;
  current.clear();
  cancelReply = (r) => r;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetPaStore();
});

describe("reading the results", () => {
  it("keeps every r303 field; a malformed part is dropped; an old record gets nothing", () => {
    const [full, bad, old] = read(
      wire("r1", "completed", { acceptanceCriteria: "每台一次", evidenceToReturn: "测试记录", reportOutcome: "succeeded", reportedAt: T0, verification, stopRequested: stop(), stopReceipt: receipt("stopped"), waitingOn: "Waveline 主管", nextCheckAt: T0 }),
      wire("r2", "completed", { reportOutcome: "great", verification: { check: { outcome: "passed" } }, stopRequested: { source: {} }, stopReceipt: { detail: "x" }, acceptanceCriteria: "", waitingOn: 3 }),
      wire("r3", "completed"),
    );
    expect(full).toMatchObject({ acceptanceCriteria: "每台一次", evidenceToReturn: "测试记录", reportOutcome: "succeeded", reportedAt: T0, waitingOn: "Waveline 主管", nextCheckAt: T0 });
    expect(full.verification).toEqual(verification);
    expect(full.stopRequested).toEqual(stop());
    expect(full.stopReceipt).toEqual(receipt("stopped"));
    for (const r of [bad, old]) for (const k of ["acceptanceCriteria", "evidenceToReturn", "reportOutcome", "reportedAt", "verification", "stopRequested", "stopReceipt", "waitingOn", "nextCheckAt"]) expect(r, k).not.toHaveProperty(k);
    // A stop without a recipient: no Director yet.
    expect(read(wire("r4", "queued", { stopRequested: stop({ recipient: undefined }) }))[0].stopRequested).not.toHaveProperty("recipient");
  });
  it("the row status: a waiting stop, a stop without a Director, stopped, partly; a report or decline first keeps its state", () => {
    const [stopping, noDirector, stopped, partly, declined, reported] = read(
      wire("a", "accepted", { stopRequested: stop() }),
      wire("b", "queued", { stopRequested: stop({ recipient: undefined }) }),
      wire("c", "cancelled", { stopRequested: stop(), stopReceipt: receipt("stopped") }),
      wire("d", "cancelled", { stopRequested: stop(), stopReceipt: receipt("partiallyOccurred") }),
      wire("e", "declined", { stopRequested: stop(), stopReceipt: receipt("stopped") }),
      wire("f", "completed", { stopRequested: stop() }),
    );
    expect(rowStatus(stopping, true)).toEqual({ kind: "stopping", noDirector: false });
    expect(rowStatus(noDirector, true)).toEqual({ kind: "stopping", noDirector: true });
    expect(rowStatus(stopped, true)).toEqual({ kind: "stopped", partly: false });
    expect(rowStatus(partly, true)).toEqual({ kind: "stopped", partly: true });
    expect(rowStatus(declined, true)).toEqual({ kind: "state", state: "declined" });
    expect(rowStatus(reported, true)).toEqual({ kind: "state", state: "completed" });
    expect(rowStatus(stopping, false)).toEqual({ kind: "state", state: "accepted" });
    expect([stopPending(stopping), withdrawable(stopping), withdrawable(read(wire("g", "accepted"))[0]), withdrawable(reported)]).toEqual([true, false, true, false]);
  });
});

describe("rows", () => {
  it("已回报 without an outcome (never 成功); the outcome tag when given; waiting on · next check on the second line", async () => {
    seed(ALL_CAPS, read(
      wire("r1", "completed"),
      wire("r2", "completed", { reportOutcome: "succeeded" }),
      wire("r3", "completed", { reportOutcome: "failed" }),
      wire("r4", "completed", { reportOutcome: "partial" }),
      wire("r5", "accepted", { waitingOn: "Waveline 主管回复", nextCheckAt: "2026-11-29T15:00:00Z" }),
    ));
    await render(h(Rows));
    expect(statusOf("r1")).toBe("已回报");
    expect(row("r1")?.textContent).not.toContain("成功");
    expect(row("r1")?.textContent).not.toContain("已完成");
    expect(row("r1")?.querySelector("[data-pa-outcome]")).toBeNull();
    expect(row("r2")?.querySelector("[data-pa-outcome=succeeded]")?.textContent).toBe("成功");
    expect(row("r3")?.querySelector("[data-pa-outcome=failed]")?.textContent).toBe("失败");
    expect(row("r4")?.querySelector("[data-pa-outcome=partial]")?.textContent).toBe("部分完成");
    expect(row("r5")?.querySelector("[data-pa-waiting-on]")?.textContent).toBe("在等 Waveline 主管回复");
    expect(row("r5")?.querySelector("[data-pa-next-check]")?.textContent).toMatch(/^下次检查 (\d+\/\d+ )?\d\d:\d\d$/);
  });
  it("shows a stop request until its receipt, including when there is no director; an earlier decline stays declined", async () => {
    seed(ALL_CAPS, read(
      wire("s1", "accepted", { stopRequested: stop() }),
      wire("s2", "queued", { stopRequested: stop({ recipient: undefined }) }),
      wire("s3", "cancelled", { stopRequested: stop(), stopReceipt: receipt("stopped") }),
      wire("s4", "cancelled", { stopRequested: stop(), stopReceipt: receipt("partiallyOccurred") }),
      wire("s5", "declined", { stopRequested: stop(), stopReceipt: receipt("stopped") }),
    ));
    await render(h(Rows));
    expect(["s1", "s2", "s3", "s4", "s5"].map(statusOf)).toEqual(["已请求停止", "已请求停止（暂无主管）", "已停止", "已停止（部分已发生）", "已拒绝"]);
  });
  it("a host without the capabilities: the plain state, nothing on the second line", async () => {
    seed({ agenda: true }, read(
      wire("r1", "completed", { reportOutcome: "succeeded", waitingOn: "x", nextCheckAt: T0 }),
      wire("s1", "accepted", { stopRequested: stop() }),
    ));
    await render(h(Rows));
    expect(statusOf("r1")).toBe("已完成");
    expect(statusOf("s1")).toBe("已接受");
    expect($$("[data-pa-outcome], [data-pa-waiting-on], [data-pa-next-check], [data-pa-stop]")).toHaveLength(0);
  });
});

describe("the card", () => {
  it("acceptance criteria, evidence, the Director's result, the assistant's check with its (i), follow-up notes", async () => {
    const [r] = read(wire("r1", "completed", { acceptanceCriteria: "每台一次", evidenceToReturn: "测试记录", reportOutcome: "succeeded", reportedAt: T0, verification, waitingOn: "主管回复", nextCheckAt: T0 }));
    seed(ALL_CAPS, [r]);
    await render(card(r));
    const f = (k: string) => $(`[data-pa-card-field=${k}]`);
    expect(f("acceptance")?.textContent).toContain("每台一次");
    expect(f("evidence")?.textContent).toContain("测试记录");
    expect(f("result")?.querySelector("[data-pa-outcome=succeeded]")).not.toBeNull();
    expect(f("verification")?.textContent).toContain("个人助理已核对");
    expect(f("verification")?.textContent).toContain("看了主管带回的证据：通过");
    expect(f("verification")?.textContent).toContain("提交 4f2c19a");
    expect(f("verification")?.querySelector("[data-setting-info]")?.getAttribute("aria-label")).toContain("自己的核对");
    expect(f("waitingOn")?.textContent).toContain("主管回复");
    expect(f("nextCheck")?.textContent).toContain("不是提醒");
    // No control to edit the assistant's notes.
    expect(f("waitingOn")?.querySelector("button, input")).toBeNull();
  });
  it("reported without an outcome says so; a declined request lists the stop and its receipt", async () => {
    const [plain, declined] = read(
      wire("r1", "completed"),
      wire("r2", "declined", { stopRequested: stop({ source: { origin: "ownerInstruction", actor: "pa-1-s", actionId: "x" } }), stopReceipt: receipt("partiallyOccurred") }),
    );
    seed(ALL_CAPS, [plain, declined]);
    await render(card(plain));
    expect($("[data-pa-card-field=result]")?.textContent).toContain("已回报，没有标明结果");
    expect($("[data-pa-card-field=result]")?.textContent).not.toContain("成功");
    await render(card(declined));
    expect($("[data-pa-card-field=stop]")?.textContent).toContain("按你的指示");
    expect($("[data-pa-card-field=stop]")?.textContent).toContain("小侦探");
    expect($("[data-pa-card-field=receipt]")?.textContent).toContain("部分已发生");
    expect($("[data-pa-card-field=receipt]")?.textContent).toContain("改过的没有改回去");
  });
  it("撤回 an accepted request: the in-card confirmation says the Director is told to stop; confirming calls cancel; then no second 撤回", async () => {
    const [r] = read(wire("r1", "accepted"));
    seed(ALL_CAPS, [r]);
    cancelReply = (x) => ({ ...x, revision: x.revision + 1, stopRequested: { requestedAt: T0, source: { origin: "owner", actor: "owner", actionId: "a" }, recipient: { sessionId: "dir", epoch: 1 } } });
    await render(card(r));
    expect($("[data-testid=pa-cancel-request]")).toBeNull();
    // 不撤回: nothing is sent.
    await click($("[data-pa-withdraw]"));
    expect($("[data-pa-withdraw-confirm]")?.textContent).toContain("将请求主管停止工作。收到回执前，状态为「已请求停止」。");
    await click($("[data-pa-withdraw-no]"));
    expect($("[data-pa-withdraw-confirm]")).toBeNull();
    expect(calls).toHaveLength(0);
    await click($("[data-pa-withdraw]"));
    await click($("[data-pa-withdraw-yes]"));
    expect(calls.map((c) => [c.method, c.args[1], (c.args[2] as { expectedRevision: number }).expectedRevision])).toEqual([["paCancel", "r1", 4]]);
    expect($("[data-pa-card-note=ok]")?.textContent).toBe("停止请求已记录，等待主管回执");
    expect($("[data-pa-card-field=stop]")?.textContent).toContain("你");
    expect($("[data-pa-withdraw]")).toBeNull();
  });
  it("撤回 of a queued request explains both outcomes; a cancelled reply says 已取消", async () => {
    const [r] = read(wire("r1", "queued"));
    seed(ALL_CAPS, [r]);
    cancelReply = (x) => ({ ...x, state: "cancelled", revision: x.revision + 1 });
    await render(card(r));
    await click($("[data-pa-withdraw]"));
    expect($("[data-pa-withdraw-confirm]")?.textContent).toContain("尚未接收的请求将取消。若已接收，将请求主管停止工作，收到回执前显示「已请求停止」。");
    await click($("[data-pa-withdraw-yes]"));
    expect($("[data-pa-card-note=ok]")?.textContent).toBe("已取消");
  });
  it("while a stop waits: no 撤回 and 改… is greyed with why", async () => {
    const [r] = read(wire("r1", "awaitingOwner", { stopRequested: stop() }));
    const [acc] = read(wire("r2", "accepted", { stopRequested: stop() }));
    seed(ALL_CAPS, [r, acc]);
    await render(card(r, { compact: true, onEdit: () => {} }));
    const edit = $("[data-pa-card-edit]") as HTMLButtonElement;
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    expect(edit.getAttribute("data-tip")).toBe("叫停还在等回执，收到后再改");
    await render(card(acc));
    expect($("[data-pa-withdraw]")).toBeNull();
    expect($("[data-testid=pa-cancel-request]")).toBeNull();
  });
  it("a host without the capabilities: no r303 fields and the former 取消请求", async () => {
    const [r] = read(wire("r1", "queued", { acceptanceCriteria: "x", stopRequested: stop(), waitingOn: "y" }));
    seed({ agenda: true }, [r]);
    await render(card(r));
    expect($$("[data-pa-card-field=acceptance], [data-pa-card-field=stop], [data-pa-card-field=waitingOn], [data-pa-withdraw]")).toHaveLength(0);
    expect($("[data-testid=pa-cancel-request]")).not.toBeNull();
  });
  it("English", async () => {
    localStorage.setItem("cutex-desktop.locale", "en");
    seed(ALL_CAPS, read(wire("r1", "completed"), wire("s1", "queued", { stopRequested: stop({ recipient: undefined }) })));
    await render(h(Rows));
    expect(statusOf("r1")).toBe("Reported");
    expect(statusOf("s1")).toBe("Stop requested (no director)");
  });
});

// @vitest-environment jsdom
// An assistant's own 定期任务 (owner 2026-12-02: 小爱 made a daily 9:00 inbox check and the 定期任务 tab said 还没有定期任务 —
// the tab listed only the Director coordination templates). Its own tasks are owner schedules targeting its session
// (cutex own_schedule → schedules, recurring-schedules-v1): main reads GET /v2/schedules?targetSessionId= (coordination
// templates left out), changes them with PUT / DELETE /v2/schedules/{id} and reads their runs; the tab shows them first.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { personalAssistantsApi } from "../src/main/personalAssistantsApi";
import {
  paOwnScheduleUpdateBody, readPaOwnSchedules, readPaScheduleRuns, RECURRING_SCHEDULES_FEATURE, type PaAssistant, type PaOwnSchedule,
} from "../src/shared/personalAssistants";

const SID = "schedule-297f18e38a174b8cb5576e9e60d8fbe8";
const own = (over: Record<string, unknown> = {}) => ({
  id: SID, revision: 1, targetSessionId: "xiaoai", message: "查 ANU 邮箱，合成提醒", rule: { kind: "daily", time: "09:00" }, timezone: "host",
  enabled: true, nextRunAt: "2026-12-02T22:00:00Z", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", deletedAt: null, lastRun: null, ...over,
});
const coordination = {
  ...own({ id: "schedule-00000000000000000000000000000001", message: "Personal Assistant coordination request" }),
  assistantTemplate: { assistantId: "pa-1", assistantRevision: 3, projectRef: { instanceId: "i", projectId: "desktop" }, templateRevision: 2, confirmedSeat: { sessionId: "eva", epoch: 2 }, task: "projectStatus" },
};
function fakeClient(reply: (method: string, path: string, opts: any) => unknown) {
  const calls: { method: string; path: string; opts: any }[] = [];
  return { calls, client: { request: async (method: string, path: string, opts: unknown) => (calls.push({ method, path, opts }), reply(method, path, opts)) } as any };
}

describe("main: an assistant's own schedules", () => {
  it("lists by target session without the coordination templates; PUT / DELETE / runs on /v2/schedules/{id}", async () => {
    const { client, calls } = fakeClient((m, path) => (path === "/v2/schedules" ? { data: [own(), coordination], nextCursor: null } : path.endsWith("/runs") ? { data: [], nextCursor: null } : { schedule: own({ revision: 2, enabled: m === "PUT" ? false : true, deletedAt: m === "DELETE" ? "2026-12-02T01:00:00Z" : null }) }));
    const api = personalAssistantsApi(client);
    const page = await api.paOwnSchedules("xiaoai", { limit: 100 });
    expect(page.items.map((s) => s.id)).toEqual([SID]);
    expect(page.items[0]).toMatchObject({ message: "查 ANU 邮箱，合成提醒", targetSessionId: "xiaoai", rule: { kind: "daily", time: "09:00" }, template: null });
    const update = { actionId: "a1", expectedRevision: 1, targetSessionId: "xiaoai", message: "查邮箱", rule: { kind: "daily" as const, time: "08:30" }, enabled: false };
    expect((await api.paOwnScheduleUpdate(SID, update)).enabled).toBe(false);
    expect((await api.paOwnScheduleDelete(SID, { actionId: "a2", expectedRevision: 2 })).deletedAt).not.toBeNull();
    await api.paOwnScheduleRuns(SID, { cursor: "5", limit: 10 });
    expect(calls.map((c) => [c.method, c.path])).toEqual([
      ["GET", "/v2/schedules"],
      ["PUT", `/v2/schedules/${SID}`],
      ["DELETE", `/v2/schedules/${SID}`],
      ["GET", `/v2/schedules/${SID}/runs`],
    ]);
    expect(calls[0]!.opts.query).toEqual({ targetSessionId: "xiaoai", cursor: undefined, limit: 100 });
    expect(calls[1]!.opts.body).toEqual(update);
    expect(calls[2]!.opts.body).toEqual({ actionId: "a2", expectedRevision: 2 });
    expect(calls[3]!.opts.query).toEqual({ cursor: "5", limit: 10 });
    // Only a schedule id reaches a path.
    await expect(api.paOwnScheduleDelete("../owner-pins", { actionId: "x", expectedRevision: 1 })).rejects.toThrow(/schedule id/);
  });

  it("checks an update's message and rule; reads the runs page as cutex sends it ({ data })", () => {
    const base = { actionId: "a", expectedRevision: 1, targetSessionId: "s", message: "x", rule: { kind: "daily" as const, time: "09:00" }, enabled: true };
    expect(() => paOwnScheduleUpdateBody({ ...base, message: "  " })).toThrow(/message/);
    expect(() => paOwnScheduleUpdateBody({ ...base, rule: { kind: "daily", time: "25:00" } })).toThrow();
    expect(() => paOwnScheduleUpdateBody({ ...base, enabled: "yes" as never })).toThrow(/enabled/);
    expect(readPaOwnSchedules({ data: [coordination], nextCursor: "c" })).toEqual({ items: [], nextCursor: "c" });
    expect(readPaScheduleRuns({ data: [{ id: "r1", sequence: 1, outcome: "handedOff", scheduledAt: "2026-12-02T22:00:00Z" }], nextCursor: null }).items[0]!.outcome).toBe("handedOff");
  });
});

// ---- The tab
const api = vi.hoisted(() => ({ paOwnSchedules: vi.fn(), paOwnScheduleUpdate: vi.fn(), paOwnScheduleDelete: vi.fn(), paOwnScheduleRuns: vi.fn() }));
const feats = vi.hoisted(() => ({ on: true }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => api }));
vi.mock("../src/renderer/src/store", () => ({ featuresOf: () => new Set(feats.on ? ["recurring-schedules-v1"] : []), useApp: (sel: (s: unknown) => unknown) => sel({}) }));
// A stable t, as the real one is (the card reads again when t changes).
const i18n = vi.hoisted(() => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k} ${JSON.stringify(v)}` : k), locale: "zh-CN" }));
vi.mock("../src/renderer/src/i18n", async (orig) => ({ ...(await orig<object>()), useI18n: () => i18n }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({ paErrorText: (e: unknown) => String(e), usePaTick: () => 0, useVisiblePoll: () => {} }));
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({ POLL_MS: 60_000 }));
const { OwnSchedulesCard } = await import("../src/renderer/src/modules/personal-assistants/OwnSchedulesCard");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const assistant = { id: "pa-1", revision: 3, enabled: true, sessionId: "xiaoai", coordinationProjectId: "pa-c", grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "小爱", profile: "claude", homeInstanceId: "i", projectIds: [] } } as unknown as PaAssistant;
const row = (over: Partial<PaOwnSchedule> = {}): PaOwnSchedule => ({ ...(readPaOwnSchedules({ data: [own()], nextCursor: null }).items[0]!), ...over });

describe("the 定期任务 tab: tasks that wake the assistant", () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    feats.on = true;
    for (const f of Object.values(api)) f.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const render = async (readOnly = false) => {
    await act(async () => root.render(h(OwnSchedulesCard, { hostId: "h", assistant, readOnly })));
  };

  it("lists the assistant's own task (rule, message, next run, never run) and its explanation sits in the (i)", async () => {
    api.paOwnSchedules.mockResolvedValue({ items: [row()], nextCursor: null });
    await render();
    expect(api.paOwnSchedules).toHaveBeenCalledWith("xiaoai", { cursor: null, limit: 100 });
    const li = host.querySelector(`[data-pa-own-schedule="${SID}"]`)!;
    expect(li.getAttribute("data-pa-own-schedule-state")).toBe("active");
    expect(li.querySelector("[data-pa-own-schedule-message]")!.textContent).toBe("查 ANU 邮箱，合成提醒");
    expect(li.querySelector("[data-pa-own-schedule-next]")!.textContent).toContain("personal-assistants.templates.next");
    expect(li.textContent).toContain("personal-assistants.ownSchedules.notRunYet");
    // No visible paragraph of explanation under the title: it is the (i)'s.
    expect([...host.querySelectorAll("p, div")].some((n) => n.children.length === 0 && n.textContent === "personal-assistants.ownSchedules.info")).toBe(false);
  });

  it("暂停 sends the whole schedule with enabled off and the revision shown; 删除 takes two clicks and removes the row", async () => {
    api.paOwnSchedules.mockResolvedValue({ items: [row()], nextCursor: null });
    api.paOwnScheduleUpdate.mockImplementation(async (_id, input) => row({ revision: 2, enabled: input.enabled, nextRunAt: null }));
    api.paOwnScheduleDelete.mockResolvedValue(row({ revision: 3, deletedAt: "2026-12-02T01:00:00Z" }));
    await render();
    const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!;
    await act(async () => button("personal-assistants.templates.pause").click());
    expect(api.paOwnScheduleUpdate).toHaveBeenCalledWith(SID, expect.objectContaining({ expectedRevision: 1, targetSessionId: "xiaoai", message: "查 ANU 邮箱，合成提醒", rule: { kind: "daily", time: "09:00" }, enabled: false }));
    expect(host.querySelector(`[data-pa-own-schedule="${SID}"]`)!.getAttribute("data-pa-own-schedule-state")).toBe("paused");
    const del = host.querySelector<HTMLButtonElement>('[data-testid="pa-own-schedule-delete"]')!;
    await act(async () => del.click());
    expect(api.paOwnScheduleDelete).not.toHaveBeenCalled();
    await act(async () => del.click());
    expect(api.paOwnScheduleDelete).toHaveBeenCalledWith(SID, expect.objectContaining({ expectedRevision: 2 }));
    expect(host.querySelector("[data-pa-own-schedule]")).toBeNull();
    expect(host.querySelector("[data-pa-own-schedules-none]")).not.toBeNull();
  });

  it("read-only (host offline) offers no changes; a host without recurring schedules says so and reads nothing", async () => {
    api.paOwnSchedules.mockResolvedValue({ items: [row()], nextCursor: null });
    await render(true);
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("personal-assistants.templates.pause");
    act(() => root.unmount());
    root = createRoot(host);
    api.paOwnSchedules.mockClear();
    feats.on = false;
    await render();
    expect(host.querySelector("[data-pa-own-schedules-unavailable]")).not.toBeNull();
    expect(api.paOwnSchedules).not.toHaveBeenCalled();
    expect(RECURRING_SCHEDULES_FEATURE).toBe("recurring-schedules-v1");
  });
});

// @vitest-environment jsdom
// A 定期任务 run that could not be submitted (cutex `systemKind: assistantRecurringFailed` with `recurringHealth`; owner
// 2026-12-03): the card reads in the current language — the assistant and the task's name (a template's task, the first
// line of an own schedule's message, else a short id), the reason from the cause code (unknown codes: the general line),
// 「本次未提交，下次按计划运行」 — with the run / revision / code under 详情 and 打开定期任务. An older record with only
// `中文 / English` text shows this language's half. The text helpers are pure (cutex-client).
import { createElement as h } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asRecord } from "../src/shared/ownerNotify";
import { noticeTextFor, recurringCause, recurringScheduleId, shortScheduleId } from "../src/shared/personalAssistants";

const fx = vi.hoisted(() => ({
  notes: {} as Record<string, unknown>,
  features: new Set<string>(["personal-assistants-recurring-v1"]),
  opened: [] as [string, unknown][],
  locale: "zh-CN",
  templates: [] as unknown[],
  own: [] as unknown[],
  reads: 0,
}));
const MSG: Record<string, string> = {
  "personal-assistants.recurringFailed.title": "{assistant}的定期任务「{task}」这次没能提交",
  "personal-assistants.templates.task.projectStatus": "项目状态",
};
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, v: Record<string, string> = {}) => (MSG[key] ?? key).replace(/\{(\w+)\}/g, (_, n: string) => v[n] ?? ""), locale: fx.locale }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => {
  const state = { notify: () => {}, sidebar: null, selectedId: null, selectedHost: null, hosts: { active: "local" }, features: new Set<string>(), byHost: {} };
  return {
    ...(await importOriginal<object>()),
    useApp: Object.assign((select: (s: unknown) => unknown) => select(state), { getState: () => state, setState: () => {}, subscribe: () => () => {} }),
  };
});
vi.mock("../src/renderer/src/lib/conversationScope", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useConvHost: () => "remote",
  useConvScope: () => null,
  convFeaturesOf: () => fx.features,
  convSidebarOf: () => null,
  convNotify: () => {},
}));
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({
  usePa: (select: (s: unknown) => unknown) => select({ byHost: { remote: { assistants: [{ id: "pa-1", sessionId: "pa-life-session" }] } } }),
}));
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({
    paTemplates: async () => { fx.reads++; return { items: fx.templates, nextCursor: null }; },
    paOwnSchedules: async () => ({ items: fx.own, nextCursor: null }),
  }),
}));
vi.mock("../src/renderer/src/lib/paOpen", () => ({ openPaSurface: (where: string, params: unknown) => fx.opened.push([where, params]) }));
vi.mock("../src/renderer/src/lib/ownerNotifyStore", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHostOwnerNotes: () => fx.notes,
  ownerNotifyAct: async () => ({ ok: true }),
}));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const { OwnerNotifyCard } = await import("../src/renderer/src/components/OwnerNotifyCard");
const { resetRecurringTemplateNames } = await import("../src/renderer/src/components/RecurringFailedNotice");

const TEXT = "周期任务提交失败 / Recurring submission failed: schedule:schedule-297f18e38a174b8cb5576e9e60d8fbe8 (revision 2). 启动或连接暂不可用。 / Starting or connecting is temporarily unavailable. Run: schedule-run-f257. This records submission, not task success or owner receipt.";
const SCHEDULE = "schedule-297f18e38a174b8cb5576e9e60d8fbe8";
const wire = (over: Record<string, unknown> = {}) => ({
  notificationId: "ntf-r", agentId: "pa-life-session", agentName: "小爱", origin: "system", text: TEXT, level: "attention", state: "open", channels: ["desktop"],
  createdAt: "2026-12-02T22:01:34.534Z", systemKind: "assistantRecurringFailed",
  recurringHealth: { event: "failed", cause: "runtimeOnline:transient", sourceKey: `schedule:${SCHEDULE}`, sourceRevision: 2, runId: "schedule-run-f257", at: "2026-12-02T22:01:34.534760900Z", session: "pa-life-session" },
  ...over,
});

async function render(raw: unknown) {
  fx.notes = { "ntf-r": asRecord(raw) };
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(OwnerNotifyCard, { notificationId: "ntf-r", sessionId: "pa-life-session", hostId: "remote" })));
  await act(async () => { await Promise.resolve(); });
  return { div, unmount: () => act(() => root.unmount()) };
}

beforeEach(() => {
  fx.opened = []; fx.locale = "zh-CN"; fx.templates = []; fx.own = []; fx.reads = 0;
  fx.features = new Set(["personal-assistants-recurring-v1"]);
  resetRecurringTemplateNames();
});

describe("text helpers", () => {
  it("cause codes as cutex writes them (recurring_health::cause): kind first, then stage; unknown → other", () => {
    expect(recurringCause("runtimeOnline:transient")).toBe("connecting");
    expect(recurringCause("runtimeOnline:database")).toBe("connecting");
    expect(recurringCause("templateAdmission:transient")).toBe("admission");
    expect(recurringCause("submit:targetAbsent")).toBe("targetAbsent");
    expect(recurringCause("runtimeOnline:targetArchived")).toBe("targetArchived");
    expect(recurringCause("submit:targetForeignHost")).toBe("targetForeignHost");
    expect(recurringCause("recordQueued:io:TimedOut")).toBe("timedOut");
    expect(recurringCause("recordQueued:io:PermissionDenied")).toBe("denied");
    for (const kind of ["confirmation_stale", "director_changed", "project_outside_scope"]) expect(recurringCause(`templateAdmission:${kind}`)).toBe("review");
    expect(recurringCause("submit:sessionBusy")).toBe("busy");
    expect(recurringCause("submit:targetUnavailable")).toBe("other");
    expect(recurringCause("somethingNew:odd")).toBe("other");
    expect(recurringCause("")).toBe("other");
  });
  it("schedule ids", () => {
    expect(recurringScheduleId(`schedule:${SCHEDULE}`)).toBe(SCHEDULE);
    expect(recurringScheduleId("calendar:x")).toBeNull();
    expect(shortScheduleId(SCHEDULE)).toBe("297f18e3");
  });
  it("`中文 / English` text: this language's half; other text unchanged", () => {
    expect(noticeTextFor(TEXT, "zh-CN")).toBe("周期任务提交失败。启动或连接暂不可用。");
    expect(noticeTextFor(TEXT, "en")).toBe(`Recurring submission failed: schedule:${SCHEDULE} (revision 2). Starting or connecting is temporarily unavailable. Run: schedule-run-f257. This records submission, not task success or owner receipt.`);
    // cutex's own layout (HealthNotice::text): status line, then the reason and the run on their own lines.
    const real = `周期任务提交失败 / Recurring submission failed: schedule:${SCHEDULE} (revision 2).\n启动或连接暂不可用。 / Starting or connecting is temporarily unavailable.\nRun: schedule-run-f257. This records submission, not task success or owner receipt.`;
    expect(noticeTextFor(real, "zh-CN")).toBe("周期任务提交失败。\n启动或连接暂不可用。");
    expect(noticeTextFor(real, "en")).toBe(`Recurring submission failed: schedule:${SCHEDULE} (revision 2).\nStarting or connecting is temporarily unavailable.\nRun: schedule-run-f257. This records submission, not task success or owner receipt.`);
    expect(noticeTextFor("消息没能送达（tsa_7c1e9 → mika）：event_too_large: the message is larger", "en")).toBe("消息没能送达（tsa_7c1e9 → mika）：event_too_large: the message is larger");
    expect(noticeTextFor("A / B only English", "zh-CN")).toBe("A / B only English");
  });
});

describe("owner notice: a 定期任务 run that could not be submitted", () => {
  it("the record keeps recurringHealth; a malformed one is dropped", () => {
    expect(asRecord(wire())?.recurringHealth).toMatchObject({ event: "failed", sourceRevision: 2, runId: "schedule-run-f257" });
    expect(asRecord(wire({ recurringHealth: { event: "failed" } }))?.recurringHealth).toBeUndefined();
  });

  it("one line in the current language; the reason; next run; details folded; 打开定期任务", async () => {
    fx.own = [{ id: SCHEDULE, message: "到点了：查一下 ANU 邮箱（只读）。\n1. 列出新邮件" }];
    const { div, unmount } = await render(wire());
    const body = div.querySelector("[data-recurring-failed]")!;
    expect(body.textContent).toContain("小爱的定期任务「到点了：查一下 ANU 邮箱（只读）。」这次没能提交");
    expect(body.querySelector("[data-recurring-cause]")?.getAttribute("data-recurring-cause")).toBe("connecting");
    expect(body.textContent).toContain("personal-assistants.recurringFailed.cause.connecting");
    expect(body.textContent).toContain("personal-assistants.recurringFailed.next");
    expect(div.textContent).not.toContain("Recurring submission failed");
    expect(div.querySelector("[data-recurring-details]")).toBeNull();
    act(() => (div.querySelector("[data-recurring-details-toggle]") as HTMLElement).click());
    expect(div.querySelector("[data-recurring-details]")?.textContent).toContain("schedule-run-f257");
    expect(div.querySelector("[data-recurring-details]")?.textContent).toContain("runtimeOnline:transient");
    act(() => (div.querySelector(`[data-note-open-template="${SCHEDULE}"]`) as HTMLElement).click());
    expect(fx.opened).toEqual([["main", { host: "remote", id: "pa-1", tab: "templates", template: SCHEDULE }]]);
    unmount();
  });

  it("a template's task name; else the short id; no open link without the recurring feature", async () => {
    fx.templates = [{ id: SCHEDULE, template: { task: "projectStatus" } }];
    let r = await render(wire());
    expect(r.div.textContent).toContain("小爱的定期任务「项目状态」这次没能提交");
    r.unmount();
    resetRecurringTemplateNames(); fx.templates = []; fx.features = new Set();
    r = await render(wire());
    expect(r.div.textContent).toContain("小爱的定期任务「297f18e3」这次没能提交");
    expect(r.div.querySelector("[data-note-open-template]")).toBeNull();
    r.unmount();
  });

  it("an unknown cause gets the general line", async () => {
    const { div, unmount } = await render(wire({ recurringHealth: { ...wire().recurringHealth, cause: "somethingNew:odd" } }));
    expect(div.querySelector("[data-recurring-cause]")?.getAttribute("data-recurring-cause")).toBe("other");
    unmount();
  });

  it("an older record without the fields: this language's half of its text", async () => {
    let r = await render(wire({ recurringHealth: undefined }));
    expect(r.div.querySelector("[data-recurring-failed]")).toBeNull();
    expect(r.div.textContent).toContain("周期任务提交失败。启动或连接暂不可用。");
    expect(r.div.textContent).not.toContain("Starting or connecting");
    r.unmount();
    fx.locale = "en";
    r = await render(wire({ recurringHealth: undefined }));
    expect(r.div.textContent).toContain("Starting or connecting is temporarily unavailable.");
    expect(r.div.textContent).not.toContain("启动");
    r.unmount();
  });

  it("an agent's own message is never split", async () => {
    const { div, unmount } = await render(wire({ origin: "agent", systemKind: undefined, recurringHealth: undefined }));
    expect(div.textContent).toContain("周期任务提交失败 / Recurring submission failed");
    unmount();
  });
});

describe("OS notification text", () => {
  it("the recurring failure as two lines; a cutex notice's two-language text as one language; an agent's text as written", async () => {
    const { noteBody } = await import("../src/renderer/src/lib/ownerNotifyStore");
    const body = noteBody(asRecord(wire())!, "小爱");
    expect(body.split("\n")).toHaveLength(2);
    expect(body).not.toContain("Recurring submission failed");
    expect(body).not.toContain("schedule-run-f257");
    const old = noteBody(asRecord(wire({ recurringHealth: undefined }))!, "小爱");
    expect(old.includes("周期任务提交失败") !== old.includes("Recurring submission failed")).toBe(true);
    expect(noteBody(asRecord(wire({ origin: "agent", systemKind: undefined, recurringHealth: undefined }))!, "小爱")).toBe(TEXT);
  });
});

// @vitest-environment jsdom
// 作业结束通知 (timeline gallery 2026-12-05): a Job Service completion showed the English text written for the model.
// cutex sends its facts in the cutex.job-completion.v1 view; the jobs module draws them as one localized line that
// opens the job on the 作业 page, and a view without its facts keeps the ordinary row.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalMessage } from "../src/renderer/src/lib/timeline";

const fx = vi.hoisted(() => ({ openPage: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: fx.openPage } } }));

const { JobCompletionRow } = await import("../src/renderer/src/modules/jobs/JobCompletionRow");
const { jobCompletionOf, JOB_COMPLETION_SCHEMA } = await import("../src/renderer/src/modules/jobs/jobCompletion");
const { TimelineFallbackContext } = await import("../src/renderer/src/modules/timelineFallback");
const jobs = (await import("../src/renderer/src/modules/jobs/index")).default;

const view = (over: Record<string, unknown> = {}) => ({
  actionId: "desktop-build", jobId: "job_ce374c4941e4484dadb99b57ab9bbbcb", jobRevision: 3, terminalStatus: "failed", exitCode: 2,
  terminalReason: "pnpm exited with code 2", execution: { basis: "runner_release_to_wait_v1", observedRunDurationMillis: 184_000 },
  outputReference: "job-output:job_ce374c4941e4484dadb99b57ab9bbbcb", ...over,
});
const message = (data: Record<string, unknown>): ExternalMessage => ({
  senderId: "cutex-job-service", senderName: "cutex-job-service", deliveryMode: null, schema: JOB_COMPLETION_SCHEMA, data,
  text: "Job failed. jobId: job_ce374c4941e4484dadb99b57ab9bbbcb\nAction: desktop-build\nExit code: 2", eventType: "job_completion", sourceKind: "service",
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async (data: Record<string, unknown>) => act(async () => root.render(
  h(TimelineFallbackContext.Provider, { value: h("span", { "data-fallback": "" }, "ordinary row") }, h(JobCompletionRow, { message: message(data), sessionId: "s", readOnly: false })),
));

beforeEach(() => { fx.openPage.mockReset(); div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("job completion view", () => {
  it("reads the facts: what ran, the 作业 page's status word, exit code, run time, reason", () => {
    expect(jobCompletionOf(view())).toMatchObject({ jobId: "job_ce374c4941e4484dadb99b57ab9bbbcb", actionId: "desktop-build", exitCode: 2, seconds: 184, reason: "pnpm exited with code 2", status: { key: "failed", tone: "danger" } });
    expect(jobCompletionOf(view({ terminalStatus: "exited", exitCode: 0 }))!.status.key).toBe("succeeded");
    expect(jobCompletionOf(view({ terminalStatus: "exited", exitCode: 3 }))!.status).toMatchObject({ key: "exitCode", exitCode: 3 });
    expect(jobCompletionOf(view({ terminalStatus: "cancelled", exitCode: undefined }))!.status.key).toBe("cancelled");
    expect(jobCompletionOf(view({ terminalStatus: "interrupted" }))!.status.key).toBe("interrupted");
    expect(jobCompletionOf(view({ terminalStatus: "launchUnknown", exitCode: undefined, execution: undefined }))).toMatchObject({ status: { key: "unconfirmed" }, seconds: null, exitCode: null });
    expect(jobCompletionOf(view({ actionId: "" }))!.actionId).toBe("job_ce374c4941e4484dadb99b57ab9bbbcb");
    expect(jobCompletionOf(view({ jobId: undefined }))).toBeNull();
    expect(jobCompletionOf(view({ terminalStatus: undefined }))).toBeNull();
  });

  it("is the jobs module's received renderer for cutex.job-completion.v1", () => {
    expect(jobs.contributes?.["timeline.received"]).toEqual([expect.objectContaining({ id: "jobs.completion", schemas: [JOB_COMPLETION_SCHEMA], Row: JobCompletionRow })]);
  });
});

describe("job completion row", () => {
  it("is one localized line, never the model's English text, and opens the job on the 作业 page", async () => {
    await render(view());
    const row = div.querySelector("[data-job-completion]")!;
    expect(row.getAttribute("data-job-completion")).toBe("job_ce374c4941e4484dadb99b57ab9bbbcb");
    const text = row.textContent!;
    for (const part of ["system.job", "desktop-build", "jobs.status.failed", 'jobs.status.exitCode{"code":2}', "jobs.col.duration", "jobs.completion.view"]) expect(text).toContain(part);
    expect(text).not.toMatch(/Job failed|Exit code|jobId:/);
    expect(row.querySelector("button")!.getAttribute("data-tip")).toContain('jobs.completion.reason{"reason":"pnpm exited with code 2"}');
    await act(async () => { (row.querySelector("button") as HTMLElement).click(); });
    expect(fx.openPage).toHaveBeenCalledWith("jobs.page", { scope: "done", q: "job_ce374c4941e4484dadb99b57ab9bbbcb" });
  });

  it("a success names no exit code; a view without the job's facts keeps the ordinary row", async () => {
    await render(view({ terminalStatus: "exited", exitCode: 0, terminalReason: undefined }));
    expect(div.textContent).toContain("jobs.status.succeeded");
    expect(div.textContent).not.toContain("jobs.status.exitCode");
    await render(view({ jobId: undefined }));
    expect(div.querySelector("[data-job-completion]")).toBeNull();
    expect(div.querySelector("[data-fallback]")).not.toBeNull();
  });
});

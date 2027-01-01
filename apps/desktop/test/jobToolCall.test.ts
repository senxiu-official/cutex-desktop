import { describe, expect, it } from "vitest";
import { isJobId, jobToolCall } from "../src/renderer/src/modules/jobs/jobToolCall";

const jobId = `job_${"ab".repeat(16)}`;
const another = `job_${"cd".repeat(16)}`;
const job = { jobId, state: "running", request: { argv: ["private-argument"] } };
const committed = { status: "committed", job, deduplicated: false };

function call(tool: string, structuredContent: unknown, args: object = { jobId }) {
  return { id: "tool1", type: "mcpToolCall", server: "cutex_job", tool, status: "completed",
    arguments: args, result: { structuredContent } };
}

describe("Job Service tool receipts", () => {
  it("projects submit and register as committed receipts with the historical job state", () => {
    expect(jobToolCall(call("submit", committed))).toEqual({
      title: "jobs.tool.submit", failed: false, receipt: "accepted", status: expect.objectContaining({ key: "running" }), stream: null, jobId,
    });
    expect(jobToolCall(call("register_remote", { ...committed, job: { ...job, state: "registered" } }))).toMatchObject({
      title: "jobs.tool.registerRemote", receipt: "accepted", status: { key: "registered" }, jobId,
    });
    expect(jobToolCall(call("submit", { ...committed, status: "future_envelope" }))).toMatchObject({ receipt: "unconfirmed", jobId: null });
    expect(jobToolCall(call("submit", { ...committed, job: { ...job, jobId: "/tmp/job" } }))).toMatchObject({ receipt: "accepted", jobId: null });
  });

  it("reads the JSON text copy only when structured content is absent", () => {
    const content = [{ type: "text", text: JSON.stringify(committed) }];
    const item = call("submit", null);
    expect(jobToolCall({ ...item, result: { content } })).toMatchObject({ jobId });
    expect(jobToolCall({ ...item, result: { structuredContent: [], content } })).toMatchObject({ jobId: null });
    expect(jobToolCall({ ...item, result: { content: [{ ...content[0], type: "image" }] } })).toMatchObject({ jobId: null });
  });

  it("preparation shows readiness and has no link or token in the summary", () => {
    expect(jobToolCall(call("prepare_remote", { jobId, source: "nci", expiresAt: 1800000000, correlationToken: "token", notificationAddress: "mock@example.test" })))
      .toEqual({ title: "jobs.tool.prepareRemote", failed: false, receipt: "prepared", status: null, stream: null, jobId: null });
  });

  it("query and cancel show the returned state, including a cancel call whose job still runs", () => {
    expect(jobToolCall(call("query", { ...job, state: "exited", exitCode: 4 }))).toMatchObject({ title: "jobs.tool.query", jobId, status: { key: "exitCode", exitCode: 4 } });
    expect(jobToolCall(call("cancel", job))).toMatchObject({ title: "jobs.tool.cancel", jobId, status: { key: "running" } });
    expect(jobToolCall(call("query", { ...job, state: "constructor" }))).toMatchObject({ status: { key: "unconfirmed", unrecognized: true } });
    expect(jobToolCall(call("cancel", { ...job, jobId: another }))).toMatchObject({ receipt: "unconfirmed", jobId: null });
  });

  it("output uses the returned stream and id without projecting captured text", () => {
    const output = { jobId, stream: "stderr", text: "private tool output" };
    expect(jobToolCall(call("read_output", output, { jobId, stream: "stderr" }))).toEqual({
      title: "jobs.tool.readOutput", failed: false, receipt: null, status: null, stream: "stderr", jobId,
    });
    expect(jobToolCall(call("read_output", output, { jobId, stream: "stdout" }))).toMatchObject({ receipt: "unconfirmed", jobId: null });
    expect(jobToolCall(call("read_output", output, { jobId: another, stream: "stderr" }))).toMatchObject({ receipt: "unconfirmed", jobId: null });
  });

  it("in-progress, error and foreign calls cannot assert receipt facts or build a link", () => {
    const item = call("submit", committed);
    expect(jobToolCall({ ...item, status: "inProgress" })).toMatchObject({ receipt: null, jobId: null });
    expect(jobToolCall({ ...item, status: "failed" })).toMatchObject({ failed: true, receipt: null, jobId: null });
    expect(jobToolCall({ ...item, result: { ...item.result, isError: true } })).toMatchObject({ failed: true, jobId: null });
    expect(jobToolCall({ ...item, error: { message: "refused" } })).toMatchObject({ failed: true, jobId: null });
    expect(jobToolCall({ ...item, server: "other" })).toBeNull();
    expect(jobToolCall({ ...item, type: "dynamicToolCall" })).toBeNull();
    expect(jobToolCall({ ...item, tool: "constructor" })).toBeNull();
    expect(isJobId(`${jobId}\n`)).toBe(false);
  });
});

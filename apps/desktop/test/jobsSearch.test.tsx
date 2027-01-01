// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import { searchMode, useJobSearch, type SearchHost } from "../src/renderer/src/modules/jobs/useJobSearch";

const { jobs } = vi.hoisted(() => ({ jobs: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({
  apiFor: (id: string) => ({ jobs: (params: unknown) => jobs(id, params) }),
}));

let root: Root;
let result: ReturnType<typeof useJobSearch>;
const primary: SearchHost = { hostId: "remote", mode: "text", waiters: true };
const other: SearchHost = { hostId: "older", mode: "ids", waiters: false };
const found = (jobId: string, nextCursor: string | null = null) => ({
  ok: true, value: { data: [{ jobId, revision: 3 }], nextCursor },
});
function Probe({ query, hosts }: { query: string; hosts: SearchHost[] }) {
  result = useJobSearch(query, hosts);
  return null;
}
async function search(query: string, hosts = [primary]) {
  await act(async () => root.render(createElement(Probe, { query, hosts })));
  await tick();
}
async function tick() {
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  jobs.mockReset();
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("uses server search before paging and keeps the query and cursor local to each host", async () => {
  jobs.mockResolvedValueOnce(found("job_404", "cursor-a")).mockResolvedValueOnce(found("job_404"))
    .mockResolvedValueOnce(found("job_405"));
  await search("ocean", [primary, other]);
  expect(jobs.mock.calls).toEqual([
    ["remote", { query: "ocean", limit: 50, cursor: null, includeWaiters: true }],
    ["older", { query: "ocean", limit: 50, cursor: null }],
  ]);
  expect(result.hasMore).toBe(true);
  await act(async () => result.more());
  expect(jobs).toHaveBeenCalledTimes(3);
  expect(jobs.mock.calls[2]).toEqual(["remote", { query: "ocean", limit: 50, cursor: "cursor-a", includeWaiters: true }]);
  expect(Object.keys(result.pages.get("remote")!.rows)).toEqual(["job_404", "job_405"]);
  expect(Object.keys(result.pages.get("older")!.rows)).toEqual(["job_404"]);
  expect(result.hasMore).toBe(false);
});

it("rejects late replies after new text, a host reset and clearing", async () => {
  let first!: (v: unknown) => void;
  let second!: (v: unknown) => void;
  jobs.mockReturnValueOnce(new Promise(resolve => { first = resolve; }))
    .mockReturnValueOnce(new Promise(resolve => { second = resolve; }))
    .mockResolvedValueOnce(found("current"));
  await search("old");
  await search("job_404");
  await act(async () => first(found("old")));
  expect(result.pending).toBe(true);
  await act(async () => fireHostReset("remote"));
  await tick();
  await act(async () => second(found("previous-host")));
  expect(Object.keys(result.pages.get("remote")!.rows)).toEqual(["current"]);
  await search("");
  expect(result.pages.size).toBe(0);
  expect(jobs).toHaveBeenCalledTimes(3);
});

it("distinguishes unsupported, ID-only, text and transient failures", async () => {
  expect(searchMode({})).toBe("local");
  expect(searchMode({ humanOperations: ["list"] })).toBe("ids");
  expect(searchMode({ listSearchFields: ["cwd", "command", "remoteName"] })).toBe("text");
  await search("job_404", [{ ...primary, mode: "local" }]);
  expect(result.pages.get("remote")?.local).toBe(true);
  await search("测".repeat(86));
  expect(jobs).not.toHaveBeenCalled();
  jobs.mockResolvedValueOnce({ ok: false, code: "job_service_operation_unsupported" })
    .mockResolvedValueOnce({ ok: false, code: "job_service_unavailable" }).mockResolvedValueOnce(found("retry"));
  await search("job_404", [primary, other]);
  expect(result.pages.get("remote")?.local).toBe(true);
  expect(result.pages.get("older")?.error).toBe("job_service_unavailable");
  await act(async () => result.more());
  expect(jobs.mock.calls[2]?.[0]).toBe("older");
  expect(result.pages.get("older")?.rows.retry).toBeDefined();
});

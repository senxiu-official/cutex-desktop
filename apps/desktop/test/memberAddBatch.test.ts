import { afterEach, expect, it, vi } from "vitest";
import { addMembers, MEMBER_CHECK_MS, MEMBER_WRITE_MS, memberRefusal, memberResultText } from "../src/renderer/src/modules/projects/memberAddBatch";

const control = () => ({ stop: false, wait: new AbortController(), detached: false });
const never = () => new Promise<never>(() => {});
const t = (key: string, vars?: Record<string, string | number>) => key + JSON.stringify(vars ?? {});
afterEach(() => { vi.useRealTimers(); });

it("bounds both a lost write and a stalled verification, and clears the timers", async () => {
  vi.useFakeTimers();
  const write = vi.fn(never);
  const read = vi.fn(never);
  const pending = addMembers(["ann", "mika"], write, read, control(), vi.fn());
  await vi.advanceTimersByTimeAsync(MEMBER_WRITE_MS + MEMBER_CHECK_MS);
  expect([...(await pending)]).toEqual([["ann", { state: "unknown" }], ["mika", { state: "skipped" }]]);
  expect(write).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("uses a positive membership check after timeout without dispatching the next write", async () => {
  vi.useFakeTimers();
  const write = vi.fn(never);
  const pending = addMembers(["ann", "mika"], write, async () => new Set(["ann"]), control(), vi.fn());
  await vi.advanceTimersByTimeAsync(MEMBER_WRITE_MS);
  expect([...(await pending).values()].map((item) => item.state)).toEqual(["verified", "skipped"]);
  expect(write).toHaveBeenCalledOnce();
});

it("does not advance past a success when the new snapshot is unavailable", async () => {
  const write = vi.fn(async () => {});
  const result = await addMembers(["ann", "mika"], write, async () => new Set(), control(), vi.fn());
  expect([...result.values()].map((item) => item.state)).toEqual(["added", "skipped"]);
  expect(write).toHaveBeenCalledOnce();
});

it("separates a refusal from an uncertain write and the unsent tail", async () => {
  const write = vi.fn(async (id: string) => { throw new Error(id === "ann" ? "permission_denied: private" : "outcome_unknown: private"); });
  const result = await addMembers(["ann", "mika", "eva"], write, async () => new Set(), control(), vi.fn());
  expect([...result.values()].map((item) => item.state)).toEqual(["failed", "unknown", "skipped"]);
  expect(write.mock.calls.flat()).toEqual(["ann", "mika"]);
});

it("translates known refusals and includes only the safe code for an unfamiliar one", () => {
  const reason = (message: string) => memberResultText(t, memberRefusal(new Error(message)));
  expect(reason("permission_denied: private")).toBe("actionFailure.permission{}");
  expect(reason("conflict: project_revision_conflict: revision 7 != 8")).toBe("toolError.revision_conflict{}");
  const text = reason("future_refusal: private detail");
  expect(text).toContain("unknownCode.with");
  expect(text).toContain("projects.picker.addFailed");
  expect(text).toContain("future_refusal");
  expect(text).not.toContain("private");
  for (const message of ["outcome_unknown: private", "response_uncertain: private", "http_500: private", "request_outcome_unknown: private", "TypeError: private", "not a code: private", "x".repeat(65) + ": private"]) {
    expect(reason(message)).toBe("projects.picker.unknown{}");
  }
});

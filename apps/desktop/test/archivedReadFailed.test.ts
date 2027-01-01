// Archived agents read on demand (store ensureArchived, lib/archivedRead): a refused read marks the host `refused`
// (「读取失败 · 重试」); one after which the host still lists none when the wait ends — a slow remote host, or main's read
// failing quietly (it keeps archivedPending) — marks it `slow` (「仍在读取 · 重试」), never `refused`. The next
// ensureArchived (重试) clears the mark; a read that lists them — even none — leaves none.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ sidebarLoadArchived: vi.fn(async () => {}) }));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, onEvent: () => () => {} }));

import { ARCHIVED_READ_WAIT_MS, useApp } from "../src/renderer/src/store";
import { useArchivedReadFailed } from "../src/renderer/src/lib/archivedRead";

const pending = { active: [], retired: [], hostRows: {}, partial: true, archivedPending: { count: 4 } } as never;
const listed = { active: [], retired: [{ cutexSessionId: "a1", lifecycle: "retired" }], hostRows: {} } as never;
const mark = () => useArchivedReadFailed.getState().failed.local;
const failed = () => !!mark();

beforeEach(() => {
  useApp.setState({ sidebar: pending });
  useArchivedReadFailed.setState({ failed: {} });
  api.sidebarLoadArchived.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

it("a refused read says it failed at once, and 重试 asks again and clears it", async () => {
  api.sidebarLoadArchived.mockRejectedValueOnce(new Error("daemon not connected"));
  await useApp.getState().ensureArchived("local");
  expect(mark()).toBe("refused");
  const retry = useApp.getState().ensureArchived("local");
  expect(failed()).toBe(false);
  expect(api.sidebarLoadArchived).toHaveBeenCalledTimes(2);
  useApp.setState({ sidebar: listed });
  await retry;
  expect(failed()).toBe(false);
});

it("a read the host has not answered when the wait is over is still reading (slow), not a failure", async () => {
  vi.useFakeTimers();
  const read = useApp.getState().ensureArchived("local");
  await vi.advanceTimersByTimeAsync(ARCHIVED_READ_WAIT_MS - 1);
  expect(failed()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await read;
  expect(mark()).toBe("slow");
});

it("a read that lists archived agents is not a failure", async () => {
  const read = useApp.getState().ensureArchived("local");
  await Promise.resolve();
  useApp.setState({ sidebar: listed });
  await read;
  expect(failed()).toBe(false);
});

// A host with no archived agents: pending with count 0 until read, then an empty list — a finished read, not a failure.
it("a host with no archived agents reads an empty list, which is not a failure", async () => {
  useApp.setState({ sidebar: { active: [], retired: [], hostRows: {}, partial: true, archivedPending: { count: 0 } } as never });
  const read = useApp.getState().ensureArchived("local");
  expect(api.sidebarLoadArchived).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  useApp.setState({ sidebar: { active: [], retired: [], hostRows: {} } as never });
  await read;
  expect(failed()).toBe(false);
  expect(useApp.getState().sidebar?.archivedPending).toBeUndefined();
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MentionGrantLine } from "../src/renderer/src/components/MentionGrantLine";

const read = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/store", () => ({ useApp: {} }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/mentionGrantStore", () => ({
  readReceipt: read,
  useMentionGrants: (select: (state: unknown) => unknown) => select({
    sent: { "local\nm": { items: [], receipt: { state: "pending", grantIds: [] }, recipientSessionId: "s" } },
    grants: {},
  }),
}));

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  read.mockReset().mockResolvedValue(undefined);
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(MentionGrantLine, {
    hostId: "local", recipientSessionId: "s", messageId: "m", text: "message",
  })));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("stops as soon as the pending submission returns 404", async () => {
  read.mockResolvedValueOnce("notFound");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(read.mock.calls).toEqual([["local", "m", "s"], ["local", "m", "s"]]);
});

it("does not start another pending read at or after ten minutes", async () => {
  await vi.advanceTimersByTimeAsync(599_999);
  const count = read.mock.calls.length;
  expect(count).toBeGreaterThan(1);
  await vi.advanceTimersByTimeAsync(600_001);
  expect(read).toHaveBeenCalledTimes(count);
});

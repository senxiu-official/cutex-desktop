// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useMentionPinyin } from "../src/renderer/src/lib/useMentionPinyin";
import { loadPinyin } from "../src/renderer/src/lib/pinyin";

vi.mock("../src/renderer/src/lib/pinyin", () => ({
  pinyinNow: () => null,
  loadPinyin: vi.fn(async () => null),
}));

function Input({ query }: { query: string }) {
  return useMentionPinyin(query) ? "ready" : "literal";
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("waits for idle to warm the dictionary when there is no query", async () => {
  const idle = vi.fn((_run: () => void) => 1);
  vi.stubGlobal("requestIdleCallback", idle);
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(<Input query="" />));
  expect(container.textContent).toBe("literal");
  expect(loadPinyin).not.toHaveBeenCalled();
  await act(async () => { idle.mock.calls[0]![0](); });
  expect(loadPinyin).toHaveBeenCalledOnce();
  await act(async () => root.unmount());
});

it("cancels pending warmup and starts immediately when the owner types", async () => {
  const cancel = vi.fn();
  vi.stubGlobal("requestIdleCallback", () => 42);
  vi.stubGlobal("cancelIdleCallback", cancel);
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Input query="" />));
  await act(async () => root.render(<Input query="xa" />));
  expect(cancel).toHaveBeenCalledWith(42);
  expect(loadPinyin).toHaveBeenCalledOnce();
  await act(async () => root.unmount());
});

// @vitest-environment jsdom
// 备忘 · 批量作答 (owner 2026-12-18: 「为什么 owner pin 不能批量选择一次发出」; review of 81afa7f9c). The real drafts
// (pins/answerDrafts), pin cache (pins/store), list, detail and undo toast; only the host calls are stand-ins, with replies
// held back where the order matters. What is sent is the choice as the owner saw it, with the revision it was made on; a
// pin is locked from 发送 until its reply; 完成 / 不用了 on an unanswered question waits for 撤销 and stays locked until its
// reply; a 409 whose re-read fails (or is overtaken by one that fails) drops the old choice; deleting waits for the lock;
// the batch goes in the order shown, one at a time, and its summary stays with its own list.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerPin, OwnerPinUpdateResult } from "../src/shared/ownerPins";

const fx = vi.hoisted(() => ({
  ownerPins: vi.fn(),
  ownerPinUpdate: vi.fn(),
  ownerPinAnswer: vi.fn(),
  notice: vi.fn(),
  menus: [] as { label: string; disabled?: boolean; title?: string }[][],
}));
vi.mock("../src/renderer/src/lib/contextMenu", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openMenuFrom: (_at: unknown, entries: unknown[]) => void fx.menus.push(entries.filter((e) => typeof e === "object") as never),
}));
vi.mock("../src/renderer/src/bridge", () => {
  const files = { hostFile: vi.fn(), fsFile: vi.fn(), browseDirs: vi.fn(), setScope: vi.fn() };
  const bridge = { on: () => () => {} };
  return { api: files, apiFor: () => files, bridge, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key} ${JSON.stringify(v)}` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: () => NO_ENTRIES, statuses: () => new Map(), modules: [] }),
  services: {
    daemonFor: () => ({ ownerPins: fx.ownerPins, ownerPinUpdate: fx.ownerPinUpdate, ownerPinAnswer: fx.ownerPinAnswer }),
    ui: { notice: fx.notice },
    refs: { open: async () => ({ status: "opened" }) },
    side: { open: vi.fn() },
    agents: { open: vi.fn() },
  },
}));
const NO_ENTRIES: never[] = [];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { translate } from "../src/renderer/src/i18n";
import { useApp } from "../src/renderer/src/store";
import { dismissShelfToast, settleShelfToast, showShelfToast, undoShelfToast, useShelfToast } from "../src/renderer/src/lib/shelves";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import { loadPins, usePins } from "../src/renderer/src/modules/bookmarks/pins/store";
import { draftOf, recommendAll, removePin, reopenPin, rereadPin, resolvePin, sendAll, sendDraft, setDraft, useAnswerDrafts, type Answerable } from "../src/renderer/src/modules/bookmarks/pins/answerDrafts";
import { BatchAnswerBar } from "../src/renderer/src/modules/bookmarks/pins/BatchAnswer";
import { PinBoard } from "../src/renderer/src/modules/bookmarks/pins/Board";
import { PinDetail } from "../src/renderer/src/modules/bookmarks/pins/Detail";

const opt = (label: string) => ({ label, description: null });
const pin = (id: string, over: Partial<OwnerPin> = {}): OwnerPin => ({
  pinId: `pin-${id}`, key: null, author: "agent", agentId: "eva", agentName: "Eva", kind: "decide", title: `title ${id}`, detail: null, links: [], turnId: null,
  state: "open", resolvedBy: null, resolution: null, createdAt: "2026-12-18T01:00:00Z", updatedAt: "2026-12-18T01:00:00Z", resolvedAt: null, revision: 2,
  options: [opt("Wait"), opt("Go")], allowCustom: true, answer: null, ...over,
});
const answered = (p: OwnerPin): OwnerPin => ({ ...p, state: "done", revision: p.revision + 1, answer: { kind: "option", index: 0, label: "x", note: null, answeredAt: "2026-12-18T02:00:00Z" } as never });
const H = "local";
const seed = (pins: OwnerPin[]) => usePins.setState({ byHost: { [H]: { pins, loaded: true, error: null } } });
const rowsOf = (...pins: OwnerPin[]): Answerable[] => pins.map((p) => ({ hostId: H, pin: p }));
const draft = (p: OwnerPin) => draftOf(useAnswerDrafts.getState(), H, p);
const cached = (id: string) => usePins.getState().byHost[H]!.pins.find((p) => p.pinId === `pin-${id}`)!;
function held<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => {
  vi.clearAllMocks();
  fx.menus.length = 0;
  usePins.setState({ byHost: {} });
  useAnswerDrafts.setState({ drafts: {}, inflight: {}, resolving: {}, batch: null });
  useShelfToast.setState({ toast: null });
  useApp.setState({ hosts: undefined, features: new Set(["owner-pins", "owner-pin-answers"]) } as never);
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  dismissShelfToast();
});
const button = (text: string) => [...host.querySelectorAll("button")].find((x) => x.textContent?.includes(text))!;
const render = (el: ReturnType<typeof h>) => act(() => { root = createRoot(host); root.render(el); });

describe("what is sent is what the owner chose (P1)", () => {
  it("a pin edited while it waits in the batch is not answered with the old option (old: index 0 went out with revision 3)", async () => {
    const a = pin("a"), b = pin("b");
    seed([a, b]);
    expect(draft(a).choice).toBeNull();
    recommendAll(rowsOf(a, b));
    const first = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => first.promise).mockResolvedValue({ ok: true, pin: null });
    const sending = sendAll(rowsOf(a, b));
    // B's options are reordered by the agent while A's reply is held back; the list shows revision 3.
    fx.ownerPins.mockResolvedValue({ hostId: H, pins: [a, pin("b", { revision: 3, options: [opt("Go"), opt("Wait")] })], openCount: 2 });
    await loadPins(H, { fresh: true });
    first.resolve({ ok: true, pin: answered(a) });
    await expect(sending).resolves.toEqual({ sent: 1, failed: 1 });
    expect(fx.ownerPinAnswer).toHaveBeenCalledTimes(1);
    expect(fx.ownerPinAnswer).toHaveBeenCalledWith("pin-a", { expectedRevision: 2, optionIndex: 0 });
    expect(draft(cached("b"))).toMatchObject({ choice: null, outcome: { ok: false, text: translate("bookmarks.memo.answer.changed") } });
  });

  it("the revision sent is the one chosen on, not the cache's", async () => {
    const a = pin("a", { revision: 5 });
    seed([a]);
    setDraft(H, a, { choice: 1, note: "n" });
    fx.ownerPinAnswer.mockResolvedValue({ ok: true, pin: answered(a) });
    await sendDraft(H, a);
    expect(fx.ownerPinAnswer).toHaveBeenCalledWith("pin-a", { expectedRevision: 5, optionIndex: 1, note: "n" });
  });

  it("from 发送 until the reply a pin cannot be changed, sent again or closed (old: all four went through)", async () => {
    const a = pin("a"), b = pin("b");
    seed([a, b]);
    recommendAll(rowsOf(a, b));
    const first = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => first.promise).mockResolvedValue({ ok: true, pin: null });
    const sending = sendAll(rowsOf(a, b));
    setDraft(H, a, { choice: 1 });
    setDraft(H, b, { choice: 1 });
    expect(draft(a).choice).toBe(0);
    expect(draft(b).choice).toBe(0);
    resolvePin(H, b, "dropped");
    expect(useShelfToast.getState().toast).toBeNull();
    await expect(sendDraft(H, b)).resolves.toBe(false);
    first.resolve({ ok: false, error: { code: "owner_pins_unavailable", message: "busy" } });
    await expect(sending).resolves.toEqual({ sent: 1, failed: 1 });
    expect(fx.ownerPinAnswer.mock.calls.map((c) => c[0])).toEqual(["pin-a", "pin-b"]);
    expect(fx.ownerPinUpdate).not.toHaveBeenCalled();
    // A refused send keeps the choice it was sent with, for another 发送.
    expect(draft(a)).toMatchObject({ choice: 0, outcome: { ok: false, tone: "error" } });
  });

  it("the detail shows the lock while the answer is out", async () => {
    const a = pin("a");
    seed([a]);
    setDraft(H, a, { choice: 0 });
    const first = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => first.promise);
    render(h(PinDetail, { memo: { hostId: H, pinId: "pin-a" }, onBack: () => {} }));
    const out = sendDraft(H, a);
    await flush();
    expect(host.querySelector<HTMLButtonElement>('[data-owner-pin-option="1"]')!.disabled).toBe(true);
    expect(host.querySelector("[data-owner-pin-detail-done]")!.getAttribute("data-disabled-reason")).toBe("bookmarks.memo.answer.lockedSending");
    first.resolve({ ok: true, pin: answered(a) });
    await act(async () => { await out; });
  });
});

describe("a 409 whose re-read fails (P2-5)", () => {
  it("drops the old choice and waits for a fresh read (old: the old option stayed chosen and could be sent again)", async () => {
    const a = pin("a");
    seed([a]);
    setDraft(H, a, { choice: 1 });
    fx.ownerPinAnswer.mockResolvedValue({ ok: false, error: { code: "pin_revision_conflict", message: "changed" } });
    fx.ownerPins.mockRejectedValue(new Error("offline"));
    await expect(sendDraft(H, a)).resolves.toBe(false);
    expect(draft(a)).toMatchObject({ choice: null, stale: true, outcome: { text: translate("bookmarks.memo.answer.rereadFailed") } });
    expect(recommendAll(rowsOf(a))).toBe(0);
    await expect(sendDraft(H, a)).resolves.toBe(false);
    expect(fx.ownerPinAnswer).toHaveBeenCalledTimes(1);
    // Read again: the new revision starts empty and can be answered.
    fx.ownerPins.mockResolvedValue({ hostId: H, pins: [pin("a", { revision: 3 })], openCount: 1 });
    await rereadPin(H, a);
    expect(draft(cached("a"))).toMatchObject({ choice: null });
    expect(draft(cached("a")).stale).toBeFalsy();
    expect(recommendAll(rowsOf(cached("a")))).toBe(1);
  });
});

describe("re-reads and deletes (review 35296e66b P2-4, P2-5)", () => {
  it("a re-read overtaken by one that fails does not count as read (old: A said the latest was shown)", async () => {
    const a = pin("a"), b = pin("b");
    seed([a, b]);
    setDraft(H, a, { choice: 0 });
    setDraft(H, b, { choice: 0 });
    fx.ownerPinAnswer.mockResolvedValue({ ok: false, error: { code: "pin_revision_conflict", message: "changed" } });
    // A's re-read is still out when B's starts; then both fail, A's first.
    let rejectA!: (e: Error) => void, rejectB!: (e: Error) => void;
    fx.ownerPins
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectA = reject; }))
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectB = reject; }));
    const sentA = sendDraft(H, a);
    await flush();
    const sentB = sendDraft(H, b);
    await flush();
    rejectA(new Error("offline"));
    await flush();
    rejectB(new Error("offline"));
    await Promise.all([sentA, sentB]);
    expect(draft(a)).toMatchObject({ stale: true, outcome: { text: translate("bookmarks.memo.answer.rereadFailed") } });
    expect(draft(b)).toMatchObject({ stale: true });
    expect(recommendAll(rowsOf(a, b))).toBe(0);
  });

  it("a free-text question in the list shows the reason and 重新读取 too (old: only a disabled 回答…)", async () => {
    const q = pin("q", { options: [], allowCustom: true });
    seed([q]);
    setDraft(H, q, { choice: "custom", text: "Friday" });
    fx.ownerPinAnswer.mockResolvedValue({ ok: false, error: { code: "pin_revision_conflict", message: "changed" } });
    fx.ownerPins.mockRejectedValue(new Error("offline"));
    await sendDraft(H, q);
    render(h(PinBoard, {}));
    expect(host.querySelector("[data-owner-pin-answer-outcome]")!.textContent).toBe(translate("bookmarks.memo.answer.rereadFailed"));
    expect(host.querySelector("[data-owner-pin-answer-reread]")).not.toBeNull();
  });

  it("deleting waits while the answer is out (old: {delete: true} went out beside it)", async () => {
    const a = pin("a");
    seed([a]);
    setDraft(H, a, { choice: 0 });
    const first = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => first.promise);
    render(h(PinDetail, { memo: { hostId: H, pinId: "pin-a" }, onBack: () => {} }));
    const out = sendDraft(H, a);
    await flush();
    expect(removePin(H, "pin-a")).toBe(false);
    expect(button("bookmarks.memo.remove").disabled).toBe(true);
    expect(fx.ownerPinUpdate).not.toHaveBeenCalled();
    first.resolve({ ok: true, pin: answered(a) });
    await act(async () => { await out; });
  });
});

describe("完成 / 不用了 on an unanswered question (P2-3, P2-4)", () => {
  it("the detail waits for 撤销 like the list (old: sent at once)", async () => {
    const a = pin("a");
    seed([a]);
    fx.ownerPinUpdate.mockResolvedValue({ ok: true, pin: { ...a, state: "done", revision: 3 } });
    render(h(PinDetail, { memo: { hostId: H, pinId: "pin-a" }, onBack: () => {} }));
    act(() => host.querySelector<HTMLButtonElement>("[data-owner-pin-detail-done]")!.click());
    expect(fx.ownerPinUpdate).not.toHaveBeenCalled();
    expect(useShelfToast.getState().toast?.undo).toBeTruthy();
    expect(host.querySelector("[data-owner-pin-pending]")).not.toBeNull();
    act(() => undoShelfToast());
    await flush();
    expect(fx.ownerPinUpdate).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>("[data-owner-pin-detail-drop]")!.click());
    act(() => dismissShelfToast());
    await flush();
    expect(fx.ownerPinUpdate).toHaveBeenCalledTimes(1);
    expect(fx.ownerPinUpdate).toHaveBeenCalledWith("pin-a", { state: "dropped", expectedRevision: 2 });
  });

  it("once the toast ends the change goes out once and the pin stays locked until the reply", async () => {
    const a = pin("a");
    seed([a]);
    const reply = held<OwnerPinUpdateResult>();
    fx.ownerPinUpdate.mockImplementationOnce(() => reply.promise);
    resolvePin(H, a, "done");
    act(() => dismissShelfToast());
    await flush();
    expect(fx.ownerPinUpdate).toHaveBeenCalledTimes(1);
    expect(fx.ownerPinUpdate).toHaveBeenCalledWith("pin-a", { state: "done", expectedRevision: 2 });
    // Still hidden and locked: no answer, no second 完成, no delete while the change is out.
    setDraft(H, a, { choice: 1 });
    expect(draft(a).choice).toBeNull();
    expect(removePin(H, "pin-a")).toBe(false);
    resolvePin(H, a, "dropped");
    expect(useShelfToast.getState().toast).toBeNull();
    reply.resolve({ ok: true, pin: { ...a, state: "done", revision: 3 } });
    await flush();
    expect(useAnswerDrafts.getState().resolving).toEqual({});
    expect(fx.ownerPinUpdate).toHaveBeenCalledTimes(1);
  });

  it("撤销 puts focus back on the button that started it, in the view it was pressed in", async () => {
    const a = pin("a");
    seed([a]);
    // The list first, the detail after it: 完成 from the detail returns there, not to the list's button.
    render(h("div", null, h(PinBoard, {}), h(PinDetail, { memo: { hostId: H, pinId: "pin-a" }, onBack: () => {} })));
    act(() => host.querySelector<HTMLButtonElement>("[data-owner-pin-detail-done]")!.click());
    act(() => undoShelfToast());
    await vi.waitFor(() => expect(document.activeElement?.hasAttribute("data-owner-pin-detail-done")).toBe(true));
  });

  it("撤销 in the list returns to the rebuilt row's button", async () => {
    const a = pin("a");
    seed([a]);
    render(h(PinBoard, {}));
    act(() => host.querySelector<HTMLButtonElement>('[data-owner-pin="pin-a"] [data-owner-pin-done]')!.click());
    expect(host.querySelector('[data-owner-pin="pin-a"]')).toBeNull();
    act(() => undoShelfToast());
    await vi.waitFor(() => expect(document.activeElement?.getAttribute("data-owner-pin-focus")).toBe("local|pin-a|done"));
  });
});

describe("the batch in the list (P3)", () => {
  it("sends in the order shown, newest first (old: the cache's order)", async () => {
    const older = pin("old", { createdAt: "2026-12-18T01:00:00Z" }), newer = pin("new", { createdAt: "2026-12-18T03:00:00Z" });
    seed([older, newer]);
    fx.ownerPinAnswer.mockImplementation(async (id: string) => ({ ok: true, pin: answered(id === "pin-new" ? newer : older) }));
    render(h(PinBoard, {}));
    expect([...host.querySelectorAll("[data-owner-pin]")].map((e) => e.getAttribute("data-owner-pin"))).toEqual(["pin-new", "pin-old"]);
    act(() => host.querySelector<HTMLButtonElement>("[data-owner-pin-recommend]")!.click());
    await act(async () => host.querySelector<HTMLButtonElement>("[data-owner-pin-send-all]")!.click());
    await flush();
    expect(fx.ownerPinAnswer.mock.calls.map((c) => c[0])).toEqual(["pin-new", "pin-old"]);
  });

  it("a batch's summary shows only with its own pins (old: another list said 已发送 2 条回答)", async () => {
    const a = pin("a"), b = pin("b"), x = pin("x"), y = pin("y");
    seed([a, b, x, y]);
    recommendAll(rowsOf(a, b));
    fx.ownerPinAnswer.mockResolvedValue({ ok: true, pin: null });
    fx.ownerPins.mockResolvedValue({ hostId: H, pins: [x, y], openCount: 2 });
    await sendAll(rowsOf(a, b), "");
    render(h(BatchAnswerBar, { rows: rowsOf(x, y), scope: "sora" }));
    expect(host.querySelector("[data-owner-pin-batch-status]")!.textContent).toBe("bookmarks.memo.batch.hint");
  });

  it("only the pins actually sent belong to a batch: refusals in the whole list do not show in another agent's (old: 已发送 0 条，2 条未发送)", async () => {
    const a = pin("a"), b = pin("b"), x = pin("x"), y = pin("y");
    seed([a, b, x, y]);
    recommendAll(rowsOf(a, b));
    fx.ownerPinAnswer.mockResolvedValue({ ok: false, error: { code: "owner_pins_unavailable", message: "busy" } });
    await sendAll(rowsOf(a, b, x, y), "");
    expect(useAnswerDrafts.getState().batch?.keys).toHaveLength(2);
    render(h(BatchAnswerBar, { rows: rowsOf(x, y), scope: "sora" }));
    expect(host.querySelector("[data-owner-pin-batch-status]")!.textContent).toBe("bookmarks.memo.batch.hint");
  });

  it("while another list sends, 发送 says it waits (old: enabled, and a press did nothing)", async () => {
    const a = pin("a"), b = pin("b"), x = pin("x"), y = pin("y");
    seed([a, b, x, y]);
    recommendAll(rowsOf(a, b, x, y));
    const first = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => first.promise).mockResolvedValue({ ok: true, pin: null });
    fx.ownerPins.mockResolvedValue({ hostId: H, pins: [x, y], openCount: 2 });
    const sending = sendAll(rowsOf(a, b), "eva");
    render(h(BatchAnswerBar, { rows: rowsOf(x, y), scope: "sora" }));
    expect(host.querySelector("[data-owner-pin-send-all]")!.getAttribute("data-disabled-reason")).toBe("bookmarks.memo.batch.busyElsewhere");
    first.resolve({ ok: true, pin: answered(a) });
    await act(async () => { await sending; });
    expect(host.querySelector("[data-owner-pin-send-all]")!.hasAttribute("data-disabled-reason")).toBe(false);
  });

  // Review ebc9fe134: a filter that hides the refused pin does not drop it from the batch result.
  it("the result counts a refusal the filter hides (old: 已发送 1 条)", async () => {
    const a = pin("a", { title: "alpha" }), b = pin("b", { title: "bravo" });
    const others = Array.from({ length: 7 }, (_, i) => pin(`r${i}`, { title: `routine ${i}` }));
    seed([a, b, ...others]);
    recommendAll(rowsOf(a, b));
    fx.ownerPinAnswer.mockImplementation(async (id: string) => (id === "pin-a" ? { ok: true, pin: answered(a) } : { ok: false, error: { code: "owner_pins_unavailable", message: "busy" } }));
    fx.ownerPins.mockResolvedValue({ hostId: H, pins: [answered(a), b, ...others], openCount: 8 });
    await act(async () => { await sendAll(rowsOf(a, b), ""); });
    render(h(PinBoard, {}));
    const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "routine");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector("[data-owner-pin-batch-status]")!.textContent).toBe('bookmarks.memo.batch.partly {"sent":1,"failed":1}');
  });

  it("asks for a choice first, then counts the chosen", () => {
    const a = pin("a"), b = pin("b");
    seed([a, b]);
    render(h(BatchAnswerBar, { rows: rowsOf(a, b) }));
    expect(host.querySelector("[data-owner-pin-send-all]")!.getAttribute("data-disabled-reason")).toBe("bookmarks.memo.batch.pickFirst");
    act(() => host.querySelector<HTMLButtonElement>("[data-owner-pin-recommend]")!.click());
    expect(host.querySelector("[data-owner-pin-batch-status]")!.textContent).toBe('bookmarks.memo.batch.chosen {"n":2,"total":2}');
  });
});

describe("the host's connection and the window (review d009af01a)", () => {
  it("a 完成 waiting when the host's connection is replaced is dropped and the pin comes back (old: sent over the new one)", async () => {
    const a = pin("a");
    seed([a]);
    resolvePin(H, a, "done");
    fireHostReset(H);
    act(() => dismissShelfToast());
    await flush();
    expect(fx.ownerPinUpdate).not.toHaveBeenCalled();
    expect(useAnswerDrafts.getState().resolving).toEqual({});
  });

  it("a choice made before the connection was replaced is kept, not sent; sending again sends it (old: sent at once)", async () => {
    const a = pin("a");
    seed([a]);
    setDraft(H, a, { choice: 1 });
    fireHostReset(H);
    fx.ownerPinAnswer.mockResolvedValue({ ok: true, pin: answered(a) });
    await expect(sendDraft(H, a)).resolves.toBe(false);
    expect(fx.ownerPinAnswer).not.toHaveBeenCalled();
    expect(draft(a)).toMatchObject({ choice: 1, outcome: { text: translate("bookmarks.memo.answer.connectionChanged") } });
    await expect(sendDraft(H, a)).resolves.toBe(true);
    expect(fx.ownerPinAnswer).toHaveBeenCalledWith("pin-a", { expectedRevision: 2, optionIndex: 1 });
  });

  it("a queued answer is not sent once the connection is replaced mid-batch (old: index 0 went to the new connection)", async () => {
    const a = pin("a"), b = pin("b");
    seed([a, b]);
    recommendAll(rowsOf(a, b));
    const first = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => first.promise).mockResolvedValue({ ok: true, pin: null });
    const sending = sendAll(rowsOf(a, b));
    fireHostReset(H);
    first.resolve({ ok: true, pin: answered(a) });
    await expect(sending).resolves.toEqual({ sent: 1, failed: 1 });
    expect(fx.ownerPinAnswer.mock.calls.map((c) => c[0])).toEqual(["pin-a"]);
    expect(draft(b)).toMatchObject({ choice: 0, outcome: { text: translate("bookmarks.memo.answer.connectionChanged") } });
  });

  it("closing or reloading the window during the toast sends nothing (old: the unload settled it as done)", async () => {
    const a = pin("a");
    seed([a]);
    resolvePin(H, a, "done");
    act(() => settleShelfToast());
    await flush();
    expect(fx.ownerPinUpdate).not.toHaveBeenCalled();
    // Other toasts still settle on unload as before.
    const expire = vi.fn();
    showShelfToast("x", () => {}, expire);
    settleShelfToast();
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("重新放回 waits for the pin's own reply even when a host event already shows it done (old: a second request went out)", async () => {
    const a = pin("a");
    seed([a]);
    const reply = held<OwnerPinUpdateResult>();
    fx.ownerPinUpdate.mockImplementationOnce(() => reply.promise);
    resolvePin(H, a, "done");
    act(() => dismissShelfToast());
    await flush();
    act(() => seed([{ ...a, state: "done", revision: 3, resolvedBy: "owner", resolvedAt: "2026-12-18T02:00:00Z" }]));
    render(h(PinDetail, { memo: { hostId: H, pinId: "pin-a" }, onBack: () => {} }));
    expect(host.querySelector("[data-owner-pin-detail-reopen]")!.getAttribute("data-disabled-reason")).toBe("bookmarks.memo.answer.lockedPending");
    expect(reopenPin(H, "pin-a")).toBe(false);
    reply.resolve({ ok: true, pin: { ...a, state: "done", revision: 3 } });
    await flush();
    expect(fx.ownerPinUpdate).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-owner-pin-detail-reopen]")!.hasAttribute("data-disabled-reason")).toBe(false);
  });
});

describe("display (review d009af01a P3)", () => {
  it("a new round of choices in the same list shows its count, not the last result (old: 已发送 2 条回答 beside 发送 2 条)", async () => {
    const a = pin("a"), b = pin("b"), x = pin("x"), y = pin("y");
    seed([a, b, x, y]);
    recommendAll(rowsOf(a, b));
    fx.ownerPinAnswer.mockImplementation(async (id: string) => ({ ok: true, pin: answered(pin(id.slice(4))) }));
    await sendAll(rowsOf(a, b), "");
    render(h(BatchAnswerBar, { rows: rowsOf(x, y), scope: "" }));
    expect(host.querySelector("[data-owner-pin-batch-status]")!.textContent).toBe('bookmarks.memo.batch.sent {"n":2}');
    act(() => setDraft(H, x, { choice: 0 }));
    expect(host.querySelector("[data-owner-pin-batch-status]")!.textContent).toBe('bookmarks.memo.batch.chosen {"n":1,"total":2}');
  });

  it("撤销 returns to the same pin on the same host when two hosts have the same pin id (old: the first one)", async () => {
    const mine = pin("a"), other = pin("a", { title: "other host" });
    usePins.setState({ byHost: { [H]: { pins: [mine], loaded: true, error: null }, h2: { pins: [other], loaded: true, error: null } } });
    render(h(PinBoard, {}));
    const second = [...host.querySelectorAll<HTMLButtonElement>("[data-owner-pin-focus]")].find((el) => el.getAttribute("data-owner-pin-focus") === "h2|pin-a|done")!;
    act(() => second.click());
    act(() => undoShelfToast());
    await vi.waitFor(() => expect(document.activeElement?.getAttribute("data-owner-pin-focus")).toBe("h2|pin-a|done"));
  });
});

describe("after a reconnect, only a new press sends the old choice (review d5091657d)", () => {
  it("typing a note (or typing and clearing it) does not make the old choice current (old: sent at the first 提交)", async () => {
    const a = pin("a");
    seed([a]);
    setDraft(H, a, { choice: 0 });
    fireHostReset(H);
    setDraft(H, a, { note: "x" });
    setDraft(H, a, { note: "" });
    fx.ownerPinAnswer.mockResolvedValue({ ok: true, pin: answered(a) });
    await expect(sendDraft(H, a)).resolves.toBe(false);
    expect(fx.ownerPinAnswer).not.toHaveBeenCalled();
    expect(draft(a).outcome).toMatchObject({ text: translate("bookmarks.memo.answer.connectionChanged") });
    // Picking again is a fresh answer on this connection.
    setDraft(H, a, { choice: 1 });
    await expect(sendDraft(H, a)).resolves.toBe(true);
  });

  it("a held Enter's auto-repeat does not press 提交 or 发送 N 条回答 again (old: the repeat confirmed it)", () => {
    const a = pin("a"), b = pin("b");
    seed([a, b]);
    setDraft(H, a, { choice: 0 });
    setDraft(H, b, { choice: 0 });
    render(h("div", null, h(PinDetail, { memo: { hostId: H, pinId: "pin-a" }, onBack: () => {} }), h(BatchAnswerBar, { rows: rowsOf(a, b) })));
    for (const sel of ["[data-owner-pin-answer-submit]", "[data-owner-pin-send-all]"]) {
      const el = host.querySelector<HTMLButtonElement>(sel)!;
      const repeat = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
      const fresh = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      act(() => { el.dispatchEvent(repeat); el.dispatchEvent(fresh); });
      expect(repeat.defaultPrevented).toBe(true);
      expect(fresh.defaultPrevented).toBe(false);
    }
  });

  it("the list menu shows 重新放回 (and 删除) disabled with the reason while the pin's request is out (old: enabled)", async () => {
    const a = pin("a");
    seed([a]);
    // The answer is out; the host already shows the pin done (its event came before the reply).
    setDraft(H, a, { choice: 0 });
    const reply = held<OwnerPinUpdateResult>();
    fx.ownerPinAnswer.mockImplementationOnce(() => reply.promise);
    const out = sendDraft(H, a);
    await flush();
    act(() => seed([{ ...a, state: "done", revision: 3, resolvedBy: "owner", resolvedAt: "2026-12-18T02:00:00Z" }]));
    render(h(PinBoard, {}));
    act(() => button("bookmarks.memo.resolved").click());
    act(() => host.querySelector<HTMLButtonElement>('[data-owner-pin="pin-a"] button[aria-label="gutter.more"]')!.click());
    const entries = fx.menus.at(-1)!;
    for (const label of ["bookmarks.memo.reopen", "bookmarks.memo.remove"]) expect(entries.find((e) => e.label === label)).toMatchObject({ disabled: true, title: "bookmarks.memo.answer.lockedSending" });
    reply.resolve({ ok: true, pin: answered(a) });
    await act(async () => { await out; });
  });
});

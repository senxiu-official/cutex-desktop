// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ host: "original", supported: true, restore: vi.fn(), dismiss: vi.fn(), start: vi.fn(), message: vi.fn() }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: (select: (state: unknown) => unknown) => select({ features: new Set(fx.supported ? ["runtime-restore-candidates"] : []), hosts: { active: fx.host }, sessionAction: fx.start }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: (host: string) => ({ restoreCandidates: () => fx.restore(host), dismissRestoreCandidates: () => fx.dismiss(host) }) }));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: string, vars?: Record<string, string | number>) => {
    fx.message(key, vars);
    if (key === "unknownCode.with") return `${vars?.words}（${vars?.code}）`;
    if (key === "restore.chip" || key === "restore.waitingChip") return `${key} ${vars?.count}`;
    return key;
  } }),
  translate: (key: string) => key,
}));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerWindow: () => window }));
vi.mock("../src/renderer/src/components/EntityIcon", () => ({ EntityIcon: () => null }));
import { RestoreBanner, RestoreChip } from "../src/renderer/src/components/RestoreBanner";
import { HostBusyActionExhausted } from "../src/renderer/src/lib/hostBusyActions";
import { useBackgroundOperations } from "../src/renderer/src/lib/backgroundOperations";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const candidates = (ids: string[]) => ({ reason: "unclean_stop", items: ids.map(id => ({ cutexSessionId: id, displayName: id, lastOnlineAt: "2026-11-01T00:00:00Z" })) });
const click = async (key: string) => act(async () => { [...div.querySelectorAll("button")].find(button => button.textContent === key)!.click(); });
const waiting = { ...candidates(["waiting-agent"]).items[0]!, autoOnlineFailure: "admission_busy", autoOnlineWaiting: true };
const listing = (...items: object[]) => ({ reason: null, items });
const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(async () => {
  useBackgroundOperations.setState({operations:[]});
  vi.resetAllMocks();
  fx.host = "original";
  fx.supported = true;
  fx.restore.mockResolvedValue(candidates(["a", "b"]));
  fx.start.mockResolvedValue({ status: "online" });
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  await act(async () => root.render(h(RestoreBanner)));
});
afterEach(() => { act(() => root.unmount()); div.remove(); vi.useRealTimers(); });

const showHost = async (host: string) => {
  fx.host = host;
  await act(async () => root.render(h(RestoreBanner)));
};

it("reads again after the host's 503 with the same feature and waits for the owner before starting", async () => {
  vi.useFakeTimers();
  fx.restore.mockRejectedValueOnce(Error("runtime_intent_unavailable: private path"));
  await showHost("recover");
  expect(div.textContent).toContain("readIssue.reload");
  expect(div.textContent).toContain("restore.readRetrying（runtime_intent_unavailable）");
  expect(div.innerHTML).not.toContain("private path");
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(fx.restore.mock.calls.map(call => call[0])).toEqual(["original", "recover", "recover"]);
  expect(div.textContent).toContain("restore.all");
  expect(fx.start).not.toHaveBeenCalled();
  expect(fx.dismiss).not.toHaveBeenCalled();
});

it("shows only the public code on the card and the collapsed chip, including its name and tip", async () => {
  fx.restore.mockRejectedValue(Error("restore_store_corrupt: private path"));
  await showHost("fault");
  const message = "restore.readFailed（restore_store_corrupt）";
  expect(div.textContent).toContain(message);
  expect(div.innerHTML).not.toContain("private path");
  await act(async () => root.render(h(RestoreChip, { compact: true })));
  const chip = div.querySelector("button")!;
  expect(chip.textContent).toContain("restore.readChip（restore_store_corrupt）");
  expect(chip.getAttribute("aria-label")).toBe(message);
  expect(chip.getAttribute("data-tip")).toBe(message);
  await act(async () => chip.click());
  expect(div.querySelector('[role="dialog"]')?.textContent).toContain(message);
  expect(div.innerHTML).not.toContain("private path");
  expect(fx.start).not.toHaveBeenCalled();
});

it.each([
  [Error("restore_store_corrupt"), "restore_store_corrupt"],
  [Error("forbidden: private path"), "forbidden"],
  [{ code: "restore_store_corrupt", detail: "private path" }, "restore_store_corrupt"],
])("keeps a bare or structured identifier without showing details (%s)", async (error, code) => {
  fx.restore.mockRejectedValueOnce(error);
  await showHost("fault");
  expect(div.textContent).toContain(`restore.readFailed（${code}）`);
  expect(div.innerHTML).not.toContain("private path");
});

it.each([
  Error("restore_unsafe/path: private path"),
  Error(`restore_${"x".repeat(70)}: private path`),
  Error("denied"),
  Error(""),
  { code: "../private path", detail: "private path" },
])("does not expose invalid identifiers or uncoded errors (%s)", async error => {
  fx.restore.mockRejectedValueOnce(error);
  await showHost("fault");
  expect(div.querySelector('[data-testid="restore-banner"] > div:first-child > span')?.textContent).toBe("restore.readFailed");
  expect(div.textContent).toContain("readIssue.reload");
  expect(div.innerHTML).not.toContain("private path");
});

it("limits automatic retries, ignores repeated reload clicks and never publishes a late failure after switching away and back", async () => {
  vi.useFakeTimers();
  fx.restore.mockRejectedValue(Object.assign(Error("busy"), { status: 503 }));
  await showHost("a");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(fx.restore).toHaveBeenCalledTimes(3);
  expect(div.textContent).toContain("restore.readFailed");
  let fail!: () => void;
  fx.restore.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(Error("ECONNRESET")); }));
  const retry = [...div.querySelectorAll("button")].find(b => b.textContent === "readIssue.reload")!;
  await act(async () => { retry.click(); retry.click(); });
  expect(fx.restore).toHaveBeenCalledTimes(4);
  expect(div.querySelector("button")?.disabled).toBe(true);
  fx.restore.mockResolvedValue(candidates(["new"]));
  await showHost("b");
  await showHost("a");
  await act(async () => { fail(); await vi.advanceTimersByTimeAsync(60_000); });
  expect(fx.restore).toHaveBeenCalledTimes(6);
  expect(div.textContent).toContain("restore.all");
  expect(fx.start).not.toHaveBeenCalled();
});

it("does not poll an old route, an empty result, or a host without the feature", async () => {
  vi.useFakeTimers();
  fx.restore.mockResolvedValueOnce(null).mockResolvedValueOnce(candidates([]));
  await showHost("legacy");
  expect(div.textContent).toBe("");
  await showHost("empty");
  expect(div.textContent).toBe("");
  fx.supported = false;
  await showHost("unsupported");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(div.textContent).toBe("");
  expect(fx.restore.mock.calls.map(call => call[0])).toEqual(["original", "legacy", "empty"]);
});

it("offers a manual reload from the compact chip and cancels the scheduled read", async () => {
  vi.useFakeTimers();
  fx.restore.mockRejectedValueOnce(Error("ECONNRESET"));
  await act(async () => root.render(h(RestoreChip, { compact: true })));
  const chip = div.querySelector("button")!;
  expect(chip.getAttribute("aria-label")).toBe("restore.readRetrying");
  expect(chip.textContent).not.toContain("0");
  await act(async () => chip.click());
  await click("readIssue.reload");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(fx.restore).toHaveBeenCalledTimes(3);
  expect(div.textContent).toContain("restore.all");
  expect(fx.start).not.toHaveBeenCalled();
});

it("refreshes a waiting-only chip and card until the agent leaves the list", async () => {
  vi.useFakeTimers();
  fx.restore.mockResolvedValueOnce(listing(waiting)).mockRejectedValueOnce(Error("ECONNRESET"))
    .mockResolvedValueOnce(listing());
  await act(async () => root.render(h(RestoreChip)));
  expect(div.querySelector("button")?.getAttribute("aria-label")).toBe("restore.waiting");
  await click("restore.waitingChip 1");
  expect(div.textContent).toContain("waiting-agent");
  expect(div.textContent).toContain("restore.waitingForCapacity");
  expect(div.textContent).not.toMatch(/admission_busy|restore\.all|restore\.choose|restore\.failure|readIssue\.reload/);
  await advance(14_999);
  expect(fx.restore).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(fx.restore).toHaveBeenCalledTimes(3);
  expect(div.textContent).toContain("waiting-agent");
  expect(div.textContent).not.toContain("restore.readFailed");
  await advance(15_000);
  expect(div.textContent).toBe("");
  await advance(60_000);
  expect(fx.restore).toHaveBeenCalledTimes(4);
  expect(fx.start).not.toHaveBeenCalled();
});

it.each([false, true])("names the cancellation on the dismiss action (mixed=%s)", async mixed => {
  const manual = mixed ? candidates(["manual-agent"]).items : [];
  fx.restore.mockResolvedValueOnce(listing(waiting, ...manual));
  fx.dismiss.mockResolvedValue({ ok: true });
  await showHost("waiting");
  const buttons = [...div.querySelectorAll("button")];
  const cancel = buttons.find(button => button.textContent === "restore.dismissWaiting");
  expect(cancel).toBeDefined();
  expect(buttons.map(button => button.textContent)).not.toContain("restore.dismiss");
  expect(document.getElementById(cancel!.getAttribute("aria-describedby")!)?.textContent).toBe("restore.dismissWaitingHint");
  expect(fx.dismiss).not.toHaveBeenCalled();
  await click("restore.dismissWaiting");
  expect(fx.dismiss).toHaveBeenCalledExactlyOnceWith("waiting");
  expect(fx.start).not.toHaveBeenCalled();
  expect(div.textContent).toBe("");
});

it("treats a missing waiting flag as false even on a code used for waiting", async () => {
  vi.useFakeTimers();
  const legacy = { ...candidates(["legacy-agent"]).items[0]!, autoOnlineFailure: "admission_busy" };
  fx.restore.mockResolvedValueOnce(listing(legacy));
  await showHost("legacy-host");
  expect(div.querySelector('[data-testid="restore-waiting"]')).toBeNull();
  expect(div.querySelector('[data-restore-reason="admission_busy"]')).not.toBeNull();
  expect(div.textContent).toContain("restore.dismiss");
  expect(div.textContent).not.toContain("restore.dismissWaiting");
  await advance(60_000);
  expect(fx.restore.mock.calls.map(call => call[0])).toEqual(["original", "legacy-host"]);
});

it("distinguishes capacity, maintenance and a safe unknown waiting reason", async () => {
  const maintenance = { ...waiting, cutexSessionId: "maint", displayName: "Maintenance", autoOnlineFailure: "maintenance_in_progress" };
  const other = { ...waiting, cutexSessionId: "other", displayName: "Other", autoOnlineFailure: "new_wait_reason" };
  const invalid = { ...waiting, cutexSessionId: "invalid", displayName: "Invalid", autoOnlineFailure: "/private/path" };
  fx.restore.mockResolvedValueOnce(listing(waiting, maintenance, other, invalid));
  await showHost("waiting-reasons");
  const rows = [...div.querySelectorAll('[data-testid="restore-waiting"] li')].map(row => row.textContent);
  expect(rows).toEqual([
    "waiting-agent · restore.waitingForCapacity", "Maintenance · restore.waitingForMaintenance",
    "Other · restore.waitingUnspecified（new_wait_reason）", "Invalid",
  ]);
  expect(div.textContent).not.toMatch(/admission_busy|maintenance_in_progress|\/private\/path|restore\.failure/);
});

it("selects singular and plural independently for the failed and waiting groups", async () => {
  const failed = { ...candidates(["failed-agent"]).items[0]!, autoOnlineFailure: "runtime_not_online" };
  fx.restore.mockResolvedValueOnce(listing(waiting, { ...waiting, cutexSessionId: "waiting-2" }, failed));
  await showHost("mixed-counts");
  expect(fx.message).toHaveBeenCalledWith("restore.promptBoot", { n: 1, count: 1 });
  expect(fx.message).toHaveBeenCalledWith("restore.waiting", { n: 2, count: 2 });
});

it.each([false, true])("counts only restorable candidates on a mixed chip (compact=%s)", async compact => {
  const secondWaiting = { ...waiting, cutexSessionId: "waiting-2" };
  const failed = { ...candidates(["failed-agent"]).items[0]!, autoOnlineFailure: "runtime_not_online" };
  fx.restore.mockResolvedValueOnce(listing(waiting, secondWaiting, failed));
  await act(async () => root.render(h(RestoreChip, { compact })));
  expect(div.querySelector("button")?.textContent).toBe(compact ? "1" : "restore.chip 1");
});

it.each(["restore.all", "restore.chosen"])("applies %s only to manual candidates while a boot restore waits", async action => {
  vi.useFakeTimers();
  const failed = { ...candidates(["failed-agent"]).items[0]!, autoOnlineFailure: "maintenance_in_progress" };
  fx.restore.mockResolvedValueOnce(listing(waiting, failed)).mockResolvedValueOnce(listing(waiting));
  await showHost("mixed");
  expect(div.textContent).toContain("restore.waiting");
  expect(div.textContent).toContain("restore.failure.maintenance");
  expect(div.textContent).toContain("restore.failure.retry");
  expect(div.textContent).not.toContain("admission_busy");
  if (action === "restore.chosen") {
    await click("restore.choose");
    const checkboxes = [...div.querySelectorAll('[type="checkbox"]')];
    expect(checkboxes.map(input => input.closest("label")?.textContent)).toEqual([
      expect.stringContaining("failed-agent"),
    ]);
  }
  await click(action);
  expect(fx.start.mock.calls.map(call => call[0])).toEqual(["failed-agent"]);
  expect(div.textContent).toContain("waiting-agent");
  expect(div.textContent).not.toMatch(/restore\.all|restore\.failure\.retry/);
});

it("shows a real terminal failure when a waiting agent stops waiting", async () => {
  vi.useFakeTimers();
  const failed = { ...candidates(["waiting-agent"]).items[0]!, autoOnlineFailure: "runtime_not_online" };
  fx.restore.mockResolvedValueOnce(listing(waiting)).mockResolvedValueOnce(listing(failed));
  await showHost("waiting");
  await advance(15_000);
  expect(div.textContent).toContain("restore.failure.notOnline");
  expect(div.textContent).toContain("restore.failure.retry");
  expect(div.textContent).toContain("restore.all");
  expect(div.textContent).not.toContain("restore.waiting");
  await advance(60_000);
  expect(fx.restore).toHaveBeenCalledTimes(3);
});

it.each(["dismiss", "switch", "unmount"])("drops a late background listing and stops waiting reads on %s", async mode => {
  vi.useFakeTimers();
  let finish!: () => void;
  fx.restore.mockResolvedValueOnce(listing(waiting)).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(listing(waiting));
  }));
  await showHost("waiting");
  await advance(30_000);
  expect(fx.restore.mock.calls.map(call => call[0])).toEqual(["original", "waiting", "waiting"]);
  if (mode === "dismiss") {
    fx.dismiss.mockResolvedValue({ ok: true });
    await click("restore.dismissWaiting");
    expect(fx.dismiss).toHaveBeenCalledExactlyOnceWith("waiting");
  } else if (mode === "switch") {
    fx.restore.mockResolvedValueOnce(listing());
    await showHost("other");
  } else {
    await act(async () => root.render(null));
  }
  await act(async () => finish());
  await advance(60_000);
  expect(div.textContent).toBe("");
  expect(fx.restore.mock.calls.map(call => call[0])).toEqual(
    mode === "switch" ? ["original", "waiting", "waiting", "other"] : ["original", "waiting", "waiting"],
  );
});

it("cancels a scheduled retry when the feature disappears on the same host", async () => {
  vi.useFakeTimers();
  fx.restore.mockRejectedValueOnce(Error("ECONNRESET"));
  await showHost("disconnected");
  expect(div.textContent).toContain("restore.readRetrying");
  fx.supported = false;
  await showHost("disconnected");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(div.textContent).toBe("");
  expect(fx.restore).toHaveBeenCalledTimes(2);
  expect(fx.start).not.toHaveBeenCalled();
});

it("only starts one batch for repeated clicks before the progress render", async () => {
  let finish!: () => void;
  fx.start.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const restore = [...div.querySelectorAll("button")].find(button => button.textContent === "restore.all")!;
  await act(async () => { restore.click(); restore.click(); });
  expect(fx.start).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(fx.start.mock.calls.map(call => call[0])).toEqual(["a", "b"]);
});

it("blocks repeated dismiss or restore while a dismissal is pending", async () => {
  let finish!: () => void;
  fx.dismiss.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ ok: true }); }));
  await click("restore.dismiss");
  await click("restore.dismiss");
  await click("restore.all");
  expect(fx.dismiss).toHaveBeenCalledOnce();
  expect(fx.start).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(div.textContent).toBe("");
});

it("keeps per-agent failures on a failed refresh and retries just the listing", async () => {
  fx.start.mockRejectedValueOnce(Error("offline"));
  fx.restore.mockRejectedValueOnce(Error("denied")).mockResolvedValueOnce(candidates([]));
  await click("restore.all");
  expect(div.textContent).toContain("restore.failedOne");
  expect(div.textContent).toContain("restore.readFailed");
  expect(div.textContent).not.toContain("restore.all");
  await click("readIssue.reload");
  expect(div.textContent).toContain("restore.failedOne");
  expect(fx.start).toHaveBeenCalledTimes(2);
});

it("keeps restore progress and results after the initiating view unmounts", async () => {
  let finish!: () => void;
  fx.start.mockImplementationOnce(() => new Promise<void>(resolve => { finish=resolve; }));
  await click("restore.all");
  await act(async () => root.render(null));
  expect(useBackgroundOperations.getState().operations[0]!.items.map(item=>item.state)).toEqual(["running","queued"]);
  await act(async () => finish());
  expect(fx.start.mock.calls.map(call=>[call[0],call[3]])).toEqual([["a","original"],["b","original"]]);
  expect(useBackgroundOperations.getState().operations[0]!.items.map(item=>item.state)).toEqual(["done","done"]);
});

it("keeps host busy out of per-agent generic failures and continues the batch", async () => {
  fx.start.mockRejectedValueOnce(new HostBusyActionExhausted());
  await click("restore.all");
  expect(fx.start.mock.calls).toEqual([
    ["a", "cutex/runtime/online", { openVisibleTerminal: false }, "original"],
    ["b", "cutex/runtime/online", { openVisibleTerminal: false }, "original"],
  ]);
  expect(div.textContent).not.toContain("restore.failedOne");
  expect(div.textContent).not.toContain("hostAction.exhausted");
});

it("keeps remaining starts on the original host and ignores old completion in the new host view", async () => {
  let release!: () => void;
  fx.start.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  await click("restore.all");
  expect(fx.start).toHaveBeenCalledTimes(1);
  fx.host = "other";
  fx.restore.mockResolvedValue(candidates(["other-agent"]));
  await act(async () => root.render(h(RestoreBanner)));
  await act(async () => release());
  expect(fx.start.mock.calls.map(call => [call[0], call[3]])).toEqual([["a", "original"], ["b", "original"]]);
  expect(fx.restore.mock.calls.map(call => call[0])).toEqual(["original", "other"]);
  await click("restore.all");
  expect(fx.start.mock.calls.at(-1)).toEqual(["other-agent", "cutex/runtime/online", { openVisibleTerminal: false }, "other"]);
});

it("ignores restore listings that arrive after the host changes", async () => {
  let late!: (value: unknown) => void;
  fx.host = "slow";
  fx.restore.mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
  await act(async () => root.render(h(RestoreBanner)));
  fx.host = "other";
  fx.restore.mockResolvedValue(candidates(["other-agent"]));
  await act(async () => root.render(h(RestoreBanner)));
  await act(async () => late(candidates(["wrong-agent"])));
  await click("restore.all");
  expect(fx.start.mock.calls.map(call => call[0])).toEqual(["other-agent"]);
});

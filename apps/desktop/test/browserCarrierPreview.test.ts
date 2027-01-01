// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { watchCarrierPreview } from "../src/renderer/src/modules/browser/carrierPreview";
import { CarrierPreview } from "../src/main/browser/carrierPreview";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const jpeg = "data:image/jpeg;base64,YQ==";

it("only pulls intersecting cards, ignores late replies and awaits a rendering opportunity before the next pull", async () => {
  vi.useFakeTimers();
  let intersect!: (visible: boolean) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (entries: unknown[]) => void) { intersect = visible => cb([{ intersectionRect: { width: +visible, height: 1 } }]); }
    observe() {} disconnect() {}
  });
  const node = document.createElement("div");
  vi.spyOn(node, "getBoundingClientRect").mockReturnValue({ width: 600, height: 400 } as DOMRect);
  vi.stubGlobal("devicePixelRatio", 2);
  const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  let resolve!: (image: unknown) => void;
  const request = vi.fn(({ edge }: { edge?: number }) => edge ? new Promise<unknown>(done => { resolve = done; }) : Promise.resolve(null));
  const show = vi.fn();
  const stop = watchCarrierPreview(node, { hostId: "local", tabKey: "one", guestId: "guest", pageGeneration: 1, desk: null },
    value => request(value as { edge?: number }), show);
  expect(request).not.toHaveBeenCalled();
  intersect(true);
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ edge: 1200, refresh: true }));
  intersect(false);
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ edge: 0 }));
  resolve(jpeg); await vi.advanceTimersByTimeAsync(300);
  expect(show).not.toHaveBeenCalledWith(jpeg);
  intersect(true);
  resolve(null); await vi.advanceTimersByTimeAsync(260);
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ refresh: true }));
  resolve(jpeg); await vi.advanceTimersByTimeAsync(0);
  expect(show).toHaveBeenCalledWith(jpeg);
  expect(request).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(20);
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ refresh: false, edge: 1200 }));
  visible.mockReturnValue("hidden"); document.dispatchEvent(new Event("visibilitychange"));
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ edge: 0 }));
  stop();
});

it("bounds a stalled pull and requests one repaint for an update missed between pulls", async () => {
  vi.useFakeTimers();
  const invalidate = vi.fn(), discard = vi.fn();
  const card = new CarrierPreview(invalidate, discard);
  const first = card.pull(null, 800, true, () => true);
  expect(invalidate).toHaveBeenCalledOnce();
  card.send(jpeg);
  expect(await first).toBe(jpeg);
  expect(card.wanted()).toBe(false);
  const next = card.pull(null, 600, false, () => true);
  expect(invalidate).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(2000);
  expect(await next).toBeNull();
  expect(discard).toHaveBeenCalledOnce();
  const idle = card.pull(null, 600, false, () => true);
  expect(invalidate).toHaveBeenCalledTimes(2);
  card.cancel();
  expect(await idle).toBeNull();
});

// @vitest-environment jsdom
// Design 052 in the composer quota popover: each window's forecast line (from cutex quota-history,
// capability usage-ledger) and 「谁在用」 under the 5h window — only with capability quota-attribution;
// a click on an agent opens it.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuotaGauge } from "../src/shared/ipc";
import type { QuotaAttribution, QuotaSnapshot } from "../src/shared/quotaAttribution";

const H = 3600;
const NOW = Math.round(Date.now() / 1000);
const win = (id: string, label: string, remaining: number, resetIn: number): QuotaGauge =>
  ({ id, label: "Claude", kind: "window", remainingPercent: remaining, balance: null, resetAt: NOW + resetIn * H, windowLabel: label, observedAt: NOW, stale: false }) as QuotaGauge;
const line = (gaugeId: string, current: number, rate: number, hours: number, resetAt: number | null): QuotaSnapshot[] => {
  const out: QuotaSnapshot[] = [];
  for (let t = NOW - hours * H; t < NOW; t += 15 * 60) out.push({ ts: t, profile: "claude", profileId: "claude", gaugeId, remainingPercent: current + (rate * (NOW - t)) / H, resetAt });
  return out;
};
const gauges = [win("claude-0", "5h", 16, 3), win("claude-1", "7d", 31, 48)];
const history = [...line("claude-0", 16, 34, 1, gauges[0]!.resetAt), ...line("claude-1", 31, 0.3, 72, gauges[1]!.resetAt)];
const attribution: QuotaAttribution = {
  window: { label: "5h", startAt: NOW - 2 * H, resetAt: gauges[0]!.resetAt, usedPercent: 84, observedAt: NOW },
  calibration: { unitsPerPercent: 260000, windows: 9, confidence: "high" },
  rows: [
    { cutexSessionId: "kai", agentName: "Kai", units: 10, percent: 42, running: true },
    { cutexSessionId: "sora", agentName: "Sora", units: 6, percent: 26 },
    { cutexSessionId: "probe", agentName: "probe", units: 1, percent: 4 },
    { cutexSessionId: "gone", agentName: null, units: 1, percent: 3, sessionDeleted: true },
  ],
  unattributedPercent: 9,
};

const shown = vi.hoisted(() => ({ gauges: [] as QuotaGauge[] }));
const api = vi.hoisted(() => ({ quotaHistory: vi.fn(), quotaAttribution: vi.fn() }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key), locale: "zh-CN" }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useComposerHost: () => "local",
  useHostQuotas: () => ({ claude: shown.gauges }),
  useHostLoadQuota: () => async () => {},
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ProfileQuota } = await import("../src/renderer/src/components/Composer");
const { useApp } = await import("../src/renderer/src/store");
const { clearQuotaHistoryCache } = await import("../src/renderer/src/lib/quotaForecast");
const { attributionForecast, clearAttributionCache, FORECAST_MAX_AGE } = await import("../src/renderer/src/lib/quotaAttribution");
const { translate } = await import("../src/renderer/src/i18n");

let host: HTMLDivElement, root: Root;
const openAgent = vi.fn(async () => {});
const withFeatures = (features: string[]) => useApp.setState({ features: new Set(features), openAgent } as never);
const render = async () => {
  await act(async () => root.render(h(ProfileQuota, { profile: "claude", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
  const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? b.title ?? "").includes("composer.quota.title"))!;
  await act(async () => void trigger.click());
  await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
};
const popover = () => document.querySelector<HTMLElement>("[data-popover]")!;
/** 谁在用 is one line of avatars in the popover (owner 2026-12-18, direction A); a click lists them beside it. */
const openWho = async () => {
  const summary = popover().querySelector<HTMLElement>("[data-quota-who-summary]")!;
  expect(summary.getAttribute("aria-expanded")).toBe("false");
  await act(async () => void summary.click());
};
/** The 谁在用 list, opened beside the popover as a submenu (owner 2026-12-18 「右侧弹出，像菜单一样」). */
const whoList = () => document.querySelector<HTMLElement>("[data-quota-who-flyout]")!;
/** The pointer comes onto / leaves the 谁在用 row from elsewhere (React's enter / leave come from over / out). */
const pointer = (into: boolean) => act(async () => {
  const anchor = popover().querySelector<HTMLElement>("[data-quota-who-anchor]")!;
  anchor.dispatchEvent(new MouseEvent(into ? "mouseover" : "mouseout", { bubbles: true, relatedTarget: document.body }));
});
const summaryRow = () => popover().querySelector<HTMLElement>("[data-quota-who-summary]")!;
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
/** The popover's markup without what opening 谁在用 itself changes: the summary row's own state (aria-expanded, its
 *  highlight, its tooltip) and MenuFlyout's hidden placement marker. Anything else is a change of the popover. */
const shape = () => {
  const copy = popover().cloneNode(true) as HTMLElement;
  copy.querySelectorAll("span[hidden]").forEach((m) => m.remove());
  const row = copy.querySelector("[data-quota-who-summary]")!;
  for (const a of ["aria-expanded", "data-tip", "class"]) row.removeAttribute(a);
  return copy.outerHTML;
};
const rect = (left: number, right: number, top = 40, bottom = 640) => ({ left, right, top, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON() {} }) as DOMRect;
/** Lays the popover out at [left, right] (y 40–640) with the 谁在用 row inside it (y 140–164); returns the row's stub. */
const place = (left: number, right: number) => {
  vi.spyOn(popover(), "getBoundingClientRect").mockReturnValue(rect(left, right));
  return vi.spyOn(popover().querySelector<HTMLElement>("[data-quota-who-anchor]")!, "getBoundingClientRect").mockReturnValue(rect(left + 12, right - 12, 140, 164));
};

beforeEach(() => {
  shown.gauges = gauges;
  clearQuotaHistoryCache();
  clearAttributionCache();
  api.quotaHistory.mockReset().mockResolvedValue({ from: "", to: "", profile: "claude", snapshots: history });
  api.quotaAttribution.mockReset().mockResolvedValue(attribution);
  openAgent.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("quota popover forecast + 谁在用", () => {
  it("one forecast line per window: 5h runs out (danger), 7d 本周够用", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    const lines = [...popover().querySelectorAll<HTMLElement>("[data-quota-forecast]")];
    expect(lines.map((l) => [l.dataset.quotaForecast, l.dataset.forecastKind])).toEqual([["claude-0", "runsOut"], ["claude-1", "lasts"]]);
    expect(lines[0]!.className).toContain("text-danger");
    expect(lines[0]!.textContent).toMatch(/\d\d:\d\d/);
    // Direction A (owner 2026-12-18): the line is the short conclusion; what it rests on is its tooltip.
    expect(lines[0]!.dataset.tip!.length).toBeGreaterThan(lines[0]!.textContent!.length);
    expect(lines[1]!.textContent).toBe(translate("quota.forecast.weekOk"));
    expect(api.quotaHistory).toHaveBeenCalledOnce();
    // The ring's hover carries the forecast too.
    const ring = host.querySelector<HTMLElement>("[data-quota-ring]")!;
    expect(ring.dataset.tip).toContain(lines[0]!.dataset.tip!.split("\n")[0]!);
  });

  it("谁在用: top 3, 其它 for the rest, 未归因 above the tolerance; a click opens the agent and closes the popover", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    expect(api.quotaAttribution).toHaveBeenCalledWith({ profile: "claude", window: "5h" });
    expect(popover().querySelector("[data-quota-who-summary]")!.textContent).toContain("quota.who.summary");
    await openWho();
    const rows = [...whoList().querySelectorAll<HTMLButtonElement>("[data-quota-who-row]")];
    expect(rows.map((r) => r.dataset.quotaWhoRow)).toEqual(["kai", "sora", "probe", "other", "unattributed"]);
    expect(rows[0]!.textContent).toContain("Kai");
    expect(rows[0]!.textContent).toContain("quota.who.share:42");
    expect(rows[0]!.querySelector(".animate-spin")).not.toBeNull();
    expect(rows[3]!.textContent).toContain("quota.who.other:1");
    // A figure, not an action (P0-3 menu row; aria-disabled keeps the number readable).
    expect(rows[3]!.getAttribute("aria-disabled")).toBe("true");
    expect(rows[3]!.tagName).toBe("DIV");
    await act(async () => rows[1]!.click());
    expect(openAgent).toHaveBeenCalledWith("sora", "local");
    expect(document.querySelector("[data-popover]")).toBeNull();
  });

  it("the full list shows every row; a deleted session is not clickable", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    await openWho();
    await act(async () => whoList().querySelector<HTMLButtonElement>("[data-quota-who-all]")!.click());
    const rows = [...whoList().querySelectorAll<HTMLButtonElement>("[data-quota-who-row]")];
    expect(rows.map((r) => r.dataset.quotaWhoRow)).toEqual(["kai", "sora", "probe", "gone", "unattributed"]);
    expect(rows[3]!.textContent).toContain("quota.who.deleted");
    // A figure, not an action (P0-3 menu row; aria-disabled keeps the number readable).
    expect(rows[3]!.getAttribute("aria-disabled")).toBe("true");
    expect(rows[3]!.tagName).toBe("DIV");
  });

  // Owner 2026-12-18: 「把这个谁在用的展开变成宽度够弹出是不是就能避免 UI 跳动」, then 「右侧弹出，像菜单一样」.
  it("谁在用 opens beside the popover like a submenu, to its right: the popover's own content does not change", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    place(100, 452);
    const before = shape();
    const count = popover().querySelectorAll("*:not([hidden])").length;
    await openWho();
    const flyout = whoList();
    expect(popover().contains(flyout)).toBe(false);
    expect(popover().querySelector("[data-quota-who-row]")).toBeNull();
    expect(popover().querySelector("[data-quota-who-summary]")!.getAttribute("aria-expanded")).toBe("true");
    // Nothing was added to or removed from the popover: it keeps its size and place.
    expect(popover().querySelectorAll("*:not([hidden])").length).toBe(count);
    expect(shape()).toBe(before);
    // Placed against the popover's right edge (not the inset row's), level with the row.
    const panel = flyout.closest<HTMLElement>("[data-flyout]")!;
    expect(panel.style.left).toBe("452px");
    expect(panel.style.paddingLeft).toBe("4px");
    expect(panel.querySelector('[role="menu"]')!.className).toContain("w-64");
    expect([...flyout.querySelectorAll("[data-quota-who-row]")].every((r) => r.getAttribute("role") === "menuitem")).toBe(true);
    // Closing it leaves the popover as it was.
    await act(async () => void popover().querySelector<HTMLElement>("[data-quota-who-summary]")!.click());
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(shape()).toBe(before);
  });

  it("谁在用 flips to the popover's left when its right has no room", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(264);
    try {
      await render();
      place(660, 1012);
      await openWho();
      const panel = whoList().closest<HTMLElement>("[data-flyout]")!;
      expect(panel.style.left).toBe(`${660 - 264}px`);
      expect(panel.style.paddingRight).toBe("4px");
    } finally {
      width.mockRestore();
    }
  });

  it("in a window too narrow for either side, 谁在用 opens in place (the fallback) and folds back", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    const innerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 360, configurable: true });
    try {
      await render();
      place(4, 356);
      await act(async () => void popover().querySelector<HTMLElement>("[data-quota-who-summary]")!.click());
      expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
      expect([...popover().querySelectorAll("[data-quota-who-row]")].map((r) => r.getAttribute("data-quota-who-row"))).toEqual(["kai", "sora", "probe", "other", "unattributed"]);
      // Hovering does not open anything in place.
      await act(async () => void popover().querySelector<HTMLElement>("[data-quota-who-fold]")!.click());
      expect(popover().querySelector("[data-quota-who-row]")).toBeNull();
      await act(async () => void popover().querySelector<HTMLElement>("[data-quota-who-anchor]")!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
      expect(popover().querySelector("[data-quota-who-row]")).toBeNull();
      expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    } finally {
      Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
    }
  });

  it("谁在用's keys are a submenu's: Enter / → open it with the first row focused, ↓ moves, ← / Esc go back without closing the popover", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    const summary = popover().querySelector<HTMLElement>("[data-quota-who-summary]")!;
    summary.focus();
    await key(summary, "Enter");
    const rows = () => [...whoList().querySelectorAll<HTMLElement>("[data-quota-who-row]:not(:disabled)")];
    expect(document.activeElement).toBe(rows()[0]);
    await key(rows()[0]!, "ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    await key(rows()[1]!, "Escape");
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.querySelector("[data-popover]")).not.toBeNull();
    expect(document.activeElement).toBe(summary);
    await key(summary, "ArrowRight");
    expect(document.activeElement).toBe(rows()[0]);
    await key(rows()[0]!, "ArrowLeft");
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.activeElement).toBe(summary);
    expect(summary.getAttribute("aria-haspopup")).toBe("menu");
  });

  // Review 9eeb8ea99 P2: hover shows it, and the click that follows must not take it away again.
  it("the click after a hover keeps the list; a second click closes it", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    await pointer(true);
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    expect(summaryRow().getAttribute("aria-expanded")).toBe("true");
    await act(async () => void summaryRow().click());
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    expect(summaryRow().getAttribute("aria-expanded")).toBe("true");
    // Opened on purpose: leaving the row does not close it.
    await pointer(false);
    await wait(320);
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    await act(async () => void summaryRow().click());
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(summaryRow().getAttribute("aria-expanded")).toBe("false");
  });

  it("a hover preview closes when the pointer leaves", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    await pointer(true);
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    await pointer(false);
    await wait(320);
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
  });

  // Review 9eeb8ea99 P2: the keyboard after a hover, a list with nothing to pick, the narrow-window fallback.
  it("→ on a hover preview moves focus into it; Esc goes back to the row and keeps the popover", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    summaryRow().focus();
    await pointer(true);
    expect(document.activeElement).toBe(summaryRow());
    await key(summaryRow(), "ArrowRight");
    const first = whoList().querySelector<HTMLElement>('[data-quota-who-row="kai"]')!;
    expect(document.activeElement).toBe(first);
    await key(first, "Escape");
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.querySelector("[data-popover]")).not.toBeNull();
    expect(document.activeElement).toBe(summaryRow());
    // A hover after that only shows it: focus stays on the row.
    await pointer(false);
    await pointer(true);
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    expect(document.activeElement).toBe(summaryRow());
    // Esc on the row closes the preview, not the popover.
    await key(summaryRow(), "Escape");
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.querySelector("[data-popover]")).not.toBeNull();
  });

  it("with no agent to pick the list itself takes focus, named 谁在用; Esc goes back without closing the popover", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    api.quotaAttribution.mockResolvedValue({ ...attribution, rows: [attribution.rows[3]!], unattributedPercent: null });
    await render();
    summaryRow().focus();
    await key(summaryRow(), "ArrowRight");
    const list = whoList();
    expect(list.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')).toHaveLength(0);
    expect(document.activeElement).toBe(list);
    expect(list.closest('[role="menu"]')!.getAttribute("aria-label")).toBe("quota.who.title");
    await key(list, "Escape");
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.querySelector("[data-popover]")).not.toBeNull();
    expect(document.activeElement).toBe(summaryRow());
  });

  it("in place (narrow window) focus moves to its fold button; ← / Esc fold it back to the row, the popover stays", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    const innerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 360, configurable: true });
    try {
      await render();
      place(4, 356);
      await act(async () => summaryRow().focus());
      // No room for a menu beside it: the row does not announce one.
      expect(summaryRow().getAttribute("aria-haspopup")).toBeNull();
      await key(summaryRow(), "Enter");
      const fold = popover().querySelector<HTMLElement>("[data-quota-who-fold]")!;
      expect(document.activeElement).toBe(fold);
      await key(fold, "Escape");
      expect(popover().querySelector("[data-quota-who-fold]")).toBeNull();
      expect(document.querySelector("[data-popover]")).not.toBeNull();
      expect(document.activeElement).toBe(summaryRow());
      // A click opens it in place as well; the fold button hands focus back.
      await act(async () => void summaryRow().click());
      expect(document.activeElement).toBe(popover().querySelector("[data-quota-who-fold]"));
      await key(popover().querySelector<HTMLElement>('[data-quota-who-row="kai"]')!, "ArrowLeft");
      expect(document.activeElement).toBe(summaryRow());
    } finally {
      Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
    }
  });

  it("the keyboard's list stays when the pointer passes over and leaves", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    summaryRow().focus();
    await key(summaryRow(), "Enter");
    const first = whoList().querySelector<HTMLElement>('[data-quota-who-row="kai"]')!;
    expect(document.activeElement).toBe(first);
    await pointer(true);
    await pointer(false);
    await wait(320);
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    expect(document.activeElement).toBe(first);
  });

  // Review 9eeb8ea99 P3: the popover moves or scrolls under an open list.
  it("the list closes when its row scrolls out of the popover, and when neither side has room any more", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    const row = place(100, 452);
    await openWho();
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    row.mockReturnValue(rect(112, 440, -60, -36));
    await act(async () => void popover().dispatchEvent(new Event("scroll")));
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    // Reopened, then the window narrows so neither side fits.
    row.mockReturnValue(rect(112, 440, 140, 164));
    await openWho();
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(264);
    const innerWidth = window.innerWidth;
    try {
      Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
      await act(async () => {
        window.dispatchEvent(new Event("resize"));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      });
      expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    } finally {
      width.mockRestore();
      Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
    }
  });

  // Review 6563d14b0 P3: the window resizes, and the popover is placed anew only after the resize frame — a move
  // without a size change (no ResizeObserver call). The list follows the popover's style, and closes when no side fits.
  it("the list follows the popover when it is moved after the resize frame, and closes when no side has room", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(264);
    const innerWidth = window.innerWidth;
    const frame = () => act(async () => void (await new Promise((r) => requestAnimationFrame(() => r(null)))));
    const resize = async (w: number) => {
      Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
      await act(async () => void window.dispatchEvent(new Event("resize")));
      await frame();
    };
    const moveTo = async (left: number) => {
      place(left, left + 350);
      await act(async () => {
        popover().style.left = `${left}px`;
        await Promise.resolve();
      });
    };
    try {
      Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
      await render();
      place(525, 875);
      summaryRow().focus();
      await key(summaryRow(), "ArrowRight");
      const panel = () => document.querySelector<HTMLElement>("[data-flyout]");
      expect(panel()!.style.left).toBe(`${525 - 264}px`);
      await resize(925);
      await moveTo(450);
      expect(panel()!.style.left).toBe(`${450 - 264}px`);
      await resize(560);
      await moveTo(85);
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(summaryRow());
    } finally {
      width.mockRestore();
      Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
    }
  });

  // Review 6563d14b0 P3: closed because its row scrolled away, focus goes back to the row without scrolling the popover
  // back up to it; Esc / ← (on purpose) still bring the row into view.
  it("when its row scrolls away the list closes and focus returns without scrolling; Esc returns with scrolling", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    await render();
    const row = place(100, 452);
    const focus = vi.spyOn(summaryRow(), "focus");
    summaryRow().focus();
    await key(summaryRow(), "ArrowRight");
    expect(document.activeElement).toBe(whoList().querySelector('[data-quota-who-row="kai"]'));
    focus.mockClear();
    row.mockReturnValue(rect(112, 440, -60, -36));
    await act(async () => void popover().dispatchEvent(new Event("scroll")));
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.activeElement).toBe(summaryRow());
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    // On purpose: the row is brought into view.
    row.mockReturnValue(rect(112, 440, 140, 164));
    await key(summaryRow(), "ArrowRight");
    focus.mockClear();
    await key(whoList().querySelector('[data-quota-who-row="kai"]')!, "Escape");
    expect(document.activeElement).toBe(summaryRow());
    expect(focus).toHaveBeenCalledWith(undefined);
  });

  it("in a narrow window the row does not announce a menu even before it is focused", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    const innerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 360, configurable: true });
    try {
      // Laid out before the first frame after mount (the popover and its row at the window's width).
      const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        if (this.matches("[data-popover]")) return rect(4, 356);
        if (this.matches("[data-quota-who-anchor]")) return rect(16, 344, 140, 164);
        return rect(0, 0, 0, 0);
      });
      await render();
      await act(async () => void (await new Promise((r) => requestAnimationFrame(() => r(null)))));
      expect(summaryRow().getAttribute("aria-haspopup")).toBeNull();
      rects.mockRestore();
      expect(document.activeElement).not.toBe(summaryRow());
    } finally {
      Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
    }
  });

  it("without quota-attribution: no 谁在用 and no request; without usage-ledger: no forecast", async () => {
    withFeatures(["usage-ledger"]);
    await render();
    expect(popover().querySelector("[data-quota-who]")).toBeNull();
    expect(api.quotaAttribution).not.toHaveBeenCalled();
    expect(popover().querySelectorAll("[data-quota-forecast]")).toHaveLength(2);
    act(() => root.unmount());
    root = createRoot(host);
    clearQuotaHistoryCache();
    api.quotaHistory.mockClear();
    withFeatures([]);
    await render();
    expect(popover().querySelectorAll("[data-quota-forecast]")).toHaveLength(0);
    expect(api.quotaHistory).not.toHaveBeenCalled();
  });

  it("the 快用完 switch sits with the quota prefs and is on by default (owner, 2026-11-17)", async () => {
    withFeatures([]);
    await render();
    await act(async () => void popover().querySelector<HTMLElement>("[data-quota-settings-open]")!.click());
    const toggle = popover().querySelector<HTMLElement>("[data-quota-alert-toggle]")!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});

describe("cutex's forecast wins (review 2026-11-17)", () => {
  it("the attribution answer's forecast replaces the local estimate for that window, in the line and the ring", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    api.quotaAttribution.mockResolvedValue({ ...attribution, forecast: { state: "lasts", percentPerHour: 0, runsOutAt: null } });
    await render();
    const line = popover().querySelector<HTMLElement>('[data-quota-forecast="claude-0"]')!;
    expect(line.dataset.forecastKind).toBe("lasts");
    expect(host.querySelector<HTMLElement>("[data-quota-ring]")!.dataset.tip).toContain(line.dataset.tip!.split("\n")[0]!);
    // The 7d window has no answer from cutex: the local estimate stays.
    expect(popover().querySelector<HTMLElement>('[data-quota-forecast="claude-1"]')!.dataset.forecastKind).toBe("lasts");
  });

  it("an answer about another window (other reset) is not applied", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    api.quotaAttribution.mockResolvedValue({ ...attribution, window: { ...attribution.window, resetAt: gauges[0]!.resetAt! - 5 * H }, forecast: { state: "lasts", percentPerHour: 0, runsOutAt: null } });
    await render();
    expect(popover().querySelector<HTMLElement>('[data-quota-forecast="claude-0"]')!.dataset.forecastKind).toBe("runsOut");
  });

  it("exhausted from cutex reads 已用完", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    api.quotaAttribution.mockResolvedValue({ ...attribution, forecast: { state: "exhausted", percentPerHour: null, runsOutAt: null } });
    await render();
    expect(popover().querySelector<HTMLElement>('[data-quota-forecast="claude-0"]')!.dataset.forecastKind).toBe("empty");
  });

  it("a session on two models is one row (no duplicate keys)", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    api.quotaAttribution.mockResolvedValue({ ...attribution, rows: [{ cutexSessionId: "kai", agentName: "Kai", model: "opus", units: 6, percent: 30 }, { cutexSessionId: "kai", agentName: "Kai", model: "sonnet", units: 4, percent: 20 }, ...attribution.rows.slice(1)] });
    await render();
    await openWho();
    const rows = [...whoList().querySelectorAll<HTMLButtonElement>("[data-quota-who-row]")];
    expect(rows.map((r) => r.dataset.quotaWhoRow)).toEqual(["kai", "sora", "probe", "other", "unattributed"]);
    expect(rows[0]!.textContent).toContain("quota.who.share:50");
    expect(errors.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
    errors.mockRestore();
  });

  it("a remembered cutex forecast older than the latest reading is not shown: the local estimate is (re-review repro)", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    api.quotaAttribution.mockResolvedValue({ ...attribution, forecast: { state: "lasts", percentPerHour: 0, runsOutAt: null } });
    await render();
    const lasts = popover().querySelector<HTMLElement>('[data-quota-forecast="claude-0"]')!;
    expect(lasts.dataset.forecastKind).toBe("lasts");
    // The ring's tip carries the full forecast sentence; the row shows short words and keeps the sentence in its tip.
    const lastsText = lasts.dataset.tip!.split("\n")[0]!;
    expect(host.querySelector<HTMLElement>("[data-quota-ring]")!.dataset.tip).toContain(lastsText);
    // The popover closes; 30 min later the 5h window reads 1% left.
    act(() => root.unmount());
    root = createRoot(host);
    shown.gauges = [{ ...gauges[0]!, remainingPercent: 1, observedAt: NOW + 30 * 60 }, gauges[1]!];
    await act(async () => root.render(h(ProfileQuota, { profile: "claude", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    expect(attributionForecast("local", "claude", shown.gauges[0]!)).toBeNull();
    const tip = host.querySelector<HTMLElement>("[data-quota-ring]")!.dataset.tip!;
    expect(tip).not.toContain(lastsText);
    // The local estimate took its place (1% left: it runs out before the reset).
    expect(tip.split("\n")[1]).toMatch(/runs out/i);
  });

  it("a remembered cutex forecast expires after FORECAST_MAX_AGE even without a newer reading", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    api.quotaAttribution.mockResolvedValue({ ...attribution, forecast: { state: "lasts", percentPerHour: 0, runsOutAt: null } });
    await render();
    const at = Date.now() / 1000;
    expect(attributionForecast("local", "claude", gauges[0]!, at)).toMatchObject({ state: "lasts" });
    expect(attributionForecast("local", "claude", gauges[0]!, at + FORECAST_MAX_AGE + 5)).toBeNull();
  });

  // Re-review 2 (2026-11-18).
  const LASTS = { state: "lasts", percentPerHour: 0, runsOutAt: null } as const;
  const kind = () => popover().querySelector<HTMLElement>('[data-quota-forecast="claude-0"]')!.dataset.forecastKind;
  const rerender = async (next: QuotaGauge[]) => {
    shown.gauges = next;
    await act(async () => root.render(h(ProfileQuota, { profile: "claude", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
  };

  it("popover open, no new reading: at FORECAST_MAX_AGE the cutex forecast goes by itself (nothing else re-renders)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      withFeatures(["usage-ledger", "quota-attribution"]);
      api.quotaAttribution.mockResolvedValue({ ...attribution, forecast: LASTS });
      await render();
      expect(kind()).toBe("lasts");
      await act(async () => void vi.advanceTimersByTime((FORECAST_MAX_AGE + 1) * 1000));
      expect(kind()).toBe("runsOut");
    } finally {
      vi.useRealTimers();
    }
  });

  it("an answer without the host's observedAt is never used (its freshness cannot be shown): the local estimate", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    // The host's clock 1 h behind: its gauge readings carry host times.
    const behind = [{ ...gauges[0]!, observedAt: NOW - 3600 }, gauges[1]!];
    shown.gauges = behind;
    api.quotaAttribution.mockResolvedValue({ ...attribution, window: { ...attribution.window, observedAt: null }, forecast: LASTS });
    await render();
    expect(kind()).not.toBe("lasts");
    await rerender([{ ...behind[0]!, remainingPercent: 1, observedAt: NOW - 1800 }, gauges[1]!]);
    expect(attributionForecast("local", "claude", shown.gauges[0]!)).toBeNull();
  });

  it("a host clock ahead of the gauge's: a newer gauge reading still drops the forecast (tied to the reading it was shown with)", async () => {
    withFeatures(["usage-ledger", "quota-attribution"]);
    // One answer; the read the new reading starts has not come back yet.
    api.quotaAttribution.mockResolvedValueOnce({ ...attribution, window: { ...attribution.window, observedAt: NOW + 3600 }, forecast: LASTS }).mockImplementation(() => new Promise(() => {}));
    await render();
    expect(kind()).toBe("lasts");
    await rerender([{ ...gauges[0]!, remainingPercent: 1, observedAt: NOW + 1800 }, gauges[1]!]);
    expect(attributionForecast("local", "claude", shown.gauges[0]!)).toBeNull();
    expect(kind()).not.toBe("lasts");
  });
});

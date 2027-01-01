// @vitest-environment jsdom
// The composer quota popover (owner 2026-10-28): every gauge a row with its own 「显示圈」/「显示倒计时」
// switches (remembered by name), the old global reset switch gone, and same-reset windows merged into
// one ring until the bottom switch turns merging off.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuotaGauge } from "../src/shared/ipc";

const H = 3600;
const at = (hours: number) => Math.round(Date.now() / 1000 + hours * H);
const win = (id: string, label: string, remaining: number, resetAt: number): QuotaGauge =>
  ({ id, label: "Claude", kind: "window", remainingPercent: remaining, balance: null, resetAt, windowLabel: label, observedAt: Date.now() / 1000, stale: false }) as QuotaGauge;
/** The mock claude profile: 5h, then 7d and Fable 7d resetting together. */
let gauges: QuotaGauge[] = [win("claude-0", "5h", 88, at(3.72)), win("claude-1", "7d", 31, at(48)), win("claude-2", "Fable 7d", 79, at(48))];
const { loadQuota } = vi.hoisted(() => ({ loadQuota: vi.fn(async () => {}) }));

vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useComposerHost: () => "focus",
  useHostQuotas: () => ({ claude: gauges }),
  useHostLoadQuota: () => loadQuota,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ProfileQuota } = await import("../src/renderer/src/components/Composer");
const { getUiPrefs, setUiPref } = await import("../src/renderer/src/lib/prefs");

let host: HTMLDivElement, root: Root;
const render = () => act(async () => root.render(h(ProfileQuota, { profile: "claude", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
const chipRings = () => [...host.querySelectorAll<HTMLElement>("[data-quota-ring]")];
const countdowns = () => [...host.querySelectorAll<HTMLElement>("[data-quota-reset]")];
const openPopover = async () => {
  const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? "").includes("composer.quota.title"))!;
  await act(async () => void trigger.click());
};
/** The display settings sit behind 设置 (owner 2026-12-18: 「设置早就该隐藏了」), not on the popover's face. */
const openSettings = async () => {
  expect(document.querySelector("[data-popover] [data-quota-ring-toggle]")).toBeNull();
  await act(async () => void document.querySelector<HTMLElement>("[data-popover] [data-quota-settings-open]")!.click());
};

beforeEach(() => {
  loadQuota.mockReset().mockResolvedValue(undefined);
  localStorage.clear();
  // The prefs module keeps its state from the previous test: reset the quota prefs through it.
  setUiPref("quotaGauges", {});
  setUiPref("quotaResetDefault", true);
  setUiPref("quotaMerge", true);
  gauges = [win("claude-0", "5h", 88, at(3.72)), win("claude-1", "7d", 31, at(48)), win("claude-2", "Fable 7d", 79, at(48))];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("composer quota popover", () => {
  it("stays open across animation frames, quota polling/rerenders and timeline auto-scroll on the same trigger", async () => {
    vi.useFakeTimers();
    const timeline = document.createElement("div");
    document.body.append(timeline);
    try {
      await render();
      const trigger = host.querySelector("button");
      await openPopover();
      const popover = document.querySelector("[data-popover]");
      expect(popover).not.toBeNull();
      expect(popover!.querySelectorAll("[data-quota-row]")).toHaveLength(3);
      expect(loadQuota).toHaveBeenCalledExactlyOnceWith("claude");
      const originalArc = chipRings()[0]!.querySelector("[stroke-dasharray]")!.getAttribute("stroke-dasharray");

      const frame = vi.fn();
      requestAnimationFrame(frame);
      await act(async () => { await vi.advanceTimersByTimeAsync(32); });
      expect(frame).toHaveBeenCalledOnce();
      expect(document.querySelector("[data-popover]")).toBe(popover);

      // A new quota snapshot arrives on the regular poll, without replacing the chip.
      loadQuota.mockImplementationOnce(async () => {
        gauges = [win("claude-0", "5h", 42, at(3.72)), ...gauges.slice(1)];
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      await render();
      expect(loadQuota).toHaveBeenCalledTimes(2);
      expect(chipRings()[0]!.querySelector("[stroke-dasharray]")!.getAttribute("stroke-dasharray")).not.toBe(originalArc);
      expect(host.querySelector("button")).toBe(trigger);
      expect(document.querySelector("[data-popover]")).toBe(popover);

      // Timeline follow-output is programmatic and unrelated to the composer anchor.
      await act(async () => {
        timeline.scrollTop = 500;
        timeline.dispatchEvent(new Event("scroll"));
      });
      expect(document.querySelector("[data-popover]")).toBe(popover);
      await act(async () => { await vi.advanceTimersByTimeAsync(32); });
      expect(document.querySelector("[data-popover]")).toBe(popover);
      expect(host.querySelector("button")).toBe(trigger);
    } finally { timeline.remove(); }
  });

  it.each(["outside click", "Escape"])("dismisses the actual quota popover on %s", async (action) => {
    await render();
    const trigger = host.querySelector("button");
    await openPopover();
    expect(document.querySelector("[data-quota-row]")).not.toBeNull();
    await act(async () => {
      if (action === "outside click") document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector("[data-popover]")).toBeNull();
    expect(host.querySelector("button")).toBe(trigger);
  });

  it("merges same-reset windows into one ring; the hover lists both and their shared reset", async () => {
    await render();
    expect(chipRings().map((r) => r.dataset.quotaRing)).toEqual(["claude-0", "claude-1"]);
    expect(chipRings()[1]!.dataset.merged).toBe("");
    expect(chipRings()[1]!.dataset.tip).toContain("Claude · 7d");
    expect(chipRings()[1]!.dataset.tip).toContain("Claude · Fable 7d");
    expect(chipRings()[1]!.dataset.tip).toContain("composer.quota.mergedResets");
    expect(countdowns()).toHaveLength(2);
  });

  it.each(["remaining", "used"] as const)("keeps both model values visible when 7d windows share the same reset (%s)", async (view) => {
    setUiPref("quotaView", view);
    const reset = at(106);
    gauges = [win("claude-0", "5h", 92, at(1.93)), win("claude-1", "7d", 57, reset), win("claude-2", "Fable 7d", 100, reset)];
    await render();
    expect(chipRings()).toHaveLength(2);
    const weekly = chipRings().find((ring) => ring.dataset.merged !== undefined)!;
    const arcs = [...weekly.querySelectorAll<SVGCircleElement>("circle[stroke-dasharray]")];
    expect(arcs).toHaveLength(2);
    expect(new Set(arcs.map((arc) => arc.getAttribute("r"))).size).toBe(2);
    const fills = arcs.map((arc) => Number(arc.getAttribute("stroke-dasharray")!.split(" ")[0]) / (2 * Math.PI * Number(arc.getAttribute("r"))));
    expect(fills[0]).toBeCloseTo(view === "remaining" ? 0.57 : 0.43);
    expect(fills[1]).toBeCloseTo(view === "remaining" ? 1 : 0);
    expect(weekly.dataset.tip).toContain("Claude · 7d");
    expect(weekly.dataset.tip).toContain("Claude · Fable 7d");
  });

  it("one row per gauge with its own ring / countdown switches (behind 设置); the old global switch is gone", async () => {
    await render();
    await openPopover();
    await openSettings();
    const rows = [...document.querySelectorAll<HTMLElement>("[data-quota-ring-toggle]")];
    expect(rows.map((b) => b.dataset.quotaRingToggle)).toEqual(["claude-0", "claude-1", "claude-2"]);
    expect([...document.querySelectorAll<HTMLElement>("[data-quota-reset-toggle]")]).toHaveLength(3);
    expect(document.querySelector("[data-popover]")!.textContent).not.toContain("composer.quota.showReset");
    expect(document.querySelector('[data-quota-merge-toggle][role="switch"]')).not.toBeNull();
    // 返回 brings the quota back.
    await act(async () => void document.querySelector<HTMLElement>("[data-quota-settings-back]")!.click());
    expect(document.querySelectorAll("[data-popover] [data-quota-row]")).toHaveLength(3);
  });

  it("turning a gauge's ring off hides it (remembered by name, all Profiles)", async () => {
    await render();
    await openPopover();
    await openSettings();
    await act(async () => void document.querySelector<HTMLElement>('[data-quota-ring-toggle="claude-0"]')!.click());
    expect(chipRings().map((r) => r.dataset.quotaRing)).toEqual(["claude-1"]);
    expect(getUiPrefs().quotaGauges["Claude 5h"]).toEqual({ ring: false });
  });

  it("a hidden gauge under 15 % left shows temporarily in red, and hides again when it recovers", async () => {
    setUiPref("quotaGauges", { "Claude 5h": { ring: false } });
    gauges = [win("claude-0", "5h", 9, at(3.72)), ...gauges.slice(1)];
    await render();
    expect(chipRings().map((r) => r.dataset.quotaRing)).toEqual(["claude-0", "claude-1"]); // back, drawn by fillColor red

    gauges = [win("claude-0", "5h", 40, at(3.72)), ...gauges.slice(1)];
    await render();
    expect(chipRings().map((r) => r.dataset.quotaRing)).toEqual(["claude-1"]); // recovered → hidden again
  });

  it("turning a gauge's countdown off hides only its own; the old global default seeds the rest", async () => {
    setUiPref("quotaResetDefault", false);
    await render();
    expect(countdowns()).toHaveLength(0);
    await openPopover();
    await openSettings();
    await act(async () => void document.querySelector<HTMLElement>('[data-quota-reset-toggle="claude-1"]')!.click());
    expect(countdowns()).toHaveLength(1); // the merged ring's one countdown (a member said yes)
    expect(getUiPrefs().quotaGauges["Claude 7d"]).toEqual({ reset: true });
  });

  // Owner 2026-12-12 (DESIGN.md): every window bar carries the even-pace triangle and short ticks cutting the window into
  // its units (5h: 6, 7d: 8). Owner 2026-12-18, picking direction A: 「别把刻度线又删掉了」 — the redesign must keep both.
  it("every window bar in the popover keeps the even-pace triangle and the window ticks", async () => {
    await render();
    await openPopover();
    const rows = [...document.querySelectorAll<HTMLElement>("[data-popover] [data-quota-row]")];
    expect(rows.map((r) => r.dataset.quotaRow)).toEqual(["claude-0", "claude-1", "claude-2"]);
    const ticks = rows.map((r) => r.querySelector<HTMLElement>('[role="meter"] [data-quota-ticks]'));
    expect(ticks.map((t) => t?.querySelectorAll("[data-quota-tick]").length)).toEqual([6, 8, 8]);
    for (const r of rows) expect(r.querySelector('[role="meter"] [data-quota-even-pace]')).not.toBeNull();
    // …and readable on the quiet bar in dark too (review dc9763c7c P3: at 45 % the inner ticks were 1.4:1 on #2c2c2e).
    for (const t of ticks) for (const tick of t!.querySelectorAll<HTMLElement>("[data-quota-tick]")) expect(tick.className).toMatch(/\bopacity-70\b/);
  });

  // Owner 2026-12-21: the bars have colour again (direction A's neutral grey is gone) — accent when nothing warns.
  it("the popover's bars are coloured, never the neutral grey", async () => {
    await render();
    await openPopover();
    const fills = [...document.querySelectorAll<HTMLElement>("[data-popover] [data-quota-row] [data-gauge-fill]")].map((f) => f.style.background);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) {
      expect(fill).not.toMatch(/color-mix\(in oklab, var\(--fg\)/);
      expect(["var(--accent)", "var(--warn)", "var(--danger)"]).toContain(fill);
    }
  });

  it("gauge names stay whole: the popover widens to its rows (capped), labels wrap instead of truncating", async () => {
    await render();
    await openPopover();
    const label = document.querySelector<HTMLElement>('[data-quota-label="claude-2"]')!;
    expect(label.textContent).toBe("Claude · Fable 7d");
    expect(label.dataset.tip).toBe("Claude · Fable 7d");
    expect(label.className).not.toMatch(/\btruncate\b/);
    expect(label.className).toMatch(/\bline-clamp-2\b/);
    const popover = label.closest<HTMLElement>("[data-popover]")!;
    expect(popover.className).toMatch(/\bw-max\b/);
    expect(popover.className).toContain("max-w-[min(28rem,calc(100vw-2rem))]");
    expect(popover.className).not.toMatch(/(^|\s)w-72(\s|$)/);
    // Popover's fitViewport writes an inline min / max width that beats these classes: the panel holds both bounds
    // itself (review dc9763c7c P3: a long account or gauge name reached ~860 px).
    const panel = popover.querySelector<HTMLElement>("[data-quota-panel]")!;
    expect(panel.className).toContain("min-w-[min(344px,calc(100vw-40px))]");
    expect(panel.className).toContain("max-w-[min(calc(28rem-0.5rem),calc(100vw-40px))]");
  });

  it("the merged-reset caption sits above its first row with a gap, not over it (review dc9763c7c P2)", async () => {
    await render();
    await openPopover();
    const caption = document.querySelector<HTMLElement>("[data-popover] [data-quota-merged] [data-quota-merged-caption]")!;
    expect(caption.className).toMatch(/(^|\s)mb-1(\s|$)/);
    expect(caption.className).not.toMatch(/(^|\s)-m[by]?-/);
    // The rows' own 12 px rhythm is a sibling layer, so it does not add to (or fight) the caption's gap.
    expect(caption.parentElement!.className).not.toMatch(/\bspace-y-/);
    expect(caption.nextElementSibling!.className).toMatch(/\bspace-y-3\b/);
  });

  it("an error code with no spaces wraps inside the row instead of widening the popover (review dc9763c7c P3)", async () => {
    gauges = [{ ...gauges[0]!, error: "upstream_quota_endpoint_returned_unexpected_status_code_503_service_unavailable_retry_later" }, gauges[1]!, gauges[2]!];
    await render();
    await openPopover();
    const error = document.querySelector<HTMLElement>('[data-popover] [data-quota-row="claude-0"] [data-quota-error]')!;
    expect(error.textContent).toContain("upstream_quota_endpoint");
    expect(error.className).toContain("[overflow-wrap:anywhere]");
  });

  it("the merge switch under 设置 turns merging off", async () => {
    await render();
    await openPopover();
    await openSettings();
    const merge = document.querySelector<HTMLElement>("[data-quota-merge-toggle]")!;
    await act(async () => void merge.click());
    expect(chipRings().map((r) => r.dataset.quotaRing)).toEqual(["claude-0", "claude-1", "claude-2"]);
    expect(chipRings()[1]!.dataset.merged).toBeUndefined();
  });
});

// Cross-review of the press-feedback branch (night-review 2026-11-18): the ↻'s waiting state was one flag for the
// component, so after switching Profile while the old Profile's refresh ran, refreshing the new one sent nothing.
// It is per host + Profile now (lib/usePending key).
describe("↻ while another Profile's refresh still runs", () => {
  it("switching Profile: the new Profile's refresh is sent and not shown as waiting for the old one", async () => {
    let finish!: () => void;
    const oldRequest = new Promise<void>((resolve) => (finish = resolve));
    loadQuota.mockImplementation((...args: unknown[]) => (args[0] === "claude" && args[1] === true ? oldRequest : Promise.resolve()));
    await render();
    await openPopover();
    const refresh = () => document.querySelector<HTMLButtonElement>('button[aria-label="composer.quota.refresh"]')!;
    act(() => refresh().click());
    expect(loadQuota).toHaveBeenCalledWith("claude", true);
    expect(refresh().getAttribute("aria-busy")).toBe("true");
    // A repeat for the same Profile while it runs is still ignored.
    act(() => refresh().click());
    expect(loadQuota.mock.calls.filter((args) => (args as unknown[])[1] === true)).toEqual([["claude", true]]);
    await act(async () => root.render(h(ProfileQuota, { profile: "other-profile", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
    expect(refresh().getAttribute("aria-busy")).toBeNull();
    act(() => refresh().click());
    const forced = loadQuota.mock.calls.filter((args) => (args as unknown[])[1] === true);
    await act(async () => finish());
    expect(forced).toEqual([["claude", true], ["other-profile", true]]);
  });
});

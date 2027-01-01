// @vitest-environment jsdom
// Owner 2026-11-24: the composer quota popover must not jump while its parts load.
// - 额度重置券 line: there from the start (正在读取重置券…), then 没有重置券 / 重置券 N 张 · 用一张 / 读不到重置券 / why
//   the account has none, in the same one-line place (Claude and Codex alike). An account already known to have none
//   when the card opens gets no line, as before.
// - 谁在用: while it is read, the answer's shape (title, bar, the top rows); a reopened card starts from the last answer.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuotaGauge } from "../src/shared/ipc";
import type { QuotaAttribution } from "../src/shared/quotaAttribution";
import { creditToUse, type ResetCredit, type ResetCreditsView } from "../src/shared/resetCredits";

const NOW = Math.round(Date.now() / 1000);
const gauge = (id: string, label: string): QuotaGauge =>
  ({ id, label: "Claude", kind: "window", remainingPercent: 40, balance: null, resetAt: NOW + 3600, windowLabel: label, observedAt: NOW, stale: false }) as QuotaGauge;
const attribution: QuotaAttribution = {
  window: { label: "5h", startAt: NOW - 7200, resetAt: NOW + 3600, usedPercent: 60, observedAt: NOW },
  calibration: { unitsPerPercent: 1000, windows: 9, confidence: "high" },
  rows: [
    { cutexSessionId: "kai", agentName: "Kai", units: 10, percent: 30, running: true },
    { cutexSessionId: "sora", agentName: "Sora", units: 6, percent: 20 },
  ],
  unattributedPercent: 10,
};
const view = (over: Partial<ResetCreditsView>): ResetCreditsView => ({
  profile: { id: "p", name: "p" }, provider: "codex", supported: true, unsupportedReason: null, availableCount: 0, credits: [], detailsComplete: true, fetchedAt: NOW, error: null, ...over,
});

const shown = vi.hoisted(() => ({ gauges: [] as QuotaGauge[] }));
const api = vi.hoisted(() => ({ quotaHistory: vi.fn(), quotaAttribution: vi.fn(), profileResetCredits: vi.fn() }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key), locale: "zh-CN" }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
// A stable snapshot (useSyncExternalStore): the time the file loaded until a test moves it.
const clock = vi.hoisted(() => ({ now: 0, base: Date.now(), subs: new Set<() => void>() }));
vi.mock("../src/renderer/src/lib/time", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await importOriginal<object>()),
    useClock: () => useSyncExternalStore((tick: () => void) => { clock.subs.add(tick); return () => void clock.subs.delete(tick); }, () => clock.now || clock.base),
  };
});
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useComposerHost: () => "local",
  // One account per reset-credit read (their cache is module state): each shows the same gauges.
  useHostQuotas: () => Object.fromEntries(["claude", "claude-b", "cr-1", "cr-2", "cr-3", "cr-4", "cr-5", "cr-6", "cr-7", "cr-8", "cr-9", "cr-10", "cr-11", "cr-12"].map((k) => [k, shown.gauges])),
  useHostLoadQuota: () => async () => {},
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ProfileQuota } = await import("../src/renderer/src/components/Composer");
const { ResetCreditsLine, ResetOfferSection, resetLineState } = await import("../src/renderer/src/components/ResetCredits");
const { WhoUses } = await import("../src/renderer/src/components/QuotaInsight");
const { useApp } = await import("../src/renderer/src/store");
const { clearQuotaHistoryCache } = await import("../src/renderer/src/lib/quotaForecast");
const { clearAttributionCache, TOP_AGENTS } = await import("../src/renderer/src/lib/quotaAttribution");

let host: HTMLDivElement, root: Root;
const deferred = <T,>() => {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));
let n = 0;
/** A fresh profile name per read (the reset-credit cache is module state, kept 60 s). */
const fresh = () => `p${++n}`;
const line = () => host.querySelector<HTMLElement>('[data-testid="reset-credits-line"]');
const renderLine = (profile: string) => act(async () => root.render(h(ResetCreditsLine, { hostId: "local", profile, afterReset() {} })));

beforeEach(() => {
  shown.gauges = [gauge("claude-0", "5h"), gauge("claude-1", "7d")];
  clearQuotaHistoryCache();
  clearAttributionCache();
  api.quotaHistory.mockReset().mockResolvedValue({ from: "", to: "", profile: "claude", snapshots: [] });
  api.quotaAttribution.mockReset().mockResolvedValue(attribution);
  api.profileResetCredits.mockReset();
  useApp.setState({ hosts: { active: "local" } as never, features: new Set(["quota-attribution", "profile-reset-credits"]), openAgent: vi.fn() } as never);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("额度重置券 line: one place from the start", () => {
  it("states", () => {
    expect(resetLineState(undefined, null)).toBe("loading");
    expect(resetLineState(undefined, "boom")).toBe("error");
    expect(resetLineState(null, null)).toBe("unsupported");
    expect(resetLineState(view({ supported: false, unsupportedReason: "apiKey" }), null)).toBe("unsupported");
    expect(resetLineState(view({}), null)).toBe("ready");
  });

  it.each([
    ["none (Codex)", view({ provider: "codex", availableCount: 0 }), "resets.none", false],
    ["coupons (Claude)", view({ provider: "claude", availableCount: 2, credits: [{ id: "c1", title: null, description: null, status: "available", grantedAt: null, expiresAt: null, resetsLeft: 1 }] }), "resets.count:2", true],
    ["found to have none while open", view({ supported: false, unsupportedReason: "apiKey" }), "resets.unsupported.apiKey", false],
  ])("loading → %s: the same one-line row, text replaced in place", async (_name, answer, text, use) => {
    const read = deferred<ResetCreditsView>();
    api.profileResetCredits.mockReturnValue(read.promise);
    await renderLine(fresh());
    const before = line()!;
    expect(before.dataset.resetState).toBe("loading");
    expect(before.textContent).toBe("resets.loading");
    expect(before.getAttribute("aria-busy")).toBe("true");
    const row = before.querySelector(".h-6")!;
    await act(async () => read.resolve(answer));
    expect(line()).toBe(before);
    expect(before.querySelector(".h-6")).toBe(row);
    expect(before.textContent).toContain(text);
    expect(!!before.querySelector('[data-testid="reset-credit-use"]')).toBe(use);
    // The 用一张 button sits inside the fixed-height row.
    if (use) expect(row.contains(before.querySelector('[data-testid="reset-credit-use"]'))).toBe(true);
  });

  it("a first read that fails says 读不到重置券 (not loading forever), with the reason on hover", async () => {
    api.profileResetCredits.mockRejectedValue(new Error("503 upstream"));
    await renderLine(fresh());
    await flush();
    expect(line()!.dataset.resetState).toBe("error");
    expect(line()!.textContent).toBe("resets.unknown");
    // The app's tooltip (data-tip), not the native title (UI guard).
    expect(line()!.querySelector<HTMLElement>("[data-reset-credits-text]")!.dataset.tip).toBe("503 upstream");
  });

  it("an account already known to have none when the card opens: no line (as before)", async () => {
    const profile = fresh();
    api.profileResetCredits.mockResolvedValue(view({ supported: false, unsupportedReason: "apiKey" }));
    await renderLine(profile);
    await flush();
    expect(line()).not.toBeNull(); // learned while open: kept
    act(() => root.unmount());
    root = createRoot(host);
    await renderLine(profile);
    expect(line()).toBeNull();
  });

  it("in the popover it is there at once, before the read answers", async () => {
    api.profileResetCredits.mockReturnValue(new Promise(() => {}));
    await act(async () => root.render(h(ProfileQuota, { profile: "claude", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
    const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? b.title ?? "").includes("composer.quota.title"))!;
    await act(async () => void trigger.click());
    const popover = document.querySelector<HTMLElement>("[data-popover]")!;
    expect(popover.querySelector('[data-testid="reset-credits-line"]')?.getAttribute("data-reset-state")).toBe("loading");
  });

  // Owner 2026-12-18 (direction A): 「额度券给我留出来」 — 重置券 keeps its own place on the popover's face, 没有重置券
  // included; it is not one of the display settings behind 设置.
  it("重置券 stays on the popover's face, with no credit too, and not behind 设置", async () => {
    // Another account than the test above: that one left a read that never answers in the module cache.
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 0, credits: [] }));
    await act(async () => root.render(h(ProfileQuota, { profile: "claude-b", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
    const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? b.title ?? "").includes("composer.quota.title"))!;
    await act(async () => void trigger.click());
    await flush();
    const popover = document.querySelector<HTMLElement>("[data-popover]")!;
    const credits = popover.querySelector<HTMLElement>('[data-quota-panel="quota"] [data-testid="reset-credits-line"]')!;
    expect(credits.getAttribute("data-reset-state")).toBe("ready");
    expect(credits.textContent).toContain("resets.none");
    await act(async () => void popover.querySelector<HTMLElement>("[data-quota-settings-open]")!.click());
    expect(popover.querySelector('[data-quota-settings] [data-testid="reset-credits-line"]')).toBeNull();
  });
});

describe("谁在用: no growth when the answer lands", () => {
  it("loading has the answer's shape: title, bar and the top rows at the rows' height", () => {
    act(() => root.render(h(WhoUses, { attribution: undefined, onOpenAgent() {} })));
    const loading = host.querySelector<HTMLElement>('[data-quota-who="loading"]')!;
    const rows = loading.querySelectorAll("[data-quota-who-placeholder]");
    expect(rows).toHaveLength(TOP_AGENTS);
    for (const r of rows) expect(r.className).toContain("h-5");
    expect(loading.className).toContain("space-y-1.5");
  });

  it("a reopened card starts from the last answer (no loading shape again)", async () => {
    const openCard = async () => {
      await act(async () => root.render(h(ProfileQuota, { profile: "claude", rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
      const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? b.title ?? "").includes("composer.quota.title"))!;
      await act(async () => void trigger.click());
    };
    api.profileResetCredits.mockReturnValue(new Promise(() => {}));
    await openCard();
    await flush();
    expect(document.querySelector('[data-popover] [data-quota-who=""]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    const later = deferred<QuotaAttribution>();
    api.quotaAttribution.mockReturnValue(later.promise);
    await openCard();
    // The new read is still out: the remembered answer shows, not the loading shape.
    expect(document.querySelector('[data-popover] [data-quota-who="loading"]')).toBeNull();
    // The popover's 谁在用 is one folded line (direction A); the remembered answer is behind it.
    await act(async () => void document.querySelector<HTMLElement>("[data-popover] [data-quota-who-summary]")!.click());
    expect(document.querySelector('[data-popover] [data-quota-who-row="kai"]')).not.toBeNull();
    await act(async () => later.resolve(attribution));
  });
});

// Owner 2026-12-18 on 「额度券」: 「要展开明细」「到期时间肯定要写」 — the 重置券 line opens each credit's detail beside the
// popover as 「谁在用」 does (components/SideList).
describe("重置券 detail beside the popover", () => {
  const H = 3600;
  const credit = (id: string, over: Partial<ResetCredit>): ResetCredit => ({ id, title: null, description: null, status: "available", grantedAt: NOW - 86400, expiresAt: null, resetsLeft: 1, ...over });
  const openPopover = async (profile: string) => {
    await act(async () => root.render(h(ProfileQuota, { profile, rateLimits: null, rateLimitsAt: null, sessionId: null, busy: false })));
    const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? "").includes("composer.quota.title"))!;
    await act(async () => void trigger.click());
    await flush();
    return document.querySelector<HTMLElement>("[data-popover]")!;
  };
  const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));

  it("lists every credit beside the popover, soonest first: name, source, uses, local expiry and time left; soon ones stand out", async () => {
    api.profileResetCredits.mockResolvedValue(view({
      availableCount: 3,
      credits: [
        credit("later", { title: "Claude Max 补偿", description: "12 月服务中断补偿", expiresAt: NOW + 9 * 86400, resetsLeft: 2, resetsTotal: 3 }),
        credit("forever", {}),
        credit("soon", { title: "Codex", expiresAt: NOW + 10 * H }),
      ],
    }));
    const popover = await openPopover("cr-1");
    const line = popover.querySelector<HTMLElement>('[data-testid="reset-credits-line"]')!;
    // The line: the first expiry and how long it has left, standing out (within two days); a menu beside.
    expect(line.textContent).toContain("resets.countExpiring:3,");
    expect(line.textContent).toContain("resets.leftIn:10h 0m");
    expect(line.hasAttribute("data-reset-soon")).toBe(true);
    expect(line.querySelector("[data-reset-credits-text]")!.className).toContain("text-warn-text");
    const summary = line.querySelector<HTMLElement>("[data-reset-credits-summary]")!;
    expect(summary.getAttribute("aria-haspopup")).toBe("menu");
    expect(line.querySelector('[data-testid="reset-credit-use"]')).not.toBeNull();
    await act(async () => void summary.click());
    const flyout = document.querySelector<HTMLElement>("[data-reset-credits-flyout]")!;
    expect(popover.contains(flyout)).toBe(false);
    expect(flyout.closest('[role="menu"]')!.getAttribute("aria-label")).toBe("resets.title");
    const rows = [...flyout.querySelectorAll<HTMLElement>("[data-reset-credit]")];
    expect(rows.map((r) => r.dataset.resetCredit)).toEqual(["soon", "later", "forever"]);
    // Soon: its expiry in warn; local date + time and time left.
    expect(rows[0]!.hasAttribute("data-reset-credit-soon")).toBe(true);
    const soonExpiry = rows[0]!.querySelector<HTMLElement>("[data-reset-credit-expiry]")!;
    expect(soonExpiry.className).toContain("text-warn-text");
    expect(soonExpiry.textContent).toMatch(/^resets\.expires:.+ · resets\.leftIn:10h 0m$/);
    // Later: its source, uses of total, not standing out.
    expect(rows[1]!.textContent).toContain("Claude Max 补偿");
    expect(rows[1]!.querySelector("[data-reset-credit-source]")!.textContent).toBe("12 月服务中断补偿");
    expect(rows[1]!.textContent).toContain("resets.usesOf:2,3");
    expect(rows[1]!.hasAttribute("data-reset-credit-soon")).toBe(false);
    expect(rows[1]!.querySelector("[data-reset-credit-expiry]")!.textContent).toContain("resets.leftIn:9d 0h");
    // No title, no expiry.
    expect(rows[2]!.textContent).toContain("resets.creditTitle");
    expect(rows[2]!.querySelector("[data-reset-credit-expiry]")!.textContent).toBe("resets.noExpiry");
    // Figures, not actions; when it was granted is on hover.
    for (const r of rows) expect(r.getAttribute("aria-disabled")).toBe("true");
    expect(rows[0]!.dataset.tip).toMatch(/^resets\.granted:/);
  });

  it("one list beside the popover at a time: opening 重置券 closes 谁在用 and back", async () => {
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 1, credits: [credit("a", { expiresAt: NOW + 3 * 86400 })] }));
    const popover = await openPopover("cr-6");
    await flush();
    const who = popover.querySelector<HTMLElement>("[data-quota-who-summary]")!;
    const credits = popover.querySelector<HTMLElement>("[data-reset-credits-summary]")!;
    await act(async () => void who.click());
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    await act(async () => void credits.click());
    expect(document.querySelector("[data-reset-credits-flyout]")).not.toBeNull();
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(who.getAttribute("aria-expanded")).toBe("false");
    await act(async () => void who.click());
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    expect(document.querySelector("[data-reset-credits-flyout]")).toBeNull();
  });

  // Review 31faeac72 P2: the time left ran on the popover's re-renders only; past its expiry a credit still read
  // 「还剩 15m」 and stayed the one 用一张 picks. Now: its own clock, expired ones leave, one read again at the expiry.
  it("counts down on its own clock; a credit past its expiry leaves the detail and the pick, and the account is read again once", async () => {
    // Only the shared clock moves (Date.now stays): the line and detail must follow the clock they subscribe to.
    const start = NOW * 1000;
    const at = (ms: number) => act(async () => {
      clock.now = ms;
      for (const tick of clock.subs) tick();
    });
    try {
      const both = view({ availableCount: 2, credits: [credit("first", { expiresAt: NOW + 15 * 60 }), credit("second", { expiresAt: NOW + 48 * H + 60 })] });
      // The read at the expiry has not answered yet: the clock alone takes the expired credit out.
      api.profileResetCredits.mockResolvedValueOnce(both).mockReturnValueOnce(new Promise(() => {}));
      const popover = await openPopover("cr-7");
      const line = () => popover.querySelector<HTMLElement>('[data-testid="reset-credits-line"]')!;
      const rows = () => [...document.querySelectorAll<HTMLElement>("[data-reset-credits-flyout] [data-reset-credit]")];
      await act(async () => void line().querySelector<HTMLElement>("[data-reset-credits-summary]")!.click());
      expect(line().querySelector("[data-reset-credits-left]")!.textContent).toBe("· resets.leftIn:15m");
      expect(rows().map((r) => r.dataset.resetCredit)).toEqual(["first", "second"]);
      expect(rows()[1]!.hasAttribute("data-reset-credit-soon")).toBe(false);
      await at(start + 3 * 60_000);
      expect(line().querySelector("[data-reset-credits-left]")!.textContent).toBe("· resets.leftIn:12m");
      expect(rows()[0]!.querySelector("[data-reset-credit-expiry]")!.textContent).toContain("resets.leftIn:12m");
      // 48 h 1 m → 47 h 58 m: now within two days.
      expect(rows()[1]!.hasAttribute("data-reset-credit-soon")).toBe(true);
      expect(api.profileResetCredits).toHaveBeenCalledTimes(1);
      await at(start + 16 * 60_000);
      await flush();
      expect(rows().map((r) => r.dataset.resetCredit)).toEqual(["second"]);
      expect(line().querySelector("[data-reset-credits-left]")!.textContent).toBe("· resets.leftIn:1d 23h");
      expect(creditToUse(both, start + 16 * 60_000)).toBe("second");
      expect(api.profileResetCredits).toHaveBeenCalledTimes(2);
      expect(api.profileResetCredits.mock.calls[1]).toEqual(["cr-7", true]);
      // Once per expiry point, however often the clock ticks after it.
      await at(start + 17 * 60_000);
      await flush();
      expect(api.profileResetCredits).toHaveBeenCalledTimes(2);
    } finally {
      clock.now = 0;
    }
  });

  it("with every listed credit expired there is nothing to use until the account is read again", async () => {
    try {
      api.profileResetCredits.mockResolvedValueOnce(view({ availableCount: 1, credits: [credit("only", { expiresAt: NOW + 60 })] })).mockReturnValueOnce(new Promise(() => {}));
      const popover = await openPopover("cr-8");
      expect(popover.querySelector('[data-testid="reset-credit-use"]')).not.toBeNull();
      await act(async () => {
        clock.now = NOW * 1000 + 2 * 60_000;
        for (const tick of clock.subs) tick();
      });
      expect(popover.querySelector('[data-testid="reset-credit-use"]')).toBeNull();
    } finally {
      clock.now = 0;
    }
  });

  // Review 31faeac72 P2: the keyboard in 谁在用, the pointer passing over 重置券.
  // Review 6cd527efa: the exhausted strip says an upper bound as one (「最多 N 张 · 待刷新」), not 「有 N 张」.
  it("the exhausted strip keeps 待刷新 when a listed credit has expired and some are not listed", async () => {
    const profile = fresh();
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 4, detailsComplete: false, credits: [credit("gone", { expiresAt: NOW - 60 }), credit("b", { expiresAt: NOW + 3 * 86400 })] }));
    await act(async () => root.render(h(ResetOfferSection, { hostId: "local", profile, afterReset() {} })));
    await flush();
    expect(host.querySelector('[data-testid="reset-offer"]')!.textContent).toContain("resets.offerPending:3");
    const sure = fresh();
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 2, credits: [credit("gone", { expiresAt: NOW - 60 }), credit("b", { expiresAt: NOW + 3 * 86400 })] }));
    await act(async () => root.render(h(ResetOfferSection, { hostId: "local", profile: sure, afterReset() {} })));
    await flush();
    expect(host.querySelector('[data-testid="reset-offer"]')!.textContent).toContain("resets.offer:1");
  });

  // Review a014f1e87 P2: the read at an expiry failed (the old view kept): the summary still counted the expired credit, a
  // capped list turned it into an unlisted one, and the next credit's expiry never read again.
  describe("re-reads at an expiry that fail", () => {
    const start = NOW * 1000;
    const at = (ms: number) => act(async () => {
      clock.now = ms;
      for (const tick of clock.subs) tick();
    });
    const summary = (popover: HTMLElement) => popover.querySelector<HTMLElement>('[data-reset-credits-text] > span')!.textContent;
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-reset-credits-flyout] [data-reset-credit]")].map((r) => r.dataset.resetCredit);
    const unlisted = () => document.querySelector<HTMLElement>("[data-reset-credits-flyout] [data-reset-credits-unlisted]")?.textContent ?? null;
    const open = (popover: HTMLElement) => act(async () => void popover.querySelector<HTMLElement>("[data-reset-credits-summary]")!.click());
    const a = () => credit("a", { expiresAt: NOW + 60 });
    const b = () => credit("b", { expiresAt: NOW + 600 });

    it("A and B listed: A's expiry takes it off the count; B's expiry still reads again", async () => {
      try {
        api.profileResetCredits.mockResolvedValueOnce(view({ availableCount: 2, credits: [a(), b()] })).mockRejectedValue(new Error("503 upstream"));
        const popover = await openPopover("cr-10");
        await open(popover);
        expect(summary(popover)).toMatch(/^resets.countExpiring:2,/);
        await at(start + 90_000);
        await flush();
        expect(api.profileResetCredits).toHaveBeenCalledTimes(2);
        expect(summary(popover)).toMatch(/^resets.countExpiring:1,/);
        expect(rows()).toEqual(["b"]);
        await at(start + 660_000);
        await flush();
        expect(api.profileResetCredits).toHaveBeenCalledTimes(3);
        expect(api.profileResetCredits.mock.calls[2]).toEqual(["cr-10", true]);
        expect(summary(popover)).toBe("resets.none");
        expect(popover.querySelector('[data-testid="reset-credit-use"]')).toBeNull();
      } finally {
        clock.now = 0;
      }
    });

    it("only A listed: past its expiry the line says there is none (not 1 张), with nothing to use", async () => {
      try {
        api.profileResetCredits.mockResolvedValueOnce(view({ availableCount: 1, credits: [a()] })).mockRejectedValue(new Error("503 upstream"));
        const popover = await openPopover("cr-11");
        expect(summary(popover)).toMatch(/^resets.countExpiring:1,/);
        await at(start + 90_000);
        await flush();
        expect(summary(popover)).toBe("resets.none");
        expect(popover.querySelector('[data-testid="reset-credit-use"]')).toBeNull();
      } finally {
        clock.now = 0;
      }
    });

    it("3 counted, A and B listed: an expired credit never becomes an unlisted one; the count awaits a read", async () => {
      try {
        api.profileResetCredits.mockResolvedValueOnce(view({ availableCount: 3, detailsComplete: false, credits: [a(), b()] })).mockRejectedValue(new Error("503 upstream"));
        const popover = await openPopover("cr-12");
        await open(popover);
        expect(unlisted()).toBe("resets.more:1");
        await at(start + 90_000);
        await flush();
        expect(rows()).toEqual(["b"]);
        expect(unlisted()).toBe("resets.more:1");
        expect(summary(popover)).toBe("resets.countPending:2");
        await at(start + 660_000);
        await flush();
        expect(api.profileResetCredits).toHaveBeenCalledTimes(3);
        expect(rows()).toEqual([]);
        expect(unlisted()).toBe("resets.more:1");
        expect(summary(popover)).toBe("resets.countPending:1");
      } finally {
        clock.now = 0;
      }
    });
  });

  it("the pointer passing over 重置券 leaves the keyboard's 谁在用 list and focus; a click there still switches", async () => {
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 1, credits: [credit("a", { expiresAt: NOW + 3 * 86400 })] }));
    const popover = await openPopover("cr-9");
    await flush();
    const who = popover.querySelector<HTMLElement>("[data-quota-who-summary]")!;
    who.focus();
    await key(who, "ArrowRight");
    const kai = document.querySelector<HTMLElement>('[data-quota-who-flyout] [data-quota-who-row="kai"]')!;
    expect(document.activeElement).toBe(kai);
    await act(async () => void popover.querySelector<HTMLElement>("[data-reset-credits-anchor]")!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
    expect(document.querySelector("[data-quota-who-flyout]")).not.toBeNull();
    expect(document.querySelector("[data-reset-credits-flyout]")).toBeNull();
    expect(document.activeElement).toBe(kai);
    await key(kai, "Escape");
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
    expect(document.querySelector("[data-popover]")).not.toBeNull();
    expect(document.activeElement).toBe(who);
    // On purpose (a click) it switches.
    await key(who, "ArrowRight");
    await act(async () => void popover.querySelector<HTMLElement>("[data-reset-credits-summary]")!.click());
    expect(document.querySelector("[data-reset-credits-flyout]")).not.toBeNull();
    expect(document.querySelector("[data-quota-who-flyout]")).toBeNull();
  });

  it("says how many are not listed when cutex only knows the count", async () => {
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 4, detailsComplete: false, credits: [credit("one", { expiresAt: NOW + 5 * 86400 })] }));
    const popover = await openPopover("cr-2");
    const line = popover.querySelector<HTMLElement>('[data-testid="reset-credits-line"]')!;
    expect(line.hasAttribute("data-reset-soon")).toBe(false);
    await act(async () => void line.querySelector<HTMLElement>("[data-reset-credits-summary]")!.click());
    expect(document.querySelector("[data-reset-credits-unlisted]")!.textContent).toBe("resets.more:3");
  });

  it("with no credit there is nothing to open: no menu row, no chevron", async () => {
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 0, credits: [] }));
    const popover = await openPopover("cr-3");
    const line = popover.querySelector<HTMLElement>('[data-testid="reset-credits-line"]')!;
    expect(line.textContent).toContain("resets.none");
    expect(line.querySelector("[data-reset-credits-summary]")).toBeNull();
    expect(line.querySelector("[aria-haspopup]")).toBeNull();
    expect(line.querySelector('[data-testid="reset-credit-use"]')).toBeNull();
  });

  it("keys as a submenu's: → opens it with focus on the list, Esc goes back without closing the popover", async () => {
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 1, credits: [credit("a", { expiresAt: NOW + 3 * 86400 })] }));
    const popover = await openPopover("cr-4");
    const summary = popover.querySelector<HTMLElement>("[data-reset-credits-summary]")!;
    summary.focus();
    await key(summary, "ArrowRight");
    const flyout = document.querySelector<HTMLElement>("[data-reset-credits-flyout]")!;
    // Nothing to pick in it: the list itself takes focus.
    expect(document.activeElement).toBe(flyout);
    await key(flyout, "Escape");
    expect(document.querySelector("[data-reset-credits-flyout]")).toBeNull();
    expect(document.querySelector("[data-popover]")).not.toBeNull();
    expect(document.activeElement).toBe(summary);
  });

  it("in a window too narrow for either side it opens in place, focus on its fold button; Esc folds it back", async () => {
    api.profileResetCredits.mockResolvedValue(view({ availableCount: 1, credits: [credit("a", { expiresAt: NOW + 3 * 86400 })] }));
    const innerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 360, configurable: true });
    try {
      const popover = await openPopover("cr-5");
      vi.spyOn(popover, "getBoundingClientRect").mockReturnValue({ left: 4, right: 356, top: 40, bottom: 640, width: 352, height: 600, x: 4, y: 40, toJSON() {} } as DOMRect);
      await act(async () => void popover.querySelector<HTMLElement>("[data-reset-credits-summary]")!.click());
      expect(document.querySelector("[data-reset-credits-flyout]")).toBeNull();
      const inline = popover.querySelector<HTMLElement>("[data-reset-credits-inline]")!;
      expect(inline.querySelector('[data-reset-credit="a"]')).not.toBeNull();
      const fold = inline.querySelector<HTMLElement>("[data-reset-credits-fold]")!;
      expect(document.activeElement).toBe(fold);
      await key(fold, "Escape");
      expect(popover.querySelector("[data-reset-credits-inline]")).toBeNull();
      expect(document.querySelector("[data-popover]")).not.toBeNull();
      const summary = popover.querySelector<HTMLElement>("[data-reset-credits-summary]")!;
      expect(document.activeElement).toBe(summary);
      // Review 31faeac72 P2: open in place, the row says so, and a second click folds it.
      await act(async () => void summary.click());
      expect(popover.querySelector("[data-reset-credits-inline]")).not.toBeNull();
      expect(summary.getAttribute("aria-expanded")).toBe("true");
      await act(async () => void summary.click());
      expect(popover.querySelector("[data-reset-credits-inline]")).toBeNull();
      expect(summary.getAttribute("aria-expanded")).toBe("false");
      // Open in place, then the window widens: opening it again shows it beside only, not both.
      await act(async () => void summary.click());
      Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
      vi.spyOn(popover, "getBoundingClientRect").mockReturnValue({ left: 500, right: 852, top: 40, bottom: 640, width: 352, height: 600, x: 500, y: 40, toJSON() {} } as DOMRect);
      vi.spyOn(popover.querySelector<HTMLElement>("[data-reset-credits-anchor]")!, "getBoundingClientRect").mockReturnValue({ left: 512, right: 840, top: 600, bottom: 624, width: 328, height: 24, x: 512, y: 600, toJSON() {} } as DOMRect);
      summary.focus();
      await key(summary, "ArrowRight");
      expect(document.querySelector("[data-reset-credits-flyout]")).not.toBeNull();
      expect(popover.querySelector("[data-reset-credits-inline]")).toBeNull();
      expect(summary.getAttribute("aria-expanded")).toBe("true");
    } finally {
      Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
    }
  });
});

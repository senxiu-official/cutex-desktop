// @vitest-environment jsdom
// 额度守卫 (cutex quota-guard after the 12-29 repair): the view parser (placing / releasePending / setBySession,
// keepalive off unless cutex says true; cutex says true by default since 12-29), the renderer cache (a write wins over a read that started before it; an API-key account's
// 409 marks the agent), the 规则 › 额度守卫 panel's states, and the guard words in a pause hint.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fx = vi.hoisted(() => ({
  quotaGuards: vi.fn(async (_sessionId?: string): Promise<unknown[] | null> => []),
  changeQuotaGuard: vi.fn(async (_sessionId: string, _change: unknown): Promise<unknown> => ({ ok: false, error: { code: "x", message: "" } })),
}));
const api = vi.hoisted(() => new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : key === "quotaGuards" ? fx.quotaGuards : key === "changeQuotaGuard" ? fx.changeQuotaGuard : () => Promise.resolve(null)) }));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { QuotaGuardPanel } from "../src/renderer/src/components/QuotaGuardPanel";
import {
  changeQuotaGuard, guardClock, keepaliveOffText, unsupportedText, loadQuotaGuard, maintenanceLayerOf, quotaGuardUnsupportedKey, resetQuotaGuardCache,
  useQuotaGuardCache, useQuotaGuardUnsupported,
} from "../src/renderer/src/lib/quotaGuard";
import { agentPauseHint } from "../src/renderer/src/lib/agentPausePresentation";
import { en, zhCN } from "../src/renderer/src/lib/quotaGuardMessages";
import {
  isQuotaGuardPause, parseQuotaGuardView, quotaGuardChangeOf, quotaGuardHolds, QUOTA_GUARD_CHANGED_EVENT,
  type QuotaGuardTrip, type QuotaGuardView,
} from "../src/shared/quotaGuard";
import type { AgentPause } from "../src/shared/agentPause";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
const soon = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

function trip(state: QuotaGuardTrip["state"], extra: Partial<QuotaGuardTrip> = {}): QuotaGuardTrip {
  return {
    state, pauseId: "quota-guard:t1", usedPercent: 98.4, threshold: 98, resetAt: soon(90), trippedAt: soon(-10), resumeAt: soon(91),
    keepalives: 0, estimatedCacheReadTokens: 0, lastKeepaliveAt: null, cacheFreshAt: null, keepaliveOff: null, keepaliveFailures: 0,
    releasePending: null, ...extra,
  };
}
function view(extra: Partial<QuotaGuardView> = {}): QuotaGuardView {
  return {
    cutexSessionId: "m", enabled: true, usedPercent: 98, keepalive: false, stopSubagents: true, setBy: "owner", setBySession: null,
    setAt: soon(-60), note: null, accountId: "default", supported: true, unsupportedReason: null,
    window: { usedPercent: 61.5, resetAt: soon(90), observedAt: soon(-1), source: "runtime", current: true }, trip: null, last: null, ...extra,
  };
}

describe("quota guard view (shared)", () => {
  it("parses placing, releasePending, keepaliveFailures and setBySession; keepalive is off unless cutex says true", () => {
    const v = parseQuotaGuardView({
      cutexSessionId: "m", enabled: true, setBy: "director", setBySession: "boss",
      trip: { state: "placing", pauseId: "quota-guard:a", keepaliveFailures: 2, releasePending: "resumeNow", keepaliveOff: "failed: timeout" },
    })!;
    expect(v.keepalive).toBe(false);
    expect(v.stopSubagents).toBe(true);
    expect(v.setBySession).toBe("boss");
    expect(v.trip).toMatchObject({ state: "placing", keepaliveFailures: 2, releasePending: "resumeNow", keepaliveOff: "failed: timeout" });
    expect(parseQuotaGuardView({ cutexSessionId: "m", enabled: true, keepalive: true })!.keepalive).toBe(true);
    expect(parseQuotaGuardView({ cutexSessionId: "m", enabled: true, trip: { state: "placing", pauseId: "p", releasePending: "later" } })!.trip!.releasePending).toBeNull();
    expect(parseQuotaGuardView({ cutexSessionId: "m", enabled: true, trip: { state: "tripped", pauseId: "p" } })!.trip).toBeNull();
    expect(parseQuotaGuardView({ cutexSessionId: "m" })).toBeNull();
  });

  it("supported: false only when cutex says so (older cutex does not send it), with its reason", () => {
    expect(parseQuotaGuardView({ cutexSessionId: "m", enabled: false })).toMatchObject({ supported: true, unsupportedReason: null });
    expect(parseQuotaGuardView({ cutexSessionId: "m", enabled: false, supported: false, unsupportedReason: "no_five_hour_window" }))
      .toMatchObject({ supported: false, unsupportedReason: "no_five_hour_window" });
    expect(parseQuotaGuardView({ cutexSessionId: "m", enabled: false, supported: true, unsupportedReason: "api_key" })!.unsupportedReason).toBeNull();
  });

  it("says why the guard does not apply and gives other reasons a safe fallback", () => {
    expect(unsupportedText("api_key", t as never)).toBe("quotaGuard.unsupported");
    expect(unsupportedText(null, t as never)).toBe("quotaGuard.unsupported");
    expect(unsupportedText("no_five_hour_window", t as never)).toBe("quotaGuard.unsupportedNoWindow");
    expect(unsupportedText("weekly_only", t as never)).toBe("quotaGuard.unsupportedOther(code=weekly_only)");
    expect(unsupportedText("not applicable/secret", t as never)).toBe("quotaGuard.unsupportedUnknown");
  });

  it("English times carry their preposition: at 14:30, tomorrow at, on MM-DD at; Chinese unchanged", () => {
    const now = new Date(2026, 11, 29, 9, 0).getTime();
    const local = (d: number, h: number) => new Date(2026, 11, 29 + d, h, 30).toISOString();
    expect(guardClock(local(0, 14), now, "en")).toBe("at 14:30");
    expect(guardClock(local(1, 5), now, "en-AU")).toBe("tomorrow at 05:30");
    expect(guardClock(local(2, 5), now, "en")).toBe("on 12-31 at 05:30");
    expect(guardClock(local(1, 5), now, "zh-CN")).toBe("明天 05:30");
    expect(guardClock(null, now, "en")).toBe("");
  });

  it("a placing trip holds like a paused one; an overridden one does not", () => {
    expect(quotaGuardHolds(trip("placing"))).toBe(true);
    expect(quotaGuardHolds(trip("paused"))).toBe(true);
    expect(quotaGuardHolds(trip("overridden"))).toBe(false);
    expect(quotaGuardHolds(null)).toBe(false);
  });

  it("a guard pause is an owner pause with the reserved prefix and no session", () => {
    expect(isQuotaGuardPause({ by: "owner", pauseId: "quota-guard:x" })).toBe(true);
    expect(isQuotaGuardPause({ by: "owner", pauseId: "quota-guard:x", byCutexSessionId: "boss" })).toBe(false);
    expect(isQuotaGuardPause({ by: "director", pauseId: "quota-guard:x" })).toBe(false);
    expect(isQuotaGuardPause({ by: "owner", pauseId: "owner:x" })).toBe(false);
  });

  it("reads the changed event only for its own method and a view of the same agent", () => {
    const quotaGuard = { cutexSessionId: "m", enabled: true };
    expect(quotaGuardChangeOf({ cutex: { method: QUOTA_GUARD_CHANGED_EVENT, params: { cutexSessionId: "m", reason: "tripped", quotaGuard } } })?.reason).toBe("tripped");
    expect(quotaGuardChangeOf({ cutex: { method: QUOTA_GUARD_CHANGED_EVENT, params: { cutexSessionId: "n", quotaGuard } } })).toBeNull();
    expect(quotaGuardChangeOf({ cutex: { method: "cutex/other", params: { cutexSessionId: "m", quotaGuard } } })).toBeNull();
  });
});

describe("quota guard cache", () => {
  beforeEach(() => resetQuotaGuardCache());
  afterEach(() => { fx.quotaGuards.mockReset(); fx.changeQuotaGuard.mockReset(); });

  it("keeps a write over a read that started before it", async () => {
    let answer!: (v: unknown[]) => void;
    fx.quotaGuards.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const host = "h";
    const reading = loadQuotaGuard(host, "m");
    fx.changeQuotaGuard.mockResolvedValueOnce({ ok: true, view: view({ usedPercent: 96 }) });
    expect(await changeQuotaGuard(host, "m", { action: "set", patch: { usedPercent: 96 } })).toBe(true);
    answer([view({ usedPercent: 90 })]);
    await reading;
    expect(useQuotaGuardCache.getState().byKey[`${host}|m`]?.usedPercent).toBe(96);
  });

  it("an API-key account's refusal marks the agent unsupported and says why", async () => {
    const notify = vi.spyOn(useApp.getState(), "notify");
    fx.changeQuotaGuard.mockResolvedValueOnce({ ok: false, error: { code: "quota_guard_unsupported", message: "api key" } });
    expect(await changeQuotaGuard("h", "m", { action: "set", patch: {} })).toBe(false);
    expect(useQuotaGuardUnsupported.getState().keys[quotaGuardUnsupportedKey("h", "m")]).toBe(true);
    expect(String(notify.mock.calls.at(-1)?.[0])).toContain("5-hour window");
    // The view is read again, so the panel can say which case it is.
    expect(fx.quotaGuards).toHaveBeenCalled();
    notify.mockRestore();
  });

  it("reports a known refusal and a lost reply without showing their raw error details", async () => {
    const notify = vi.spyOn(useApp.getState(), "notify");
    fx.changeQuotaGuard.mockResolvedValueOnce({ ok: false, error: { code: "quota_guard_self", message: "PRIVATE-FIXTURE" } });
    expect(await changeQuotaGuard("h", "m", { action: "clear" })).toBe(false);
    expect(notify.mock.calls.at(-1)?.[0]).toMatch(/your own quota guard|自己的额度守卫/);
    fx.changeQuotaGuard.mockResolvedValueOnce({ ok: false, error: { code: "new_guard_policy", message: "PRIVATE-FIXTURE" } });
    expect(await changeQuotaGuard("h", "m", { action: "clear" })).toBe(false);
    expect(notify.mock.calls.at(-1)?.[0]).toMatch(/Unknown reason \(new_guard_policy\)|原因未知（new_guard_policy）/);
    fx.changeQuotaGuard.mockRejectedValueOnce(new Error("PRIVATE-FIXTURE"));
    expect(await changeQuotaGuard("h", "m", { action: "clear" })).toBe(false);
    expect(notify.mock.calls.at(-1)?.[0]).toMatch(/could not be confirmed|结果未确认/);
    expect(JSON.stringify(notify.mock.calls)).not.toContain("PRIVATE-FIXTURE");
    notify.mockRestore();
  });

  it("says why keepalives stopped; repeated failures carry their reason; an unknown code stays visible", () => {
    expect(keepaliveOffText("failed: control request timeout", t)).toBe("quotaGuard.keepaliveOff.failed(reason=control request timeout)");
    expect(keepaliveOffText("failed", t)).toBe("quotaGuard.keepaliveOff.failed(reason=?)");
    expect(keepaliveOffText("ttl_5m", t)).toBe("quotaGuard.keepaliveOff.ttl_5m");
    expect(keepaliveOffText("weird", t)).toBe("unknownCode.with(words=quotaGuard.keepaliveOff.other,code=weird)");
  });

  it("finds a maintenance pause stacked under the current one", () => {
    const pause = { cutexSessionId: "m", phase: "paused", by: "owner", pauseId: "quota-guard:t1" } as AgentPause;
    const resource = { pauseReasons: [{ kind: "agent", pauseId: "quota-guard:t1" }, { kind: "maintenance", pauseId: "maintenance:r361", requestedAt: "2026-12-29T00:00:00Z" }] };
    expect(maintenanceLayerOf(resource, pause)).toEqual({ pauseId: "maintenance:r361", requestedAt: "2026-12-29T00:00:00Z" });
    expect(maintenanceLayerOf({ pauseReasons: [{ kind: "agent", pauseId: "quota-guard:t1" }] }, pause)).toBeNull();
    expect(maintenanceLayerOf(resource, null)).toBeNull();
  });
});

describe("guard words in a pause hint", () => {
  const pause = { cutexSessionId: "m", phase: "paused", by: "owner", pauseId: "quota-guard:t1", requestedAt: "2026-12-29T00:00:00Z" } as AgentPause;
  it("lists the guard lines (with a maintenance pause under it) instead of 由系统暂停", () => {
    const hint = agentPauseHint(pause, t as never, "zh-CN", Date.now(), null, undefined, ["额度守卫暂停，将于 11:34 恢复", "维护期间暂停"]);
    expect(hint.split("\n").slice(1)).toEqual(["额度守卫暂停，将于 11:34 恢复", "维护期间暂停"]);
    expect(hint).not.toContain("agentPause.bySystem");
  });
  it("without the guard's view yet: resumes when the window resets", () => {
    expect(agentPauseHint(pause, t as never, "zh-CN", Date.now()).split("\n").at(-1)).toBe("quotaGuard.pause.lineUnknown");
  });
});

describe("规则 › 额度守卫 panel", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    resetQuotaGuardCache();
    localStorage.setItem("cutex-desktop.locale", "zh-CN");
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    fx.changeQuotaGuard.mockReset();
  });
  const render = (v: QuotaGuardView, hostId = "h") => act(() => root.render(h(I18nProvider, null, h(QuotaGuardPanel, { hostId, sessionId: "m", view: v }))));
  const status = () => host.querySelector("[data-quota-guard-status]")!.getAttribute("data-quota-guard-status");
  const lines = () => [...host.querySelectorAll("[data-quota-guard-line]")].map((e) => e.getAttribute("data-quota-guard-line"));
  const resume = () => host.querySelector("[data-testid='quota-guard-resume']");

  it("off: 未开启 with the window; the threshold explains why it is disabled; no 立即恢复", () => {
    render(view({ enabled: false, setBy: null }));
    expect(status()).toBe("off");
    expect(lines()).toEqual(["off", "window"]);
    expect(host.querySelector("[data-testid='quota-guard-threshold']")!.getAttribute("data-disabled-reason")).toBeTruthy();
    expect(resume()).toBeNull();
  });

  it("keepalive is on by default once the guard is on (Director 12-29): cutex's off view shows it on, enabling sends no keepalive, the (i) says so", async () => {
    fx.changeQuotaGuard.mockResolvedValue({ ok: true, view: view({ keepalive: true }) });
    render(view({ enabled: false, setBy: null, keepalive: true }));
    const keepalive = host.querySelector("[data-testid='quota-guard-keepalive']")!;
    const control = keepalive.matches("[aria-checked]") ? keepalive : keepalive.querySelector("[aria-checked]")!;
    expect(control.getAttribute("aria-checked")).toBe("true");
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-testid='quota-guard-enable']")!.click(); });
    expect(fx.changeQuotaGuard.mock.calls[0]![1]).toEqual({ action: "set", patch: {} });
    expect(zhCN["quotaGuard.keepaliveInfo"]).toContain("打开守卫后默认开启");
    expect(zhCN["quotaGuard.keepaliveInfo"]).not.toContain("默认关闭");
    expect(en["quotaGuard.keepaliveInfo"]).toContain("On by default once the guard is on");
  });

  it("watching: 已开启，未触发, the window and who set it last", () => {
    render(view());
    expect(status()).toBe("watching");
    expect(lines()).toEqual(["watching", "window", "setBy"]);
    expect(host.querySelector("[data-quota-guard-line='setBy']")!.textContent).toBe("最近由你设置");
  });

  it("set by a Director the sidebar does not know: says a Director set it", () => {
    render(view({ setBy: "director", setBySession: "cutex.unknown-boss" }));
    expect(host.querySelector("[data-quota-guard-line='setBy']")!.textContent).toContain("主管");
  });

  it("paused and placing: the trip, the resume time and 立即恢复", () => {
    for (const state of ["paused", "placing"] as const) {
      render(view({ trip: trip(state) }));
      expect(status()).toBe("paused");
      expect(lines()).toEqual(["paused", "resume", "setBy"]);
      expect(resume()).not.toBeNull();
    }
  });

  it("keepalives on: their count; stopped after failures: the reason", () => {
    render(view({ keepalive: true, trip: trip("paused", { keepalives: 3 }) }));
    expect(host.querySelector("[data-quota-guard-line='keepalive']")!.textContent).toContain("3");
    render(view({ keepalive: true, trip: trip("paused", { keepaliveOff: "failed: timeout", keepaliveFailures: 3 }) }));
    expect(host.querySelector("[data-quota-guard-line='keepalive']")!.textContent).toContain("timeout");
  });

  it("overridden: 你已接管 until the window resets; no 立即恢复", () => {
    render(view({ trip: trip("overridden") }));
    expect(status()).toBe("overridden");
    expect(lines().slice(0, 2)).toEqual(["overridden", "until"]);
    expect(resume()).toBeNull();
  });

  it("a release on its way: says so first and hides 立即恢复", () => {
    render(view({ trip: trip("paused", { releasePending: "resumeNow" }) }));
    expect(status()).toBe("release");
    expect(lines()[0]).toBe("release");
    expect(resume()).toBeNull();
  });

  it("not applicable (API key / a plan without a 5-hour window): 不适用 and why, the switch disabled before any click; an enabled guard can still be turned off", () => {
    const toggle = () => host.querySelector<HTMLButtonElement>("[data-testid='quota-guard-enable']")!;
    render(view({ enabled: false, setBy: null, supported: false, unsupportedReason: "api_key" }));
    expect(toggle().disabled).toBe(true);
    expect(host.innerHTML).toContain("API key");
    expect(status()).toBe("unsupported");
    render(view({ enabled: false, setBy: null, supported: false, unsupportedReason: "no_five_hour_window" }));
    expect(toggle().disabled).toBe(true);
    expect(lines()).toEqual(["unsupported", "unsupportedReason"]);
    expect(host.querySelector("[data-quota-guard-line='unsupported']")!.textContent).toBe("不适用");
    expect(host.querySelector("[data-quota-guard-line='unsupportedReason']")!.textContent).toContain("Ultra");
    render(view({ enabled: false, setBy: null, supported: false, unsupportedReason: "weekly_only" }));
    expect(host.querySelector("[data-quota-guard-line='unsupportedReason']")!.textContent).toContain("（weekly_only）");
    // On already (the plan changed after it was turned on): says so, and it can be turned off.
    render(view({ supported: false, unsupportedReason: "no_five_hour_window" }));
    expect(status()).toBe("unsupported");
    expect(toggle().disabled).toBe(false);
  });

  it("set by the Director: the owner submitting the same threshold is sent, so the guard becomes the owner's (review P2-1)", async () => {
    fx.changeQuotaGuard.mockResolvedValue({ ok: true, view: view() });
    const input = () => host.querySelector<HTMLInputElement>("[data-testid='quota-guard-threshold'] input")!;
    const enter = () => act(() => { input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    render(view({ setBy: "director", setBySession: "cutex.boss" }));
    await enter();
    expect(fx.changeQuotaGuard).toHaveBeenCalledTimes(1);
    expect(fx.changeQuotaGuard.mock.calls[0]![1]).toEqual({ action: "set", patch: { usedPercent: 98 } });
    // Typing the same value and leaving the field sends it too.
    render(view({ setBy: "director", setBySession: "cutex.boss" }));
    await act(async () => {
      const el = input();
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "98");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input().blur(); });
    expect(fx.changeQuotaGuard).toHaveBeenCalledTimes(2);
    // Already the owner's: an unchanged value is not written again; leaving the field untouched sends nothing.
    render(view());
    await enter();
    await act(async () => { input().focus(); input().blur(); });
    expect(fx.changeQuotaGuard).toHaveBeenCalledTimes(2);
  });

  it("Esc after typing puts the value back and is not a confirmation: leaving the field sends nothing (review P3-1)", async () => {
    fx.changeQuotaGuard.mockResolvedValue({ ok: true, view: view() });
    const input = () => host.querySelector<HTMLInputElement>("[data-testid='quota-guard-threshold'] input")!;
    render(view({ setBy: "director", setBySession: "cutex.boss", usedPercent: 96 }));
    await act(async () => {
      const el = input();
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "95");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(input().value).toBe("96");
    await act(async () => { input().blur(); });
    expect(fx.changeQuotaGuard).not.toHaveBeenCalled();
  });

  it("not applicable: the sub-controls give its reason, not 先开启额度守卫 (review P3-2)", () => {
    render(view({ enabled: false, setBy: null, supported: false, unsupportedReason: "no_five_hour_window" }));
    const reasons = ["quota-guard-threshold", "quota-guard-keepalive", "quota-guard-subagents"].map((id) => {
      const el = host.querySelector(`[data-testid='${id}']`)!;
      return el.getAttribute("data-disabled-reason") ?? el.closest("[data-disabled-reason]")?.getAttribute("data-disabled-reason") ?? host.querySelector(`[data-testid='${id}'] ~ *`)?.textContent ?? "";
    });
    expect(reasons[0]).toContain("Ultra");
    expect(host.innerHTML).not.toContain("先开启额度守卫");
    render(view({ enabled: false, setBy: null }));
    expect(host.innerHTML).toContain("先开启额度守卫");
  });

  it("an agent cutex refused (API key): the switch is disabled and says why", async () => {
    useQuotaGuardUnsupported.setState({ keys: { [quotaGuardUnsupportedKey("h", "m")]: true } });
    render(view({ enabled: false, setBy: null }));
    const toggle = host.querySelector<HTMLButtonElement>("[data-testid='quota-guard-enable']")!;
    expect(toggle.disabled).toBe(true);
    expect(host.innerHTML).toContain("API key");
  });
});

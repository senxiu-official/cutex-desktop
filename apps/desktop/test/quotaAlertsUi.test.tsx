// @vitest-environment jsdom
// 额度提醒发送方式 (cutex profile-quota-alert-mode-v1, owner 2026-12-15), renderer side:
// - Settings › Profile › 发给智能体的额度提醒: three choices, the host's mode chosen; a change writes it; a newer mode shows its raw
//   code with nothing chosen; offline shows its code and nothing to change;
// - 本周期提醒 beside each window, only in 手动开启（本周期） mode on a host that offers it: on shows until when; a write carries the
//   cycle read; without a reset time it cannot be turned on and says why; a changed cycle reads again and says so; the
//   Profiles of a shared pool are read again after a change; a quota reading reads them again too;
// - the window controls follow the 额度提醒 module switch (off: nothing shows, nothing is read; before the host starts: on);
// - each window is named like its line in 用量 › 额度 ("5 小时", "Fable · 7 天").
import { StrictMode, act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let catalog: Record<string, string> = {};
const fill = (text: string, vars?: Record<string, unknown>) =>
  text.replace(/{{(agent|agents|director|Director)}}/g, (_all, w: string) => (catalog["quota-alerts.mode.off"] === "不发送" ? ({ agent: "智能体", agents: "智能体", director: "主管", Director: "主管" } as Record<string, string>)[w]! : w.toLowerCase() === "director" ? "Director" : "agents"))
    .replace(/\{(\w+)\}/g, (all, name: string) => (vars && name in vars ? String(vars[name]) : all));

const fx = vi.hoisted(() => ({
  listeners: new Map<string, (e: unknown) => void>(),
  calls: [] as unknown[][],
  mode: "off" as string,
  states: new Map<string, unknown>(),
  writeResult: null as unknown,
  features: new Set<string>(["profile-quota-alert-mode-v1"]),
  connected: true,
  toasts: [] as string[],
  /** The next call of a key (mode, setMode, profile:<p>, arm:<window>) answers only when released; its answer is taken at the call. */
  holds: new Map<string, Promise<void>>(),
  /** A Profile read answered with this instead (once). */
  readFail: new Map<string, unknown>(),
  host: null as null | { on: boolean; listeners: Set<() => void>; isEnabled(id: string): boolean; subscribe(fn: () => void): () => void },
}));
vi.mock("../src/renderer/src/modules/app", async (original) => ({ ...(await original<object>()), startedAppModules: () => fx.host }));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
  bridge: { on: (ch: string, fn: (e: unknown) => void) => (fx.listeners.set(ch, fn), () => {}) },
}));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => {
    const later = async <T,>(key: string, value: T): Promise<T> => {
      const held = fx.holds.get(key);
      fx.holds.delete(key);
      if (held) await held;
      return value;
    };
    const fail = (profile: string) => {
      const r = fx.readFail.get(profile);
      fx.readFail.delete(profile);
      return r;
    };
    return {
      quotaAlertMode: async () => (fx.calls.push(["mode"]), later("mode", { ok: true, value: fx.mode })),
      setQuotaAlertMode: async (mode: string) => (fx.calls.push(["setMode", mode]), (fx.mode = mode), later("setMode", { ok: true, value: mode })),
      profileQuotaAlerts: async (profile: string) => (fx.calls.push(["profile", profile]), later(`profile:${profile}`, fail(profile) ?? { ok: true, value: { mode: fx.mode, ...(fx.states.get(profile) as object) } })),
      setProfileQuotaAlert: async (profile: string, patch: { windowId: string }) => (fx.calls.push(["arm", profile, patch]), later(`arm:${patch.windowId}`, fx.writeResult ?? { ok: true, value: { mode: fx.mode, ...(fx.states.get(profile) as object) } })),
    };
  },
}));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({ ...(await original<object>()), useTargetHostId: () => "local", useTargetFeatures: () => fx.features }));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostData: () => ({ daemon: { kind: fx.connected ? "connected" : "offline" }, features: fx.features }) }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: (text: string) => fx.toasts.push(text) }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => fill(catalog[key] ?? key, vars), locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => true, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));

const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { zhCN: moduleZh } = await import("../src/renderer/src/modules/quota-alerts/i18n");
const { en: moduleEn } = await import("../src/renderer/src/modules/quota-alerts/i18n.en");
const { QuotaAlertModeSection } = await import("../src/renderer/src/modules/quota-alerts/ModeSection");
const { QuotaAlertArmList } = await import("../src/renderer/src/components/QuotaAlertArm");
const { useQuotaAlertsStore } = await import("../src/renderer/src/lib/quotaAlerts");
const { observedClock } = await import("../src/renderer/src/lib/quota");
const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
const ZH = { ...zhCN, ...moduleZh } as Record<string, string>;
const EN = { ...en, ...moduleEn } as Record<string, string>;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const soon = Math.floor(Date.now() / 1000) + 3 * 3600;
const later = Math.floor(Date.now() / 1000) + 48 * 3600;
const gauge = (id: string, windowLabel: string, resetAt: number | null) => ({ id, label: "Claude", kind: "window" as const, remainingPercent: 50, balance: null, resetAt, windowLabel, observedAt: null, stale: false });
const GAUGES = [gauge("claude-0", "5h", soon), gauge("claude-1", "7d", later), gauge("claude-2", "Fable 7d", later), { ...gauge("bal", "", null), kind: "balance" as const }];
const WINDOWS = { windows: [{ id: "claude-0", resetAt: soon, armed: true }, { id: "claude-1", resetAt: later, armed: false }, { id: "claude-2", resetAt: null, armed: false }] };

describe("额度提醒", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.calls = [];
    fx.toasts = [];
    fx.mode = "off";
    fx.states.clear();
    fx.writeResult = null;
    fx.connected = true;
    fx.features = new Set(["profile-quota-alert-mode-v1"]);
    fx.host = null;
    fx.holds.clear();
    fx.readFail.clear();
    useQuotaAlertsStore.setState({ modes: {}, profiles: {}, busy: {} });
    catalog = ZH;
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const radios = () => [...node.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  const arm = (id: string) => node.querySelector<HTMLButtonElement>(`[data-quota-alert-arm="${id}"]`);

  it("the mode: three choices with the host's chosen; a change writes it; (i) says only the alerts to agents change", async () => {
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    expect(radios().map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([["始终发送", "false"], ["手动开启（本周期）", "false"], ["不发送", "true"]]);
    expect(node.textContent).toContain("发给智能体的额度提醒");
    expect(ZH["quota-alerts.info"]).toContain("用量面板");
    await act(async () => radios()[1]!.click());
    await flush();
    expect(fx.calls).toContainEqual(["setMode", "thisCycle"]);
    expect(radios()[1]!.getAttribute("aria-checked")).toBe("true");
    expect(node.querySelector("[data-quota-alert-mode]")!.textContent).toBe(fill(ZH["quota-alerts.where"]!));
  });

  it("a mode this version does not know shows its code with nothing chosen; offline shows its code and nothing to change", async () => {
    fx.mode = "digest";
    catalog = EN;
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    expect(radios().filter((r) => r.getAttribute("aria-checked") === "true")).toEqual([]);
    expect(node.querySelector("[data-quota-alert-mode]")!.textContent).toBe("Currently another mode (digest)");
    await act(async () => root.unmount());
    root = createRoot(node);
    fx.connected = false;
    await act(async () => root.render(h(QuotaAlertModeSection)));
    expect(node.querySelector("[data-quota-alert-mode]")!.textContent).toBe("Status unknown (offline)");
    expect(radios()).toEqual([]);
  });

  it("本周期提醒 only in thisCycle mode on a host that offers it", async () => {
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
    fx.mode = "always";
    useQuotaAlertsStore.setState({ modes: {}, profiles: {}, busy: {} });
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: [...GAUGES] })));
    await flush();
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
    // An older host: nothing is asked and nothing shows, whatever the mode.
    fx.mode = "thisCycle";
    fx.features = new Set();
    fx.calls = [];
    useQuotaAlertsStore.setState({ modes: {}, profiles: {}, busy: {} });
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES.slice() })));
    await flush();
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
    expect(fx.calls).toEqual([]);
  });

  it("on shows until when; a click writes the cycle read; no reset time cannot be turned on and says why; balances get none", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    expect([...node.querySelectorAll<HTMLElement>("[data-quota-alert-arm]")].map((el) => [el.dataset.quotaAlertArm, el.dataset.quotaAlertState])).toEqual([["claude-0", "on"], ["claude-1", "off"], ["claude-2", "unavailable"]]);
    expect(arm("claude-0")!.textContent).toBe(`已开启提醒 · 至 ${observedClock(soon)}`);
    expect(arm("claude-0")!.getAttribute("aria-checked")).toBe("true");
    expect(arm("claude-1")!.textContent).toBe("开启本周期提醒");
    // Without a reset time: blocked with the reason on hover and focus; a press writes nothing.
    expect(arm("claude-2")!.getAttribute("aria-disabled")).toBe("true");
    expect(arm("claude-2")!.getAttribute("data-tip")).toBe(ZH["quotaAlerts.arm.noResetHint"]);
    await act(async () => arm("claude-2")!.click());
    expect(fx.calls.filter((c) => c[0] === "arm")).toEqual([]);
    // On: the write carries the resetAt last read.
    fx.states.set("claude", { windows: [{ ...WINDOWS.windows[0] }, { id: "claude-1", resetAt: later, armed: true }, WINDOWS.windows[2]] });
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm")).toEqual([["arm", "claude", { windowId: "claude-1", resetAt: later, armed: true }]]);
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("on");
    // Off: only that cycle.
    fx.states.set("claude", WINDOWS);
    await act(async () => arm("claude-0")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm").at(-1)).toEqual(["arm", "claude", { windowId: "claude-0", resetAt: soon, armed: false }]);
  });

  it("the Profiles of a shared pool are read again after a change; a quota reading reads them again too", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    fx.states.set("claude-work", { windows: [{ id: "primary", resetAt: soon, armed: false }] });
    await act(async () => root.render(h("div", null, h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES }), h(QuotaAlertArmList, { profile: "claude-work", gauges: [gauge("primary", "5h", soon)] }))));
    await flush();
    // claude-work shares claude's pool: the host now says its window is on too.
    fx.states.set("claude-work", { windows: [{ id: "primary", resetAt: soon, armed: true }] });
    const before = fx.calls.filter((c) => c[0] === "profile" && c[1] === "claude-work").length;
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "profile" && c[1] === "claude-work").length).toBe(before + 1);
    expect(arm("primary")!.dataset.quotaAlertState).toBe("on");
    const n = fx.calls.length;
    await act(async () => fx.listeners.get("hostEvent")!({ hostId: "local", envelope: { cutex: { method: "cutex/profile/quota/updated", params: { profiles: ["claude"] } } } }));
    await flush();
    expect(fx.calls.slice(n).filter((c) => c[0] === "profile").map((c) => c[1]).sort()).toEqual(["claude", "claude-work"]);
  });

  it("a changed cycle reads again and says so with its code; a changed mode reads the mode again; an unknown code shows raw", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "The window's cycle changed." };
    fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: soon, armed: true }, { id: "claude-1", resetAt: later + 3600, armed: false }, WINDOWS.windows[2]] });
    const n = fx.calls.length;
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.toasts.at(-1)).toContain(ZH["quotaAlerts.arm.cycleChanged"]);
    expect(fx.toasts.at(-1)).toContain("quota_alert_cycle_changed");
    expect(fx.calls.slice(n)).toContainEqual(["profile", "claude"]);
    // The next try carries the new cycle.
    fx.writeResult = null;
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm").at(-1)).toEqual(["arm", "claude", { windowId: "claude-1", resetAt: later + 3600, armed: true }]);
    // The mode changed elsewhere: read again — off now, so 本周期提醒 goes.
    fx.writeResult = { ok: false, code: "quota_alert_mode_changed", message: "mode changed" };
    fx.mode = "off";
    const m = fx.calls.length;
    await act(async () => arm("claude-0")!.click());
    await flush();
    expect(fx.calls.slice(m)).toContainEqual(["mode"]);
    expect(fx.toasts.at(-1)).toContain(ZH["quotaAlerts.arm.modeChanged"]);
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
    // Another refusal: the host's words and its code.
    fx.mode = "thisCycle";
    await act(async () => root.unmount());
    root = createRoot(node);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    fx.writeResult = { ok: false, code: "brand_new_code", message: "Something new." };
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.toasts.at(-1)).toContain("Something new.");
    expect(fx.toasts.at(-1)).toContain("brand_new_code");
  });

  it("each window is named like its line in 用量 › 额度; before the module host starts the controls count as on", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    const names = [...node.querySelectorAll<HTMLElement>("[data-quota-alert-arm]")].map((b) => b.parentElement!.firstChild!.textContent);
    expect(names).toEqual(["5 小时", "7 天", "Fable · 7 天"]);
    // The same words as the usage module's lines, in both languages.
    const usageZh = (await import("../src/renderer/src/modules/usage/i18n")).zhCN as Record<string, string>;
    const usageEn = (await import("../src/renderer/src/modules/usage/i18n.en")).en as Record<string, string>;
    expect([ZH["quotaAlerts.window.hours"], ZH["quotaAlerts.window.days"]]).toEqual([usageZh["usage.window.hours"], usageZh["usage.window.days"]]);
    expect([EN["quotaAlerts.window.hours"], EN["quotaAlerts.window.days"]]).toEqual([usageEn["usage.window.hours"], usageEn["usage.window.days"]]);
  });

  it("the 额度提醒 module off: nothing shows and nothing is read; turned on again, the controls come back", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    const host = { on: false, listeners: new Set<() => void>(), isEnabled(id: string) { expect(id).toBe("quota-alerts"); return this.on; }, subscribe(fn: () => void) { host.listeners.add(fn); return () => host.listeners.delete(fn); } };
    host.isEnabled = host.isEnabled.bind(host);
    fx.host = host;
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
    expect(fx.calls).toEqual([]);
    host.on = true;
    await act(async () => host.listeners.forEach((fn) => fn()));
    await flush();
    expect(fx.calls).toContainEqual(["mode"]);
    expect(fx.calls).toContainEqual(["profile", "claude"]);
    expect(node.querySelectorAll("[data-quota-alert-arm]").length).toBe(3);
  });

  // ---- review bc831fa5 ----
  const hold = (key: string) => {
    let release!: () => void;
    fx.holds.set(key, new Promise<void>((r) => (release = r)));
    return () => act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  const OFF2 = { windows: [{ id: "claude-0", resetAt: soon, armed: false }, { id: "claude-1", resetAt: later, armed: false }, { id: "claude-2", resetAt: null, armed: false }] };
  const quotaPush = (profiles: string[] = ["claude"]) => act(async () => fx.listeners.get("hostEvent")!({ hostId: "local", envelope: { cutex: { method: "cutex/profile/quota/updated", params: { profiles } } } }));

  it("P2-1 two writes on one Profile, the later receipt first: the earlier receipt does not turn the second window off", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", OFF2);
    fx.states.set("claude-work", { windows: [{ id: "primary", resetAt: soon, armed: false }] });
    await act(async () => root.render(h("div", null, h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES }), h(QuotaAlertArmList, { profile: "claude-work", gauges: [gauge("primary", "5h", soon)] }))));
    await flush();
    // The host takes 5 小时 first (its receipt held), then 7 天 (answered at once).
    fx.states.set("claude", { windows: [{ ...OFF2.windows[0]!, armed: true }, OFF2.windows[1], OFF2.windows[2]] });
    const release = hold("arm:claude-0");
    await act(async () => arm("claude-0")!.click());
    await flush();
    fx.states.set("claude", { windows: [{ ...OFF2.windows[0]!, armed: true }, { ...OFF2.windows[1]!, armed: true }, OFF2.windows[2]] });
    fx.states.set("claude-work", { windows: [{ id: "primary", resetAt: soon, armed: true }] });
    await act(async () => arm("claude-1")!.click());
    await flush();
    await release();
    await flush();
    expect([arm("claude-0")!.dataset.quotaAlertState, arm("claude-1")!.dataset.quotaAlertState, arm("primary")!.dataset.quotaAlertState]).toEqual(["on", "on", "on"]);
    // After the writes, the source Profile itself was read again too.
    expect(fx.calls.filter((c) => c[0] === "profile" && c[1] === "claude").length).toBeGreaterThanOrEqual(2);
  });

  it("P2-1 a late receipt for the old cycle does not put it back over the new cycle a push brought", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", OFF2);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    fx.states.set("claude", { windows: [OFF2.windows[0], { ...OFF2.windows[1]!, armed: true }, OFF2.windows[2]] });
    const release = hold("arm:claude-1");
    await act(async () => arm("claude-1")!.click());
    await flush();
    // The cycle rolled on the host; its push reads the new cycle.
    fx.states.set("claude", { windows: [OFF2.windows[0], { id: "claude-1", resetAt: later + 3600, armed: false }, OFF2.windows[2]] });
    await quotaPush();
    await flush();
    await release();
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("off");
    expect(useQuotaAlertsStore.getState().profiles["local\nclaude"]!.value!.windows[1]!.resetAt).toBe(later + 3600);
  });

  it("P2-1 a slow mode read does not undo a mode just saved", async () => {
    fx.mode = "thisCycle";
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    await act(async () => root.unmount());
    root = createRoot(node);
    const release = hold("mode");
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    await act(async () => radios()[2]!.click());
    await flush();
    await release();
    await flush();
    expect(fx.mode).toBe("off");
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
  });

  it("P2-2 a refreshed quota reading reads the windows again (no push needed); the end of the cycle redraws and reads again", async () => {
    fx.mode = "thisCycle";
    const noReset = [gauge("claude-0", "5h", null)];
    fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: null, armed: false }] });
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: noReset })));
    await flush();
    expect(arm("claude-0")!.dataset.quotaAlertState).toBe("unavailable");
    // 刷新: the reading now has a reset time; so has the host's alert state.
    fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: soon, armed: false }] });
    const n = fx.calls.length;
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: [{ ...gauge("claude-0", "5h", soon), remainingPercent: 57 }] })));
    await flush();
    expect(fx.calls.slice(n)).toEqual([["profile", "claude"]]);
    expect(arm("claude-0")!.dataset.quotaAlertState).toBe("off");
    // On until a second from now: past it, no longer shown as on, and the host is asked.
    const end = Math.floor(Date.now() / 1000) + 1;
    fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: end, armed: true }] });
    await quotaPush();
    await flush();
    expect(arm("claude-0")!.dataset.quotaAlertState).toBe("on");
    fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: null, armed: false }] });
    const m = fx.calls.length;
    await act(async () => void (await new Promise((r) => setTimeout(r, 2300))));
    await flush();
    expect(arm("claude-0")!.dataset.quotaAlertState).not.toBe("on");
    expect(fx.calls.slice(m)).toContainEqual(["profile", "claude"]);
  });

  it("P2-3 reads follow what is in use: one mode read for three cards; module off, capability gone or page gone: a push reads nothing; a reconnect reads again", async () => {
    fx.mode = "thisCycle";
    for (const p of ["a", "b", "c"]) fx.states.set(p, { windows: [{ id: `${p}-0`, resetAt: soon, armed: false }] });
    const host = { on: true, listeners: new Set<() => void>(), isEnabled: () => host.on, subscribe: (fn: () => void) => (host.listeners.add(fn), () => void host.listeners.delete(fn)) };
    fx.host = host;
    const cards = () => h("div", null, ...["a", "b", "c"].map((p) => h(QuotaAlertArmList, { key: p, profile: p, gauges: [gauge(`${p}-0`, "5h", soon)] })));
    await act(async () => root.render(cards()));
    await flush();
    expect(fx.calls.filter((c) => c[0] === "mode").length).toBe(1);
    expect(node.querySelectorAll("[data-quota-alert-arm]").length).toBe(3);
    // Module off.
    host.on = false;
    await act(async () => host.listeners.forEach((fn) => fn()));
    let n = fx.calls.length;
    await quotaPush(["a"]);
    await flush();
    expect(fx.calls.slice(n)).toEqual([]);
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
    // On again, then the capability gone.
    host.on = true;
    await act(async () => host.listeners.forEach((fn) => fn()));
    await flush();
    fx.features = new Set();
    await act(async () => root.render(cards()));
    n = fx.calls.length;
    await quotaPush(["a"]);
    await flush();
    expect(fx.calls.slice(n)).toEqual([]);
    // Back, then the page gone.
    fx.features = new Set(["profile-quota-alert-mode-v1"]);
    await act(async () => root.render(cards()));
    await flush();
    await act(async () => root.render(h("div")));
    n = fx.calls.length;
    await quotaPush(["a"]);
    await flush();
    expect(fx.calls.slice(n)).toEqual([]);
    // Reconnect of the same host, its mode changed to off meanwhile: read again, the controls go.
    await act(async () => root.render(cards()));
    await flush();
    fx.connected = false;
    await act(async () => root.render(cards()));
    fx.mode = "off";
    fx.connected = true;
    n = fx.calls.length;
    await act(async () => root.render(cards()));
    await flush();
    expect(fx.calls.slice(n)).toContainEqual(["mode"]);
    expect(node.querySelector("[data-quota-alert-arm]")).toBeNull();
  });

  it("P2-4 a conflict whose read again fails says it could not read, offers nothing old and reads again on request", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "cycle changed" };
    fx.readFail.set("claude", { ok: false, code: "unreachable", message: "down" });
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.toasts.at(-1)).toContain(fill(ZH["quotaAlerts.arm.cycleChangedUnread"]!, { code: "unreachable" }));
    expect(fx.toasts.at(-1)).not.toContain(ZH["quotaAlerts.arm.cycleChanged"]);
    // The old cycle is not offered: the code and 重新读取; nothing is written.
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("error");
    expect(arm("claude-1")!.textContent).toContain("unreachable");
    expect(node.querySelector("[role=switch]")).toBeNull();
    const writes = fx.calls.filter((c) => c[0] === "arm").length;
    fx.writeResult = null;
    fx.states.set("claude", { windows: [WINDOWS.windows[0], { id: "claude-1", resetAt: later + 3600, armed: false }, WINDOWS.windows[2]] });
    await act(async () => node.querySelector<HTMLButtonElement>('[data-quota-alert-retry="claude-1"]')!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm").length).toBe(writes);
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("off");
  });

  it("P3 each switch is named with its Profile and window; the mode hint says to pick a host under 全部主机", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    expect(["claude-0", "claude-1", "claude-2"].map((id) => arm(id)!.getAttribute("aria-label"))).toEqual(["本周期提醒：claude · 5 小时", "本周期提醒：claude · 7 天", "本周期提醒：claude · Fable · 7 天"]);
    expect(ZH["quota-alerts.where"]).toContain("全部主机");
    expect(EN["quota-alerts.where"]).toContain("All hosts");
  });

  // ---- review 7ba92a39 ----
  it("R2 P2-1 the mode section left and opened again before its first read answers still reads (also under StrictMode)", async () => {
    fx.mode = "thisCycle";
    const release = hold("mode");
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await act(async () => root.render(h("div")));
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    await release();
    await flush();
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    // StrictMode mounts twice on first showing.
    await act(async () => root.unmount());
    root = createRoot(node);
    useQuotaAlertsStore.setState({ modes: {}, profiles: {}, busy: {} });
    const again = hold("mode");
    await act(async () => root.render(h(StrictMode, null, h(QuotaAlertModeSection))));
    await flush();
    await again();
    await flush();
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
  });

  it("R2 P2-2 a first read from the replaced connection is not shown and arms nothing; the new connection's read is", async () => {
    fx.mode = "thisCycle";
    // A Profile no earlier test read: its first read is the one from the replaced connection.
    fx.states.set("solo", OFF2);
    const old = hold("profile:solo");
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "solo", gauges: GAUGES })));
    await flush();
    // The connection is replaced; the same host comes back with a new cycle, its read held.
    fx.connected = false;
    await act(async () => fireHostReset("local"));
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "solo", gauges: GAUGES })));
    fx.states.set("solo", { windows: [OFF2.windows[0], { id: "claude-1", resetAt: later + 3600, armed: false }, OFF2.windows[2]] });
    const fresh = hold("profile:solo");
    fx.connected = true;
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "solo", gauges: [...GAUGES] })));
    await flush();
    await old();
    await flush();
    expect(useQuotaAlertsStore.getState().profiles["local\nclaude"]?.value).toBeUndefined();
    expect(arm("claude-1")).toBeNull();
    await fresh();
    await flush();
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm")).toEqual([["arm", "solo", { windowId: "claude-1", resetAt: later + 3600, armed: true }]]);
  });

  it("R2 P2-3 left and opened again while a mode change is saving: the host's final mode shows", async () => {
    fx.mode = "thisCycle";
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    const saving = hold("setMode");
    await act(async () => radios()[2]!.click());
    // The host has not committed yet: the page opened again reads the old mode.
    fx.mode = "thisCycle";
    await act(async () => root.render(h("div")));
    await act(async () => root.render(h(QuotaAlertModeSection)));
    await flush();
    expect(radios()[1]!.getAttribute("aria-checked")).toBe("true");
    fx.mode = "off";
    await saving();
    await flush();
    expect(radios().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
  });

  it("R2 P3 nothing is read for a Profile no longer shown: not after a write, not from a queued push read", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", OFF2);
    fx.states.set("claude-work", { windows: [{ id: "primary", resetAt: soon, armed: false }] });
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    const write = hold("arm:claude-1");
    await act(async () => arm("claude-1")!.click());
    await act(async () => root.render(h("div")));
    let n = fx.calls.length;
    await write();
    await flush();
    expect(fx.calls.slice(n)).toEqual([]);
    // A and B shown; a push read of A out and another queued; A leaves: the queued one does not run.
    const both = (a: boolean) => h("div", null, a ? h(QuotaAlertArmList, { key: "a", profile: "claude", gauges: GAUGES }) : null, h(QuotaAlertArmList, { key: "b", profile: "claude-work", gauges: [gauge("primary", "5h", soon)] }));
    await act(async () => root.render(both(true)));
    await flush();
    const pushRead = hold("profile:claude");
    await quotaPush();
    await quotaPush();
    await act(async () => root.render(both(false)));
    n = fx.calls.length;
    await pushRead();
    await flush();
    expect(fx.calls.slice(n).filter((c) => c[1] === "claude")).toEqual([]);
  });

  it("R2 P3 a monthly cycle (beyond one timer) still ends on time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      fx.mode = "thisCycle";
      const end = Math.floor(Date.now() / 1000) + 30 * 86400;
      fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: end, armed: true }] });
      await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: [gauge("claude-0", "30d", end)] })));
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(arm("claude-0")!.dataset.quotaAlertState).toBe("on");
      fx.states.set("claude", { windows: [{ id: "claude-0", resetAt: null, armed: false }] });
      const n = fx.calls.length;
      // One timer reaches about 24.8 days: the first step only redraws and waits again.
      await act(async () => void (await vi.advanceTimersByTimeAsync(25 * 86400_000)));
      expect(fx.calls.slice(n)).toEqual([]);
      await act(async () => void (await vi.advanceTimersByTimeAsync(5 * 86400_000 + 60_000)));
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(arm("claude-0")!.dataset.quotaAlertState).not.toBe("on");
      expect(fx.calls.slice(n)).toContainEqual(["profile", "claude"]);
    } finally {
      vi.useRealTimers();
    }
  });

  // ---- review 052da657 ----
  it("R3 P2 a shared card switching its reading source A → B → A (same deadline): the end of the cycle reads A, and B still reads later", async () => {
    fx.mode = "thisCycle";
    const end = Math.floor(Date.now() / 1000) + 1;
    const w = (at: number | null, armed: boolean) => ({ windows: [{ id: "w", resetAt: at, armed }] });
    fx.states.set("pa", w(end, true));
    fx.states.set("pb", w(end, true));
    // One card (same element, no key): its source Profile changes as the newest reading does.
    const card = (profile: string, at: number) => h(QuotaAlertArmList, { profile, gauges: [gauge("w", "5h", at)] });
    for (const p of ["pa", "pb", "pa"]) {
      await act(async () => root.render(card(p, end)));
      await flush();
    }
    fx.states.set("pa", w(null, false));
    fx.states.set("pb", w(later, false));
    const n = fx.calls.length;
    await act(async () => void (await new Promise((r) => setTimeout(r, 2300))));
    await flush();
    expect(fx.calls.slice(n)).toContainEqual(["profile", "pa"]);
    expect(fx.calls.slice(n)).not.toContainEqual(["profile", "pb"]);
    // The new cycle's reading now comes from B: B is read and can be turned on.
    const m = fx.calls.length;
    await act(async () => root.render(card("pb", later)));
    await flush();
    expect(fx.calls.slice(m)).toContainEqual(["profile", "pb"]);
    expect(arm("w")!.dataset.quotaAlertState).toBe("off");
  });

  it("R3 P2 a read skipped while nothing used the Profile leaves nothing behind: used again, it reads", async () => {
    fx.mode = "thisCycle";
    fx.states.set("pc", { windows: [{ id: "w", resetAt: soon, armed: false }] });
    const { loadProfileQuotaAlerts } = await import("../src/renderer/src/lib/quotaAlerts");
    await loadProfileQuotaAlerts("local", "pc");
    expect(fx.calls).toEqual([]);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "pc", gauges: [gauge("w", "5h", soon)] })));
    await flush();
    expect(fx.calls).toContainEqual(["profile", "pc"]);
    expect(arm("w")!.dataset.quotaAlertState).toBe("off");
  });

  it("R3 P3 a cycle conflict after the page is gone says only what was refused, not that it was read again", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", WINDOWS);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "cycle changed" };
    const write = hold("arm:claude-1");
    await act(async () => arm("claude-1")!.click());
    await act(async () => root.render(h("div")));
    const n = fx.calls.length;
    await write();
    await flush();
    expect(fx.calls.slice(n)).toEqual([]);
    expect(fx.toasts.at(-1)).toBe(fill(ZH["quotaAlerts.arm.failed"]!, { reason: `${ZH["quotaAlerts.arm.cycleChangedNotRead"]}（quota_alert_cycle_changed）` }));
    expect(fx.toasts.at(-1)).not.toContain("重新读取");
  });

  // ---- review 7fd651a4 ----
  it("R4 P3 a conflict whose read again has not landed when the page reopens: not called read again, and the refused cycle waits for a current read", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", OFF2);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    // Refused; its read again is held and will fail.
    fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "cycle changed" };
    fx.readFail.set("claude", { ok: false, code: "unreachable", message: "down" });
    const first = hold("profile:claude");
    await act(async () => arm("claude-1")!.click());
    await flush();
    // Left and reopened at once: the reopened page's read is held too, and fails as well.
    const second = hold("profile:claude");
    fx.readFail.set("claude", { ok: false, code: "unreachable", message: "down" });
    await act(async () => root.render(h("div")));
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    await first();
    await flush();
    expect(fx.toasts.at(-1)).toBe(fill(ZH["quotaAlerts.arm.failed"]!, { reason: `${ZH["quotaAlerts.arm.cycleChangedNotRead"]}（quota_alert_cycle_changed）` }));
    expect(fx.toasts.at(-1)).not.toContain("重新读取");
    // The refused cycle is still cached: shown, but not offered; a press writes nothing.
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("refused");
    expect(arm("claude-1")!.getAttribute("aria-disabled")).toBe("true");
    expect(arm("claude-1")!.getAttribute("data-tip")).toBe(ZH["quotaAlerts.arm.refusedHint"]);
    fx.writeResult = null;
    const writes = fx.calls.filter((c) => c[0] === "arm").length;
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm").length).toBe(writes);
    // The reopened page's read fails too: still nothing old offered (its code and 重新读取).
    await second();
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("error");
    // A current read: the new cycle is offered, and its write carries it.
    fx.states.set("claude", { windows: [OFF2.windows[0], { id: "claude-1", resetAt: later + 3600, armed: false }, OFF2.windows[2]] });
    await act(async () => node.querySelector<HTMLButtonElement>('[data-quota-alert-retry="claude-1"]')!.click());
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("off");
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm").at(-1)).toEqual(["arm", "claude", { windowId: "claude-1", resetAt: later + 3600, armed: true }]);
  });

  it("R4 P3 a reconnect while the read again is out: not called read again; a current read that keeps the same cycle offers it again", async () => {
    fx.mode = "thisCycle";
    fx.states.set("solo2", OFF2);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "solo2", gauges: GAUGES })));
    await flush();
    fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "cycle changed" };
    const reread = hold("profile:solo2");
    await act(async () => arm("claude-1")!.click());
    await flush();
    await act(async () => fireHostReset("local"));
    await reread();
    await flush();
    expect(fx.toasts.at(-1)).toContain(ZH["quotaAlerts.arm.cycleChangedNotRead"]);
    expect(fx.toasts.at(-1)).not.toContain("重新读取");
    // Staying on the page: the next current read says the same cycle; the host is the authority, so it is offered again.
    fx.writeResult = null;
    await quotaPush(["solo2"]);
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("off");
  });

  // ---- review 350d0cb9 ----
  it("R5 P3 a read that started before the refusal is not its read again (ok or failed): A left, only B read after it", async () => {
    for (const prior of ["ok", "old_error"]) {
      fx.mode = "thisCycle";
      fx.states.set("claude", OFF2);
      fx.states.set("claude-work", { windows: [{ id: "primary", resetAt: soon, armed: false }] });
      useQuotaAlertsStore.setState({ modes: {}, profiles: {}, busy: {}, refused: {} });
      const both = (a: boolean) => h("div", null, a ? h(QuotaAlertArmList, { key: "a", profile: "claude", gauges: GAUGES }) : null, h(QuotaAlertArmList, { key: "b", profile: "claude-work", gauges: [gauge("primary", "5h", soon)] }));
      await act(async () => root.render(both(true)));
      await flush();
      fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "cycle changed" };
      const write = hold("arm:claude-1");
      await act(async () => arm("claude-1")!.click());
      // While the write is out, a push reads A (before the host refuses).
      if (prior !== "ok") fx.readFail.set("claude", { ok: false, code: prior, message: prior });
      await quotaPush(["claude"]);
      await flush();
      await act(async () => root.render(both(false)));
      await write();
      await flush();
      expect(fx.toasts.at(-1)).toBe(fill(ZH["quotaAlerts.arm.failed"]!, { reason: `${ZH["quotaAlerts.arm.cycleChangedNotRead"]}（quota_alert_cycle_changed）` }));
      expect(fx.toasts.at(-1)).not.toContain("old_error");
      fx.writeResult = null;
      await act(async () => root.render(h("div")));
    }
  });

  it("R5 P3 a late answer to a read out before the refusal does not lift it", async () => {
    fx.mode = "thisCycle";
    fx.states.set("claude", OFF2);
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    // A push read goes out (held: it will bring the cycle about to be refused).
    const early = hold("profile:claude");
    await quotaPush(["claude"]);
    fx.writeResult = { ok: false, code: "quota_alert_cycle_changed", message: "cycle changed" };
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("refused");
    // The read again after the refusal is held; the early answer arrives late.
    const after = hold("profile:claude");
    await early();
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("refused");
    // Reopened: the read again is now stale and the new page's read is out — still not offered; a press writes nothing.
    const reopened = hold("profile:claude");
    await act(async () => root.render(h("div")));
    await act(async () => root.render(h(QuotaAlertArmList, { profile: "claude", gauges: GAUGES })));
    await flush();
    await after();
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("refused");
    fx.writeResult = null;
    const writes = fx.calls.filter((c) => c[0] === "arm").length;
    await act(async () => arm("claude-1")!.click());
    await flush();
    expect(fx.calls.filter((c) => c[0] === "arm").length).toBe(writes);
    // The reopened page's read (after the refusal) lifts it.
    fx.states.set("claude", { windows: [OFF2.windows[0], { id: "claude-1", resetAt: later + 3600, armed: false }, OFF2.windows[2]] });
    await reopened();
    await flush();
    expect(arm("claude-1")!.dataset.quotaAlertState).toBe("off");
  });
});

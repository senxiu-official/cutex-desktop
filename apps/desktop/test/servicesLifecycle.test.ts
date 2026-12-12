// The 服务 page's lifecycle facts (owner 2026-12-06: services ran forever unused and the page did not say why some sleep):
// kind, stop policy, state with the next stop, and the 「常驻且 30 天未用」 filter — all from the current GET /v2/services
// fields, unknown codes shown with the raw code.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ServiceView } from "../src/shared/ipc";
import { healthWords, idleWaste, kindWords, lifecycleState, nextStopAt, policyWords, reclaimAt, stateWords, stopPolicy } from "../src/renderer/src/modules/services/lifecycle";
import { zhCN } from "../src/renderer/src/modules/services/i18n";
import { en } from "../src/renderer/src/modules/services/i18n.en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

const words: Record<string, string> = { ...zhCN, "unknownCode.with": "{words}（{code}）" };
const t = ((key: string, vars: Record<string, string | number> = {}) => (words[key] ?? `!${key}`).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`))) as never;

const NOW = Date.parse("2026-12-06T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
// A fixed clock for everything (also code that reads Date.now itself): no result depends on when the test runs.
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterAll(() => vi.useRealTimers());
const svc = (extra: Partial<ServiceView>): ServiceView => ({ slug: "s", displayName: "S", host: "h", port: 1, path: null, ownerCutexSessionId: null, projectId: null, runtime: "managed", createdAt: ago(100), lastSeenAt: null, health: "reachable", url: null, localUrl: null, lifetime: "persistent", ...extra });

describe("the clock", () => {
  it("is fixed for the whole file", () => expect(Date.now()).toBe(NOW));
});

describe("kind", () => {
  it("names each known runtime and keeps an unknown one's code", () => {
    expect(kindWords(t, svc({ runtime: "static" }))).toBe("静态页");
    expect(kindWords(t, svc({ runtime: "external" }))).toBe("外部");
    expect(kindWords(t, svc({ runtime: "worker" }))).toBe("后台应用");
    expect(kindWords(t, svc({ runtime: "container" as never }))).toBe("其他类型（container）");
  });
});

describe("stop policy", () => {
  it("a persistent managed / worker service: its preset (absent = forever); an unknown preset keeps its code", () => {
    expect(policyWords(t, stopPolicy(svc({ idleStopPreset: "24h" }), true))).toBe("24 小时");
    expect(policyWords(t, stopPolicy(svc({}), true))).toBe("永久");
    expect(policyWords(t, stopPolicy(svc({ runtime: "worker", idleStopPreset: "7d" }), true))).toBe("7 天");
    expect(policyWords(t, stopPolicy(svc({ idleStopPreset: "2w" as never }), true))).toBe("其他策略（2w）");
  });
  it("static, external and integration: 不适用, not a fake preset — whatever they report", () => {
    for (const runtime of ["static", "external", "integration"] as const) {
      const p = stopPolicy(svc({ runtime, idleStopPreset: "forever" }), true);
      expect(p).toEqual({ kind: "none", why: runtime });
      expect(policyWords(t, p)).toBe("不适用");
    }
  });
  it("a host without idle presets: 不适用 (it keeps running); a temporary one: its idle reclaim", () => {
    expect(stopPolicy(svc({ idleStopPreset: "1h" }), false)).toEqual({ kind: "none", why: "unsupported" });
    expect(policyWords(t, stopPolicy(svc({ lifetime: "ephemeral", effectiveIdleTtlMinutes: 120 }), true))).toBe("临时 · 空闲 2 小时");
    expect(policyWords(t, stopPolicy(svc({ lifetime: "ephemeral", effectiveIdleTtlMinutes: 90 }), true))).toBe("临时 · 空闲 90 分钟");
    expect(policyWords(t, stopPolicy(svc({ lifetime: "ephemeral", pinned: true, effectiveIdleTtlMinutes: null }), true))).toBe("临时 · 已固定");
    expect(policyWords(t, stopPolicy(svc({ lifetime: "ephemeral", effectiveIdleTtlMinutes: null }), true))).toBe("临时 · 到{{agent}}归档");
  });
});

describe("state", () => {
  it("running / sleeping / stopped / unreachable / waiting to restart; 唤醒失败 over a sleeping or stopped one", () => {
    expect(lifecycleState(svc({ health: "reachable" }))).toBe("running");
    expect(lifecycleState(svc({ health: "stoppedIdle" }))).toBe("sleeping");
    expect(lifecycleState(svc({ health: "stopped" }))).toBe("stopped");
    expect(lifecycleState(svc({ health: "unreachable" }))).toBe("unreachable");
    expect(lifecycleState(svc({ runtime: "worker", health: "unreachable" }))).toBe("restarting");
    expect(lifecycleState(svc({ health: "stoppedIdle", idleWakeFailedAt: ago(0.1) }))).toBe("wakeFailed");
    // Woken since: running again, the old failure no longer leads.
    expect(lifecycleState(svc({ health: "reachable", idleWakeFailedAt: ago(1) }))).toBe("running");
  });
  it("a static page that answers is 可访问, not 运行中 (no process); unreachable stays", () => {
    expect(lifecycleState(svc({ runtime: "static", health: "reachable" }))).toBe("available");
    expect(stateWords(t, svc({ runtime: "static", health: "reachable" }))).toBe("可访问");
    expect(healthWords(t, svc({ runtime: "static", health: "reachable" }))).toBe("可访问");
    expect(stateWords(t, svc({ runtime: "static", health: "unreachable" }))).toBe("不可访问");
    expect(stateWords(t, svc({ runtime: "managed", health: "reachable" }))).toBe("运行中");
  });
  it("a temporary service is reclaimed at the sooner of its idle reclaim and its retention end", () => {
    expect(reclaimAt(svc({ lifetime: "ephemeral", idleReclaimAt: ago(-0.1), expiresAt: ago(-3) }))).toEqual({ at: ago(-0.1), why: "idle" });
    expect(reclaimAt(svc({ lifetime: "ephemeral", idleReclaimAt: ago(-2), expiresAt: ago(-0.5) }))).toEqual({ at: ago(-0.5), why: "expires" });
    // Kept by a lease / connection (no idle time): its retention end.
    expect(reclaimAt(svc({ lifetime: "ephemeral", idleReclaimAt: null, expiresAt: ago(-1) }))).toEqual({ at: ago(-1), why: "expires" });
    expect(reclaimAt(svc({ lifetime: "ephemeral", idleReclaimAt: null, expiresAt: null }))).toBeNull();
    expect(reclaimAt(svc({ lifetime: "persistent", idleReclaimAt: ago(-1), expiresAt: ago(-1) }))).toBeNull();
  });
  it("an unknown health keeps its code (state and health words)", () => {
    expect(stateWords(t, svc({ health: "paused" as never }))).toBe("其他状态（paused）");
    expect(healthWords(t, svc({ health: "paused" as never }))).toBe("其他状态（paused）");
    expect(healthWords(t, svc({ health: "stoppedIdle" }))).toBe("已休眠");
  });
  it("the next stop only while it runs with a timer", () => {
    expect(nextStopAt(svc({ health: "reachable", idleStopAt: ago(-1) }))).toBe(ago(-1));
    expect(nextStopAt(svc({ health: "stoppedIdle", idleStopAt: ago(-1) }))).toBeNull();
    expect(nextStopAt(svc({ health: "reachable", idleStopAt: null }))).toBeNull();
  });
});

describe("常驻且 30 天未用", () => {
  const waste = (extra: Partial<ServiceView>, idle = true) => idleWaste(svc(extra), NOW, idle);
  it("running, never stopping by itself, no cutex visit for 30 days", () => {
    expect(waste({ idleStopPreset: "forever", lastTrafficAt: ago(45) })).toBe(true);
    expect(waste({ runtime: "external", lastTrafficAt: null, createdAt: ago(60) })).toBe(true);
    expect(waste({ runtime: "integration", lastTrafficAt: ago(31) })).toBe(true);
    expect(waste({ lifetime: "ephemeral", pinned: true, lastTrafficAt: ago(33) })).toBe(true);
    // A host without presets: it never sleeps.
    expect(waste({ idleStopPreset: "1h", lastTrafficAt: ago(40) }, false)).toBe(true);
  });
  it("not: used lately, new, with a timer, static, not running, archived", () => {
    expect(waste({ idleStopPreset: "forever", lastTrafficAt: ago(29) })).toBe(false);
    expect(waste({ idleStopPreset: "forever", lastTrafficAt: null, createdAt: ago(3) })).toBe(false);
    expect(waste({ idleStopPreset: "7d", lastTrafficAt: ago(60) })).toBe(false);
    expect(waste({ lifetime: "ephemeral", effectiveIdleTtlMinutes: 120, lastTrafficAt: ago(60) })).toBe(false);
    expect(waste({ runtime: "static", lastTrafficAt: ago(60) })).toBe(false);
    expect(waste({ idleStopPreset: "forever", health: "stopped", lastTrafficAt: ago(60) })).toBe(false);
    expect(waste({ idleStopPreset: "forever", archived: true, lastTrafficAt: ago(60) })).toBe(false);
  });
});

describe("words", () => {
  it("every new key in zh-CN, en and zh-Hant-CN", () => {
    const fresh = Object.keys(zhCN).filter((k) => /^services\.(kind|policy|state|lastUsed|createdAt|manage|registrant|waste|projectFilter)/.test(k));
    expect(fresh.length).toBeGreaterThan(50);
    for (const k of fresh) {
      expect(en[k as keyof typeof en], k).toBeTruthy();
      expect(zhHantCN[k as keyof typeof zhHantCN], k).toBeTruthy();
    }
  });
});

// @vitest-environment jsdom
// Automatic use of reset credits before expiry (cutex profile-reset-credit-schedule, delegation-1a73e8). Fakes only:
// no test reaches cutex or a real account. The view is read strictly; the PUT body is rebuilt from known fields; the
// 额度 section shows the schedule only where cutex announces it and says the Profile is supported; each credit shows its
// expiry and planned use; a paired host using the same account is a hint only; a save is compare-and-set (409 reads
// again); the history states have their own words in zh-CN, en and zh-Hant.
import { forbiddenScheduleError } from "../src/renderer/src/lib/resetCreditSchedule";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enabledElsewhere, resetScheduleBody, resetScheduleViewOf, RESET_SCHEDULE_STATES, samePolicy, validAt } from "../src/shared/resetCreditSchedule";
import { en, zhCN } from "../src/renderer/src/lib/resetScheduleMessages";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
const zhHant = Object.fromEntries(Object.keys(zhCN).map((k) => [k, zhHantCN[k as keyof typeof zhHantCN]])) as Record<keyof typeof zhCN, string>;

const env = vi.hoisted(() => ({ features: new Set<string>(), read: vi.fn(), save: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ profileResetSchedule: env.read, saveProfileResetSchedule: env.save, profileResetCredits: () => Promise.resolve(null) }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({ ...(await importOriginal<object>()),
  useTargetFeatures: () => env.features, useTargetHostId: () => "test-host", useTargetLoadQuota: () => vi.fn(), useTargetQuotas: () => ({}),
}));
vi.mock("../src/renderer/src/components/ResetCredits", () => ({ ResetCreditsDetail: () => null, ResetCreditsUnsupportedRow: () => null }));

import { ResetCreditSchedule } from "../src/renderer/src/components/ResetCreditSchedule";
import { OfficialQuotaSection } from "../src/renderer/src/components/settings/ProfileQuota";
import { atOfLocalInput, defaultAt, localInputOf, PAIRED_REREAD_MS, PAIRED_REREADS, scheduleStateText, staleScheduleError } from "../src/renderer/src/lib/resetCreditSchedule";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Math.round(Date.now() / 1000);
const raw = (over: Record<string, unknown> = {}) => ({
  supported: true, revision: 4, policy: { mode: "beforeExpiry", minutes: 60 },
  pairedHosts: [{ instanceId: "ci-w", label: "workstation", status: "enabled" }, { instanceId: "ci-a", label: "alpha", status: "weird" }, { instanceId: "ci-o", label: "old", status: "disabled" }],
  credits: [
    { id: "rc_late", title: "Usage reset", status: "available", expiresAt: NOW + 86400 * 20, resetsLeft: 1, scheduledAt: NOW + 86400 * 20 - 3600 },
    { id: "rc_soon", title: "Usage reset", status: "available", expiresAt: NOW + 86400 * 2, resetsLeft: 1, scheduledAt: null },
  ],
  history: [{ creditId: "rc_old", state: "reset", at: NOW - 86400 }, { creditId: "rc_x", state: "laterState", at: NOW - 2 * 86400 }, { creditId: 3, state: "reset", at: 1 }, { creditId: "", state: "accountChanged", at: NOW - 3 * 86400 }],
  ...over,
});
const viewOf = (over: Record<string, unknown> = {}) => resetScheduleViewOf(raw(over))!;

let root: Root, box: HTMLDivElement;
beforeEach(() => {
  env.features.clear(); env.read.mockReset(); env.save.mockReset();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const button = (text: string) => [...box.querySelectorAll("button")].find((b) => b.textContent === text);
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await flush(); };

describe("contract", () => {
  it("reads the view strictly: unknown host status → unknown, bad rows dropped, a bad policy reads as off", () => {
    const v = viewOf();
    expect(v.revision).toBe(4);
    expect(v.policy).toEqual({ mode: "beforeExpiry", minutes: 60 });
    expect(v.pairedHosts.map((p) => p.status)).toEqual(["enabled", "unknown", "disabled"]);
    expect(v.credits.map((c) => [c.id, c.scheduledAt])).toEqual([["rc_late", NOW + 86400 * 20 - 3600], ["rc_soon", null]]);
    expect(v.history.map((e) => [e.creditId, e.state])).toEqual([["rc_old", "reset"], ["rc_x", "laterState"], ["", "accountChanged"]]); // a configuration event has no credit
    expect(enabledElsewhere(v).map((p) => p.label)).toEqual(["workstation"]);
    expect(viewOf({ policy: { mode: "at", at: 5 } }).policy).toEqual({ mode: "off" });
    expect(viewOf({ policy: { mode: "at", creditId: "rc_soon", at: NOW + 60 } }).policy).toEqual({ mode: "at", creditId: "rc_soon", at: NOW + 60 });
    expect(resetScheduleViewOf({})).toBeNull();
  });
  it("rebuilds the PUT body from known fields and refuses what cutex would", () => {
    expect(resetScheduleBody({ expectedRevision: 4, policy: { mode: "beforeExpiry", minutes: 90, extra: 1 } as never })).toEqual({ expectedRevision: 4, policy: { mode: "beforeExpiry", minutes: 90 } });
    expect(resetScheduleBody({ expectedRevision: 4, policy: { mode: "off" } })).toEqual({ expectedRevision: 4, policy: { mode: "off" } });
    expect(() => resetScheduleBody({ expectedRevision: 4, policy: { mode: "beforeExpiry", minutes: 0 } })).toThrow();
    expect(() => resetScheduleBody({ expectedRevision: 4, policy: { mode: "beforeExpiry", minutes: 1441 } })).toThrow();
    expect(() => resetScheduleBody({ expectedRevision: 4, policy: { mode: "at", creditId: "", at: NOW } })).toThrow();
    expect(() => resetScheduleBody({ expectedRevision: -1, policy: { mode: "off" } })).toThrow();
    expect(samePolicy({ mode: "beforeExpiry", minutes: 60 }, { mode: "beforeExpiry", minutes: 60 })).toBe(true);
    expect(samePolicy({ mode: "at", creditId: "a", at: 1 }, { mode: "at", creditId: "a", at: 2 })).toBe(false);
    expect(validAt(NOW + 60, { expiresAt: NOW + 3600 }, NOW)).toBe(true);
    expect(validAt(NOW - 60, { expiresAt: NOW + 3600 }, NOW)).toBe(false);
    expect(validAt(NOW + 7200, { expiresAt: NOW + 3600 }, NOW)).toBe(false);
  });
  it("helpers: local input round-trip, default moment, stale refusals, state words in three catalogs", () => {
    const at = NOW - (NOW % 60);
    expect(atOfLocalInput(localInputOf(at))).toBe(at);
    expect(atOfLocalInput("")).toBeNull();
    expect(defaultAt(NOW + 86400, NOW)).toBe(Math.floor((NOW + 86400 - 3600) / 60) * 60);
    expect(defaultAt(NOW + 600, NOW)).toBeGreaterThan(NOW + 3500); // expiring too soon: an hour from now
    expect(staleScheduleError(new Error("409 revision_conflict: changed"))).toBe(true);
    expect(staleScheduleError(new Error("400 invalid_reset_schedule"))).toBe(false);
    const t = (k: string) => k;
    expect(scheduleStateText("laterState", t as never)).toBe("laterState");
    for (const s of RESET_SCHEDULE_STATES) {
      const k = `resetSchedule.state.${s}` as keyof typeof zhCN;
      expect(scheduleStateText(s, t as never)).toBe(k);
      expect(zhCN[k]).toBeTruthy(); expect(en[k]).toBeTruthy(); expect(zhHant[k]).toBeTruthy(); expect(en[k]).not.toBe(zhCN[k]);
    }
    expect(Object.keys(en)).toEqual(Object.keys(zhCN));
    expect(Object.keys(zhHant)).toEqual(Object.keys(zhCN));
    for (const k of Object.keys(zhCN) as (keyof typeof zhCN)[]) expect(en[k].match(/\{\w+\}/g) ?? []).toEqual(zhCN[k].match(/\{\w+\}/g) ?? []);
  });
});

describe("额度 → 自动使用重置券", () => {
  const draw = async () => { act(() => root.render(h(ResetCreditSchedule, { hostId: "test-host", profile: "gamma" }))); await flush(); };
  it("a host without the feature reads nothing and shows nothing; one with it shows the rows", async () => {
    act(() => root.render(h(OfficialQuotaSection, { profile: "gamma", claude: false })));
    await flush();
    expect(env.read).not.toHaveBeenCalled();
    expect(box.querySelector('[data-testid="reset-schedule"]')).toBeNull();
    env.features.add("profile-reset-credit-schedule");
    env.read.mockResolvedValue(viewOf());
    act(() => root.render(h(OfficialQuotaSection, { profile: "gamma", claude: false })));
    await flush();
    expect(env.read).toHaveBeenCalledTimes(1);
    expect(box.querySelector('[data-testid="reset-schedule"]')).toBeTruthy();
  });
  it("an unsupported Profile and an older cutex (no route) show nothing", async () => {
    env.read.mockResolvedValue(viewOf({ supported: false }));
    await draw();
    expect(box.querySelector('[data-testid="reset-schedule"]')).toBeNull();
    env.read.mockResolvedValue(null);
    act(() => root.unmount()); root = createRoot(box);
    await draw();
    expect(box.textContent).toBe("");
  });
  it("lists each credit with expiry and planned use, the paired-host hint and the history", async () => {
    env.read.mockResolvedValue(viewOf());
    await draw();
    expect(box.querySelector('[data-testid="reset-schedule"]')?.getAttribute("data-reset-schedule-mode")).toBe("beforeExpiry");
    const rows = [...box.querySelectorAll("[data-reset-credit]")];
    expect(rows.map((r) => r.getAttribute("data-reset-credit"))).toEqual(["rc_soon", "rc_late"]); // soonest expiry first
    expect(rows[0]!.textContent).toContain("resetSchedule.notPlanned");
    expect(rows[1]!.textContent).toContain("resetSchedule.planned");
    const hint = box.querySelector('[data-testid="reset-schedule-elsewhere"]')!.textContent!;
    expect(hint).toContain('resetSchedule.elsewhere{"hosts":"workstation"}');
    expect(hint).toContain('resetSchedule.checkingHosts{"hosts":"alpha"}'); // first read: cutex is still asking alpha
    expect(hint).not.toContain("old");
    const history = [...box.querySelectorAll("[data-reset-history]")];
    expect(history.map((r) => r.getAttribute("data-reset-history"))).toEqual(["reset", "laterState", "accountChanged"]);
    expect(box.textContent).toContain("resetSchedule.state.reset");
    expect(history[2]!.textContent).not.toContain("resets.creditTitle"); // the schedule was turned off: no credit named
    expect(history[2]!.textContent).toContain("resetSchedule.state.accountChanged");
    expect(history[2]!.querySelector(".text-warn")).toBeTruthy();
  });
  it("reads again while a paired host is unknown: its answer replaces 正在核对; after a few tries it says it could not read", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      env.read.mockResolvedValueOnce(viewOf()).mockResolvedValueOnce(viewOf({ pairedHosts: [{ instanceId: "ci-a", label: "alpha", status: "enabled" }] }));
      await draw();
      expect(box.querySelector("[data-reset-schedule-checking]")).toBeTruthy();
      await act(async () => { vi.advanceTimersByTime(PAIRED_REREAD_MS); });
      await flush();
      expect(env.read).toHaveBeenCalledTimes(2);
      const hint = box.querySelector('[data-testid="reset-schedule-elsewhere"]')!.textContent!;
      expect(hint).toContain('resetSchedule.elsewhere{"hosts":"alpha"}');
      expect(hint).not.toContain("checkingHosts");
      await act(async () => { vi.advanceTimersByTime(PAIRED_REREAD_MS * 3); });
      expect(env.read).toHaveBeenCalledTimes(2); // nothing unknown: no more reads

      act(() => root.unmount()); root = createRoot(box);
      env.read.mockReset(); env.read.mockResolvedValue(viewOf());
      await draw();
      for (let i = 0; i < PAIRED_REREADS + 2; i++) { await act(async () => { vi.advanceTimersByTime(PAIRED_REREAD_MS); }); await flush(); }
      expect(env.read).toHaveBeenCalledTimes(1 + PAIRED_REREADS); // bounded
      expect(box.querySelector("[data-reset-schedule-checking]")).toBeNull();
      expect(box.textContent).toContain('resetSchedule.unknownHosts{"hosts":"alpha"}');
    } finally {
      vi.useRealTimers();
    }
  });
  it("picks one credit at one time and saves against the revision shown", async () => {
    env.read.mockResolvedValue(viewOf());
    env.save.mockImplementation((_p: string, body: { policy: unknown }) => Promise.resolve(viewOf({ revision: 5, policy: body.policy })));
    await draw();
    expect(box.querySelector('[data-testid="reset-schedule-actions"]')).toBeNull();
    await click(button("resetSchedule.mode.at"));
    const at = box.querySelector('[data-testid="reset-schedule-at"]') as HTMLInputElement;
    expect(at).toBeTruthy();
    await click(button("resetSchedule.save"));
    const [profile, body] = env.save.mock.calls[0]!;
    expect(profile).toBe("gamma");
    expect(body).toEqual({ expectedRevision: 4, policy: { mode: "at", creditId: "rc_soon", at: expect.any(Number) } });
    expect(body.policy.at).toBeLessThan(NOW + 86400 * 2);
    expect(box.querySelector("[data-reset-schedule-note]")?.getAttribute("data-reset-schedule-note")).toBe("ok");
    expect(box.querySelector('[data-testid="reset-schedule"]')?.getAttribute("data-reset-schedule-mode")).toBe("at");
  });
  it("a save meeting a changed setting reads it again and asks to look once more; off saves off", async () => {
    env.read.mockResolvedValueOnce(viewOf()).mockResolvedValueOnce(viewOf({ revision: 6, policy: { mode: "beforeExpiry", minutes: 120 } }));
    env.save.mockRejectedValueOnce(new Error("409 revision_conflict: changed"));
    await draw();
    await click(button("resetSchedule.mode.off"));
    await click(button("resetSchedule.save"));
    expect(env.save.mock.calls[0]![1]).toEqual({ expectedRevision: 4, policy: { mode: "off" } });
    expect(env.read).toHaveBeenCalledTimes(2);
    expect(box.querySelector("[data-reset-schedule-note]")?.getAttribute("data-reset-schedule-note")).toBe("warn");
    expect(box.querySelector('[data-testid="reset-schedule"]')?.getAttribute("data-reset-schedule-mode")).toBe("beforeExpiry");
  });
  it("a connection that is not Root is told so (no raw error, no retry); an invalid moment reads plainly", async () => {
    env.read.mockRejectedValueOnce(new Error("403 owner_required: root only"));
    await draw();
    expect(box.querySelector('[data-testid="reset-schedule-forbidden"]')?.textContent).toBe("resetSchedule.rootOnly");
    expect(button("resetSchedule.retry")).toBeUndefined();
    act(() => root.unmount()); root = createRoot(box);
    env.read.mockResolvedValue(viewOf());
    env.save.mockRejectedValueOnce(new Error("400 invalid_schedule: at is after expiry"));
    await draw();
    await click(button("resetSchedule.mode.at"));
    await click(button("resetSchedule.save"));
    expect(box.querySelector('[data-reset-schedule-note="error"]')?.textContent).toBe("resetSchedule.whenBad");
  });
  it("a read failure says so with 重试", async () => {
    env.read.mockRejectedValueOnce(new Error("socket closed")).mockResolvedValueOnce(viewOf());
    await draw();
    expect(box.querySelector('[data-testid="reset-schedule-error"]')?.textContent).toContain("resetSchedule.readFailed");
    await click(button("resetSchedule.retry"));
    expect(box.querySelector('[data-testid="reset-schedule"]')).toBeTruthy();
  });
});

it("recognizes permission status codes as whole numbers", () => {
  expect(forbiddenScheduleError(Error("HTTP 401"))).toBe(true);
  expect(forbiddenScheduleError("HTTP 403: denied")).toBe(true);
  expect(forbiddenScheduleError("14037")).toBe(false);
});

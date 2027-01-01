// @vitest-environment jsdom
// Owner 2026-12-26 「最近点开这个额度又开始 jitter 了」: the composer's account / quota popover must keep one outline from
// its first paint. The reads it starts when it opens (切换账号's account kinds and same-service targets, 谁在用, 重置券,
// the profile list refresh) may only replace content in place: no line of the face may appear or go away when one of
// them answers, or the whole popover (anchored to the chip below it) moves. The two regressions this guards:
// - 6e2458ec4 (12-21): 「正在查询 Claude 账号信息…」 under 切换账号 on every open of a Claude subscription agent (22 px);
// - 7cf62b01b (12-22): 「正在核对可切换的账号…」 in place of the 切换账号 row on every open of a Codex agent (8 px).
// The same in a real browser, per painted frame: scripts/qa-quota-popover-frames.mjs (mock preview or a live renderer).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileItem, QuotaGauge } from "../src/shared/ipc";
import type { QuotaAttribution } from "../src/shared/quotaAttribution";
import type { ResetCreditsView } from "../src/shared/resetCredits";

const NOW = Math.round(Date.now() / 1000);
const gauge = (id: string, label: string, resetIn: number): QuotaGauge =>
  ({ id, label: "Claude", kind: "window", remainingPercent: 60, balance: null, resetAt: NOW + resetIn, windowLabel: label, observedAt: NOW, stale: false }) as QuotaGauge;
const attribution: QuotaAttribution = {
  window: { label: "5h", startAt: NOW - 7200, resetAt: NOW + 3600, usedPercent: 40, observedAt: NOW },
  calibration: { unitsPerPercent: 1000, windows: 9, confidence: "high" },
  rows: [{ cutexSessionId: "kai", agentName: "Kai", units: 10, percent: 30 }],
  unattributedPercent: 0,
};
const credits: ResetCreditsView = {
  profile: { id: "claude", name: "claude" }, provider: "claude", supported: true, unsupportedReason: null, availableCount: 0, credits: [], detailsComplete: true, fetchedAt: NOW, error: null,
};
const profile = (name: string, cliKind: "claude" | "codex", claudeAccount: string | null): ProfileItem =>
  ({ id: `id-${name}`, name, cliKind, authKind: "none", baseUrl: null, allowSessionSwitch: true, claudeAccount, appearance: { color: null, effectiveColor: null, providerCategory: null } }) as unknown as ProfileItem;

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((a) => (resolve = a));
  return { promise, resolve };
};
type Pending = { resolve(): void };
const fx = vi.hoisted(() => ({ gauges: [] as QuotaGauge[], pending: [] as Pending[], hold: false, noTargets: false }));
/** While `fx.hold`, every read answers only when the test lets it (the popover's open-time reads). */
function held<T>(value: () => T): Promise<T> {
  if (!fx.hold) return Promise.resolve(value());
  const d = deferred<T>();
  fx.pending.push({ resolve: () => d.resolve(value()) });
  return d.promise;
}
const api = {
  listProfiles: () => held(() => ({ defaultProfile: null, profiles: lists.current })),
  claudeAccounts: () => held(() => ({ contractVersion: 2, accounts: [{ id: "default", kind: "subscription" }, { id: "ca-b", kind: "subscription" }] })),
  quotaAttribution: () => held(() => attribution),
  quotaHistory: () => held(() => ({ from: "", to: "", profile: "claude", snapshots: [] })),
  profileResetCredits: () => held(() => credits),
  profileQuotaDetail: () => held(() => ({ source: "claude", gauges: fx.gauges, nativeQuota: null })),
  // `fx.noTargets`: no target, only a reason (an old runtime, like cutex's profile_switch_runtime_unsupported).
  sameServiceTargets: (sessionId: string) => held(() => ({ ok: true, value: fx.noTargets
    ? { sessionRevision: 1, sourceProfileId: "id-gamma", groupRevision: 1, targets: [], reason: { code: "profile_switch_runtime_unsupported", message: "" }, sessionId }
    : { sessionRevision: 1, sourceProfileId: "id-gamma", groupRevision: 1, targets: [{ profileId: "id-gamma-b", eligible: true, reason: null }], sessionId } })),
  projectProfileScope: () => held(() => ({ ok: true, value: { revision: 1, allowedProfileIds: [], defaultProfileId: null, outOfScopeMemberSessionIds: [] } })),
};
const lists = { current: [] as ProfileItem[] };

vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key), locale: "zh-CN" }),
}));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("../src/renderer/src/lib/modelDisplay", async (importOriginal) => ({ ...(await importOriginal<object>()), useModelName: () => () => "" }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useComposerHost: () => "local",
  useHostQuotas: () => ({ claude: fx.gauges, gamma: fx.gauges }),
  useHostLoadQuota: () => async () => {},
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { ProfileQuota } = await import("../src/renderer/src/components/Composer");
const { useApp } = await import("../src/renderer/src/store");
const { rememberProfileList } = await import("../src/renderer/src/lib/profileSnapshot");
const { clearQuotaHistoryCache } = await import("../src/renderer/src/lib/quotaForecast");
const { clearAttributionCache } = await import("../src/renderer/src/lib/quotaAttribution");

/**
 * The face's outline: for each stacking part (the panel, 切换账号, the window list, each window), its direct children by
 * element and class. What a read may change in place (text, a loading shape of the same size inside a child) is not in it.
 */
function outline(popover: HTMLElement): string[] {
  const parts = popover.querySelectorAll<HTMLElement>("[data-quota-panel], [data-profile-switch], [data-quota-rows], [data-quota-row]");
  return [...parts].map((part) => {
    const name = [...part.attributes].filter((a) => a.name.startsWith("data-quota-") || a.name === "data-profile-switch").map((a) => a.name).join(" ");
    const children = [...part.children].map((c) => `${c.tagName.toLowerCase()}.${(c.getAttribute("class") ?? "").trim().split(/\s+/).sort().join(".")}`);
    return `${name}: ${children.join(" | ")}`;
  });
}

let host: HTMLDivElement, root: Root;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));
async function answerAll() {
  for (let i = 0; i < 10 && fx.pending.length; i++) {
    const batch = fx.pending.splice(0);
    await act(async () => batch.forEach((p) => p.resolve()));
    await flush();
  }
}

/** Mount the chip with its chip-time reads answered (the owner opens it later), then open it with every read held. */
async function openPopover(props: { profile: string; sessionId: string; busy: boolean }): Promise<HTMLElement> {
  fx.hold = false;
  await act(async () => root.render(h(ProfileQuota, { rateLimits: null, rateLimitsAt: null, ...props })));
  await flush();
  fx.hold = true;
  const trigger = [...host.querySelectorAll<HTMLElement>("button")].find((b) => (b.dataset.tip ?? "").includes("composer.quota.title"))!;
  await act(async () => void trigger.click());
  return document.querySelector<HTMLElement>("[data-popover]")!;
}

beforeEach(() => {
  fx.gauges = [gauge("claude-0", "5h", 3600), gauge("claude-1", "7d", 86_400 * 3), gauge("claude-2", "Fable 7d", 86_400 * 3)];
  fx.pending = [];
  fx.hold = false;
  fx.noTargets = false;
  clearQuotaHistoryCache();
  clearAttributionCache();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  fx.hold = false;
  await answerAll();
  act(() => root.unmount());
  host.remove();
  document.querySelectorAll("[data-popover]").forEach((n) => n.remove());
});

describe("the quota popover keeps one outline from its first paint", () => {
  it("a Claude subscription agent that may change accounts: 切换账号 does not grow or shrink while the account kinds are read", async () => {
    lists.current = [profile("claude", "claude", null), profile("claude-b", "claude", "ca-b")];
    const features = new Set(["claude-accounts", "claude-account-switch", "quota-attribution", "profile-reset-credits"]);
    const sidebar = { active: [{ cutexSessionId: "kai", displayName: "Kai", profile: "claude", revision: 1, claudeAccount: { id: "default", kind: "subscription" }, claudeAccountSwitch: true, runtime: { status: "online" } }], retired: [], hostRows: {} };
    useApp.setState({ hosts: { active: "local", hosts: [{ id: "local" }] } as never, features, sidebar: sidebar as never, openAgent: vi.fn() } as never);
    rememberProfileList({ defaultProfile: null, profiles: lists.current }, "local");
    const popover = await openPopover({ profile: "claude", sessionId: "kai", busy: true });
    expect(fx.pending.length).toBeGreaterThan(0);
    expect(popover.querySelector("[data-profile-switch]")).not.toBeNull();
    const first = outline(popover);
    await answerAll();
    expect(outline(popover)).toEqual(first);
    // The check still greys the other account until it answers: on the list entry, not on the face.
    expect(popover.textContent).not.toContain("composer.switch.claudeAccountChecking");
  });

  it("a Codex agent with same-service targets: the 切换账号 row is there at once and stays while the targets are re-read", async () => {
    lists.current = [profile("gamma", "codex", null), profile("gamma-b", "codex", null)].map((p) => ({ ...p, allowSessionSwitch: false }) as ProfileItem);
    const features = new Set(["same-service-profile-switch-v1", "quota-attribution", "profile-reset-credits"]);
    const sidebar = { active: [{ cutexSessionId: "eva", displayName: "Eva", profile: "gamma", revision: 1, runtime: { status: "online" } }], retired: [], hostRows: {} };
    useApp.setState({ hosts: { active: "local", hosts: [{ id: "local" }] } as never, features, sidebar: sidebar as never, openAgent: vi.fn() } as never);
    rememberProfileList({ defaultProfile: null, profiles: lists.current }, "local");
    const popover = await openPopover({ profile: "gamma", sessionId: "eva", busy: false });
    expect(fx.pending.length).toBeGreaterThan(0);
    expect(popover.querySelector('[data-testid="profile-switch-select"]')).not.toBeNull();
    expect(popover.textContent).not.toContain("sameService.checking");
    const first = outline(popover);
    await answerAll();
    expect(outline(popover)).toEqual(first);
  });

  // Review fa81efaca P2-1: an answer with no target but a reason (an old runtime) keeps its reason while each open re-reads.
  it("a Codex agent whose runtime cannot switch: the reason stays on the face while the targets are re-read", async () => {
    fx.noTargets = true;
    lists.current = [profile("gamma", "codex", null), profile("gamma-b", "codex", null)].map((p) => ({ ...p, allowSessionSwitch: false }) as ProfileItem);
    const features = new Set(["same-service-profile-switch-v1", "quota-attribution", "profile-reset-credits"]);
    const sidebar = { active: [{ cutexSessionId: "ivy", displayName: "Ivy", profile: "gamma", revision: 1, runtime: { status: "online" } }], retired: [], hostRows: {} };
    useApp.setState({ hosts: { active: "local", hosts: [{ id: "local" }] } as never, features, sidebar: sidebar as never, openAgent: vi.fn() } as never);
    rememberProfileList({ defaultProfile: null, profiles: lists.current }, "local");
    const popover = await openPopover({ profile: "gamma", sessionId: "ivy", busy: false });
    expect(fx.pending.length).toBeGreaterThan(0);
    expect(popover.querySelector("[data-profile-switch]")).not.toBeNull();
    expect(popover.textContent).toContain("profile_switch_runtime_unsupported");
    const first = outline(popover);
    await answerAll();
    expect(outline(popover)).toEqual(first);
  });
});

describe("Popover: a size change moves the panel in the same frame", () => {
  it("the ResizeObserver's fit writes the new place on the panel at once, before React renders it", async () => {
    let fit: (() => void) | null = null;
    const previous = window.ResizeObserver;
    window.ResizeObserver = class {
      constructor(callback: () => void) { fit = callback; }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const { Popover } = await import("../src/renderer/src/components/Menu");
      await act(async () => root.render(h(Popover, { trigger: "chip", fillAbove: true, children: () => h("div", { "data-body": "" }, "body") })));
      const wrap = host.firstElementChild as HTMLElement;
      wrap.getBoundingClientRect = () => ({ left: 400, right: 480, top: 700, bottom: 720, width: 80, height: 20, x: 400, y: 700, toJSON() {} }) as DOMRect;
      await act(async () => host.querySelector("button")!.click());
      const panel = document.querySelector<HTMLElement>("[data-popover]")!;
      let height = 300;
      panel.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: height, width: 200, height, x: 0, y: 0, toJSON() {} }) as DOMRect;
      await act(async () => fit?.());
      expect(panel.style.top).toBe(`${700 - 300 - 6}px`);
      // The panel shrinks (a line went away): the observer's callback alone, with no React render after it.
      height = 278;
      fit!();
      expect(panel.style.top).toBe(`${700 - 278 - 6}px`);
    } finally {
      window.ResizeObserver = previous;
    }
  });
});

// @vitest-environment jsdom
// The New Agent / Quick chat opening (owner 2026-12-04: 「这个功能可以去掉了。改成服务商下不同 profile，profile 最好还同时
// 显示额度」): no provider portraits; Profiles grouped under their provider, each row with its quota from the host.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileItem, QuotaGauge } from "../src/shared/ipc";

const state = vi.hoisted(() => ({ quotas: {} as Record<string, QuotaGauge[]>, loads: [] as string[] }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join("|")}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/profileAvatar", () => ({ useProfileAvatar: () => null }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...(await original<object>()),
  useHostQuotas: () => state.quotas,
  loadHostQuota: (_host: string, name: string) => (state.loads.push(name), Promise.resolve()),
}));

const { LaunchProfileGroups } = await import("../src/renderer/src/components/LaunchProfileGroups");
const { launchQuota, profileGroups, quotaTone } = await import("../src/renderer/src/lib/launchProfileGroups");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = join(__dirname, "../src/renderer/src");
const profile = (id: string, extra: Partial<ProfileItem> = {}): ProfileItem => ({ id, name: id, authKind: "apiKey", baseUrl: null, planLabel: null, ...extra }) as unknown as ProfileItem;
const claude = (id: string) => profile(id, { authKind: "claude", cliKind: "claude" } as Partial<ProfileItem>);
const codex = (id: string) => profile(id, { authKind: "chatgpt" });
const PROFILES = [claude("ceobe"), codex("gamma"), claude("claude-work"), profile("relay", { baseUrl: "https://relay.example.net/v1" }), profile("glm", { baseUrl: "https://open.bigmodel.cn/api" })];
const NOW = Date.UTC(2026, 11, 4, 0, 0);
const at = (hours: number) => NOW / 1000 + hours * 3600;
const win = (id: string, windowLabel: string, remainingPercent: number | null, resetAt: number | null, extra: Partial<QuotaGauge> = {}): QuotaGauge =>
  ({ id, label: id, kind: "window", remainingPercent, balance: null, resetAt, windowLabel, observedAt: null, stale: false, ...extra });
const bal = (balance: string): QuotaGauge => ({ id: "primary", label: "DS", kind: "balance", remainingPercent: null, balance, resetAt: null, windowLabel: null, observedAt: null, stale: false });

describe("profileGroups", () => {
  it("providers in the launcher's order (GLM, Kimi, Gemini, Codex, Claude, DeepSeek), others after, unknown last; Profiles in host order", () => {
    expect(profileGroups(PROFILES).map((g) => [g.key, g.label, g.profiles.map((p) => p.id)])).toEqual([
      ["glm", "GLM", ["glm"]],
      ["codex", "Codex", ["gamma"]],
      ["claude", "Claude", ["ceobe", "claude-work"]],
      ["other", null, ["relay"]],
    ]);
  });
});

describe("launchQuota: one line per Profile from the host's gauges", () => {
  it("not answered yet: loading; answered with nothing usable: no data", () => {
    expect(launchQuota(undefined, "remaining", NOW)).toEqual({ kind: "loading" });
    expect(launchQuota([], "remaining", NOW)).toEqual({ kind: "none" });
    expect(launchQuota([win("primary", "5h", 40, at(1), { error: "reader failed" })], "remaining", NOW)).toEqual({ kind: "none" });
    // A window past its reset belongs to the previous window: unknown, not a stale 40 %.
    expect(launchQuota([win("primary", "5h", 40, at(-1))], "remaining", NOW)).toEqual({ kind: "none" });
  });
  it("the tightest window wins, in the owner's view, with its reset countdown", () => {
    const q = launchQuota([win("primary", "5h", 62, at(2.3)), win("extra-0", "7d", 18, at(70))], "remaining", NOW);
    expect(q).toMatchObject({ kind: "window", percent: 18, reset: "2d22h", tone: "warn" });
    expect(q.kind === "window" && q.title.split("\n")).toHaveLength(2);
    expect(launchQuota([win("primary", "5h", 62, at(2.3))], "used", NOW)).toMatchObject({ percent: 38, reset: "2h18m", tone: "ok" });
  });
  it("low quota is coloured: under 40 % left warn, under 15 % danger", () => {
    expect([quotaTone(0.5), quotaTone(0.39), quotaTone(0.14), quotaTone(0)]).toEqual(["ok", "warn", "danger", "danger"]);
    expect(launchQuota([win("primary", "5h", 7, at(0.6))], "remaining", NOW)).toMatchObject({ tone: "danger" });
  });
  it("a balance-only Profile shows its balance", () => {
    expect(launchQuota([bal("18.42")], "remaining", NOW)).toMatchObject({ kind: "balance", text: "18.42" });
    expect(launchQuota([bal("62419.18")], "remaining", NOW)).toMatchObject({ kind: "balance", text: "62.4k" });
  });
});

let node: HTMLDivElement, root: Root;
beforeEach(() => { state.quotas = {}; state.loads = []; node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
afterEach(() => { act(() => root.unmount()); node.remove(); });

async function render(props: Partial<Parameters<typeof LaunchProfileGroups>[0]> = {}) {
  const onSelect = vi.fn();
  await act(async () => root.render(h(LaunchProfileGroups, { hostId: "local", profiles: PROFILES, profileId: "gamma", auto: false, unavailable: () => null, disabled: false, onSelect, ...props })));
  return onSelect;
}
const row = (id: string) => node.querySelector<HTMLButtonElement>(`[data-launch-profile="${id}"]`)!;

describe("LaunchProfileGroups", () => {
  it("one group per provider with its name; a row per Profile; the chosen one pressed; picking selects it", async () => {
    const onSelect = await render();
    expect([...node.querySelectorAll("[data-provider]")].map((g) => [g.getAttribute("data-provider"), g.querySelector(".launch-group-title")?.textContent])).toEqual([
      ["glm", "GLM"], ["codex", "Codex"], ["claude", "Claude"], ["other", "launch.columns.other"],
    ]);
    expect(row("gamma").getAttribute("aria-pressed")).toBe("true");
    expect(row("ceobe").getAttribute("aria-pressed")).toBe("false");
    await act(async () => row("ceobe").click());
    expect(onSelect).toHaveBeenCalledWith("ceobe");
  });
  it("asks the host for every Profile's quota and shows it; no data reads 「无额度数据」; low quota carries its tone", async () => {
    state.quotas = { gamma: [win("codex-primary", "7d", 76, Date.now() / 1000 + 43 * 3600)], ceobe: [win("claude-0", "5h", 9, Date.now() / 1000 + 3600)] };
    await render();
    expect(new Set(state.loads)).toEqual(new Set(PROFILES.map((p) => p.name)));
    const quota = (id: string) => row(id).querySelector<HTMLElement>(".launch-profile-quota")!;
    expect(quota("gamma").getAttribute("data-quota")).toBe("window");
    expect(quota("gamma").textContent).toContain("composer.quota.left:76");
    expect(quota("ceobe").getAttribute("data-tone")).toBe("danger");
    expect(quota("relay").getAttribute("data-quota")).toBe("none");
    expect(quota("relay").textContent).toBe("launch.profiles.noQuota");
  });
  it("an unavailable Profile is greyed with its reason; 自动 marks the chosen Profile's group", async () => {
    await render({ auto: true, profileId: "ceobe", unavailable: (p) => (p.id === "claude-work" ? "no Claude runtime" : null) });
    expect(row("claude-work").disabled).toBe(true);
    expect(row("claude-work").title).toBe("no Claude runtime");
    expect(node.querySelector('[data-provider="claude"] .launch-group-auto')?.textContent).toBe("autoPick.auto");
    expect(node.querySelector('[data-provider="codex"] .launch-group-auto')).toBeNull();
  });
});

describe("the launcher portraits are gone", () => {
  it("no portrait component, column measuring or victory art; the launcher no longer reads lib/launchArt", () => {
    const page = readFileSync(join(SRC, "components/LaunchPage.tsx"), "utf8");
    expect(page).not.toMatch(/launchArt|LaunchProviderColumns|launchPortraits|launch-intro-with-art|showArtGreeting/);
    expect(readFileSync(join(SRC, "components/LaunchPage.css"), "utf8")).not.toMatch(/launch-column|launch-portrait|launch-art|launch-intro-with-art/);
    for (const f of ["components/LaunchProviderColumns.tsx", "components/LaunchPortraits.tsx"]) expect(() => readFileSync(join(SRC, f))).toThrow();
    for (const f of ["modules/agent-config/NewAgentPage.tsx", "modules/quick-chats/PendingChat.tsx"]) expect(readFileSync(join(SRC, f), "utf8")).not.toContain("portraitSelected");
  });
});

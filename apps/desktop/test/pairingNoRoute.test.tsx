// @vitest-environment jsdom
// r327 + r49 review (owner 2026-12-09): a QR with no address the phone can use (409 `no_pairing_route`, or a v1
// code with no address) is explained, with 「加入 Tailscale 地址重试」 and 「去开启中继」; the retry button only on
// hosts that understand `includeTailnet` and only when it was not already asked; the relay button turns a configured
// but off entry on in one click.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  features: new Set<string>(),
  relay: null as null | { locked: boolean; state: { status: { configured: boolean; enabled: boolean } | null; busy: boolean; set: ReturnType<typeof vi.fn> } },
  openSettings: vi.fn(),
}));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetFeatures: () => fx.features }));
vi.mock("../src/renderer/src/modules/users/RelayPairing", () => ({ RELAY_PAIRING_ANCHOR: "relay-pairing", useHostRelayPairing: () => fx.relay }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ openSettings: fx.openSettings }) } }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { applyTerms, DEFAULT_TERMS } = await import("../src/renderer/src/lib/terms");
  const { zhCN } = await import("../src/renderer/src/modules/users/i18n");
  return { useI18n: () => ({ locale: "zh-CN", t: (key: string, vars: Record<string, string | number> = {}) => applyTerms((zhCN as Record<string, string>)[key] ?? key, DEFAULT_TERMS["zh-CN"], "zh-CN", vars) }) };
});
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  SettingsGroup: ({ children }: { children: React.ReactNode }) => children,
  Button: ({ children, onClick, disabled }: { children: React.ReactNode; onClick(): void; disabled?: boolean }) => h("button", { type: "button", onClick, disabled }, children),
  InfoTip: ({ children }: { children: React.ReactNode }) => h("span", null, children),
}));

const { NoPairingRoute } = await import("../src/renderer/src/modules/users/PairingRoute");
const { zhCN } = await import("../src/renderer/src/modules/users/i18n");
const { en } = await import("../src/renderer/src/modules/users/i18n.en");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fx.features = new Set(["pairing-include-tailnet-v1", "relay-pairing-switch-v1"]);
  fx.relay = { locked: false, state: { status: { configured: false, enabled: false }, busy: false, set: vi.fn(async () => {}) } };
  fx.openSettings.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (props: { includeTailnet?: boolean; onRetryTailnet?: () => void } = {}) =>
  act(() => root.render(h(NoPairingRoute, { host: "EVA", includeTailnet: props.includeTailnet ?? false, busy: false, onRetryTailnet: props.onRetryTailnet ?? (() => {}) })));
const buttons = () => [...host.querySelectorAll("button")].map((b) => b.textContent);
const click = (text: string) => act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!.click());

describe("NoPairingRoute", () => {
  it("explains the empty QR and offers both ways out", () => {
    const retry = vi.fn();
    render({ onRetryTailnet: retry });
    expect(host.textContent).toContain("扫了也连不上 EVA");
    expect(host.querySelector('[data-testid="pair-no-route-relay-setup"]')?.textContent).toContain("重启 TethysUNE Core");
    expect(buttons()).toEqual(["加入 Tailscale 地址重试", "去开启中继"]);
    click("加入 Tailscale 地址重试");
    expect(retry).toHaveBeenCalledOnce();
  });

  it("turns a configured but off relay entry on in one click", () => {
    fx.relay!.state.status = { configured: true, enabled: false };
    render();
    expect(host.querySelector('[data-testid="pair-no-route-relay-setup"]')).toBeNull();
    click("去开启中继");
    expect(fx.relay!.state.set).toHaveBeenCalledWith(true);
  });

  it("an unconfigured entry leads to the 公网扫码配对 row (or its page)", () => {
    render();
    click("去开启中继");
    expect(fx.relay!.state.set).not.toHaveBeenCalled();
    expect(fx.openSettings).toHaveBeenCalledWith("access", { sub: "devices", anchor: "relay-pairing" });
  });

  it("no Tailscale retry once asked, or on a host without includeTailnet; no relay button without the switch", () => {
    render({ includeTailnet: true });
    expect(buttons()).toEqual(["去开启中继"]);
    expect(host.textContent).toContain("Tailscale 地址");
    fx.features = new Set();
    fx.relay = null;
    render();
    expect(buttons()).toEqual([]);
  });

  // Public-release defaults audit (2026-12-21): a live QR whose only route is the relay entry, switched off or not
  // listening, says no route works now and lists the options; nothing private goes into the QR on its own.
  it("a QR with only the relay entry, off or down: says why, lists the options, and adds Tailscale only on a click", () => {
    const retry = vi.fn();
    fx.relay!.state.status = { configured: true, enabled: false };
    act(() => root.render(h(NoPairingRoute, { host: "EVA", includeTailnet: false, busy: false, onRetryTailnet: retry, relayState: "off" })));
    expect(host.textContent).toContain("公网扫码配对已关闭");
    expect(host.textContent).toContain("可选做法");
    expect(host.textContent).toContain("USB / USB+SSH");
    expect(retry).not.toHaveBeenCalled();
    expect(buttons()).toEqual(["加入 Tailscale 地址重试", "去开启中继"]);
    fx.relay!.state.status = { configured: true, enabled: true };
    act(() => root.render(h(NoPairingRoute, { host: "EVA", includeTailnet: true, busy: false, onRetryTailnet: retry, relayState: "down", relayButton: false })));
    expect(host.textContent).toContain("没有在监听");
    expect(host.textContent).not.toContain("Tailscale 地址加进二维码");
    // 添加设备 already shows the 公网扫码配对 offer with its button: none here.
    expect(buttons()).toEqual([]);
    // No retry callback (another entry's QR): no Tailscale button either.
    act(() => root.render(h(NoPairingRoute, { host: "EVA", includeTailnet: false, busy: false, relayState: "off" })));
    expect(buttons()).toEqual(["去开启中继"]);
  });

  it("ships zh-CN and en for every new key", () => {
    for (const key of ["users.pair.noRoute", "users.pair.noRouteTailnet", "users.pair.noRoute.relaySetup", "users.pair.noRoute.retryTailnet", "users.pair.noRoute.openRelay", "users.pair.noRoute.relayOff", "users.pair.noRoute.relayDown", "users.pair.noRoute.options", "users.pair.noRoute.optionsNoTailnet", "users.pair.routeRelayUnknown"]) {
      expect((zhCN as Record<string, string>)[key]).toBeTruthy();
      expect((en as Record<string, string>)[key]).toBeTruthy();
    }
    expect((zhCN as Record<string, string>)["users.pair.noRoute"]).not.toContain("请开启 Tailscale");
  });
});

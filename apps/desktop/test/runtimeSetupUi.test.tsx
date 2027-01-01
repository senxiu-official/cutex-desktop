// @vitest-environment jsdom
// 开始使用 step 2 「你想用什么」 (modules/start/SetupChoices) and the runtime card (modules/start/RuntimeCard) on a host
// with cutex runtime-setup (owner 2026-12-09): each option's status from cutex, install in place with no second
// confirmation, an external program's official page and 重新检测, a cutex update, preset chips for an API key, the
// plain-words 「不在上面」, a host without the route, and the card's add / install / 我知道了.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  const setup = {
    contractVersion: 1,
    platform: "windows-x64",
    managed: true,
    index: { status: "ready", channel: "stable", sequence: 7 },
    operation: null as unknown,
    components: [
      { name: "native", supported: true, installed: true, installable: false, versions: [] },
      { name: "claude-runtime", supported: true, recommendedVersion: "2.1.0", installable: true, versions: [{ version: "2.1.0", sizeBytes: 38_400_000, installable: true, signatureStatus: "indexVerified" }] },
      { name: "antigravity-runtime", supported: true, installed: true, dependencies: [{ id: "agy", status: "missing", instructionsUrl: "https://antigravity.google/download" }], versions: [] },
      { name: "kimi-runtime", supported: true, versions: [] },
    ],
    requirements: [
      { profileKind: "chatgpt", component: "native", status: "ready", issues: [] },
      { profileKind: "claude", component: "claude-runtime", status: "setupRequired", issues: [{ code: "component_missing" }], canCreateProfile: true },
      { profileKind: "antigravity", component: "antigravity-runtime", status: "setupRequired", issues: [{ code: "external_dependency_missing", dependency: "agy" }] },
      { profileKind: "kimi", component: "kimi-runtime", status: "setupRequired", issues: [{ code: "component_requires_cutex_update" }] },
      { profileKind: "apiKey", component: "native", status: "ready", presetId: "deepseek", issues: [] },
      { profileKind: "apiKey", component: "native", status: "ready", presetId: "openrouter", issues: [] },
    ],
  };
  const api = {
    runtimeSetup: vi.fn(async (_q: unknown): Promise<unknown> => fx.setup),
    runtimeSetupAction: vi.fn(async (_a: string, _b: unknown) => ({ ok: true, operation: null })),
    components: vi.fn(async (): Promise<unknown> => null),
    antigravityStatus: vi.fn(),
    refreshAntigravityStatus: vi.fn(),
    openExternal: vi.fn(),
  };
  return {
    setup: setup as unknown,
    api,
    profiles: null as null | { defaultProfile: string | null; profiles: unknown[] },
    features: new Set<string>(),
    state: { openSettings: vi.fn() },
    sidebar: null as null | { active: { cutexSessionId: string }[]; retired: { cutexSessionId: string }[] },
    sidebarReads: 0,
  };
});

vi.mock("../src/renderer/src/store", () => ({
  featuresOf: () => fx.features,
  sidebarOf: () => { fx.sidebarReads++; return fx.sidebar; },
  useApp: Object.assign((select: (s: typeof fx.state) => unknown) => select(fx.state), { getState: () => fx.state }),
}));
vi.mock("../src/renderer/src/bridge", async () => {
  const { readRuntimeSetup } = await import("../src/shared/runtimeSetup");
  const api = { ...fx.api, runtimeSetup: async (q: unknown) => { const raw = await fx.api.runtimeSetup(q); return raw ? readRuntimeSetup(raw) : null; } };
  return { api, apiFor: () => api, bridge: { on: () => () => {} } };
});
vi.mock("../src/renderer/src/lib/hostSwitch", async (orig) => ({ ...(await orig<object>()), onHostReset: () => () => {} }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${Object.values(v).join("|")}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/useProfilePresets", async () => {
  const { FALLBACK_PRESETS } = await import("../src/renderer/src/lib/profilePresets");
  return { useProfilePresets: () => FALLBACK_PRESETS };
});
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({
  cachedProfileList: () => fx.profiles,
  loadProfileList: vi.fn(async () => fx.profiles),
  onProfileListChange: () => () => {},
}));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ InfoTip: ({ children }: { children?: React.ReactNode }) => h("span", { "data-info": "" }, children) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SetupChoices } = await import("../src/renderer/src/modules/start/SetupChoices");
const { RuntimeCard } = await import("../src/renderer/src/modules/start/RuntimeCard");
const { useRuntimeSetupStore } = await import("../src/renderer/src/lib/runtimeSetupStore");
const { reloadStartState, useStartState } = await import("../src/renderer/src/modules/start/state");

// The store keeps a reload timer per host across tests (fake timers): a new host id each test.
let hostN = 0;
let host = "h0";
let root: Root;
let el: HTMLDivElement;
const base = fx.setup;

beforeEach(() => {
  vi.useFakeTimers();
  host = `h${++hostN}`;
  localStorage.clear();
  reloadStartState();
  useRuntimeSetupStore.setState({ byHost: {} });
  fx.setup = base;
  fx.profiles = null;
  fx.api.runtimeSetup.mockClear();
  fx.api.runtimeSetupAction.mockClear();
  fx.api.components.mockReset();
  fx.features.clear();
  fx.sidebar = null;
  fx.api.antigravityStatus.mockReset();
  fx.api.refreshAntigravityStatus.mockReset();
  fx.api.openExternal.mockClear();
  fx.state.openSettings.mockClear();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});

afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.useRealTimers();
});

async function show(node: React.ReactElement) {
  await act(async () => root.render(node));
  await act(async () => void vi.advanceTimersByTime(10));
  await act(async () => void (await Promise.resolve()));
}
const q = (sel: string) => el.querySelector<HTMLElement>(sel);
const click = async (sel: string) => {
  const node = q(sel);
  if (!node) throw new Error(`missing ${sel}`);
  await act(async () => node.click());
};

describe("「你想用什么」", () => {
  it("lists the seven options with cutex's status for each", async () => {
    await show(h(SetupChoices, { hostId: host }));
    const rows = [...el.querySelectorAll<HTMLElement>("[data-start-setup-choice]")].map((r) => `${r.dataset.startSetupChoice}:${r.dataset.status}`);
    expect(rows).toEqual(["chatgpt:ready", "claude:install", "google:external", "kimiAccount:update", "apiKey:ready", "custom:ready", "other:"]);
    expect(q('[data-start-setup-choice="claude"]')?.textContent).toContain("start.setup.status.installSize:38.4 MB");
  });

  // Review P1-9 P2-3: each pick opens that choice's detail; the keyboard focus stays on the card, so ↓ ↓ walks on.
  it("consecutive ↓ from ChatGPT keep the focus on the picked card: Claude, then Google", async () => {
    await show(h(SetupChoices, { hostId: host }));
    q('[data-start-setup-choice="chatgpt"]')!.focus();
    for (const id of ["claude", "google"]) {
      await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
      expect((document.activeElement as HTMLElement).dataset.startSetupChoice).toBe(id);
      expect(q(`[data-start-setup-choice="${id}"]`)!.getAttribute("aria-checked")).toBe("true");
    }
  });

  it("installs in place with the size on the button and no second confirmation", async () => {
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="claude"]');
    expect(q("[data-start-setup-install-button]")?.textContent).toBe("start.setup.install.button:38.4 MB");
    await click("[data-start-setup-install-button]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledWith("install", { name: "claude-runtime", version: "2.1.0" });
  });

  it("opens the official page of an external program and checks again", async () => {
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="google"]');
    expect(q('[data-start-setup-dep="agy"]')?.dataset.depStatus).toBe("missing");
    expect(q("[data-gemini-edit]")).toBeNull();
    await click("[data-start-setup-guide]");
    expect(fx.api.openExternal).toHaveBeenCalledWith("https://antigravity.google/download");
    await click("[data-start-setup-detect]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledWith("detect", { name: "antigravity-runtime" });
  });

  it.each([false, true])("blocks an absent sign-in route (feature advertised = %s)", async (advertised) => {
    if (advertised) fx.features.add("antigravity-runtime-profiles");
    fx.api.antigravityStatus.mockResolvedValue(null);
    fx.setup = { ...(base as object), requirements: [], components: [{ name: "antigravity-runtime", installed: true, versions: [] }] };
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="google"]');
    expect(fx.api.antigravityStatus).toHaveBeenCalledTimes(advertised ? 1 : 0);
    expect(q("[data-gemini-login]")?.dataset.disabledReason).toBe("antigravity.setup.noSignIn");
    await click("[data-gemini-login]");
    expect(fx.api.refreshAntigravityStatus).not.toHaveBeenCalled();
  });

  it("disables a missing refresh route but keeps a temporary error retryable", async () => {
    fx.features.add("antigravity-runtime-profiles");
    fx.api.antigravityStatus.mockResolvedValue({ status: "unknown" });
    fx.api.refreshAntigravityStatus.mockResolvedValueOnce({ ok: false, error: { code: "try_again", message: "offline" } })
      .mockResolvedValueOnce({ ok: false, error: { code: "not_found", message: "refresh unavailable" } });
    fx.setup = { ...(base as object), requirements: [], components: [{ name: "antigravity-runtime", installed: true, versions: [] }] };
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="google"]');
    await click("[data-gemini-login]");
    expect(q("[data-gemini-setup]")?.textContent).toContain("try_again");
    await click("[data-gemini-login]");
    expect(q("[data-gemini-login]")?.dataset.disabledReason).toBe("antigravity.setup.noSignIn");
    await click("[data-gemini-login]");
    expect(fx.api.refreshAntigravityStatus).toHaveBeenCalledTimes(2);
  });

  it("requires explicit application and waits for a fresh setup read before showing ready", async () => {
    const name = "antigravity-runtime";
    const version = "current";
    const component = { name, installed: true, selectedVersion: version, downloadedVersion: version, needsApply: true,
      setupStage: "ready", loginStatus: "ready", dependencies: ["agy", "node", "npmPackages"].map((id) => ({ id, status: "ready" })),
      versions: [{ version, installable: true, installed: true, signatureStatus: "manifestVerified" }] };
    const setup = { ...(base as object), components: [component], requirements: [{ profileKind: "antigravity", status: "ready", issues: [] }] };
    fx.setup = setup;
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="google"]');
    expect(q("[data-gemini-stage]")?.dataset.geminiStage).toBe("needsApply");
    expect(q("[data-gemini-install]")?.textContent).toBe("antigravity.setup.applyPaths");
    expect(q("[data-gemini-setup]")?.textContent).toContain("antigravity.setup.applyHelp");
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
    await click("[data-gemini-install]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledExactlyOnceWith("install", { name, version });
    expect(q("[data-gemini-stage]")?.dataset.geminiStage).toBe("needsApply");
    fx.setup = { ...setup, components: [{ ...component, needsApply: false }], operation: { name, id: "apply", action: "install", state: "done" } };
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    expect(q("[data-gemini-stage]")?.dataset.geminiStage).toBe("ready");
    expect(q("[data-gemini-install]")).toBeNull();
  });

  it("submits the downloaded version explicitly after the host verifies all three paths", async () => {
    const name = "antigravity-runtime";
    const version = "downloaded";
    const dependencies = ["agy", "node", "npmPackages"].map((id) => ({ id, status: "ready" }));
    fx.setup = { ...(base as object), components: [{ name, installed: true, selectedVersion: version, downloadedVersion: version,
      setupStage: "dependencies", loginStatus: "cliMissing", dependencies, versions: [{ version, installable: true, installed: true, signatureStatus: "indexVerified" }] }],
      requirements: [{ profileKind: "antigravity", status: "setupRequired", issues: [{ code: "component_not_ready" }] }] };
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="google"]');
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
    await click("[data-gemini-install]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledExactlyOnceWith("install", { name, version });
  });

  it("says when 重新检测 still does not find the program", async () => {
    fx.setup = { ...(base as object), operation: { id: "d-1", name: "antigravity-runtime", action: "detect", state: "succeeded", result: { dependencies: [{ id: "agy", status: "missing" }] } } };
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="google"]');
    expect(q("[data-start-setup-still-missing]")?.textContent).toBe("start.setup.external.stillMissing:agy");
  });

  it("sends a runtime that comes with cutex to the backend update, code shown", async () => {
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="kimiAccount"]');
    expect(q('[data-start-setup-detail="kimiAccount"]')?.textContent).toContain("component_requires_cutex_update");
    const update = [...el.querySelectorAll("button")].find((b) => b.textContent === "start.setup.update.button")!;
    await act(async () => update.click());
    expect(fx.state.openSettings).toHaveBeenCalledWith("backend");
  });

  it("offers cutex's API-key presets and opens the short form on the one picked", async () => {
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="apiKey"]');
    expect([...el.querySelectorAll<HTMLElement>("[data-start-setup-preset]")].map((b) => b.dataset.startSetupPreset)).toEqual(["deepseek", "openrouter"]);
    await click('[data-start-setup-preset="deepseek"]');
    await click('[data-start-setup-continue="apiKey"]');
    expect(fx.state.openSettings).toHaveBeenCalledWith("profiles", { create: true, simple: true, createKind: "apiKey", createPreset: "deepseek" });
  });

  it("explains an unlisted provider in plain words and points to the custom option", async () => {
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="other"]');
    const text = q('[data-start-setup-detail="other"]')?.textContent ?? "";
    expect(text).toContain("start.setup.other.why");
    expect(text).toContain("OpenRouter");
  });

  it("keeps working on a host without the route: no status words, 继续 still opens the form", async () => {
    fx.setup = null;
    await show(h(SetupChoices, { hostId: host }));
    expect([...el.querySelectorAll<HTMLElement>("[data-start-setup-choice]")].every((r) => r.dataset.status === "")).toBe(true);
    await click('[data-start-setup-choice="claude"]');
    await click('[data-start-setup-continue="claude"]');
    expect(fx.state.openSettings).toHaveBeenCalledWith("profiles", { create: true, simple: true, createKind: "claude" });
  });

  it("asks once per option on a host without the onboarding extension", async () => {
    const { requirements: _r, ...v1 } = base as Record<string, unknown>;
    fx.setup = v1;
    fx.api.runtimeSetup.mockImplementation(async (query: unknown) => (query && (query as { profileKind: string }).profileKind === "claude" ? { ...v1, requirement: { profileKind: "claude", component: "claude-runtime", status: "setupRequired", issues: [{ code: "component_missing" }] } } : v1));
    await show(h(SetupChoices, { hostId: host }));
    expect(fx.api.runtimeSetup).toHaveBeenCalledWith({ profileKind: "claude", runtime: "claude" });
    expect(q('[data-start-setup-choice="claude"]')?.dataset.status).toBe("install");
    fx.api.runtimeSetup.mockImplementation(async () => fx.setup);
  });
});

describe("the runtime card", () => {
  it("says what is used now, what else can be added with what it needs, and closes on 我知道了", async () => {
    fx.profiles = { defaultProfile: "gpt", profiles: [{ id: "gpt", name: "gpt", cliKind: "codex", authKind: "chatgpt" }] };
    const states: boolean[] = [];
    function Probe() {
      states.push(useStartState().runtimeCardSeen);
      return null;
    }
    await show(h("div", null, h(RuntimeCard, { hostId: host }), h(Probe)));
    expect(q("[data-start-runtime-card]")?.textContent).toContain("start.runtime.now:ChatGPT");
    expect([...el.querySelectorAll<HTMLElement>("[data-start-runtime-more]")].map((r) => r.dataset.startRuntimeMore)).toEqual(["claude", "google", "kimiAccount"]);
    await click('[data-start-runtime-install="claude-runtime"]');
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledWith("install", { name: "claude-runtime", version: "2.1.0" });
    await click("[data-start-runtime-download]");
    expect(fx.api.openExternal).toHaveBeenCalledWith("https://antigravity.google/download");
    await click('[data-start-runtime-add="claude"]');
    expect(fx.state.openSettings).toHaveBeenCalledWith("profiles", { create: true, simple: true, createKind: "claude" });
    await click("[data-start-runtime-ok]");
    expect(states.at(-1)).toBe(true);
  });
});

// 0.3.0 plan batch C (cutex runtime-setup-uninstall-v1): a component installed from here, that nothing uses yet, can be
// uninstalled again; the consequence is next to the button (no second confirmation) and every refusal says why in words.
const { recordInstall, installReceipt } = await import("../src/renderer/src/lib/setupInstallReceipts");

// 0.3.0 plan batch C (cutex runtime-setup-uninstall-v1): a component installed through Cutex from this desktop, that
// nothing uses yet, can be uninstalled again; the consequence is next to the button (no second confirmation) and every
// refusal says why in words. Review P3: the receipt stays until it really finished, the focus follows, a refusal naming
// agents greys the button until the agent list changes, and only this desktop's own outcome is shown.
describe("撤销安装", () => {
  const raw = () => base as { components: Record<string, unknown>[]; requirements: Record<string, unknown>[] };
  const claudeRow = { installed: true, selectedVersion: "2.1.0", installable: false, versions: [{ version: "2.1.0", sizeBytes: 38_400_000, installed: true, installable: false, signatureStatus: "indexVerified" }] };
  const setupWith = (operation: unknown, installed: boolean) => {
    fx.setup = {
      ...raw(), operation,
      components: raw().components.map((c) => (c.name === "claude-runtime" && installed ? { ...c, ...claudeRow } : c)),
      requirements: raw().requirements.map((r) => (r.profileKind === "claude" && installed ? { ...r, status: "ready", issues: [] } : r)),
    };
  };
  const claudeInstalled = (operation: unknown = null) => setupWith(operation, true);
  const ready = () => {
    claudeInstalled();
    fx.features.add("runtime-setup-uninstall-v1");
    recordInstall(host, "claude-runtime", "2.1.0");
  };
  const open = async () => {
    await show(h(SetupChoices, { hostId: host }));
    await click('[data-start-setup-choice="claude"]');
  };
  /** cutex reads again (the store's reload after an action, or a component event). */
  const reread = async () => {
    await act(async () => void vi.advanceTimersByTime(2100));
    await act(async () => void (await Promise.resolve()));
    await act(async () => void (await Promise.resolve()));
  };
  const running = { id: "op-u1", name: "claude-runtime", action: "uninstall", state: "running", step: "remove" };
  const accept = () => fx.api.runtimeSetupAction.mockResolvedValueOnce({ ok: true, value: running } as never);
  const refuse = (code: string, uninstall?: unknown, status = 409) => fx.api.runtimeSetupAction.mockResolvedValueOnce({ ok: false, error: { status, code, message: `${code} (mock)`, ...(uninstall ? { uninstall } : {}) } } as never);
  const alert = () => q("[data-start-setup-uninstall-refusal]");
  const button = () => q("[data-start-setup-uninstall-button]");
  /** Press 撤销安装; cutex accepts and the operation ends as `end` (the row as `installedAfter`). */
  const uninstallEndingAs = async (end: Record<string, unknown>, installedAfter: boolean) => {
    accept();
    await click("[data-start-setup-uninstall-button]");
    claudeInstalled(running);
    await reread();
    setupWith({ ...running, ...end }, installedAfter);
    await reread();
  };

  it("offers it for this desktop's install on a host with the capability, says what goes and what stays, and sends name and version", async () => {
    ready();
    await open();
    expect(q("[data-start-setup-uninstall]")?.textContent).toContain("start.setup.uninstall.what:");
    expect(q("[data-start-setup-uninstall]")?.textContent).toContain("2.1.0|38.4 MB");
    accept();
    await click("[data-start-setup-uninstall-button]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledWith("uninstall", { name: "claude-runtime", version: "2.1.0" });
    // No confirmation step: cutex was asked on the first press.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("is not offered without the capability, without this desktop's receipt, or for Native", async () => {
    claudeInstalled();
    recordInstall(host, "claude-runtime", "2.1.0");
    recordInstall(host, "native", "r327");
    await open();
    expect(button()).toBeNull();
    act(() => root.unmount());
    root = createRoot(el);
    fx.features.add("runtime-setup-uninstall-v1");
    localStorage.clear();
    await open();
    expect(button()).toBeNull();
    await click('[data-start-setup-choice="chatgpt"]');
    expect(button()).toBeNull();
  });

  it("keeps the receipt until the uninstall finished; the focus follows to the progress, then to what was freed", async () => {
    ready();
    await open();
    accept();
    await click("[data-start-setup-uninstall-button]");
    expect(installReceipt(host, "claude-runtime")).toBe("2.1.0");
    claudeInstalled(running);
    await reread();
    expect(q("[data-start-setup-uninstalling]")?.textContent).toContain("start.setup.uninstall.running:");
    expect(document.activeElement).toBe(q("[data-start-setup-uninstalling]"));
    expect(installReceipt(host, "claude-runtime")).toBe("2.1.0");
    setupWith({ ...running, state: "done", result: { name: "claude-runtime", version: "2.1.0", freedBytes: 38_400_000 } }, false);
    await reread();
    expect(q("[data-start-setup-uninstalled]")?.textContent).toBe("start.setup.uninstall.done:start.setup.component.claude-runtime|38.4 MB");
    expect(document.activeElement).toBe(q("[data-start-setup-uninstalled]"));
    expect(q("[data-start-setup-install-button]")).not.toBeNull();
    expect(installReceipt(host, "claude-runtime")).toBeNull();
  });

  it("does not show another desktop's (or an earlier) outcome", async () => {
    fx.features.add("runtime-setup-uninstall-v1");
    setupWith({ ...running, state: "done", result: { freedBytes: 38_400_000 } }, false);
    await open();
    expect(q("[data-start-setup-uninstalled]")).toBeNull();
    setupWith({ ...running, state: "failed", errorCode: "uninstall_incomplete", error: "files stayed" }, false);
    await reread();
    expect(alert()).toBeNull();
  });

  it("names the agents that use it, greys the button with why until the agent list changes, and points to 设置 → 运行时", async () => {
    ready();
    fx.sidebar = { active: [{ cutexSessionId: "cutex.a" }], retired: [{ cutexSessionId: "cutex.b" }] };
    refuse("in_use_by_agents", {
      references: [
        { cutexSessionId: "cutex.a", name: "Ari", archived: false, via: "pin" },
        { cutexSessionId: "cutex.b", name: "Bo", archived: true, via: "pin" },
        { cutexSessionId: "cutex.5b1f0c9e-0000", name: null, archived: false, via: "undo" },
      ],
      referenceCount: 7, selected: null, installed: [],
    });
    await open();
    await click("[data-start-setup-uninstall-button]");
    const text = alert()?.textContent ?? "";
    expect(alert()?.dataset.startSetupUninstallRefusal).toBe("in_use_by_agents");
    expect(document.activeElement).toBe(alert());
    expect(text).toContain("start.setup.uninstall.refusal.in_use_by_agents:");
    expect(text).toContain("Ari");
    expect(text).toContain("start.setup.uninstall.archived:Bo");
    expect(text).toContain("start.setup.uninstall.viaUndo:start.setup.uninstall.unnamed:5b1f0c9e");
    expect(text).toContain("start.setup.uninstall.andMore:");
    expect(text).toContain("|7");
    // Pressing again would hear the same: the button waits, saying why.
    expect(button()?.getAttribute("aria-disabled")).toBe("true");
    expect(button()?.dataset.tip).toBe("start.setup.uninstall.blockedInUse");
    fx.api.runtimeSetupAction.mockClear();
    await click("[data-start-setup-uninstall-button]");
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
    await click("[data-start-setup-uninstall-runtime]");
    expect(fx.state.openSettings).toHaveBeenCalledWith("runtime");
    // An archived agent was deleted: the list changed, so it may be tried again.
    fx.sidebar = { active: [{ cutexSessionId: "cutex.a" }], retired: [] };
    await show(h(SetupChoices, { hostId: host }));
    expect(button()?.getAttribute("aria-disabled")).toBeNull();
  });

  // audit3 P3-15: the agent list was copied, sorted and joined on every render whether or not a refusal named agents,
  // and with the same names a changed reference (a pin moved) never re-enabled the button. Review R1: 再检查一次 pressed
  // 撤销安装 itself; it now only reads the host's component list and gives the button back when nothing pins the version.
  it("reads the agent list only while agents block it; 再检查一次 only reads and gives the button back once nothing pins it", async () => {
    ready();
    fx.sidebar = { active: [{ cutexSessionId: "cutex.a" }], retired: [] };
    fx.sidebarReads = 0;
    await open();
    await show(h(SetupChoices, { hostId: host }));
    expect(fx.sidebarReads).toBe(0);
    expect(q("[data-start-setup-uninstall-recheck]")).toBeNull();
    refuse("in_use_by_agents", { references: [{ cutexSessionId: "cutex.a", name: "Ari", archived: false, via: "pin" }], referenceCount: 1, selected: null, installed: [] });
    await click("[data-start-setup-uninstall-button]");
    expect(fx.sidebarReads).toBeGreaterThan(0);
    expect(button()?.getAttribute("aria-disabled")).toBe("true");
    fx.api.runtimeSetupAction.mockClear();
    const pinned = (n: number) => ({ components: [{ name: "claude-runtime", versions: [{ version: "2.2.0", pinnedBy: 4 }, { version: "2.1.0", pinnedBy: n }] }] });
    const recheck = async () => {
      await click("[data-start-setup-uninstall-recheck]");
      await act(async () => void (await Promise.resolve()));
    };
    // Still pinned: the button keeps waiting and says how many; nothing was uninstalled.
    fx.api.components.mockResolvedValueOnce(pinned(1));
    await recheck();
    expect(fx.api.components).toHaveBeenCalledTimes(1);
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
    expect(q("[data-start-setup-uninstall-checked]")?.textContent).toBe("start.setup.uninstall.stillUsed:1");
    expect(button()?.getAttribute("aria-disabled")).toBe("true");
    // A read that failed says so (the error stays visible) and changes nothing.
    fx.api.components.mockRejectedValueOnce(new Error("host_unreachable"));
    await recheck();
    expect(q("[data-start-setup-uninstall-checked]")?.textContent).toBe("start.setup.uninstall.checkFailed:host_unreachable");
    expect(button()?.getAttribute("aria-disabled")).toBe("true");
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
    // Same names, but the pin itself went: the check still uninstalls nothing, the button comes back.
    fx.api.components.mockResolvedValueOnce(pinned(0));
    await recheck();
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
    expect(button()?.getAttribute("aria-disabled")).toBeNull();
    expect(q("[data-start-setup-uninstall-recheck]")).toBeNull();
    // Only the owner's press asks cutex to uninstall, and cutex still decides.
    accept();
    await click("[data-start-setup-uninstall-button]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledTimes(1);
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledWith("uninstall", expect.objectContaining({ name: "claude-runtime" }));
    expect(alert()).toBeNull();
  });

  // Review P2: upgrade undo records keep the version but are not in the component list's pinnedBy. 再检查一次 does not
  // say it can be tried again (cutex would refuse again, in a loop); it says where to give the undo up, and the button
  // comes back only after this window gave an undo record up.
  it("with only undo records keeping it: says so (not 「在用」), and 再检查一次 waits until an undo record was given up", async () => {
    const { noteUndoDiscarded } = await import("../src/renderer/src/lib/undoDiscards");
    ready();
    fx.sidebar = { active: [{ cutexSessionId: "cutex.a" }], retired: [] };
    refuse("in_use_by_agents", { references: [{ cutexSessionId: "cutex.a", name: "Ari", archived: false, via: "undo" }], referenceCount: 1, selected: null, installed: [] });
    await open();
    await click("[data-start-setup-uninstall-button]");
    expect(alert()?.textContent).toContain("start.setup.uninstall.refusal.heldByUndo:start.setup.component.claude-runtime|1|Ari");
    expect(alert()?.textContent).not.toContain("refusal.in_use_by_agents");
    expect(button()?.dataset.tip).toBe("start.setup.uninstall.blockedByUndo");
    fx.api.runtimeSetupAction.mockClear();
    const free = { components: [{ name: "claude-runtime", versions: [{ version: "2.1.0", pinnedBy: 0 }] }] };
    const recheck = async () => {
      await click("[data-start-setup-uninstall-recheck]");
      await act(async () => void (await Promise.resolve()));
    };
    fx.api.components.mockResolvedValueOnce(free);
    await recheck();
    expect(q("[data-start-setup-uninstall-checked]")?.textContent).toBe("start.setup.uninstall.undoHolds:1");
    expect(button()?.getAttribute("aria-disabled")).toBe("true");
    expect(q("[data-start-setup-uninstall-recheck]")).not.toBeNull();
    // The undo given up on the 「{{agent}}程序」 page (this window): the next check gives the button back.
    noteUndoDiscarded(host);
    fx.api.components.mockResolvedValueOnce(free);
    await recheck();
    expect(button()?.getAttribute("aria-disabled")).toBeNull();
    expect(q("[data-start-setup-uninstall-checked]")?.textContent).toBe("start.setup.uninstall.nowFree");
    expect(fx.api.runtimeSetupAction).not.toHaveBeenCalled();
  });

  it("says each other refusal in words, keeps an unknown code visible, and asks to wait when the host was busy", async () => {
    ready();
    await open();
    const cases: [string, unknown, string, boolean, boolean, number?][] = [
      ["in_use_by_agents", undefined, "start.setup.uninstall.refusal.inUseUnlisted:", false, true],
      ["version_changed", { references: [], referenceCount: 0, selected: "2.1.0", installed: ["2.1.0", "2.2.0"] }, "start.setup.uninstall.refusal.versionsNow:", false, true],
      ["version_busy", { references: [], referenceCount: 0, selected: null, installed: [] }, "start.setup.uninstall.refusal.version_busy:", true, false],
      ["upgrade_blocked", undefined, "start.setup.uninstall.refusal.upgrade_blocked:", true, false],
      ["component_unavailable", undefined, "start.setup.uninstall.refusal.component_unavailable:", true, false, 503],
      ["runtime_uninstall_quarantined", undefined, "start.setup.uninstall.refusal.other", false, false],
    ];
    for (const [code, details, words, wait, runtime, status] of cases) {
      // A new agent list each round: the in-use refusal greys the button only until the list changes.
      fx.sidebar = { active: [{ cutexSessionId: `cutex.${code}` }], retired: [] };
      await show(h(SetupChoices, { hostId: host }));
      refuse(code, details, status);
      await click("[data-start-setup-uninstall-button]");
      expect(alert()?.dataset.startSetupUninstallRefusal).toBe(code);
      expect(alert()?.textContent).toContain(words);
      expect(alert()?.textContent).toContain(`start.setup.code:${code}`);
      expect(alert()?.textContent?.includes("start.setup.uninstall.retryLater")).toBe(wait);
      expect(!!q("[data-start-setup-uninstall-runtime]")).toBe(runtime);
      // The button stays for another try; the generic 「没有完成」 line is not shown as well.
      expect(button()).not.toBeNull();
      expect(q("[data-start-setup-refusal]")).toBeNull();
    }
    expect(alert()?.textContent).toContain("runtime_uninstall_quarantined (mock)");
  });

  it("a recheck that fails before unselecting keeps the receipt and the button for another try", async () => {
    ready();
    await open();
    await uninstallEndingAs({ state: "failed", errorCode: "version_busy", error: "running" }, true);
    expect(alert()?.dataset.startSetupUninstallRefusal).toBe("version_busy");
    expect(alert()?.textContent).toContain("start.setup.uninstall.refusal.version_busy:");
    expect(alert()?.textContent).toContain("start.setup.uninstall.retryLater");
    expect(button()).not.toBeNull();
    expect(installReceipt(host, "claude-runtime")).toBe("2.1.0");
  });

  it("after unselecting: says it is no longer used for new agents, its files stay, and how they go", async () => {
    ready();
    await open();
    await uninstallEndingAs({ state: "failed", errorCode: "in_use_by_agents", error: "agents started using it" }, false);
    expect(alert()?.dataset.unselected).toBe("");
    expect(alert()?.textContent).toContain("start.setup.uninstall.unselected.in_use_by_agents:");
    expect(button()).toBeNull();
    expect(q("[data-start-setup-failed]")).toBeNull();
    await click("[data-start-setup-uninstall-runtime]");
    expect(fx.state.openSettings).toHaveBeenCalledWith("runtime");
  });

  it("says when the files stayed behind (uninstall_incomplete) and for any other late failure", async () => {
    ready();
    await open();
    await uninstallEndingAs({ state: "failed", errorCode: "uninstall_incomplete", error: "files were not removed (io_error)" }, false);
    expect(alert()?.textContent).toContain("start.setup.uninstall.refusal.uninstall_incomplete:");
    act(() => root.unmount());
    root = createRoot(el);
    host = `h${++hostN}`;
    ready();
    await open();
    await uninstallEndingAs({ state: "failed", errorCode: "runtime_prune_recheck_timeout", error: "recheck timed out" }, false);
    expect(alert()?.textContent).toContain("start.setup.uninstall.unselected.other:");
    expect(alert()?.textContent).toContain("recheck timed out");
    expect(alert()?.textContent).toContain("start.setup.code:runtime_prune_recheck_timeout");
  });
});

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
    openExternal: vi.fn(),
  };
  return {
    setup: setup as unknown,
    api,
    profiles: null as null | { defaultProfile: string | null; profiles: unknown[] },
    state: { openSettings: vi.fn() },
  };
});

vi.mock("../src/renderer/src/store", () => ({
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
    await click("[data-start-setup-guide]");
    expect(fx.api.openExternal).toHaveBeenCalledWith("https://antigravity.google/download");
    await click("[data-start-setup-detect]");
    expect(fx.api.runtimeSetupAction).toHaveBeenCalledWith("detect", { name: "antigravity-runtime" });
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

// @vitest-environment jsdom
// Onboarding (owner 2026-10-19): wording presets (lib/termPresets) and when the introduction / a version's
// 新功能 open by themselves (lib/onboarding automaticView); the introduction is only the question (onboarding v3) and
// the hidden Maid chip (now on 自定义桌面).
import { act, createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mountedRoots = new Set<ReturnType<typeof createRoot>>();
afterEach(() => { act(() => { mountedRoots.forEach((root) => root.unmount()); mountedRoots.clear(); }); document.body.replaceChildren(); });

const fx = vi.hoisted(() => ({
  profiles: [] as unknown[], openPage: vi.fn(), daemon: { kind: "connecting" },
  sidebar: { active: [] as { cutexSessionId: string }[] },
  start: { replied: false, agent: null as { hostId: string; sessionId: string } | null },
}));
vi.mock("../src/renderer/src/lib/startState", async (original) => ({
  ...(await original<object>()), useStartState: () => fx.start,
}));

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "zh-CN", setLocale: () => {} }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => {
  const state = { daemon: fx.daemon, sidebar: fx.sidebar, openSettings: () => {}, openPage: fx.openPage, notify: () => {}, hosts: { active: "local" }, features: new Set<string>(), byHost: {} };
  return {
    ...(await importOriginal<object>()),
    useApp: Object.assign((select: (s: unknown) => unknown) => select(state), { getState: () => state, setState: () => {}, subscribe: () => () => {} }),
  };
});
vi.mock("../src/renderer/src/lib/profileSnapshot", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  cachedProfileList: () => ({ profiles: fx.profiles }),
  loadProfileList: async () => ({ profiles: fx.profiles }),
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const { applyTermPreset, currentTermPreset, termPresets } = await import("../src/renderer/src/lib/termPresets");
const { getTermOverrides, resolveTerms } = await import("../src/renderer/src/lib/terms");
const { automaticView, closeOnboarding, getOnboarding, ONBOARDING_REVISION, openOnboarding, setTestEveryBuild, resetOnboardingForTest, setWhatsNewEnabled, testView, useOnboardingView } = await import("../src/renderer/src/lib/onboarding");
const { OnboardingHost } = await import("../src/renderer/src/components/OnboardingDialog");
const { TermsStep } = await import("../src/renderer/src/components/OnboardingSteps");

describe("wording presets", () => {
  it("Chinese offers 智能体 / 代理 / agent and the Maid easter egg last; other languages default + Maid", () => {
    expect(termPresets("zh-CN").map((p) => p.id)).toEqual(["default", "daili", "english", "maid"]);
    expect(termPresets("zh-CN").at(-1)!.easterEgg).toBe(true);
    expect(termPresets("en").map((p) => p.id)).toEqual(["default", "maid"]);
  });

  it("a preset replaces the language's wording, is recognised, and default clears it", () => {
    expect(currentTermPreset("zh-CN")).toBe("default");
    applyTermPreset("zh-CN", "daili");
    expect(currentTermPreset("zh-CN")).toBe("daili");
    let terms = resolveTerms(getTermOverrides(), "zh-CN");
    expect([terms.agent.one, terms.subagent.one, terms.director.one, terms.owner.one]).toEqual(["代理", "子代理", "主管", "主人"]);
    applyTermPreset("zh-CN", "maid");
    terms = resolveTerms(getTermOverrides(), "zh-CN");
    expect([terms.agent.one, terms.director.one, terms.owner.one]).toEqual(["Maid", "Chief Maid", "Master"]);
    expect(currentTermPreset("zh-CN")).toBe("maid");
    // Other languages are untouched.
    expect(currentTermPreset("en")).toBe("default");
    applyTermPreset("en", "maid");
    expect(resolveTerms(getTermOverrides(), "en").agent).toEqual({ one: "Maid", many: "Maids" });
    applyTermPreset("zh-CN", "default");
    applyTermPreset("en", "default");
    expect(getTermOverrides()["zh-CN"] ?? {}).toEqual({});
    expect(currentTermPreset("zh-CN")).toBe("default");
  });

  it("a hand-made wording is no preset", () => {
    applyTermPreset("zh-CN", "daili");
    const custom = { "zh-CN": { agent: { one: "助手", many: "助手" } } };
    expect(currentTermPreset("zh-CN", custom)).toBeNull();
    applyTermPreset("zh-CN", "default");
  });
});

describe("when the dialog opens by itself", () => {
  const listed = ["0.1.5", "0.1.4"];
  const fresh = { doneRevision: 0, whatsNew: true, lastWhatsNew: null, testEveryBuild: false, lastTestBuild: null };
  const done = { doneRevision: ONBOARDING_REVISION, whatsNew: true, lastWhatsNew: "0.1.4", testEveryBuild: false, lastTestBuild: null };

  it("the introduction until it was finished once (version or not)", () => {
    expect(automaticView(fresh, null, listed)).toEqual({ kind: "intro" });
    expect(automaticView(fresh, "0.1.5", listed)).toEqual({ kind: "intro" });
  });

  it("then a listed, newer version's 新功能 once, only while the switch is on", () => {
    expect(automaticView(done, "0.1.5", listed)).toEqual({ kind: "whatsNew", version: "0.1.5" });
    expect(automaticView({ ...done, lastWhatsNew: "0.1.5" }, "0.1.5", listed)).toBeNull();
    expect(automaticView({ ...done, whatsNew: false }, "0.1.5", listed)).toBeNull();
    expect(automaticView(done, "0.1.6", listed)).toBeNull(); // not in the bundled changelog
    expect(automaticView({ ...done, lastWhatsNew: "0.1.5" }, "0.1.4", listed)).toBeNull(); // a downgrade
    expect(automaticView(done, null, listed)).toBeNull(); // unknown version (dev build)
  });

  // Owner 2026-12-18: one section per public desktop version; an internal build reads its public version's section.
  it("an internal build (-rNNN) shows its public version's 新功能, once for all builds of that version", () => {
    const pub = ["0.2.13", "0.2.12"];
    const seen12 = { ...done, lastWhatsNew: "0.2.12" };
    expect(automaticView(seen12, "0.2.13-r338", pub)).toEqual({ kind: "whatsNew", version: "0.2.13" });
    expect(automaticView({ ...done, lastWhatsNew: "0.2.13" }, "0.2.13-r339", pub)).toBeNull();
    expect(automaticView({ ...done, lastWhatsNew: "0.2.13-r338" }, "0.2.13", pub)).toBeNull();
    expect(automaticView(seen12, "0.2.14-r340", pub)).toBeNull(); // no section yet
    openOnboarding({ kind: "intro" });
    closeOnboarding("0.2.13-r338");
    expect(getOnboarding().lastWhatsNew).toBe("0.2.13");
  });

  it("finishing the introduction also counts this version's 新功能 as seen; the switch persists", () => {
    openOnboarding({ kind: "intro" });
    closeOnboarding("0.1.5");
    expect(getOnboarding()).toMatchObject({ doneRevision: ONBOARDING_REVISION, lastWhatsNew: "0.1.5" });
    expect(automaticView(getOnboarding(), "0.1.5", listed)).toBeNull();
    setWhatsNewEnabled(false);
    expect(JSON.parse(localStorage.getItem("cutex-desktop.onboarding")!)).toMatchObject({ whatsNew: false });
  });
});

describe("the testing switch (development builds)", () => {
  const listed = ["0.1.5", "0.1.4"];
  it("off: nothing; on: once per new build the whole introduction, then the newest 新功能", () => {
    const base = { doneRevision: ONBOARDING_REVISION, whatsNew: true, lastWhatsNew: "0.1.5", testEveryBuild: false, lastTestBuild: null };
    expect(testView(base, "0.1.5@abc", listed)).toBeNull();
    const on = { ...base, testEveryBuild: true };
    expect(testView(on, "0.1.5@abc", listed)).toEqual({ kind: "intro", test: { build: "0.1.5@abc", whatsNew: "0.1.5" } });
    expect(testView({ ...on, lastTestBuild: "0.1.5@abc" }, "0.1.5@abc", listed)).toBeNull();
    expect(testView({ ...on, lastTestBuild: "0.1.5@abc" }, "0.1.5@def", listed)).not.toBeNull(); // a new commit counts
    expect(testView(on, null, listed)).toBeNull();
  });

  it("closing the introduction records the build and opens the 新功能 next", () => {
    setTestEveryBuild(true);
    const view = testView(getOnboarding(), "0.1.5@abc", listed)!;
    openOnboarding(view);
    closeOnboarding("0.1.5");
    expect(getOnboarding()).toMatchObject({ testEveryBuild: true, lastTestBuild: "0.1.5@abc" });
    let seen: unknown = null;
    const probe = () => { seen = useOnboardingView(); return null; };
    const div = document.createElement("div");
    const root = createRoot(div);
    act(() => root.render(h(probe)));
    expect(seen).toEqual({ kind: "whatsNew", version: "0.1.5" });
    act(() => root.unmount());
    closeOnboarding(null);
    setTestEveryBuild(false);
    expect(getOnboarding()).toMatchObject({ testEveryBuild: false, lastTestBuild: null });
  });
});

describe("the introduction (onboarding v3, owner 2026-11-26)", () => {
  it.each(["first reply", "existing conversation"])("unlocks tips after %s without answering for the user or reopening the checklist", async (scenario) => {
    const { getGuides } = await import("../src/renderer/src/lib/guides");
    vi.useFakeTimers();
    try {
      localStorage.removeItem("cutex-desktop.onboarding");
      resetOnboardingForTest();
      fx.openPage.mockClear();
      fx.daemon.kind = "connected";
      const div = document.createElement("div");
      const root = createRoot(div); mountedRoots.add(root);
      const render = async () => {
        act(() => root.render(h(OnboardingHost)));
        await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
      };
      await render();
      expect(getOnboarding().doneRevision).toBe(0);
      fx.sidebar.active = [{ cutexSessionId: "s" }];
      if (scenario === "first reply") {
        fx.start.agent = { hostId: "local", sessionId: "s" };
        await render();
        expect(getOnboarding().doneRevision).toBe(0);
        fx.start.replied = true;
      }
      await render();
      expect(getOnboarding().doneRevision).toBe(ONBOARDING_REVISION);
      expect(getGuides().asked).toBe(false);
      expect(fx.openPage).not.toHaveBeenCalled();
      expect(div.childElementCount).toBe(0);
      expect(automaticView(getOnboarding(), "9.9.9", ["9.9.9"])).toEqual({ kind: "whatsNew", version: "9.9.9" });
    } finally {
      vi.useRealTimers();
      fx.daemon.kind = "connecting";
      fx.start.agent = null;
      fx.start.replied = false;
      fx.sidebar.active = [];
    }
  });
  it("is the question only: a replay closes at once, counts as done and opens 开始使用", () => {
    localStorage.removeItem("cutex-desktop.onboarding");
    resetOnboardingForTest();
    fx.openPage.mockClear();
    const div = document.createElement("div");
    document.body.append(div);
    const root = createRoot(div); mountedRoots.add(root);
    act(() => root.render(h(OnboardingHost)));
    act(() => openOnboarding({ kind: "intro" }));
    expect(div.querySelector("[data-onboarding]")).toBeNull();
    expect(getOnboarding().doneRevision).toBe(ONBOARDING_REVISION);
    expect(fx.openPage).toHaveBeenCalledWith("start.page");
  });
});

describe("the wording choice (自定义桌面)", () => {
  function mountTerms() {
    const div = document.createElement("div");
    document.body.append(div);
    const root = createRoot(div); mountedRoots.add(root);
    function Terms() {
      const [revealed, setRevealed] = useState(false);
      return h(TermsStep, { egg: { revealed, reveal: () => setRevealed(true) } });
    }
    act(() => root.render(h(Terms)));
    const maid = () => [...div.querySelectorAll("[role=radio]")].find((b) => b.textContent?.includes("onboarding.preset.maid"));
    return { div, maid };
  }

  it("the plain choices are 智能体 / 代理 / agent; the small ribbon reveals Maid", async () => {
    const { div, maid } = mountTerms();
    expect([...div.querySelectorAll("[role=radio]")].map((b) => b.textContent)).toEqual(["onboarding.preset.default", "onboarding.preset.daili", "onboarding.preset.english"]);
    const ribbon = div.querySelector<HTMLElement>("[data-onboarding-ribbon]")!;
    expect(ribbon.getAttribute("title")).toBeNull(); // no hint
    act(() => ribbon.click());
    expect(maid()?.textContent).toBe("🎀 onboarding.preset.maid");
    expect(div.querySelector("[data-onboarding-ribbon]")).toBeNull();
    await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
    expect(maid()!.className).toContain("opacity-100");
  });

  it("a wording that already is Maid shows it selected, and picking another keeps the way back", () => {
    applyTermPreset("zh-CN", "maid");
    const { maid } = mountTerms();
    expect(maid()?.getAttribute("aria-checked")).toBe("true");
    act(() => (maid()!.parentElement!.querySelector("[role=radio]") as HTMLElement).click());
    expect(currentTermPreset("zh-CN")).toBe("default");
    expect(maid()).toBeTruthy();
  });
});

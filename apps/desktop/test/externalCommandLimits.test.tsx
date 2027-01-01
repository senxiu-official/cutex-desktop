// @vitest-environment jsdom
// 等待命令结束 (cutex r357 A; rush contract 2026-12-28) in 协作 → 高级: GET /v2/settings externalCommandLimits
// {perAgent, perHost, timeoutSeconds}; each number saved when committed as a one-key PATCH; hidden on an older host; a
// refused save shows the error and reads the host again; reset puts cutex's 2 / 8 / 3600 back.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const target = vi.hoisted(() => ({
  settings: null as Record<string, unknown> | null,
  patches: [] as unknown[],
  refuse: false,
  writeThenFail: false,
  hold: null as Promise<void> | null,
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/renderer/src/lib/targetHost")>()),
  useTargetFeatures: () => new Set<string>(),
  useTargetApi: () => ({
    getSettings: async () => target.settings,
    // cutex merges externalCommandLimits by key.
    patchSettings: async (patch: { externalCommandLimits?: Record<string, number> }) => {
      target.patches.push(patch);
      if (target.hold) await target.hold;
      if (target.refuse) throw new Error("400 bad_request: perAgent must be 1..64");
      const limits = target.settings!.externalCommandLimits as Record<string, number>;
      target.settings = { ...target.settings, externalCommandLimits: { ...limits, ...patch.externalCommandLimits } };
      if (target.writeThenFail) throw new Error("network: the response was lost");
      return { ...target.settings, changed: true, restartRequired: [] };
    },
  }),
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const t = (key: string, vars: Record<string, unknown> = {}) => ((zhCN as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
  return { ...(await importOriginal<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { ExternalCommandLimitsSection } from "../src/renderer/src/modules/agent-bus/ExternalCommandLimitsSection";
import { externalCommandLimitPatch, readExternalCommandLimits } from "../src/renderer/src/lib/externalCommandLimits";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import mod from "../src/renderer/src/modules/agent-bus";

const DEF = { perAgent: 2, perHost: 8, timeoutSeconds: 3600 };
const view = (limits: Record<string, unknown> | undefined) => ({ agentBusEnabled: true, ...(limits ? { externalCommandLimits: limits } : {}) });

let unmount = () => {};
afterEach(() => {
  unmount();
  Object.assign(target, { settings: null, refuse: false, writeThenFail: false, hold: null });
  target.patches.length = 0;
  document.body.innerHTML = "";
});

async function render() {
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(ExternalCommandLimitsSection)));
  unmount = () => act(() => root.unmount());
  return div;
}
const box = (div: HTMLElement, key: string) => div.querySelector<HTMLInputElement>(`[data-external-command-limit="${key}"] input[inputmode="numeric"]`)!;
async function type(div: HTMLElement, key: string, text: string) {
  const input = box(div, key);
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.blur());
}

describe("readExternalCommandLimits / externalCommandLimitPatch", () => {
  it("reads the three integers in range; anything else (or none) = not shown", () => {
    expect(readExternalCommandLimits(view(DEF))).toEqual(DEF);
    expect(readExternalCommandLimits(view(undefined))).toBeNull();
    expect(readExternalCommandLimits(view({ perAgent: 2, perHost: 8 }))).toBeNull();
    expect(readExternalCommandLimits(view({ ...DEF, perAgent: 0 }))).toBeNull();
    expect(readExternalCommandLimits(view({ ...DEF, timeoutSeconds: 1.5 }))).toBeNull();
    expect(readExternalCommandLimits(null)).toBeNull();
  });

  it("a one-key body only for a value cutex accepts", () => {
    expect(externalCommandLimitPatch("perAgent", 3)).toEqual({ externalCommandLimits: { perAgent: 3 } });
    expect(externalCommandLimitPatch("perHost", 256)).toEqual({ externalCommandLimits: { perHost: 256 } });
    expect(externalCommandLimitPatch("timeoutSeconds", 86_400)).toEqual({ externalCommandLimits: { timeoutSeconds: 86_400 } });
    expect(externalCommandLimitPatch("perAgent", 65)).toBeNull();
    expect(externalCommandLimitPatch("perAgent", null)).toBeNull();
  });
});

describe("等待命令结束", () => {
  it("is hidden on a host without externalCommandLimits", async () => {
    target.settings = view(undefined);
    expect((await render()).innerHTML).toBe("");
  });

  it("shows the three values; a committed number is a one-key PATCH, applied at once", async () => {
    target.settings = view(DEF);
    const div = await render();
    for (const key of ["perAgent", "perHost", "timeoutSeconds"] as const) {
      expect(div.textContent).toContain(zhCN[`agent-bus.externalCommandLimits.${key}`]);
      expect(box(div, key).value).toBe(String(DEF[key]));
    }
    await type(div, "perAgent", "3");
    expect(target.patches).toEqual([{ externalCommandLimits: { perAgent: 3 } }]);
    expect(box(div, "perAgent").value).toBe("3");
    // Typed outside the range: clamped to it (perHost 1-256).
    await type(div, "perHost", "999");
    expect(target.patches[1]).toEqual({ externalCommandLimits: { perHost: 256 } });
    // Emptied: nothing is sent, the host's value is shown again.
    await type(div, "timeoutSeconds", "");
    expect(target.patches).toHaveLength(2);
    expect(box(div, "timeoutSeconds").value).toBe("3600");
  });

  it("a refused save shows the error and the host's value", async () => {
    target.settings = view(DEF);
    target.refuse = true;
    const div = await render();
    await type(div, "perAgent", "5");
    expect(div.textContent).toContain("perAgent must be 1..64");
    expect(box(div, "perAgent").value).toBe("2");
  });

  it("when the response of a written save is lost, the field shows what the host now has", async () => {
    target.settings = view(DEF);
    target.writeThenFail = true;
    const div = await render();
    await type(div, "timeoutSeconds", "600");
    expect(div.textContent).toContain("the response was lost");
    expect(box(div, "timeoutSeconds").value).toBe("600");
  });

  it("a field is disabled while its save is in flight", async () => {
    target.settings = view(DEF);
    let release = () => {};
    target.hold = new Promise<void>((resolve) => { release = resolve; });
    const div = await render();
    await type(div, "perHost", "4");
    expect(box(div, "perHost").disabled).toBe(true);
    expect(box(div, "perAgent").disabled).toBe(false);
    await act(async () => release());
    expect(box(div, "perHost").disabled).toBe(false);
    expect(box(div, "perHost").value).toBe("4");
  });

  it("reset puts cutex's default back (2 / 8 / 3600); only a changed value offers it", async () => {
    target.settings = view({ perAgent: 2, perHost: 20, timeoutSeconds: 3600 });
    const div = await render();
    const resets = [...div.querySelectorAll<HTMLButtonElement>(`button[aria-label="${zhCN["appearance.reset"]}"]`)];
    expect(resets.filter((b) => !b.disabled)).toHaveLength(1);
    await act(async () => resets.find((b) => !b.disabled)!.click());
    expect(target.patches).toEqual([{ externalCommandLimits: { perHost: 8 } }]);
  });

  it("settings search finds it under 高级; both languages say what it limits and that running commands are unaffected", () => {
    const advanced = mod.contributes?.["settings.section"]?.find((s) => s.id === "agent-bus.advanced");
    expect(advanced?.keywords).toEqual(expect.arrayContaining(["agent-bus.externalCommandLimits", "agent-bus.externalCommandLimits.perAgent", "agent-bus.externalCommandLimits.perHost", "agent-bus.externalCommandLimits.timeoutSeconds"]));
    expect(zhCN["agent-bus.externalCommandLimitsInfo"]).toContain("正在运行的命令不会被停止");
    expect(en["agent-bus.externalCommandLimitsInfo"]).toContain("running commands are not stopped");
    for (const key of ["perAgent", "perHost", "timeoutSeconds"] as const) {
      expect(zhCN[`agent-bus.externalCommandLimits.${key}Info`]).toMatch(/\{min\}–\{max\}.*\{def\}/);
      expect(en[`agent-bus.externalCommandLimits.${key}Info`]).toMatch(/\{min\}–\{max\}.*\{def\}/);
    }
  });
});

// @vitest-environment jsdom
// 发给智能体的系统消息 (cutex operation-notice-switches-v1, r357; owner 2026-12-28): host switches in 协作 → 高级,
// each saved at once as a one-key PATCH {agentBus: {operationNotices: {kind: bool}}}; hidden on a host without the
// feature or whose settings carry no switches; 服务的设置和启停变更 (serviceChanges) only when the host reports it; a
// switch is disabled while its save is in flight; a refused save shows the error and reads the host again.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const target = vi.hoisted(() => ({
  features: new Set<string>(),
  settings: null as Record<string, unknown> | null,
  patches: [] as unknown[],
  refuse: false,
  /** The host writes the change, then the response is lost. */
  writeThenFail: false,
  /** Hold PATCH responses until released. */
  hold: null as Promise<void> | null,
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/renderer/src/lib/targetHost")>()),
  useTargetFeatures: () => target.features,
  useTargetApi: () => ({
    getSettings: async () => target.settings,
    // cutex merges agentBus.operationNotices by key.
    patchSettings: async (patch: { agentBus?: { operationNotices?: Record<string, boolean> } }) => {
      target.patches.push(patch);
      if (target.hold) await target.hold;
      if (target.refuse) throw new Error("500 internal: could not write config.toml");
      const bus = (target.settings!.agentBus ?? {}) as { operationNotices?: Record<string, boolean> };
      target.settings = { ...target.settings, agentBus: { ...bus, operationNotices: { ...bus.operationNotices, ...patch.agentBus?.operationNotices } } };
      if (target.writeThenFail) throw new Error("network: the response was lost");
      return target.settings;
    },
  }),
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const t = (key: string) => (zhCN as Record<string, string>)[key] ?? key;
  return { ...(await importOriginal<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { OperationNoticesSection } from "../src/renderer/src/modules/agent-bus/BusSettings";
import { OPERATION_NOTICE_SWITCHES_FEATURE, operationNoticeDefaults, operationNoticeKinds, readOperationNotices } from "../src/renderer/src/modules/agent-bus/operationNotices";
import type { GlobalSettings } from "../src/shared/ipc";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import mod from "../src/renderer/src/modules/agent-bus";

const ON = { memberLifecycle: true, runtimeSettings: true, serviceChanges: true };
/** A host from before serviceChanges. */
const ON_OLD = { memberLifecycle: true, runtimeSettings: true };
const view = (switches: Record<string, unknown> | undefined) => ({
  agentBus: { wakeBusyWaitSecs: 120, ...(switches ? { operationNotices: switches } : {}) },
  agentBusDefault: { wakeBusyWaitSecs: 120, ...(switches ? { operationNotices: ON } : {}) },
}) as Pick<GlobalSettings, "agentBus" | "agentBusDefault">;

let unmount = () => {};
afterEach(() => {
  unmount();
  target.features = new Set();
  target.settings = null;
  target.patches.length = 0;
  target.refuse = false;
  target.writeThenFail = false;
  target.hold = null;
  document.body.innerHTML = "";
});

async function render() {
  const div = document.createElement("div");
  document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(OperationNoticesSection)));
  unmount = () => act(() => root.unmount());
  return div;
}
const toggle = (div: HTMLElement, kind: string) => div.querySelector<HTMLButtonElement>(`[data-operation-notice="${kind}"]`)!;

describe("readOperationNotices / operationNoticeDefaults", () => {
  it("reads the switches; a missing or non-boolean one is on; no object = unsupported", () => {
    expect(readOperationNotices(view({ memberLifecycle: false, runtimeSettings: true, serviceChanges: false }))).toEqual({ memberLifecycle: false, runtimeSettings: true, serviceChanges: false });
    expect(readOperationNotices(view({ runtimeSettings: false }))).toEqual({ ...ON, runtimeSettings: false });
    expect(readOperationNotices(view({ memberLifecycle: "no" }))).toEqual(ON);
    expect(readOperationNotices(view(undefined))).toBeNull();
    expect(readOperationNotices({})).toBeNull();
    expect(readOperationNotices(null)).toBeNull();
    expect(operationNoticeDefaults(null)).toEqual(ON);
  });

  it("lists serviceChanges only when the host reports it", () => {
    expect(operationNoticeKinds(view(ON))).toEqual(["memberLifecycle", "runtimeSettings", "serviceChanges"]);
    expect(operationNoticeKinds(view(ON_OLD))).toEqual(["memberLifecycle", "runtimeSettings"]);
    expect(operationNoticeKinds(view({ ...ON_OLD, serviceChanges: "no" }))).toEqual(["memberLifecycle", "runtimeSettings"]);
  });
});

describe("发给智能体的系统消息", () => {
  it("is hidden on a host without the feature, and on one whose settings carry no switches", async () => {
    target.settings = view(ON);
    expect((await render()).innerHTML).toBe("");
    unmount();
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view(undefined);
    expect((await render()).innerHTML).toBe("");
  });

  it("shows the three switches on by default; each saves at once as a one-key PATCH", async () => {
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view(ON);
    const div = await render();
    expect(div.textContent).toContain(zhCN["agent-bus.operationNotices.memberLifecycle"]);
    expect(div.textContent).toContain(zhCN["agent-bus.operationNotices.runtimeSettings"]);
    expect(toggle(div, "memberLifecycle").getAttribute("aria-checked")).toBe("true");
    expect(toggle(div, "runtimeSettings").getAttribute("aria-checked")).toBe("true");
    expect(div.textContent).toContain(zhCN["agent-bus.operationNotices.serviceChanges"]);
    expect(toggle(div, "serviceChanges").getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle(div, "runtimeSettings").click());
    expect(target.patches).toEqual([{ agentBus: { operationNotices: { runtimeSettings: false } } }]);
    expect(toggle(div, "runtimeSettings").getAttribute("aria-checked")).toBe("false");
    expect(toggle(div, "memberLifecycle").getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle(div, "memberLifecycle").click());
    expect(target.patches[1]).toEqual({ agentBus: { operationNotices: { memberLifecycle: false } } });
    expect(target.settings!.agentBus).toMatchObject({ operationNotices: { memberLifecycle: false, runtimeSettings: false } });
    await act(async () => toggle(div, "serviceChanges").click());
    expect(target.patches[2]).toEqual({ agentBus: { operationNotices: { serviceChanges: false } } });
    expect(toggle(div, "serviceChanges").getAttribute("aria-checked")).toBe("false");
  });

  it("a host from before serviceChanges shows two switches", async () => {
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view(ON_OLD);
    const div = await render();
    expect(toggle(div, "memberLifecycle")).not.toBeNull();
    expect(div.querySelector('[data-operation-notice="serviceChanges"]')).toBeNull();
    expect(div.textContent).not.toContain(zhCN["agent-bus.operationNotices.serviceChanges"]);
  });

  it("a switch is disabled while its save is in flight", async () => {
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view(ON);
    let release = () => {};
    target.hold = new Promise<void>((resolve) => { release = resolve; });
    const div = await render();
    await act(async () => toggle(div, "serviceChanges").click());
    expect(toggle(div, "serviceChanges").disabled).toBe(true);
    expect(toggle(div, "memberLifecycle").disabled).toBe(false);
    await act(async () => release());
    expect(toggle(div, "serviceChanges").disabled).toBe(false);
    expect(toggle(div, "serviceChanges").getAttribute("aria-checked")).toBe("false");
  });

  it("when the response of a written save is lost, the switch shows what the host now has", async () => {
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view(ON);
    target.writeThenFail = true;
    const div = await render();
    await act(async () => toggle(div, "serviceChanges").click());
    expect(div.textContent).toContain("the response was lost");
    expect(toggle(div, "serviceChanges").getAttribute("aria-checked")).toBe("false");
  });

  it("a refused save shows the error and keeps the value the host returned", async () => {
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view({ memberLifecycle: false, runtimeSettings: true, serviceChanges: true });
    target.refuse = true;
    const div = await render();
    expect(toggle(div, "memberLifecycle").getAttribute("aria-checked")).toBe("false");
    await act(async () => toggle(div, "memberLifecycle").click());
    expect(target.patches).toEqual([{ agentBus: { operationNotices: { memberLifecycle: true } } }]);
    expect(div.textContent).toContain("could not write config.toml");
    expect(toggle(div, "memberLifecycle").getAttribute("aria-checked")).toBe("false");
  });

  it("the reset button of a switch that is off puts it back on", async () => {
    target.features = new Set([OPERATION_NOTICE_SWITCHES_FEATURE]);
    target.settings = view({ memberLifecycle: true, runtimeSettings: false, serviceChanges: true });
    const div = await render();
    const resets = [...div.querySelectorAll<HTMLButtonElement>(`button[aria-label="${zhCN["appearance.reset"]}"]`)];
    expect(resets.filter((b) => !b.disabled)).toHaveLength(1);
    await act(async () => resets.find((b) => !b.disabled)!.click());
    expect(target.patches).toEqual([{ agentBus: { operationNotices: { runtimeSettings: true } } }]);
  });

  it("settings search finds it under 高级; both languages say what is still sent", () => {
    const advanced = mod.contributes?.["settings.section"]?.find((s) => s.id === "agent-bus.advanced");
    expect(advanced?.keywords).toEqual(expect.arrayContaining(["agent-bus.operationNotices", "agent-bus.operationNotices.memberLifecycle", "agent-bus.operationNotices.runtimeSettings", "agent-bus.operationNotices.serviceChanges"]));
    expect(zhCN["agent-bus.operationNoticesInfo"]).toContain("服务的设置或启停改变时");
    expect(en["agent-bus.operationNoticesInfo"]).toContain("when a service's settings change");
    expect(zhCN["agent-bus.operationNoticesInfo"]).toMatch(/启动失败.*权限.*委托.*审批/);
    expect(en["agent-bus.operationNoticesInfo"]).toMatch(/Startup failures.*permission.*delegations.*approvals/);
    expect(zhCN["agent-bus.operationNoticesInfo"]).toContain("这台主机以后新生成");
    expect(en["agent-bus.operationNoticesInfo"]).toContain("this host generates from now on");
  });
});

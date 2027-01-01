// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_target, key) => key === "then" ? undefined : () => Promise.resolve(null) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {} };
});
vi.mock("../src/renderer/src/i18n", async original => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const { zhCN: maintenance } = await import("../src/renderer/src/modules/host-maintenance/i18n");
  const catalog: Record<string, string> = { ...zhCN, ...maintenance };
  const t = (key: string, vars?: Record<string, string | number>) =>
    (catalog[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) => String(vars?.[name] ?? match));
  return { ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});
vi.mock("../src/renderer/src/modules/host-maintenance/open", async original => ({ ...(await original<object>()), openMaintenance: vi.fn() }));

import { HOST_MAINTENANCE_FEATURE, readHostMaintenance } from "../src/shared/hostMaintenance";
import { HOST_UPGRADE_FEATURE } from "../src/shared/hostUpgrade";
import { cutex, mcp } from "../src/renderer/src/dev/timelineGallery/types";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { ToolOutlet } from "../src/renderer/src/modules/TimelineOutlet";
import maintenance from "../src/renderer/src/modules/host-maintenance";
import { openMaintenance } from "../src/renderer/src/modules/host-maintenance/open";
import { EMPTY_MAINTENANCE, useMaintenanceStore } from "../src/renderer/src/modules/host-maintenance/store";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import { useApp } from "../src/renderer/src/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const id = "1438fca0-5f22-412d-bcd2-000000000007";
const hidden = "PRIVATE-MAINTENANCE-FIXTURE";
const result = (value: unknown) => ({ ok: true, result: value });
const rowsSelector = '[data-tool-view="hostMaintenance"]';

function history(hostId: string, items: RawItem[]) {
  const view: TimelineView = {
    hostId, sessionId: "operator", agent: CODEX_FEATURES, received: [],
    tools: (maintenance.contributes?.["timeline.tool"] ?? []).map(item => ({ moduleId: "host-maintenance", mode: "show", missing: [], waiting: false, item })),
  };
  return h(TimelineViewContext.Provider, { value: view }, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId })));
}

it("describes maintenance actions and their receipts without presenting raw fields", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const statusCall = cutex("status", "host_maintenance_status", {}, result({ operation: null, health: "available", plans: [{ planId: hidden }] }));
  const startCall = cutex("start", "host_maintenance_start", { requestId: hidden, planId: hidden, mode: "backendOnly" }, result({ operationId: id, revision: 2, phase: "preparing" }));
  const commandCall = mcp("command", "claude", "mcp__cutex__host_maintenance_command", { action: "interruptAgent", target: { turnId: hidden } }, result({ operationId: id, revision: 3, phase: "draining" }));
  const refusedCall = cutex("refused", "host_maintenance_command", { action: "cancel" }, { ok: false, status: "no_write", code: "permission_denied", detail: hidden });
  const unknownCall = cutex("unknown", "host_maintenance_command", { action: hidden }, result({ phase: hidden }));
  const unknownCode = cutex("new-error", "host_maintenance_start", {}, { ok: false, code: "maintenance.freeze", message: hidden });
  const otherCall = mcp("other", "third-party", "host_maintenance_start", {}, result({ phase: "preparing" }));
  try {
    await act(async () => root.render(history("not-connected", [statusCall, startCall, commandCall, refusedCall, unknownCall, unknownCode, otherCall])));
    const rows = container.querySelectorAll<HTMLElement>(rowsSelector);
    expect(rows).toHaveLength(6);
    expect(rows[0]!.textContent).toMatch(/查看维护状态.*1 个已验证计划/);
    expect(rows[1]!.textContent).toMatch(/启动维护.*仅更换后端.*已受理/);
    expect(rows[2]!.textContent).toMatch(/请求中断回合.*已受理.*等待回合结束/);
    expect(rows[3]!.textContent).toMatch(/请求取消维护.*已拒绝/);
    expect(rows[3]!.textContent).toContain("当前权限不允许执行此操作");
    expect(rows[4]!.textContent).toContain("结果未知");
    expect(rows[5]!.textContent).toContain("原因未知（maintenance.freeze）");
    for (const row of rows) await act(async () => row.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.textContent).not.toContain(hidden);
    expect(container.textContent).not.toContain(id);
  } finally {
    await act(async () => root.unmount());
  }
});

it("only opens the reachable maintenance card for the originating host and operation", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const appBefore = useApp.getState();
  const maintenanceBefore = useMaintenanceStore.getState();
  const start = cutex("start", "host_maintenance_start", { operationId: hidden }, result({ hostId: "untrusted", operationId: id, revision: 2, phase: "preparing" }));
  const data = (operationId: string) => ({ ...EMPTY_MAINTENANCE, snapshot: readHostMaintenance({ operation: { operationId, revision: 2, phase: "preparing" } }) });
  const link = () => Array.from(container.querySelectorAll("button")).find(button => button.textContent === "查看本次维护");
  try {
    useApp.setState({ hosts: null, daemon: { kind: "connected", baseUrl: "mock", hostId: "local" }, features: new Set([HOST_MAINTENANCE_FEATURE, HOST_UPGRADE_FEATURE]) });
    useMaintenanceStore.setState({ byHost: { local: data(id) } });
    await act(async () => root.render(history("local", [start])));
    const toggle = container.querySelector<HTMLButtonElement>(`${rowsSelector} button`);
    expect(toggle).not.toBeNull();
    await act(async () => toggle?.click());
    expect(link()).toBeDefined();
    await act(async () => link()?.click());
    expect(openMaintenance).toHaveBeenCalledExactlyOnceWith("local");
    await act(async () => useMaintenanceStore.setState({ byHost: { local: data("1448fca0-5f22-412d-bcd2-000000000007") } }));
    expect(link()).toBeUndefined();
    await act(async () => root.render(history("untrusted", [start])));
    expect(link()).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    useApp.setState(appBefore, true);
    useMaintenanceStore.setState(maintenanceBefore, true);
  }
});

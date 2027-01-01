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
  const catalog = zhCN as Record<string, string>;
  const t = (key: string, vars?: Record<string, string | number>) =>
    (catalog[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) => String(vars?.[name] ?? match));
  return { ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});
vi.mock("../src/renderer/src/lib/agentPage", async original => ({ ...(await original<object>()), openAgentPage: vi.fn() }));

import type { SessionResource } from "@cutex-desktop/protocol";
import { QUOTA_GUARD_FEATURE } from "../src/shared/quotaGuard";
import { cutex, mcp } from "../src/renderer/src/dev/timelineGallery/types";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { openAgentPage } from "../src/renderer/src/lib/agentPage";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { ToolOutlet } from "../src/renderer/src/modules/TimelineOutlet";
import conversation from "../src/renderer/src/modules/conversation";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import { useApp } from "../src/renderer/src/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function history(hostId: string, items: RawItem[]) {
  const view: TimelineView = {
    hostId, sessionId: "director", agent: CODEX_FEATURES, received: [],
    tools: (conversation.contributes?.["timeline.tool"] ?? []).map(item => ({ moduleId: "conversation", mode: "show", missing: [], waiting: false, item })),
  };
  return h(TimelineViewContext.Provider, { value: view }, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId })));
}

it("shows the quota guard receipt and keeps unprojected payloads out of expanded rows", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const hidden = "PRIVATE-FIXTURE";
  const target = "cutex.00000000-0000-0000-0000-000000000001";
  const pending = cutex("resume", "quota_guard", { action: "resume_now", note: hidden }, {
    ok: true, target, name: "Mira", releasePending: true, resumed: false,
    quotaGuard: { cutexSessionId: target, enabled: true, usedPercent: 96, accountId: hidden },
  });
  const denied = cutex("denied", "quota_guard", { action: "set", used_percent: 91 }, {
    ok: false, code: "approval_denied", detail: hidden,
  });
  const list = mcp("list", "claude", "mcp__cutex__quota_guard", { action: "get" }, { ok: true, agents: [{ name: hidden }, {}] });
  const unknown = cutex("unknown", "quota_guard", { action: "clear", target: hidden }, null);
  const unknownCode = cutex("new-error", "quota_guard", { action: "clear" }, { ok: false, code: "guard.policy:new", message: hidden, detail: hidden });
  const other = mcp("other", "other", "quota_guard", { action: "clear" });
  try {
    await act(async () => root.render(history("fixture", [pending, denied, list, unknown, unknownCode, other])));
    const rows = container.querySelectorAll<HTMLElement>('[data-tool-view="quotaGuard"]');
    expect(rows).toHaveLength(5);
    expect(rows[0]!.textContent).toMatch(/Mira.*96%.*(still pending|等待解除暂停)/);
    expect(rows[1]!.querySelector('[data-tool-approval="denied"]')).not.toBeNull();
    expect(rows[1]!.textContent).toContain("拒绝了审批");
    expect(rows[2]!.textContent).toMatch(/2/);
    expect(rows[3]!.textContent).toMatch(/(unknown|结果未知)/i);
    expect(rows[4]!.textContent).toContain("原因未知（guard.policy:new）");
    for (const row of rows) await act(async () => row.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.textContent).not.toContain(hidden);
    expect(container.textContent).not.toContain("91%");
  } finally {
    await act(async () => root.unmount());
  }
});

it("opens rules using the matched receipt member on the timeline's host", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const before = useApp.getState();
  const memberId = "cutex.00000000-0000-0000-0000-000000123456";
  const target = "cutex.…123456";
  const member = { cutexSessionId: memberId, displayName: "Mira", runtime: { backend: "claude_subscription" } } as SessionResource;
  const sidebar = { active: [member], retired: [], projects: null, hostRows: {} };
  const item = cutex("set", "quota_guard", { action: "set", target: "some-other-member" }, {
    ok: true, target, name: "Mira", hostId: "not-the-timeline-host",
    quotaGuard: { cutexSessionId: target, enabled: true, usedPercent: 96, trip: null },
  });
  const rows = '[data-tool-view="quotaGuard"]';
  const button = () => container.querySelectorAll<HTMLButtonElement>(`${rows} button`)[1];
  try {
    useApp.setState({ hosts: null, sidebar, features: new Set([QUOTA_GUARD_FEATURE]), daemon: { kind: "connected", baseUrl: "mock", hostId: "local" } });
    await act(async () => root.render(history("local", [item])));
    const toggle = container.querySelector<HTMLButtonElement>(`${rows} button`);
    expect(toggle).not.toBeNull();
    await act(async () => toggle?.click());
    expect(button()?.textContent).toBe("查看成员规则");
    await act(async () => button()?.click());
    expect(openAgentPage).toHaveBeenCalledWith("local", memberId, "rules");
    const duplicate = { ...member, cutexSessionId: "cutex.10000000-0000-0000-0000-000000123456" };
    await act(async () => useApp.setState({ sidebar: { ...sidebar, active: [member, duplicate] } }));
    expect(button()).toBeUndefined();
    await act(async () => root.render(history("another-host", [item])));
    expect(button()).toBeUndefined();
    expect(openAgentPage).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    useApp.setState(before, true);
  }
});

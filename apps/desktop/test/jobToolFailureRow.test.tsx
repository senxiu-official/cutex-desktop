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
  const t = (key: string, vars?: Record<string, string | number>) =>
    ((zhCN as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) => String(vars?.[name] ?? match));
  return { ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});

import { mcp } from "../src/renderer/src/dev/timelineGallery/types";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { ToolOutlet } from "../src/renderer/src/modules/TimelineOutlet";
import { JobToolRow } from "../src/renderer/src/modules/jobs/JobToolRow";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("shows local reasons and suppresses raw failed job calls even without the jobs renderer", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const secret = "PRIVATE-JOB-VALUE";
  const refused = mcp("refused", "cutex_job", "submit", { argv: [secret] }, null, "failed", { error: { message: `MCP error -32602: unauthorized: ${secret}` } });
  const failed = mcp("failed", "cutex_job", "query", {}, null, "failed", { error: { message: `MCP error -32602: I/O failure: ${secret}` } });
  const unknown = mcp("unknown", "cutex_job", "query", {}, { ok: false, code: "queue.future:locked", message: secret, detail: secret });
  const invalid = mcp("invalid", "cutex_job", "query", {}, { ok: false, code: `prefix/${secret}`, detail: secret });
  const view: TimelineView = { hostId: "fixture", sessionId: "agent", agent: CODEX_FEATURES, received: [], tools: [] };
  try {
    await act(async () => root.render(h(TimelineViewContext.Provider, { value: view },
      h(JobToolRow, { item: refused }),
      ...[failed, unknown, invalid].map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId })))));
    const rows = container.querySelectorAll<HTMLElement>('[data-tool-view="job"]');
    expect(rows).toHaveLength(4);
    expect(rows[0]?.textContent).toMatch(/已拒绝.*作业服务拒绝了请求/);
    expect(rows[1]?.textContent).toMatch(/失败.*未收到可显示的原因/);
    expect(rows[2]?.textContent).toContain("原因未知（queue.future:locked）");
    expect(rows[3]?.textContent).toContain("未收到可显示的原因");
    for (const row of rows) await act(async () => row.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.innerHTML).not.toContain(secret);
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps an approval receipt in the regular job row", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const item = mcp("approval", "cutex_job", "submit", {}, { ok: false, status: "approval_required", approval_id: "apr-fixture" });
  try {
    await act(async () => root.render(h(JobToolRow, { item })));
    const row = container.querySelector('[data-tool-view="job"]')!;
    expect(row.textContent).not.toMatch(/失败|未收到可显示的原因/);
    await act(async () => row.querySelector<HTMLButtonElement>("button")!.click());
    expect(row.querySelector("pre")?.textContent).toContain("apr-fixture");
  } finally {
    await act(async () => root.unmount());
  }
});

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
  const { zhCN: conversation } = await import("../src/renderer/src/modules/conversation/i18n");
  const { applyTerms, DEFAULT_TERMS } = await import("../src/renderer/src/lib/terms");
  const catalog: Record<string, string> = { ...zhCN, ...conversation };
  const t = (key: string, vars?: Record<string, string | number>) =>
    applyTerms(catalog[key] ?? key, DEFAULT_TERMS["zh-CN"], "zh-CN").replace(/\{(\w+)\}/g, (match, name: string) => String(vars?.[name] ?? match));
  return { ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});

import { cutex, mcp } from "../src/renderer/src/dev/timelineGallery/types";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { ToolOutlet } from "../src/renderer/src/modules/TimelineOutlet";
import conversation from "../src/renderer/src/modules/conversation";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const privateValue = "PRIVATE-EXTERNAL-FIXTURE";
const receipt = (state: string) => ({ ok: true, result: { state, runId: privateValue, attemptId: privateValue } });
const run = cutex("run", "external_subagent_run", { account: privateValue, brief: privateValue }, receipt("pending"));

function history(items: RawItem[], registered = true) {
  const view: TimelineView = {
    hostId: "fixture", sessionId: "parent", agent: CODEX_FEATURES, received: [],
    tools: (registered ? conversation.contributes?.["timeline.tool"] ?? [] : []).map(item => ({ moduleId: "conversation", mode: "show", missing: [], waiting: false, item })),
  };
  return h(TimelineViewContext.Provider, { value: view }, items.map(item => h(ToolOutlet, { key: item.id, item, sessionId: view.sessionId })));
}

it("localizes all five external subagent tools and projects only public receipt status", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const list = cutex("list", "external_subagent_list", {}, { ok: true, result: { accounts: [{ account: privateValue, notes: privateValue }] } });
  const read = mcp("read", "claude", "mcp__cutex__external_subagent_read", { attemptId: privateValue }, {
    ok: true, result: { state: "failed", modelNote: privateValue, question: { text: privateValue }, progress: [{ text: privateValue }] },
  });
  const answer = cutex("answer", "external_subagent_answer", { text: privateValue, questionId: privateValue }, receipt("running"));
  const cancel = cutex("cancel", "external_subagent_cancel", { attemptId: privateValue }, receipt("cancelling"));
  const refused = cutex("refused", "external_subagent_run", { brief: privateValue }, { ok: false, code: "not_granted", detail: privateValue });
  const unknown = cutex("unknown", "external_subagent_read", {}, receipt(privateValue));
  const unknownCode = cutex("new-error", "external_subagent_read", {}, { ok: false, code: "external.quota-v2", message: privateValue, detail: privateValue });
  const legacy = cutex("legacy", "external_subagent_read", { brief: privateValue });
  const other = mcp("other", "another-server", "mcp__cutex__external_subagent_run", {}, receipt("pending"));
  try {
    await act(async () => root.render(history([list, run, read, answer, cancel, refused, unknown, unknownCode, legacy, other])));
    const rows = container.querySelectorAll<HTMLElement>('[data-tool-view="externalSubagent"]');
    expect(Array.from(rows, row => row.textContent)).toEqual([
      expect.stringMatching(/查看外部子智能体账号.*1 个已授权账号/),
      expect.stringMatching(/请求外部子智能体.*等待主人批准/),
      expect.stringMatching(/查看外部子智能体回执.*执行失败/),
      expect.stringMatching(/提交外部子智能体答复.*运行中/),
      expect.stringMatching(/请求取消外部子智能体.*正在取消/),
      expect.stringMatching(/请求外部子智能体.*已拒绝.*没有使用此外部账号的授权/),
      expect.stringMatching(/查看外部子智能体回执.*回执状态未知/),
      expect.stringMatching(/查看外部子智能体回执.*原因未知（external\.quota-v2）/),
      expect.stringMatching(/查看外部子智能体回执.*回执状态未知/),
    ]);
    for (const row of rows) await act(async () => row.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.textContent).not.toContain(privateValue);
    expect(container.querySelector('[data-tool-view="externalSubagent"] a')).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps external request and response bodies out of the standard fallback", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(history([run], false)));
    const button = container.querySelector<HTMLButtonElement>("button");
    expect(button).not.toBeNull();
    await act(async () => button?.click());
    expect(button?.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("external_subagent_run");
    expect(container.textContent).not.toContain(privateValue);
  } finally {
    await act(async () => root.unmount());
  }
});

// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../src/renderer/src/i18n";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { BrowserHistoryToolRow } from "../src/renderer/src/modules/browser/TaskFileReadToolRow";

vi.mock("../src/renderer/src/modules/browser/BrowserTimelineViews", () => ({ BrowserToolRow: () => null }));

function renderFailure(code: unknown) {
  const item: RawItem = {
    id: "read", type: "mcpToolCall", server: "cutex", tool: "task_file_read", status: "failed",
    arguments: { fileRef: "cutex:file/private-ref" },
    result: { isError: true, structuredContent: { ok: false, error: { code, message: "private-message", detail: "private-detail" },
      file: { name: "private-name.csv" }, content: "eHl6" } },
  };
  return renderToStaticMarkup(<I18nProvider><BrowserHistoryToolRow item={item} sessionId="demo" /></I18nProvider>);
}

describe("task_file_read history row", () => {
  beforeEach(() => localStorage.setItem("cutex-desktop.locale", "zh-CN"));
  afterEach(() => localStorage.removeItem("cutex-desktop.locale"));

  it.each([
    ["rate_limited", "读取未完成（rate_limited）", true],
    ["private/path", "读取未完成", true],
    ["permission_denied", "没有读取权限", true],
    ["file_unavailable", "任务文件不可用", true],
    ["outcome_unknown", "读取结果未知", false],
    ["response_uncertain", "读取结果未知", false],
  ] as const)("renders only the expected localized outcome for %s", (code, words, failed) => {
    const html = renderFailure(code);
    expect(html).toContain("data-task-file-read");
    expect(html).toContain("· " + words + "</span>");
    expect(html.includes("text-danger-text")).toBe(failed);
    expect(html).not.toMatch(/private|eHl6|unknownCode\.with/);
  });
});

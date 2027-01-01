// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../src/renderer/src/i18n";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { summarize, workToolStatus, type ToolEntry } from "../src/renderer/src/lib/workGroups";
import { browserToolView } from "../src/renderer/src/modules/browser/browserTimeline";
import { BrowserHistoryToolRow } from "../src/renderer/src/modules/browser/TaskFileReadToolRow";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {} }));
vi.mock("../src/renderer/src/store", () => ({ useApp: () => null }));
vi.mock("../src/renderer/src/modules/timelineItemsView", () => ({ useTimelineContext: () => ({ hostId: "local" }) }));
vi.mock("../src/renderer/src/modules/browser/heldTabs", () => ({ useAgentHeldTabs: () => [] }));
vi.mock("../src/renderer/src/modules/browser/hosts", () => ({ useBrowserHostEpoch: () => null }));
vi.mock("../src/renderer/src/modules/browser/browserState", async () => ({
  browserErrorKey: (await import("../src/shared/browser")).browserOwnerErrorKey,
}));
vi.mock("../src/renderer/src/components/ImageThumbs", () => ({ ImageThumb: () => null }));

const args = { mode: "set", title: "private-title", fileRefs: ["cutex:file/private-ref"] };
const block = (code: unknown, type = "text") => ({
  type, text: JSON.stringify({ error: { code, message: "private-message", detail: "private-detail", details: { reason: "private-reason" } } }),
});
const legacy = (code: unknown, extra: Partial<RawItem> = {}): RawItem => ({
  id: "legacy", type: "mcpToolCall", server: "cutex", tool: "browser_files", status: "completed",
  arguments: args, result: { isError: true, content: [block(code)] }, ...extra,
});
const command = (code: unknown): RawItem => ({
  id: "command", type: "dynamicToolCall", namespace: "claude", tool: "browser", status: "completed", success: false,
  arguments: JSON.stringify({ command: "files", args }), contentItems: [block(code, "inputText")],
});

function render(item: RawItem) {
  const html = renderToStaticMarkup(<I18nProvider><BrowserHistoryToolRow item={item} sessionId="demo" /></I18nProvider>);
  expect(html).toContain('data-browser-tool="browser_files"');
  expect(html).not.toMatch(/private|cutex:file|unknownCode\.with/);
  const root = document.createElement("div");
  root.innerHTML = html;
  return root.textContent;
}

describe("browser file failure codes", () => {
  beforeEach(() => localStorage.setItem("cutex-desktop.locale", "zh-CN"));
  afterEach(() => localStorage.removeItem("cutex-desktop.locale"));

  it.each(["rate_limited", "File.retry-v2:slow", "A".repeat(64)])("keeps just the bounded identifier on both file rows (%s)", code => {
    for (const item of [legacy(code), command(code)]) {
      const view = browserToolView(item);
      expect(view).toMatchObject({ state: "failed", approval: null, errorCode: null, unknownCode: code });
      expect(JSON.stringify(view)).not.toContain("private");
      expect(render(item)).toBe("为网页选择文件· 浏览器操作未完成（" + code + "）");
    }
  });

  it.each(["", "_bad", "1bad", "a".repeat(65), "a/b", "bad code", "bad\\n", "bad<>", 1, null, { code: "private" }])
    ("never shows invalid codes or any fallback diagnostics (%#)", code => {
      expect(browserToolView(legacy(code))?.unknownCode).toBeUndefined();
      expect(render(legacy(code))).toBe("为网页选择文件· 浏览器操作未完成");
    });

  it("does not extract identifiers from partial, ambiguous, running or non-file receipts", () => {
    const code = "private-code";
    for (const item of [
      legacy(code, { truncated: true }), legacy(code, { status: "inProgress" }),
      legacy(code, { result: { isError: true, content: [block(code), block(code)] } }),
      legacy(code, { result: { content: [block(code)] } }),
      legacy(code, { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ ok: true, error: { code } }) }] } }),
      legacy(code, { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ kind: "tab.files", error: { code } }) }] } }),
      legacy(code, { result: { isError: true, content: [{ type: "text", text: code }] } }),
      legacy(code, { result: null, error: { code } }),
    ]) {
      expect(browserToolView(item)?.unknownCode).toBeUndefined();
      render(item);
    }
    expect(browserToolView(legacy(code, { tool: "browser_read" }))?.unknownCode).toBeUndefined();
  });

  it("leaves an embedded approval in control of the row even with a different error code", () => {
    const text = JSON.stringify({ error: { code: "private-code", message: "approval_required apr-12345678" } });
    const item = legacy(null, { result: { isError: true, content: [{ type: "text", text }] } });
    expect(workToolStatus(item)).toBe("approvalRequired");
    expect(browserToolView(item)?.unknownCode).toBeUndefined();
    render(item);
  });

  it("preserves known refusals, approvals, unknown outcomes and the group's existing failure count", () => {
    const items = [legacy("rate_limited"), command("permission_denied"), legacy("approval_required"), command("approval_denied"), legacy("outcome_unknown")];
    expect(items.map(workToolStatus)).toEqual(["failed", "failed", "approvalRequired", "approvalDenied", "unknown"]);
    const steps: ToolEntry[] = items.map((item, i) => ({ kind: "tool", id: String(i), turnId: "turn", item }));
    expect(summarize(steps).failed).toBe(2);
    for (const item of items.slice(1)) {
      expect(browserToolView(item)?.unknownCode).toBeUndefined();
      expect(render(item)).not.toMatch(/permission_denied|approval_required|approval_denied|outcome_unknown|浏览器操作未完成/);
    }
  });
});

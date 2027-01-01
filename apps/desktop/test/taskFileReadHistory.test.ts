import { describe, expect, it } from "vitest";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { isTaskFileReadTool, taskFileReadHistory } from "../src/renderer/src/modules/browser/taskFileReadHistory";

const fileRef = "cutex:file/private-file";
const file = { fileRef, name: "private-name.csv", bytes: 7, sha256: "0".repeat(64) };
const first = { ok: true, file, encoding: "base64", offset: 0, nextOffset: 3, content: "eHl6" };
const mcp = (payload: object, extra: Partial<RawItem> = {}): RawItem => ({
  id: "read", type: "mcpToolCall", server: "cutex", tool: "task_file_read", status: "completed",
  arguments: { fileRef, maxBytes: 3 }, result: { content: [{ type: "text", text: JSON.stringify(payload) }] }, ...extra,
});

describe("task file read receipts", () => {
  it("projects only validated window metadata", () => {
    const view = taskFileReadHistory(mcp(first));
    expect(view).toEqual({ key: "browser.taskFileRead.partial", tone: "normal", values: { bytes: 3, offset: 0 } });
    for (const privateValue of [file.name, fileRef, file.sha256, first.content]) expect(JSON.stringify(view)).not.toContain(privateValue);
  });

  it("recognizes a final chunk and an empty file at the end", () => {
    const last = { ...first, offset: 6, nextOffset: null, content: "eA==" };
    const dynamic: RawItem = {
      id: "dynamic", type: "dynamicToolCall", namespace: "claude", tool: "task_file_read", status: "completed", success: true,
      arguments: JSON.stringify({ fileRef, offset: 6 }), contentItems: [{ type: "inputText", text: JSON.stringify(last) }],
    };
    expect(taskFileReadHistory(dynamic)).toMatchObject({ key: "browser.taskFileRead.end", values: { bytes: 1, offset: 6 } });
    expect(taskFileReadHistory(mcp({ ...first, file: { ...file, bytes: 0 }, nextOffset: null, content: "" })))
      .toMatchObject({ key: "browser.taskFileRead.end", values: { bytes: 0, offset: 0 } });
  });

  it.each([
    { file: { ...file, fileRef: "cutex:file/another" } }, { nextOffset: null }, { nextOffset: 4 },
    { content: "eH!" }, { content: "a".repeat(10928) }, { offset: 5 },
  ])("does not project a malformed receipt", (overrides) => {
    expect(taskFileReadHistory(mcp({ ...first, ...overrides }))).toEqual({ key: "browser.taskFileRead.unknown", tone: "normal" });
  });

  it.each(["rate_limited", "file_too_large_v2", "X.v2:try-again", "a", "A".repeat(64)])("preserves an unknown failure identifier (%s)", code => {
    const failure = { key: "browser.taskFileRead.failed", tone: "failed", code };
    expect(taskFileReadHistory(mcp({ ok: false, code, message: file.name, detail: fileRef }))).toStrictEqual(failure);
    expect(taskFileReadHistory(mcp({}, { result: { isError: true, structuredContent: { error: { code, message: file.name } } } }))).toStrictEqual(failure);
    expect(taskFileReadHistory({
      id: "read", type: "dynamicToolCall", namespace: "claude", tool: "task_file_read", success: false,
      contentItems: [{ type: "inputText", text: JSON.stringify({ error: { code, detail: fileRef } }) }],
    })).toStrictEqual(failure);
  });

  it.each(["", "1code", "_bad", "a".repeat(65), " bad", "a b", "a/b", "a\nb", "bad\n", "a，b", "err<script>", 1, true, null, { secret: "hidden" }, ["bad"]].map(code => ({ code })))
    ("discards malformed codes without falling back to the error body (%#)", ({ code }) => {
      expect(taskFileReadHistory(mcp({ ok: false, error: { code, message: "hidden", detail: fileRef } })))
        .toStrictEqual({ key: "browser.taskFileRead.failed", tone: "failed" });
    });

  it("never treats an incidental code as evidence of failure or a truncated receipt as complete", () => {
    expect(taskFileReadHistory(mcp({ ...first, code: "rate_limited" }))).toEqual(taskFileReadHistory(mcp(first)));
    expect(taskFileReadHistory(mcp({ code: "rate_limited" }))).toStrictEqual({ key: "browser.taskFileRead.unknown", tone: "normal" });
    expect(taskFileReadHistory(mcp({ ok: false, code: "rate_limited" }, { truncated: true, status: "failed" })))
      .toStrictEqual({ key: "browser.taskFileRead.failed", tone: "failed" });
  });

  it("keeps refused, expired, unknown and running history distinct", () => {
    expect(taskFileReadHistory(mcp({ ok: false, code: "permission_denied" }))?.key).toBe("browser.taskFileRead.denied");
    expect(taskFileReadHistory(mcp({ ok: false, code: "file_unavailable" }))?.key).toBe("browser.taskFileRead.unavailable");
    expect(taskFileReadHistory(mcp({ ok: false, code: "outcome_unknown" }, { status: "failed" }))?.key).toBe("browser.taskFileRead.unknown");
    expect(taskFileReadHistory(mcp(first, { truncated: true }))?.key).toBe("browser.taskFileRead.unknown");
    expect(taskFileReadHistory(mcp(first, { status: "inProgress" }))?.key).toBe("browser.taskFileRead.running");
    expect(isTaskFileReadTool(mcp(first, { server: "foreign" }))).toBe(false);
  });
});

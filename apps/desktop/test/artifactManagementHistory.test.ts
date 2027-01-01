import { describe, expect, it } from "vitest";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { artifactManagementHistory, isArtifactManagementTool } from "../src/renderer/src/lib/artifactManagementHistory";

const artifactId = "af-0123456789abcdef0123456789abcdef";
const another = "af-11111111111111111111111111111111";
const ref = `${artifactId}@3`;

function call(tool: string, args: object, result: object, overrides: Partial<RawItem> = {}): RawItem {
  return {
    type: "mcpToolCall", id: "history-tool", server: "cutex", tool, arguments: args, status: "completed",
    result: { content: [{ type: "text", text: JSON.stringify(result) }] }, ...overrides,
  };
}

describe("artifact management history", () => {
  it("distinguishes a queued notification and a status lookup from delivery", () => {
    const queued = artifactManagementHistory(call("artifact_notify_readers", { ref, note: "private note" }, {
      ok: true, ref, enqueued: true, pending: true,
    }));
    expect(queued).toMatchObject({ title: "artifacts.history.notify", summary: { key: "artifacts.history.noticePending", ref } });
    expect(JSON.stringify(queued)).not.toContain("private note");
    const status = artifactManagementHistory(call("artifact_notify_readers", { ref, statusOnly: true }, {
      ok: true, ref, status: "noRecipients",
    }));
    expect(status).toMatchObject({ title: "artifacts.history.notificationStatus", summary: { key: "artifacts.history.noRecipients", ref } });
  });

  it("summarizes a readers page and supports dynamic Cutex history", () => {
    const result = { artifactId, latestVersion: 3, readers: [{ readerSessionId: "private reader" }], nextCursor: 8 };
    const row = artifactManagementHistory({
      id: "dynamic", type: "dynamicToolCall", namespace: "claude", tool: "artifact_readers",
      arguments: JSON.stringify({ artifactId }), status: "completed", success: true,
      contentItems: [{ type: "inputText", text: JSON.stringify(result) }],
    });
    expect(row?.summary).toEqual({ key: "artifacts.history.readCount", values: { count: 1 }, ref });
    expect(JSON.stringify(row)).not.toContain("private reader");
  });

  it("validates the archive target and separates a mixed batch from a single result", () => {
    const archive = artifactManagementHistory(call("artifact_archive", { artifactId: `cutex:artifact/${ref}`, archived: true }, {
      ok: true, artifactId, archived: true, changed: false,
    }));
    expect(archive?.summary).toEqual({ key: "artifacts.history.alreadyArchived", ref: `${artifactId}@latest` });
    const batch = artifactManagementHistory(call("artifact_archive", { artifactIds: [artifactId, another, another], archived: false }, {
      ok: true, results: [{ ok: true, artifactId, archived: false, changed: true }, { ok: false, code: "artifact_not_found" }, {}],
    }));
    expect(batch).toMatchObject({ title: "artifacts.history.restore", summary: { key: "artifacts.history.batch", values: { confirmed: 1, failed: 1, unknown: 1 } } });
    expect(batch?.summary.ref).toBeUndefined();
  });

  it("withholds targets from mismatched, refused, incomplete or unrelated calls", () => {
    const read = (result: object, extra?: Partial<RawItem>) => call("artifact_readers", { artifactId }, result, extra);
    const receipt = { artifactId, latestVersion: 3, readers: [] };
    expect(artifactManagementHistory(read({ ...receipt, artifactId: another }))?.summary).toEqual({ key: "artifacts.history.unknown" });
    expect(artifactManagementHistory(read(receipt, { truncated: true }))?.summary).toEqual({ key: "artifacts.history.unknown" });
    expect(artifactManagementHistory(read(receipt, { status: "inProgress" }))?.summary).toEqual({ key: "artifacts.history.running" });
    expect(artifactManagementHistory(read({ ok: false, code: "artifact_not_found" }))?.summary)
      .toEqual({ key: "artifacts.history.failed", code: "artifact_not_found" });
    expect(isArtifactManagementTool(read(receipt, { server: "unrelated" }))).toBe(false);
  });

  it.each(["Archive.policy:v2-beta", `A${"x".repeat(63)}`])("projects a bounded structured error code (%s)", (code) => {
    const result = { error: { code, message: "private message", detail: "private detail" } };
    const item = call("artifact_archive", { artifactId, archived: true }, result, { status: "failed" });
    expect(artifactManagementHistory(item)).toEqual({
      title: "artifacts.history.archive", status: "failed", summary: { key: "artifacts.history.failed", code },
    });
  });

  it.each([undefined, null, 401, "", "bad/code", "bad code", "bad\n", "1bad", "a".repeat(65)])(
    "uses a code-free failure for an invalid identifier (%s)",
    (code) => {
      const result = { ok: false, code, message: "private message", detail: "private detail" };
      const item = call("artifact_readers", { artifactId }, result);
      expect(artifactManagementHistory(item)).toEqual({
        title: "artifacts.history.readers", status: "failed", summary: { key: "artifacts.history.failed" },
      });
    },
  );

  it.each([
    ["approval_required", "tool.approvalRequired", "approvalRequired"],
    ["approval_denied", "tool.declined", "approvalDenied"],
    ["outcome_unknown", "artifacts.history.unknown", "unknown"],
    ["response_uncertain", "artifacts.history.unknown", "unknown"],
  ])("preserves the existing result for %s", (code, key, status) => {
    const item = call("artifact_notify_readers", { ref }, { ok: false, code }, { status: "failed" });
    expect(artifactManagementHistory(item)).toEqual({
      title: "artifacts.history.notify", status, summary: { key },
    });
  });
});

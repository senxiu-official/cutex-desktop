import { expect, it } from "vitest";
import { cutex, mcp } from "../src/renderer/src/dev/timelineGallery/types";
import { en } from "../src/renderer/src/i18n/en";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { actionFailure, actionFailureText, historyActionFailure } from "../src/renderer/src/lib/actionFailure";
import { jobToolFailure } from "../src/renderer/src/lib/jobToolHistory";
import { taskRowOutcome } from "../src/renderer/src/lib/taskRows";

it("projects declared reasons and a valid unknown code without returning error bodies", () => {
  expect(actionFailure("quota_guard_owner_set")).toMatchObject({ kind: "refused", reason: "actionFailure.ownerQuotaGuard" });
  expect(actionFailure("maintenance_target_changed")).toMatchObject({ kind: "refused", reason: "host-maintenance.error.maintenance_target_changed" });
  expect(actionFailure("not_granted")).toMatchObject({ kind: "refused", reason: "actionFailure.externalGrant" });
  expect(actionFailure("maintenance_supervisor_unavailable")).toMatchObject({ kind: "failed", reason: "host-maintenance.error.maintenance_supervisor_unavailable" });
  expect(actionFailure("constructor")).toMatchObject({ kind: "failed", reason: "actionFailure.reasonUnknown", unknownCode: "constructor" });
  const unknown = cutex("unknown", "quota_guard", {}, { ok: false, status: "no_write", code: "new_policy.blocked:01", detail: "SECRET" });
  expect(historyActionFailure(unknown, taskRowOutcome(unknown))).toEqual({
    status: "declined", reason: "actionFailure.reasonUnknown", unknownCode: "new_policy.blocked:01",
    outcome: { kind: "failed", code: null, detail: null },
  });
  const uncertain = cutex("uncertain", "host_maintenance_command", {}, { ok: false, status: "response_uncertain", detail: "SECRET" }, "failed");
  expect(historyActionFailure(uncertain, taskRowOutcome(uncertain))).toMatchObject({ status: "completed", outcome: { kind: "uncertain" } });
});

it.each([undefined, null, 401, "", "__proto__", "1future", " future", "future\n", "new code", "new/code", "new<script>", "a".repeat(65)])(
  "uses a code-free fallback for an invalid identifier (%s)", (code) => {
    expect(actionFailure(code)).toEqual({
      kind: "failed", reason: "actionFailure.reasonUnavailable", publicCode: null, unknownCode: null,
    });
  },
);

it("keeps bounded identifiers and formats unknown codes in both catalogs", () => {
  const code = `A_.:-${"x".repeat(59)}`;
  expect(code).toHaveLength(64);
  const failure = actionFailure(code, "refused");
  expect(failure).toMatchObject({ kind: "refused", publicCode: code, unknownCode: code });
  for (const [catalog, expected] of [[zhCN, `原因未知（${code}）`], [en, `Unknown reason (${code})`]] as const) {
    expect(actionFailureText((key, vars) => catalog[key].replace(/\{(\w+)\}/g,
      (match, name: string) => String(vars?.[name] ?? match)), failure)).toBe(expected);
  }
});

it.each([
  ["action_worker_capacity", "actionFailure.hostActionLimit"],
  ["action_caller_capacity", "actionFailure.sessionActionLimit"],
  ["action_receipt_capacity", "actionFailure.actionReceiptStoreFull"],
  ["action_worker_unavailable", "actionFailure.actionWorkerUnavailable"],
  ["member_or_project_paused", "actionFailure.memberOrProjectPaused"],
  ["director_or_project_paused", "actionFailure.directorOrProjectPaused"],
  ["member_owner_stopped", "actionFailure.targetStoppedByOwner"],
  ["director_owner_stopped", "actionFailure.targetStoppedByOwner"],
] as const)("localizes the admission reason %s without settling an uncertain operation", (code, reason) => {
  expect(actionFailure(code)).toMatchObject({ kind: "refused", reason, unknownCode: null });
  expect(zhCN[reason]).toBeTruthy();
  expect(en[reason]).toBeTruthy();
  const item = cutex("uncertain", "host_maintenance_command", {}, { ok: false, status: "response_uncertain", code, detail: "SECRET" }, "failed");
  expect(historyActionFailure(item, taskRowOutcome(item))).toMatchObject({ status: "completed", outcome: { kind: "uncertain", detail: null } });
});

it("distinguishes old adapter refusals from failed job tools and unsuccessful job execution", () => {
  const failed = mcp("submit", "cutex_job", "submit", { argv: ["SECRET"] }, null, "failed");
  const denied = { ...failed, error: { message: "MCP error -32602: unauthorized: SECRET" } };
  expect(historyActionFailure(denied, jobToolFailure(denied))).toMatchObject({ status: "declined", reason: "actionFailure.jobRefused" });
  const io = { ...failed, error: { message: "MCP error -32602: I/O failure: SECRET" } };
  expect(historyActionFailure(io, jobToolFailure(io))).toMatchObject({ status: "failed", reason: "actionFailure.reasonUnavailable" });
  const read = mcp("query", "cutex_job", "query", {}, { state: "failed", terminalReason: "SECRET" });
  expect(jobToolFailure(read)).toBeNull();
  const approval = mcp("approval", "cutex_job", "submit", {}, { ok: false, status: "approval_required" }, "failed");
  expect(taskRowOutcome(approval)?.kind).toBe("approval");
  expect(jobToolFailure(approval)).toBeNull();
});

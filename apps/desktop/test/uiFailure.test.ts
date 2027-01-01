import { expect, it } from "vitest";
import { uiFailure, uiFailureCode } from "../src/renderer/src/lib/uiFailure";

const t = (key: string, vars?: Record<string, string | number>) => key === "actionFailure.refusalNotice" ? `declined: ${vars?.reason}`
  : key === "unknownCode.with" ? `${vars?.words}（${vars?.code}）` : key;
const fail = (error: unknown) => uiFailure(t, error);
it("only uses a leading refusal or a structured code, never the accompanying details", () => {
  expect(fail("conflict: conflict: project_presentation_revision_conflict")).toBe("toolError.revision_conflict");
  expect(fail("incoming_review_revision_conflict")).toBe("reply.reviewChanged");
  expect(fail({ code: "new_code.v2", message: "secret", details: "/private" })).toBe("actionFailure.reasonUnknown（new_code.v2）");
  expect(fail(new Error("Error invoking remote method 'x': Error: permission_denied: token=a"))).toBe("actionFailure.permission");
  expect(fail("conflict: conflict: project_revision_conflict: revision 6 != 7")).toBe("toolError.revision_conflict");
  expect(fail("weird_error: /private")).toBe("actionFailure.reasonUnknown（weird_error）");
  expect(fail({ code: "response_uncertain", message: "internal" })).toBe("actionFailure.uncertain");
  expect(fail("cutex management API unreachable at mock://private")).toBe("hostAction.unreachable");
  for (const raw of ["C:/private", "oops /secret permission_denied: info", "token=abc", "x".repeat(70) + ": private", { code: "abc /private" }]) {
    expect(uiFailureCode(raw)).toBeNull();
    expect(fail(raw)).toBe("actionFailure.reasonUnavailable");
  }
});

it("keeps single-word server categories only in an explicit management error prefix", () => {
  for (const code of ["internal", "unavailable"]) {
    expect(fail(new Error("Error invoking remote method 'x': Error: " + code + ": /private")))
      .toBe("actionFailure.reasonUnknown（" + code + "）");
    expect(uiFailureCode("conflict: " + code + ": /private")).toBe(code);
  }
  for (const raw of ["internal", "internal:", "unavailable:/private", "secret: value", "http: //private", "path: internal: detail"]) {
    expect(uiFailureCode(raw)).toBeNull();
  }
});

it("separates explicit refusals from unconfirmed writes", () => {
  const write = (error: unknown) => uiFailure(t, error, "actionFailure.uncertain");
  expect(write("conflict: not_supervised: /private")).toBe("declined: actionFailure.reasonUnknown（not_supervised）");
  expect(write({ code: "unexpected_reply", message: "secret" })).toBe("declined: actionFailure.reasonUnknown（unexpected_reply）");
  for (const raw of ["outcome_unknown", "request_outcome_unknown", "response_uncertain", "socket closed"]) {
    expect(write(raw)).toBe("actionFailure.uncertain");
  }
  for (const code of ["internal", "unavailable", "http_502"]) {
    expect(write(code + ": secret")).toBe("actionFailure.uncertain（" + code + "）");
  }
  expect(write("http_409: private")).toBe("declined: actionFailure.reasonUnknown（http_409）");
  expect(write("permission_denied: private")).toBe("declined: actionFailure.permission");
  expect(write("job_request_refused: private")).toBe("actionFailure.jobRefused");
  expect(write("approval_denied: private")).toBe("actionFailure.ownerDenied");
  expect(write("cutex management API unreachable at mock://private")).toBe("hostAction.unreachable");
  expect(uiFailure(t, "future_code: private", "hostAction.readFailed")).toBe("hostAction.readFailed（future_code）");
});

it("keeps server-side write failures uncertain without disclosing details or changing reads", () => {
  for (const code of [
    "persistence_unavailable", "reservation_evidence_unavailable", "external_failure", "bad_gateway",
    "services_store_unavailable", "workflows_unavailable", "job_service_unavailable",
    "proxy_busy", "upstream_unreachable", "service_start_timeout",
    "services_supervisor_unavailable", "service_wake_failed", "view_ticket_limit",
    "approvals_unavailable", "account_plan_write_failed", "notes_unavailable",
    "project_workspace_root_unavailable", "browser_identity_store_unavailable",
    "qstat_storage_unavailable", "qstat_storage_permissions", "qstat_storage_limit",
    "private_storage_unavailable", "private_storage_permissions", "private_storage_limit", "invalid_mail_state",
  ]) {
    const detail = "/private/secret.db locked";
    for (const error of [
      { code, message: detail }, new Error(code + ": " + detail),
      new Error("Error invoking remote method 'daemon:invoke': Error: " + code + ": " + detail),
    ]) {
      expect(uiFailure(t, error, "actionFailure.uncertain")).toBe("actionFailure.uncertain（" + code + "）");
      expect(uiFailure(t, error, "hostAction.readFailed")).toBe("hostAction.readFailed（" + code + "）");
      expect(fail(error)).toBe("actionFailure.reasonUnknown（" + code + "）");
    }
  }
});

it("keeps management conflicts and unlisted suffix matches as refusals, ignoring codes in details", () => {
  for (const code of ["project_scope_unavailable", "service_changed", "service_stopped", "other_unavailable", "other_timeout", "other_busy"]) {
    const detail = "services_store_unavailable: /private/secret.db";
    for (const error of [{ code, message: detail }, new Error("Error invoking remote method 'daemon:invoke': Error: " + code + ": " + detail)]) {
      expect(uiFailure(t, error, "actionFailure.uncertain")).toBe("declined: actionFailure.reasonUnknown（" + code + "）");
      expect(uiFailure(t, error, "hostAction.readFailed")).toBe("hostAction.readFailed（" + code + "）");
    }
  }
  expect(uiFailure(t, "account_unavailable: /private", "actionFailure.uncertain")).toBe("declined: actionFailure.externalAccount");
});

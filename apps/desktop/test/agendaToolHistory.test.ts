import { describe, expect, it } from "vitest";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { agendaToolHistory, isAgendaTool } from "../src/renderer/src/lib/agendaToolHistory";

const target = { projectId: "demo", agendaId: "ag-model-x" };
const privateText = "private payload excluded from tool history";

function call(args: object, receipt: unknown, overrides: Partial<RawItem> = {}): RawItem {
  return {
    type: "mcpToolCall", id: "agenda-call", server: "cutex", tool: "agenda", arguments: args, status: "completed",
    result: { content: [{ type: "text", text: JSON.stringify(receipt) }] }, ...overrides,
  };
}

function success(args: object, result: object) {
  return agendaToolHistory(call(args, { ok: true, result }));
}

describe("agenda tool history", () => {
  it("projects a result page and a scoped read without copying their payloads", () => {
    const agenda = { ...target, title: "Model X", state: "open", notes: privateText, statusLine: privateText };
    const listing = success({ op: "list", projectId: target.projectId }, {
      projectId: target.projectId, items: [agenda], nextCursor: privateText,
    });
    expect(listing).toEqual({ title: "agenda.history.list", state: "done", result: { key: "agenda.history.agendaCount", values: { n: 1 } } });
    const read = success({ op: "get", ...target }, { agenda });
    expect(read).toEqual({ title: "agenda.history.read", state: "done", result: { key: "agenda.history.readDone", target, label: "Model X", state: "open" } });
    expect(JSON.stringify([listing, read])).not.toContain(privateText);
  });

  it("supports Claude dynamic calls and counts references without exposing reference data", () => {
    const row = agendaToolHistory({
      type: "dynamicToolCall", id: "dynamic-agenda", namespace: "claude", tool: "agenda",
      arguments: JSON.stringify({ op: "refs", ...target }), status: "completed", success: true,
      contentItems: [{ type: "inputText", text: JSON.stringify({ ok: true, result: {
        revision: 2, refs: [{ kind: "url", label: privateText, target: { url: privateText } }],
      } }) }],
    });
    expect(row).toEqual({
      title: "agenda.history.refs", state: "done",
      result: { key: "agenda.history.refCount", values: { n: 1 }, target, label: target.agendaId },
    });
  });

  it.each([
    ["create", { projectId: target.projectId, title: privateText }, "create", "created"],
    ["update", { ...target, notes: privateText }, "update", "updated"],
    ["setState", { ...target, state: "paused" }, "setState", "stateSet"],
    ["refs", { ...target, change: { type: "add", label: privateText } }, "editRefs", "refsEdited"],
    ["attach", { ...target, artifactId: privateText }, "attachArtifact", "attached"],
    ["detach", { ...target, artifactId: privateText }, "detachArtifact", "detached"],
    ["attach", { ...target, askRef: { askId: privateText } }, "attachAsk", "attached"],
    ["detach", { ...target, askRef: { askId: privateText } }, "detachAsk", "detached"],
    ["undo", { projectId: target.projectId, undoActionId: privateText }, "undo", "undone"],
  ] as const)("projects the %s receipt", (op, args, title, key) => {
    const row = success({ op, ...args }, { op, agendaId: target.agendaId, revision: 3, actionId: privateText });
    expect(row).toMatchObject({ title: `agenda.history.${title}`, state: "done", result: { key: `agenda.history.${key}`, target } });
    expect(row?.result.state).toBe(op === "setState" ? "paused" : undefined);
    expect(JSON.stringify(row)).not.toContain(privateText);
  });

  it("keeps confirmed history readable when the project is absent or conflicts", () => {
    const { projectId, agendaId } = target;
    const noProject = success({ op: "attach", agendaId, artifactId: privateText }, { op: "attach", agendaId, revision: 1 });
    expect(noProject?.result).toEqual({ key: "agenda.history.attached", label: agendaId });
    const mismatch = success({ op: "get", ...target }, { agenda: { agendaId, projectId: "different-project", title: "Other" } });
    expect(mismatch?.result).toEqual({ key: "agenda.history.readDone", label: "Other", state: undefined });
    const observer = success({ op: "get", projectId, agendaId }, { agenda: { agendaId, title: "Observed", state: "closed" } });
    expect(observer?.result.target).toEqual(target);
  });

  it("shows the state confirmed by a valid mutation receipt, with a legacy fallback", () => {
    const args = { op: "setState", ...target, state: "paused" };
    const receipt = { op: "setState", agendaId: target.agendaId, revision: 2 };
    expect(success(args, { ...receipt, state: "closed" })?.result.state).toBe("closed");
    expect(success(args, receipt)?.result.state).toBe("paused");
    expect(success(args, { ...receipt, state: "unrecognized" })?.result.state).toBeUndefined();
    expect(success(args, { ...receipt, revision: null, state: "closed" })?.result.state).toBeUndefined();
  });

  it("keeps ambiguous or incomplete receipts unconfirmed", () => {
    const args = { op: "get", ...target };
    const receipt = { ok: true, result: { agenda: target } };
    const rows = [
      agendaToolHistory(call(args, null)),
      agendaToolHistory(call(args, receipt, { truncated: true })),
      agendaToolHistory(call(args, receipt, { result: { content: [{ text: JSON.stringify(receipt) }, { text: privateText }] } })),
      success(args, { agenda: { ...target, agendaId: "other-agenda" } }),
      success({ op: "list", projectId: target.projectId }, { projectId: "different-project", items: [] }),
      success({ op: "refs", ...target }, { refs: [] }),
      success({ op: "update", ...target }, { op: "update", agendaId: target.agendaId }),
      success({ op: "update", ...target }, { op: "detach", agendaId: target.agendaId, revision: 3 }),
    ];
    for (const row of rows) {
      expect(row).toMatchObject({ state: "unknown", result: { key: "agenda.history.unknown" } });
      expect(row?.result.target).toBeUndefined();
    }
  });

  it.each([
    ["approval_required", "approval", "tool.approvalRequired", undefined],
    ["approval_denied", "declined", "tool.declined", undefined],
    ["response_uncertain", "unknown", "agenda.history.unknown", undefined],
    ["revision_conflict", "failed", "agenda.history.conflict", undefined],
    ["custom_failure", "failed", "agenda.history.failed", "custom_failure"],
    [privateText, "failed", "agenda.history.failed", undefined],
  ] as const)("shows %s as %s with only bounded error information", (code, state, key, publicCode) => {
    const row = agendaToolHistory(call({ op: "create", ...target }, { ok: false, error: { code, message: privateText, data: target } }));
    expect(row).toMatchObject({ state, result: { key } });
    expect(row?.code).toBe(publicCode);
    expect(row?.result.target).toBeUndefined();
    expect(JSON.stringify(row)).not.toContain(privateText);
  });

  it.each([
    ["agenda_ref_limit", "agenda.code.agenda_ref_limit"],
    ["agenda_notes_too_large", "agenda.code.agenda_notes_too_large"],
    ["agenda_pin_limit", "agenda.code.agenda_pin_limit"],
    ["agenda_delegation_unavailable", "agenda.code.agenda_delegation_unavailable"],
    ["action_id_conflict", "agenda.code.action_id_conflict"],
    ["owner_reopen_required", "agenda.code.owner_reopen_required"],
    ["agenda_authority_changed", "agenda.history.authorityChanged"],
    ["agenda_already_pinned", "agenda.history.alreadyPinned"],
    ["agenda_not_pinned", "agenda.history.notPinned"],
  ] as const)("explains %s using the localized refusal reason", (code, key) => {
    const row = agendaToolHistory(call({ op: "update", ...target }, { ok: false, code, message: privateText }));
    expect(row).toEqual({ title: "agenda.history.update", state: "failed", result: { key } });
  });

  it("uses status as an outcome marker and displays codes only from code fields", () => {
    const args = { op: "update", ...target };
    const read = (receipt: unknown) => agendaToolHistory(call(args, receipt));
    expect(read({ status: "failed" })).toEqual({
      title: "agenda.history.update", state: "failed", result: { key: "agenda.history.failed" },
    });
    expect(read({ ok: false, status: "failed", error: "legacy_error_text" })?.code).toBeUndefined();
    expect(read({ ok: false, status: "failed", code: "explicit_code" })?.code).toBe("explicit_code");
    expect(read({ ok: false, status: "failed", error: { code: "nested_code" } })?.code).toBe("nested_code");
    expect(read({ status: "approval_required" })?.state).toBe("approval");
    expect(read({ status: "response_uncertain" })?.state).toBe("unknown");
  });

  it("uses the Cutex tool identity and respects the transport state", () => {
    const args = { op: "get", ...target };
    const receipt = { ok: true, result: { agenda: target } };
    expect(isAgendaTool(call(args, receipt, { server: "other" }))).toBe(false);
    expect(agendaToolHistory(call(args, receipt, { status: "inProgress" }))?.state).toBe("running");
    expect(agendaToolHistory(call(args, receipt, { status: "failed" }))?.state).toBe("failed");
    expect(agendaToolHistory(call(args, receipt, { error: { message: privateText } }))?.result.target).toBeUndefined();
  });
});

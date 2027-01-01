// 主人变量, main side (main/ownerVariablesApi.ts): fixed routes and checked values only, the parsed store, the host's code kept.
import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { ownerVariablesApi } from "../src/main/ownerVariablesApi";

const store = { revision: 3, enabled: false, enabledProjectIds: [], definitions: [], values: [] };

function client(reply: unknown | Error) {
  const request = vi.fn(async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { request, api: ownerVariablesApi({ request } as never) };
}

describe("ownerVariablesApi", () => {
  it("reads and writes on the fixed routes", async () => {
    const { request, api } = client(store);
    expect(await api.ownerVariables()).toEqual({ ok: true, value: store });
    expect(request).toHaveBeenLastCalledWith("GET", "/v2/owner-variables");
    await api.ownerVariablesSettings({ expectedRevision: 3, enabled: true });
    expect(request).toHaveBeenLastCalledWith("PATCH", "/v2/owner-variables/settings", { body: { expectedRevision: 3, enabled: true } });
    await api.ownerVariablesSettings({ expectedRevision: 3, enabled: true, projectId: "p1" });
    expect(request).toHaveBeenLastCalledWith("PATCH", "/v2/owner-variables/settings", { body: { expectedRevision: 3, enabled: true, projectId: "p1" } });
    await api.ownerVariableDefine({ expectedRevision: 3, key: "style", name: "Style", description: "How", type: "enum", options: ["a", "b"] });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/owner-variables/definitions", { body: { expectedRevision: 3, key: "style", name: "Style", description: "How", type: "enum", options: ["a", "b"] } });
    await api.ownerVariableWrite({ expectedRevision: 4, key: "style", scope: { kind: "agent", sessionId: "s1", projectId: "p1" }, action: "set", value: "a", expiresAt: "2026-12-16T00:00:00+11:00", notify: true });
    expect(request).toHaveBeenLastCalledWith("PUT", "/v2/owner-variables/values", { body: { expectedRevision: 4, key: "style", scope: { kind: "agent", sessionId: "s1", projectId: "p1" }, action: "set", value: "a", expiresAt: "2026-12-15T13:00:00.000Z", notify: true } });
    await api.ownerVariableWrite({ expectedRevision: 5, key: "style", scope: { kind: "global" }, action: "inherit" });
    expect(request).toHaveBeenLastCalledWith("PUT", "/v2/owner-variables/values", { body: { expectedRevision: 5, key: "style", scope: { kind: "global" }, action: "inherit" } });
  });

  it("edits, deletes and restores a definition on its own route", async () => {
    const { request, api } = client(store);
    await api.ownerVariableEdit("style", { expectedRevision: 3, name: "Style", options: ["a", "c"] });
    expect(request).toHaveBeenLastCalledWith("PATCH", "/v2/owner-variables/definitions/style", { body: { expectedRevision: 3, name: "Style", options: ["a", "c"] } });
    await api.ownerVariableDelete("style", 4);
    expect(request).toHaveBeenLastCalledWith("DELETE", "/v2/owner-variables/definitions/style", { body: { expectedRevision: 4 } });
    await api.ownerVariableRestore("style", { expectedRevision: 5, deletedRevision: 5 });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/owner-variables/definitions/style/restore", { body: { expectedRevision: 5, deletedRevision: 5 } });
    for (const r of [
      await api.ownerVariableEdit("style", { expectedRevision: 3 }),
      await api.ownerVariableEdit("../x", { expectedRevision: 3, name: "n" }),
      await api.ownerVariableEdit("style", { expectedRevision: 3, options: [] }),
      await api.ownerVariableDelete("style", -1),
      await api.ownerVariableRestore("style", { expectedRevision: 1, deletedRevision: 1.5 }),
    ]) expect(r).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("an option still in use: the code and the host's details", async () => {
    const details = { uses: [{ option: "b", scope: { kind: "global" } }], truncated: false };
    const refusal = new CutexApiError(409, "owner_variable_option_in_use", "Options are in use.", false, details);
    expect(await client(refusal).api.ownerVariableEdit("style", { expectedRevision: 3, options: ["a", "c"] })).toEqual({ ok: false, code: "owner_variable_option_in_use", message: "Options are in use.", details });
  });

  it("reads one agent's reminders", async () => {
    const page = { items: [{ id: "n1", sessionId: "s1", key: "style", at: "2026-12-15T00:00:00Z", text: "x" }], nextBefore: "c" };
    const { request, api } = client(page);
    expect(await api.ownerVariableNotices("s1", "b1")).toEqual({ ok: true, value: page });
    expect(request).toHaveBeenLastCalledWith("GET", "/v2/owner-variables/notices", { query: { sessionId: "s1", before: "b1" } });
  });

  it("refuses bad keys, types, scopes and revisions without calling the host", async () => {
    const { request, api } = client(store);
    for (const r of [
      await api.ownerVariablesSettings({ expectedRevision: -1, enabled: true }),
      await api.ownerVariablesSettings({ expectedRevision: 0, enabled: true, projectId: "../x" }),
      await api.ownerVariableDefine({ expectedRevision: 0, key: "Bad", name: "n", description: "d", type: "boolean" }),
      await api.ownerVariableDefine({ expectedRevision: 0, key: "k", name: "n", description: "d", type: "text" as never }),
      await api.ownerVariableDefine({ expectedRevision: 0, key: "k", name: "n", description: "d", type: "enum", options: [] }),
      await api.ownerVariableDefine({ expectedRevision: 0, key: "k", name: "n", description: "d", type: "enum", options: ["a", "a"] }),
      await api.ownerVariableDefine({ expectedRevision: 0, key: "k", name: " ", description: "d", type: "boolean" }),
      await api.ownerVariableWrite({ expectedRevision: 0, key: "k", scope: { kind: "project", projectId: "a/b" }, action: "clear" }),
      await api.ownerVariableWrite({ expectedRevision: 0, key: "k", scope: { kind: "global" }, action: "set", value: 3 as never }),
      await api.ownerVariableWrite({ expectedRevision: 0, key: "k", scope: { kind: "global" }, action: "set", value: true, expiresAt: "soon" }),
      await api.ownerVariableWrite({ expectedRevision: 0, key: "k", scope: { kind: "global" }, action: "drop" as never }),
      await api.ownerVariableNotices("a b"),
    ]) expect(r).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the host's refusal code; an unreadable reply is invalid_reply", async () => {
    const conflict = new CutexApiError(409, "owner_variable_revision_conflict", "Owner variables changed. Read the latest revision.");
    expect(await client(conflict).api.ownerVariablesSettings({ expectedRevision: 0, enabled: true })).toMatchObject({ ok: false, code: "owner_variable_revision_conflict" });
    expect(await client({ nope: 1 }).api.ownerVariables()).toMatchObject({ ok: false, code: "invalid_reply" });
  });
});

// 主人变量 (cutex `ownerVariables`, owner 2026-12-15; @cutex-desktop/cutex-client/ownerVariables). Every call runs here
// with the connection's credentials on the fixed /v2/owner-variables routes (owner + full device scope on the host); the
// renderer passes checked values, never a path, and gets the parsed store back. A refusal keeps the host's code; the
// renderer only calls a host that advertises the capability.
import { CORE_NAME } from "../shared/brand";
import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import {
  isOwnerVariableKey, readOwnerVariableNoticePage, readOwnerVariableScope, readOwnerVariablesView, validOwnerVariableText,
  OWNER_VARIABLE_DESCRIPTION_MAX, OWNER_VARIABLE_NAME_MAX, OWNER_VARIABLE_OPTION_MAX, OWNER_VARIABLE_OPTIONS_MAX, OWNER_VARIABLE_OPTIONS_MIN,
  type OwnerVariableDefine, type OwnerVariableEdit, type OwnerVariableNoticePage, type OwnerVariableRestore, type OwnerVariablesSettingsPatch, type OwnerVariablesView, type OwnerVariableWrite,
} from "@cutex-desktop/cutex-client/ownerVariables";
import type { DaemonApi, JobResult } from "../shared/ipc";

const fail = <T>(code: string, message = code, details?: unknown): JobResult<T> => (details === undefined ? { ok: false, code, message } : { ok: false, code, message, details });

async function call<T>(run: () => Promise<unknown>, read: (v: unknown) => T | null): Promise<JobResult<T>> {
  try {
    const value = read(await run());
    return value === null ? fail("invalid_reply", `${CORE_NAME} returned an owner variables reply this version cannot read`) : { ok: true, value };
  } catch (error) {
    if (error instanceof CutexApiError) return fail(error.code, error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message, error.details ?? undefined);
    if (error instanceof CutexUnreachableError) return fail("unreachable", error.message);
    return fail("unreachable", String((error as Error)?.message ?? error));
  }
}

const BASE = "/v2/owner-variables";
const revision = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[/\\?#\s]/.test(v);
const bad = <T>(): Promise<JobResult<T>> => Promise.resolve(fail("bad_request"));

type Methods = "ownerVariables" | "ownerVariablesSettings" | "ownerVariableDefine" | "ownerVariableEdit" | "ownerVariableDelete" | "ownerVariableRestore" | "ownerVariableWrite" | "ownerVariableNotices";

const validOptions = (options: unknown): options is string[] => Array.isArray(options) && options.length >= OWNER_VARIABLE_OPTIONS_MIN && options.length <= OWNER_VARIABLE_OPTIONS_MAX
  && options.every((o) => typeof o === "string" && validOwnerVariableText(o, OWNER_VARIABLE_OPTION_MAX)) && new Set(options).size === options.length;
const definitionPath = (key: string) => `${BASE}/definitions/${encodeURIComponent(key)}`;

export function ownerVariablesApi(client: CutexClient): Pick<DaemonApi, Methods> {
  const read = (run: () => Promise<unknown>) => call<OwnerVariablesView>(run, readOwnerVariablesView);
  return {
    ownerVariables() {
      return read(() => client.request("GET", BASE));
    },
    ownerVariablesSettings(patch: OwnerVariablesSettingsPatch) {
      if (!patch || !revision(patch.expectedRevision) || typeof patch.enabled !== "boolean" || (patch.projectId !== undefined && !isId(patch.projectId))) return bad();
      const body: Record<string, unknown> = { expectedRevision: patch.expectedRevision, enabled: patch.enabled };
      if (patch.projectId !== undefined) body.projectId = patch.projectId;
      return read(() => client.request("PATCH", `${BASE}/settings`, { body }));
    },
    ownerVariableDefine(def: OwnerVariableDefine) {
      if (!def || !revision(def.expectedRevision) || !isOwnerVariableKey(def.key) || typeof def.name !== "string" || typeof def.description !== "string"
        || !validOwnerVariableText(def.name, OWNER_VARIABLE_NAME_MAX) || !validOwnerVariableText(def.description, OWNER_VARIABLE_DESCRIPTION_MAX)) return bad();
      const body: Record<string, unknown> = { expectedRevision: def.expectedRevision, key: def.key, name: def.name, description: def.description, type: def.type };
      if (def.type === "enum") {
        const options = def.options;
        if (!validOptions(options)) return bad();
        body.options = [...options];
      } else if (def.type !== "boolean" || (def.options !== undefined && def.options.length > 0)) return bad();
      return read(() => client.request("POST", `${BASE}/definitions`, { body }));
    },
    ownerVariableEdit(key: string, edit: OwnerVariableEdit) {
      if (!isOwnerVariableKey(key) || !edit || !revision(edit.expectedRevision)) return bad();
      const body: Record<string, unknown> = { expectedRevision: edit.expectedRevision };
      if (edit.name !== undefined) { if (typeof edit.name !== "string" || !validOwnerVariableText(edit.name, OWNER_VARIABLE_NAME_MAX)) return bad(); body.name = edit.name; }
      if (edit.description !== undefined) { if (typeof edit.description !== "string" || !validOwnerVariableText(edit.description, OWNER_VARIABLE_DESCRIPTION_MAX)) return bad(); body.description = edit.description; }
      if (edit.options !== undefined) { if (!validOptions(edit.options)) return bad(); body.options = [...edit.options]; }
      if (Object.keys(body).length === 1) return bad();
      return read(() => client.request("PATCH", definitionPath(key), { body }));
    },
    ownerVariableDelete(key: string, expectedRevision: number) {
      if (!isOwnerVariableKey(key) || !revision(expectedRevision)) return bad();
      return read(() => client.request("DELETE", definitionPath(key), { body: { expectedRevision } }));
    },
    ownerVariableRestore(key: string, restore: OwnerVariableRestore) {
      if (!isOwnerVariableKey(key) || !restore || !revision(restore.expectedRevision) || !revision(restore.deletedRevision)) return bad();
      return read(() => client.request("POST", `${definitionPath(key)}/restore`, { body: { expectedRevision: restore.expectedRevision, deletedRevision: restore.deletedRevision } }));
    },
    ownerVariableWrite(write: OwnerVariableWrite) {
      const scope = readOwnerVariableScope(write?.scope);
      if (!write || !revision(write.expectedRevision) || !isOwnerVariableKey(write.key) || !scope) return bad();
      if (scope.kind !== "global" && !isId(scope.kind === "project" ? scope.projectId : scope.sessionId)) return bad();
      if (scope.kind === "agent" && scope.projectId !== undefined && !isId(scope.projectId)) return bad();
      const body: Record<string, unknown> = { expectedRevision: write.expectedRevision, key: write.key, scope, action: write.action };
      if (write.action === "set") {
        if (typeof write.value !== "boolean" && typeof write.value !== "string") return bad();
        body.value = write.value;
        if (write.expiresAt != null) {
          if (typeof write.expiresAt !== "string" || !Number.isFinite(Date.parse(write.expiresAt))) return bad();
          body.expiresAt = new Date(write.expiresAt).toISOString();
        }
        if (write.notify !== undefined) {
          if (typeof write.notify !== "boolean") return bad();
          body.notify = write.notify;
        }
      } else if (write.action !== "clear" && write.action !== "inherit") return bad();
      return read(() => client.request("PUT", `${BASE}/values`, { body }));
    },
    ownerVariableNotices(sessionId: string, before?: string | null): Promise<JobResult<OwnerVariableNoticePage>> {
      if (!isId(sessionId) || (before != null && (typeof before !== "string" || before.length > 200))) return bad();
      const query: Record<string, string> = { sessionId };
      if (before != null) query.before = before;
      return call(() => client.request("GET", `${BASE}/notices`, { query }), readOwnerVariableNoticePage);
    },
  };
}

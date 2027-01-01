// 项目可用 Profile (cutex `project-profile-scope-v1`, owner 2026-12-15; @cutex-desktop/cutex-client/profileScope). Both calls
// run here with the connection's credentials on the fixed /v2/projects/{projectId}/profile-scope route (owner only on the
// host); the renderer passes a project id and checked values, never a path, and gets the parsed view. A refusal keeps the
// host's code (a stale write: project_profile_scope_revision_conflict); the renderer only calls a host that advertises the
// capability.
import { CORE_NAME } from "../shared/brand";
import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import { checkProjectProfileScopeWrite, readProjectProfileScope, type ProjectProfileScope } from "@cutex-desktop/cutex-client/profileScope";
import type { DaemonApi, JobResult } from "../shared/ipc";

const fail = <T>(code: string, message = code): JobResult<T> => ({ ok: false, code, message });

async function call(run: () => Promise<unknown>): Promise<JobResult<ProjectProfileScope>> {
  try {
    const value = readProjectProfileScope(await run());
    return value === null ? fail("invalid_reply", `${CORE_NAME} returned a Profile scope this version cannot read`) : { ok: true, value };
  } catch (error) {
    if (error instanceof CutexApiError) return fail(error.code, error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message);
    if (error instanceof CutexUnreachableError) return fail("unreachable", error.message);
    return fail("unreachable", String((error as Error)?.message ?? error));
  }
}

/** A project id as the host names them (no path characters). */
const isProjectId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[/\?#\s]/.test(v);
const route = (projectId: string) => `/v2/projects/${encodeURIComponent(projectId)}/profile-scope`;

export function profileScopeApi(client: CutexClient): Pick<DaemonApi, "projectProfileScope" | "setProjectProfileScope"> {
  return {
    projectProfileScope(projectId) {
      if (!isProjectId(projectId)) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("GET", route(projectId)));
    },
    setProjectProfileScope(projectId, write) {
      const body = checkProjectProfileScopeWrite(write);
      if (!isProjectId(projectId) || !body) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("PUT", route(projectId), { body }));
    },
  };
}

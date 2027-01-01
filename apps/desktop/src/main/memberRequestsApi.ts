// 成员请示 (cutex `project-member-requests`, owner 2026-12-14; @cutex-desktop/cutex-client/memberRequests). Every call runs
// here with the connection's credentials on the fixed /v2/projects/{projectId}/member-requests routes (owner + full device
// scope on the host); the renderer passes a project id and checked values, never a path, and gets parsed records. A refusal
// keeps the host's code; the renderer only calls a host that advertises the capability.
import { CORE_NAME } from "../shared/brand";
import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import { readMemberRequestPage, readMemberRequestSettingsReply, type MemberRequestPage, type MemberRequestSettings } from "@cutex-desktop/cutex-client/memberRequests";
import type { DaemonApi, JobResult } from "../shared/ipc";

const fail = <T>(code: string, message = code): JobResult<T> => ({ ok: false, code, message });

async function call<T>(run: () => Promise<unknown>, read: (v: unknown) => T | null): Promise<JobResult<T>> {
  try {
    const value = read(await run());
    return value === null ? fail("invalid_reply", `${CORE_NAME} returned a member request reply this version cannot read`) : { ok: true, value };
  } catch (error) {
    if (error instanceof CutexApiError) return fail(error.code, error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message);
    if (error instanceof CutexUnreachableError) return fail("unreachable", error.message);
    return fail("unreachable", String((error as Error)?.message ?? error));
  }
}

/** A project id as the host names them (no path characters). */
const isProjectId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[/\?#\s]/.test(v);
const base = (projectId: string) => `/v2/projects/${encodeURIComponent(projectId)}/member-requests`;

type Methods = "memberRequests" | "setMemberRequestsEnabled";

export function memberRequestsApi(client: CutexClient): Pick<DaemonApi, Methods> {
  return {
    memberRequests(projectId, query = {}): Promise<JobResult<MemberRequestPage>> {
      if (!isProjectId(projectId)) return Promise.resolve(fail("bad_request"));
      const q: Record<string, string> = {};
      if (query.state !== undefined) {
        if (query.state !== "pending" && query.state !== "all") return Promise.resolve(fail("bad_request"));
        q.state = query.state;
      }
      if (query.cursor != null) {
        if (typeof query.cursor !== "string" || query.cursor.length > 2048) return Promise.resolve(fail("bad_request"));
        q.cursor = query.cursor;
      }
      return call(() => client.request("GET", base(projectId), { query: q }), readMemberRequestPage);
    },
    setMemberRequestsEnabled(projectId, patch): Promise<JobResult<MemberRequestSettings>> {
      if (!isProjectId(projectId) || !patch || typeof patch.enabled !== "boolean" || !Number.isInteger(patch.expectedRevision) || patch.expectedRevision < 0) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("PATCH", `${base(projectId)}/settings`, { body: { enabled: patch.enabled, expectedRevision: patch.expectedRevision } }), readMemberRequestSettingsReply);
    },
  };
}

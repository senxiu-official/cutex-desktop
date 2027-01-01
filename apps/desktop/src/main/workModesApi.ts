// 构筑 (Loadout; cutex `workModesV1`, G management v1 — shared/workModes.ts). Every call runs here with the
// connection's credentials on the fixed /v2/projects/{projectId}/work-modes routes; the renderer passes a project id and
// checked values, never a path, and gets parsed records. Bodies are rebuilt from known fields only (the host refuses
// unknown ones). A refusal keeps the host's code, message and details (a 409's current state). A lost reply is replayed
// by the caller with the same actionId and body; the host answers the first receipt.
import { CORE_NAME } from "../shared/brand";
import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import type { DaemonApi, JobResult } from "../shared/ipc";
import {
  actBody, bodyFits, commandBody, isOpaque, isPathSegment, isProjectId, previewBody, readActResult, readCards, readChangeResult, readDetail,
  readHistory, readIsolation, readList, readPreviewResult, readReason, readResolved, readTraffic, resolveBody, WORK_MODE_LIMITS,
  type ListQuery,
} from "../shared/workModes";

const fail = <T>(code: string, message = code, details?: unknown): JobResult<T> => (details === undefined ? { ok: false, code, message } : { ok: false, code, message, details });
const bad = <T>() => Promise.resolve(fail<T>("bad_request"));

function refusal<T>(error: unknown): JobResult<T> {
  if (error instanceof CutexApiError) {
    const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
    const details = error.details && typeof error.details === "object" && Object.keys(error.details).length ? error.details : undefined;
    return fail(error.code, message, details);
  }
  if (error instanceof CutexUnreachableError) return fail("unreachable", error.message);
  return fail("unreachable", String((error as Error)?.message ?? error));
}

async function call<T>(run: () => Promise<unknown>, read: (v: unknown) => T | null): Promise<JobResult<T>> {
  try {
    const value = read(await run());
    return value === null ? fail("invalid_reply", `${CORE_NAME} returned a loadout reply this version cannot read`) : { ok: true, value };
  } catch (error) {
    return refusal<T>(error);
  }
}

const base = (projectId: string) => `/v2/projects/${encodeURIComponent(projectId)}/work-modes`;
const seg = (v: string | number) => encodeURIComponent(String(v));
const isLimit = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= WORK_MODE_LIMITS.pageMin && v <= WORK_MODE_LIMITS.pageMax;
const isNat = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
/** A short filter value (state, channel, session, reason, time): opaque to main, bounded. */
const isFilter = (v: unknown): v is string => isOpaque(v, 256);

/** cursor + limit into the query; false when either is malformed. */
function paging(q: Record<string, string>, query: ListQuery): boolean {
  if (query.cursor != null) { if (!isOpaque(query.cursor)) return false; q.cursor = query.cursor; }
  if (query.limit !== undefined) { if (!isLimit(query.limit)) return false; q.limit = String(query.limit); }
  return true;
}
/** Optional string filters into the query; false when one is present and malformed. */
function filters(q: Record<string, string>, query: object, keys: readonly string[]): boolean {
  for (const k of keys) {
    const v = (query as Record<string, unknown>)[k];
    if (v === undefined || v === null) continue;
    if (!isFilter(v)) return false;
    q[k] = v;
  }
  return true;
}

export type WorkModeMethods =
  | "workModesList" | "workModesHistory" | "workModesDetail" | "workModesChange" | "workModesPreview" | "workModesIsolation"
  | "workModesResolve" | "workModesTraffic" | "workModesReason" | "workModesCards" | "workModesAct";

export function workModesApi(client: CutexClient): Pick<DaemonApi, WorkModeMethods> {
  return {
    workModesList(projectId, query = {}) {
      const q: Record<string, string> = {};
      if (!isProjectId(projectId) || !paging(q, query)) return bad();
      return call(() => client.request("GET", base(projectId), { query: q }), readList);
    },
    workModesHistory(projectId, query = {}) {
      const q: Record<string, string> = {};
      if (!isProjectId(projectId)) return bad();
      if (query.before != null) { if (!isNat(query.before)) return bad(); q.before = String(query.before); }
      if (query.limit !== undefined) { if (!isLimit(query.limit)) return bad(); q.limit = String(query.limit); }
      return call(() => client.request("GET", `${base(projectId)}/history`, { query: q }), readHistory);
    },
    workModesDetail(projectId, revision) {
      if (!isProjectId(projectId) || !isNat(revision)) return bad();
      return call(() => client.request("GET", `${base(projectId)}/versions/${seg(revision)}`), readDetail);
    },
    workModesChange(projectId, command) {
      const body = commandBody(command);
      if (!isProjectId(projectId) || !body || !bodyFits(body)) return bad();
      return call(() => client.request("POST", `${base(projectId)}/changes`, { body }), readChangeResult);
    },
    workModesPreview(projectId, preview) {
      const body = previewBody(preview);
      if (!isProjectId(projectId) || !body || !bodyFits(body)) return bad();
      return call(() => client.request("POST", `${base(projectId)}/preview`, { body }), readPreviewResult);
    },
    workModesIsolation(projectId, query = {}) {
      const q: Record<string, string> = {};
      if (!isProjectId(projectId) || !paging(q, query) || !filters(q, query, ["state", "channel", "sessionId"])) return bad();
      return call(() => client.request("GET", `${base(projectId)}/isolation`, { query: q }), readIsolation);
    },
    workModesResolve(projectId, resolve) {
      const body = resolveBody(resolve);
      if (!isProjectId(projectId) || !body || !bodyFits(body)) return bad();
      return call(() => client.request("POST", `${base(projectId)}/isolation/resolve`, { body }), readResolved);
    },
    workModesTraffic(projectId, query = {}) {
      const q: Record<string, string> = {};
      if (!isProjectId(projectId) || !paging(q, query) || !filters(q, query, ["after", "channel", "sessionId", "reason", "from", "to", "disposition"])) return bad();
      // The first incremental read takes `after`; its next pages take only `cursor` (G §3).
      if (q.after !== undefined && q.cursor !== undefined) return bad();
      if (query.direction !== undefined) { if (query.direction !== "send" && query.direction !== "receive") return bad(); q.direction = query.direction; }
      return call(() => client.request("GET", `${base(projectId)}/traffic`, { query: q }), readTraffic);
    },
    workModesReason(projectId, eventId) {
      if (!isProjectId(projectId) || !isPathSegment(eventId)) return bad();
      return call(() => client.request("GET", `${base(projectId)}/traffic/${seg(eventId)}`), readReason);
    },
    workModesCards(projectId, query = {}) {
      const q: Record<string, string> = {};
      if (!isProjectId(projectId) || !paging(q, query) || !filters(q, query, ["state"])) return bad();
      return call(() => client.request("GET", `${base(projectId)}/cards`, { query: q }), readCards);
    },
    workModesAct(projectId, cardId, act) {
      const body = actBody(act);
      if (!isProjectId(projectId) || !isPathSegment(cardId) || !body || !bodyFits(body)) return bad();
      return call(() => client.request("POST", `${base(projectId)}/cards/${seg(cardId)}/actions`, { body }), readActResult);
    },
  };
}

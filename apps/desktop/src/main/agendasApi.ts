// 项目议程 (cutex `project-agendas-v1`, contract docs/design/agenda-api.md v2; shared/agendas.ts). Every call runs here
// with the connection's credentials on the fixed /v2/projects/{projectId}/agendas routes; the renderer passes ids and
// checked actions, never a path, and gets parsed records. A refusal keeps the host's code (and a 409's details, which
// carry a binding's current revision); the renderer only calls a host that advertises the capability.
import { CORE_NAME } from "../shared/brand";
import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import type { DaemonApi, JobResult } from "../shared/ipc";
import { AGENDA_LIMITS, agendaActionBody, checkAgendaAction, isAgendaId, readActionResult, readDetail, readEvents, readList, readLookup, readSettings, type AgendaAskRef, type AgendaChoice, type AgendaState } from "../shared/agendas";

const fail = <T>(code: string, message = code, details?: unknown): JobResult<T> => (details === undefined ? { ok: false, code, message } : { ok: false, code, message, details });

function refusal<T>(error: unknown): JobResult<T> {
  if (error instanceof CutexApiError) {
    const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
    const details = error.details && typeof error.details === "object" && Object.keys(error.details).length ? error.details : undefined;
    return fail(error.code, message, details);
  }
  if (error instanceof CutexUnreachableError) return fail("unreachable", error.message);
  return fail(error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unreachable", String((error as Error)?.message ?? error));
}

async function call<T>(run: () => Promise<unknown>, read: (v: unknown) => T | null): Promise<JobResult<T>> {
  try {
    const value = read(await run());
    return value === null ? fail("invalid_reply", `${CORE_NAME} returned an agenda reply this version cannot read`) : { ok: true, value };
  } catch (error) {
    return refusal<T>(error);
  }
}

const project = (projectId: string) => `/v2/projects/${encodeURIComponent(projectId)}`;
const base = (projectId: string) => `${project(projectId)}/agendas`;
const STATES: readonly (AgendaState | "all")[] = ["open", "paused", "closed", "all"];
const CHOICES: readonly AgendaChoice[] = ["inherit", "on", "off"];
const isAskRef = (v: unknown): v is AgendaAskRef => !!v && typeof v === "object" && isAgendaId((v as AgendaAskRef).hostId) && isAgendaId((v as AgendaAskRef).askId);
const cursorOk = (c: unknown) => c == null || (typeof c === "string" && c.length <= 2048);

type AgendaMethods = "agendaSettings" | "setAgendaSettings" | "agendas" | "agenda" | "agendaEvents" | "agendaAction" | "agendaLookup";

export function agendasApi(client: CutexClient): Pick<DaemonApi, AgendaMethods> {
  return {
    agendaSettings(projectId) {
      if (!isAgendaId(projectId)) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("GET", `${project(projectId)}/agenda-settings`), readSettings);
    },
    setAgendaSettings(projectId, patch) {
      if (!isAgendaId(projectId) || !patch || !CHOICES.includes(patch.choice) || !isAgendaId(patch.actionId) || !Number.isInteger(patch.expectedRevision) || patch.expectedRevision < 0) return Promise.resolve(fail("bad_request"));
      const body = { actionId: patch.actionId, expectedRevision: patch.expectedRevision, choice: patch.choice };
      // A lost reply is replayed with the same actionId and body (the host answers the first receipt).
      return call(() => client.request("PATCH", `${project(projectId)}/agenda-settings`, { body }), readSettings);
    },
    agendas(projectId, query = {}) {
      if (!isAgendaId(projectId)) return Promise.resolve(fail("bad_request"));
      const q: Record<string, string> = {};
      if (query.state !== undefined) { if (!STATES.includes(query.state)) return Promise.resolve(fail("bad_request")); q.state = query.state; }
      if (query.cursor !== undefined) { if (!cursorOk(query.cursor)) return Promise.resolve(fail("bad_request")); q.cursor = query.cursor; }
      if (query.limit !== undefined) q.limit = String(Math.max(1, Math.min(AGENDA_LIMITS.pageMax, Math.floor(query.limit) || 25)));
      return call(() => client.request("GET", base(projectId), { query: q }), readList);
    },
    agenda(projectId, agendaId) {
      if (!isAgendaId(projectId) || !isAgendaId(agendaId)) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("GET", `${base(projectId)}/${encodeURIComponent(agendaId)}`), readDetail);
    },
    agendaEvents(projectId, agendaId, cursor) {
      if (!isAgendaId(projectId) || !isAgendaId(agendaId) || !cursorOk(cursor)) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("GET", `${base(projectId)}/${encodeURIComponent(agendaId)}/events`, { query: cursor ? { cursor, limit: "50" } : { limit: "50" } }), readEvents);
    },
    agendaAction(projectId, action) {
      if (!isAgendaId(projectId) || !checkAgendaAction(action)) return Promise.resolve(fail("bad_request"));
      const body = agendaActionBody(action);
      return call(() => client.request("POST", `${base(projectId)}/actions`, { body }), (v) => readActionResult(v, action.actionId));
    },
    agendaLookup(projectId, askRefs) {
      if (!isAgendaId(projectId) || !Array.isArray(askRefs) || askRefs.length > AGENDA_LIMITS.lookupMax || !askRefs.every(isAskRef)) return Promise.resolve(fail("bad_request"));
      if (!askRefs.length) return Promise.resolve({ ok: true, value: [] });
      const refs = askRefs.map((r) => ({ hostId: r.hostId, askId: r.askId }));
      return call(() => client.request("POST", `${base(projectId)}/lookup`, { body: { askRefs: refs } }), (v) => readLookup(v, refs));
    },
  };
}

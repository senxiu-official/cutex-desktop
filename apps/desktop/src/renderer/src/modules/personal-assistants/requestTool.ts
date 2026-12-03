// 个人助理 requests confirmed in the assistant's conversation (owner 2026-11-29: confirming in the Shelf was too much
// friction). A pa_request_prepare / pa_request_revise call is the card where it was made: waiting for the owner, it
// offers 发送 · 修改 · 取消; once sent it is one line naming who sent it. The call's result is the request as the
// assistant drafted it (cutex personal_assistants/tools.rs: the DirectorRequest itself); the live state is the
// store's (the same one the Shelf reads and writes, so both stay in step).
import type { PaConfirmedBy, PaRequest } from "../../../../shared/personalAssistants";
import type { RawItem } from "../../lib/timeline";
import { toolArgs, toolResultObject } from "../../lib/taskRows";

const REQUEST_TOOLS = new Set(["pa_request_prepare", "pa_request_revise"]);

/** The cutex tool's own name (a Claude agent may spell it `mcp__cutex__<tool>`). */
function cutexTool(item: RawItem): string | null {
  if (item.type !== "mcpToolCall" || typeof item.tool !== "string") return null;
  const bare = item.tool.startsWith("mcp__cutex__") ? item.tool.slice("mcp__cutex__".length) : null;
  return bare ?? (item.server === "cutex" ? item.tool : null);
}

/** Cheap: the tool's name only (runs for every tool entry). */
export function isPaRequestTool(item: RawItem): boolean {
  const tool = cutexTool(item);
  return tool !== null && REQUEST_TOOLS.has(tool);
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** The request a finished call returned; null while it runs, when it was refused, or for a malformed result. */
export function requestOfTool(item: RawItem): PaRequest | null {
  if (!isPaRequestTool(item) || item.status === "inProgress") return null;
  const r = toolResultObject(item);
  // A refusal (`ok: false`, an error code) is no request: the ordinary tool row shows it.
  if (!r || r.ok === false || typeof r.code === "string") return null;
  const req = (r.request && typeof r.request === "object" ? r.request : r) as Record<string, unknown>;
  const id = str(req.id), assistantId = str(req.assistantId), projectId = str(req.projectId), state = str(req.state);
  const revision = num(req.revision);
  if (!id || !assistantId || !projectId || !state || revision === null) return null;
  const director = req.director as { sessionId?: unknown; epoch?: unknown } | undefined;
  const confirmedBy = req.confirmedBy === "owner" || req.confirmedBy === "ownerMessage" || req.confirmedBy === "rule" ? req.confirmedBy : undefined;
  return {
    ...(req as unknown as PaRequest), confirmedBy,
    id, assistantId, projectId, state, revision,
    outcome: typeof req.outcome === "string" ? req.outcome : "",
    constraints: typeof req.constraints === "string" ? req.constraints : "",
    sourceRef: typeof req.sourceRef === "string" ? req.sourceRef : "",
    director: { sessionId: str(director?.sessionId), epoch: num(director?.epoch) ?? 0 },
  };
}

export type InlineKind = "waiting" | "sent" | "cancelled" | "replaced";
export interface InlineView {
  kind: InlineKind;
  /** Who sent it: the owner (a button), the owner's reply in the conversation (r303), the project's 代你确认 rule;
   *  null = not sent. */
  by: PaConfirmedBy | null;
  /** What the card shows: the live request when it is still this draft, else the drafted one. */
  request: PaRequest;
}

const SENT: ReadonlySet<string> = new Set(["queued", "accepted", "clarification", "declined", "completed"]);

/**
 * What the card of a call shows. `drafted`: the call's result; `live`: the store's request of the same id (absent:
 * not read yet). A later revision with other text replaces this card (the revise call's own card is the live one);
 * a higher revision with the same text is this request moving on (confirmed, queued, answered).
 */
export function inlineView(drafted: PaRequest, live: PaRequest | null | undefined): InlineView {
  const current = live && live.revision >= drafted.revision ? live : drafted;
  if (current !== drafted && (current.outcome !== drafted.outcome || current.constraints !== drafted.constraints)) {
    return { kind: "replaced", by: null, request: drafted };
  }
  // r303 says who sent it (`confirmedBy`); an older host does not: a draft that waited was sent by the owner, one that
  // came back already queued went by the project's rule.
  const said = current.confirmedBy;
  const by: PaConfirmedBy = said === "owner" || said === "ownerMessage" || said === "rule" ? said : drafted.state === "awaitingOwner" ? "owner" : "rule";
  if (current.state === "awaitingOwner") return { kind: "waiting", by: null, request: current };
  if (current.state === "cancelled") return { kind: "cancelled", by: null, request: current };
  if (SENT.has(current.state)) return { kind: "sent", by, request: current };
  return { kind: "sent", by, request: current };
}

// ---- r308 cross-host requests (personal-assistants-cross-host-scope-v1) ----
/**
 * A request for a project on another host is saved on the assistant's home first: the call returns
 * `{actionId, projectRef, savedAtMs, state: "pendingDelivery"}` (prepare) or `{requestId, actionId, savedAtMs,
 * state: "pendingRevision"}` (revise). Its progress is the owner overview's remote card with the same action id.
 */
export interface RemoteDelivery { kind: "prepare" | "revise"; actionId: string; projectRef: { instanceId: string; projectId: string } | null; requestId: string | null; savedAtMs: number }
const refOf = (v: unknown): RemoteDelivery["projectRef"] => {
  const r = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  const instanceId = str(r?.instanceId), projectId = str(r?.projectId);
  return instanceId && projectId ? { instanceId, projectId } : null;
};
export function remoteDeliveryOfTool(item: RawItem): RemoteDelivery | null {
  if (!isPaRequestTool(item) || item.status === "inProgress") return null;
  const r = toolResultObject(item);
  if (!r || (r.state !== "pendingDelivery" && r.state !== "pendingRevision")) return null;
  const actionId = str(r.actionId), savedAtMs = num(r.savedAtMs);
  if (!actionId || savedAtMs === null) return null;
  return { kind: r.state === "pendingDelivery" ? "prepare" : "revise", actionId, savedAtMs, requestId: str(r.requestId),
    projectRef: refOf(r.projectRef) ?? refOf(toolArgs(item).projectRef) };
}
/** The cross-host refusals the owner should read in plain words (cutex refuses the call; nothing was saved). */
export const CROSS_HOST_REFUSALS: ReadonlySet<string> = new Set(["destination_scope_unconfirmed", "destination_scope_stale", "project_outside_scope", "grant_replaced"]);
export function crossHostRefusalOfTool(item: RawItem): string | null {
  if (!isPaRequestTool(item) || item.status === "inProgress") return null;
  const r = toolResultObject(item);
  const nested = r?.error && typeof r.error === "object" ? (r.error as Record<string, unknown>).code : undefined;
  const code = str(r?.code) ?? str(nested);
  if (code && CROSS_HOST_REFUSALS.has(code)) return code;
  // A transport error text ("code: message" or the bare code).
  const err = item.error && typeof item.error === "object" ? str((item.error as Record<string, unknown>).message) : null;
  const text = err ?? (typeof item.result === "string" ? item.result : null);
  const found = text ? [...CROSS_HOST_REFUSALS].find((c) => text.includes(c)) : undefined;
  return found ?? null;
}

/** The card stands outside folded tool groups whenever the call returned a request (or a cross-host delivery / refusal). */
export const requestToolStandalone = (item: RawItem): boolean => requestOfTool(item) !== null || remoteDeliveryOfTool(item) !== null || crossHostRefusalOfTool(item) !== null;
/** A row of its own: a request, a pending cross-host delivery or a cross-host refusal. */
export const requestToolMatches = (item: RawItem): boolean => isPaRequestTool(item) && requestToolStandalone(item);

/** The composer text of 修改: ask the assistant to redraft this request. */
export const reviseText = (prompt: string, r: Pick<PaRequest, "outcome">) => `${prompt}\n> ${r.outcome.split("\n").join("\n> ")}\n\n`;

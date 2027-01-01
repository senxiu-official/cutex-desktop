import type { CutexClient } from "@cutex-desktop/cutex-client";
import { ACCOUNT_CLEANUP_TIMEOUT_MS, type CleanupError, type CleanupPlan, type CleanupReply, type CleanupRequest } from "../shared/accountCleanup";

const path = "/v2/sessions/archive-batch/account-cleanup";
const id = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit && /^[\w.-]+$/.test(value);
const token = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
const strings = (value: unknown) => Array.isArray(value) && value.every((v) => typeof v === "string");
const invalid = (): CleanupReply => ({ kind: "error", error: { code: "invalid_response", outcomeUnknown: true } });

function validPlan(p: CleanupPlan, profileId: string): boolean {
  return p?.profileId === profileId && typeof p.profileName === "string"
    && Array.isArray(p.members) && p.members.every((m) => typeof m?.sessionId === "string" && typeof m.name === "string"
      && strings(m.actions) && strings(m.activeSideChats) && (m.blocker === null || typeof m.blocker === "string"))
    && Array.isArray(p.projectGrants) && p.projectGrants.every((g) => typeof g?.projectId === "string"
      && typeof g.accessAfterRemoval === "string" && typeof g.unrestrictedAfterRemoval === "boolean")
    && Array.isArray(p.assistantGrants) && p.assistantGrants.every((g) => typeof g?.assistantId === "string" && typeof g.name === "string")
    && Array.isArray(p.delegations) && p.delegations.every((d) => typeof d?.askId === "string" && typeof d.title === "string" && typeof d.action === "string")
    && strings(p.settings?.clearQuickRunDirectories);
}

function problem(v: unknown): CleanupError | undefined {
  const e = v as CleanupError;
  return typeof e?.code === "string" ? { code: e.code, message: typeof e.message === "string" ? e.message : undefined, outcomeUnknown: e.outcomeUnknown === true } : undefined;
}

/** A failed cleanup is itself an HTTP 409/404/503 receipt. Keep its steps
 * before considering the ordinary Management error envelope. */
export async function accountCleanup(client: CutexClient, request: CleanupRequest): Promise<CleanupReply> {
  const bad = { kind: "error", error: { code: "invalid_request" } } as const;
  if (!request || !["preview", "execute", "receipt", "cancel"].includes(request.action)) return bad;
  if ((request.action === "preview" || request.action === "execute") && !id(request.profileId, 128)) return bad;
  if (request.action !== "preview" && !id(request.requestId, 80)) return bad;
  if (request.action === "execute" && (!token(request.planToken) || request.confirmation !== "DELETE ACCOUNT")) return bad;
  const query = request.action === "preview" ? { profileId: request.profileId } : request.action === "receipt" ? { requestId: request.requestId } : undefined;
  const body = request.action === "execute" ? { action: request.action, profileId: request.profileId, requestId: request.requestId,
    planToken: request.planToken, confirmation: request.confirmation } : request.action === "cancel" ? { action: request.action, requestId: request.requestId } : undefined;
  try {
    const response = await client.fetchRaw(client.url(path, query), {
      method: body ? "POST" : "GET", headers: client.headers(body ? { "Content-Type": "application/json" } : {}),
      body: body && JSON.stringify(body), redirect: "error",
      signal: AbortSignal.timeout(request.action === "execute" ? ACCOUNT_CLEANUP_TIMEOUT_MS : 20_000),
    }, { retryable: false });
    const row = await response.json() as Record<string, unknown>;
    if (!row || typeof row !== "object") return invalid();
    const error = problem(row.error) ?? problem(row);
    if (request.action === "preview" && response.ok) {
      const plan = row.plan as CleanupPlan;
      if (row.contractVersion !== 1 || !validPlan(plan, request.profileId) || row.confirmation !== "DELETE ACCOUNT") return invalid();
      const planToken = token(row.planToken) ? row.planToken as string : null;
      const previewError = problem(row.previewError);
      return { kind: "preview", plan, planToken, confirmation: row.confirmation, previewError,
        ready: row.ready === true && !!planToken && !previewError && !plan.members.some((m) => m.blocker !== null) };
    }
    if (request.action !== "preview" && row.requestId === request.requestId && typeof row.status === "string") {
      if (request.action === "cancel") return response.ok && row.status === "cancellationRequested" ? { kind: "cancelledRequest" } : invalid();
      if (request.action === "execute" && row.profileId !== undefined && row.profileId !== request.profileId) return invalid();
      const steps = row.steps ?? (row.status === "running" ? [] : null);
      if (!Array.isArray(steps) || !steps.every((step) => typeof step?.action === "string")) return invalid();
      const currentStep = row.currentStep as import("../shared/accountCleanup").CleanupReceipt["currentStep"];
      if (currentStep != null && typeof currentStep.kind !== "string") return invalid();
      return { kind: "receipt", requestId: request.requestId, profileId: typeof row.profileId === "string" ? row.profileId : undefined,
        status: row.status, currentStep, steps, error };
    }
    if (!error || row.requestId) return invalid();
    if (request.action === "receipt" && error.code === "request_not_found" && response.status !== 404) error.outcomeUnknown = true;
    // The host can explicitly reject admission before creating a receipt.
    if (request.action === "execute" && (error.code === "request_outcome_unknown" ||
      (response.status >= 500 && error.code !== "idempotency_capacity_exceeded"))) error.outcomeUnknown = true;
    return { kind: "error", error };
  } catch (e) {
    return { kind: "error", error: { code: "request_outcome_unknown", message: e instanceof Error ? e.message : String(e), outcomeUnknown: true } };
  }
}

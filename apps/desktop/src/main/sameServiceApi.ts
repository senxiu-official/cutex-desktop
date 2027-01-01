import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import type { JobResult } from "../shared/ipcJobs";
import { validSwitchGroupName, type SameServiceApi, type SwitchCandidates, type SwitchGroups, type SwitchIssue, type SwitchPreview, type SwitchReceipt } from "../shared/sameService";

const id = (value: unknown): value is string => typeof value === "string" && !!value && value !== "." && value !== ".." && !/[\s/\\?#\p{Cc}]/u.test(value);
const nullableId = (value: unknown) => value === null || id(value);
const revision = (value: number) => Number.isSafeInteger(value) && value >= 0;
const issue = (value: SwitchIssue | null) => !!value && id(value.code) && typeof value.message === "string";
const optionalText = (value: unknown) => value == null || typeof value === "string";
const distinctIds = (values: string[]) => Array.isArray(values) && values.every(id) && new Set(values).size === values.length;
const groupsPath = "/v2/profile-switch-groups";
const path = (sessionId: string) => `/v2/sessions/${encodeURIComponent(sessionId)}/same-service-switch`;
const badRequest = async () => ({ ok: false as const, code: "invalid_arguments", message: "" });

function groups(value: SwitchGroups): boolean {
  return revision(value.revision) && Array.isArray(value.groups) && value.groups.every(group =>
    id(group.id) && typeof group.name === "string" && validSwitchGroupName(group.name) && distinctIds(group.profileIds))
    && distinctIds(value.groups.map(group => group.id)) && distinctIds(value.groups.flatMap(group => group.profileIds));
}

function candidates(value: SwitchCandidates): boolean {
  return revision(value.sessionRevision) && revision(value.groupRevision) && nullableId(value.sourceProfileId)
    && (value.activeActionId == null || id(value.activeActionId)) && (value.reason == null || issue(value.reason))
    && Array.isArray(value.targets) && distinctIds(value.targets.map(target => target.profileId))
    && value.targets.every(target => target.profileId !== value.sourceProfileId && (target.eligible === true
      ? target.reason === null && !!value.sourceProfileId : target.eligible === false && issue(target.reason)));
}

function preview(value: SwitchPreview): boolean {
  const { boundary, context, targetEndpoint } = value;
  return id(value.previewId) && typeof value.expiresAt === "string" && Number.isFinite(Date.parse(value.expiresAt))
    && id(value.sourceProfileId) && value.sourceProfileId !== value.targetProfileId && typeof value.targetModel === "string" && !!value.targetModel.trim()
    && (targetEndpoint === null || (typeof targetEndpoint === "string" && /^https?:\/\/[^/@?#\s]+\/?$/.test(targetEndpoint)))
    && nullableId(boundary.throughTurnId) && (value.when === "now" ? boundary.waitingForTurnId === null : value.when === "afterTurn" && id(boundary.waitingForTurnId))
    && context.cache === "cold" && ["complete", "truncated", "unknown"].includes(context.coverage)
    && (context.estimatedTokens == null || revision(context.estimatedTokens));
}

function receipt(value: SwitchReceipt): boolean {
  if (!id(value.sourceProfileId) || !id(value.targetProfileId) || !nullableId(value.throughTurnId) || !nullableId(value.nativeThreadId)) return false;
  if (value.status === "failed") return !!value.failure && issue(value.failure)
    && ["sourceRetained", "sourceRestored", "unconfirmed"].includes(value.failure.recovery) && nullableId(value.effectiveProfileId)
    && optionalText(value.failure.cause) && optionalText(value.failure.detail);
  return value.failure === null && (value.status === "switched" ? value.effectiveProfileId === value.targetProfileId
    : (value.status === "scheduled" || value.status === "running") && value.effectiveProfileId === value.sourceProfileId);
}

export function sameServiceApi(client: CutexClient): SameServiceApi {
  async function call<T>(route: string, check: (value: T) => boolean, body?: object): Promise<JobResult<T>> {
    let value: T;
    try {
      value = await client.request<T>(body ? "POST" : "GET", route, body ? { body } : undefined);
    } catch (error) {
      if (error instanceof CutexApiError) return { ok: false, code: error.code, message: error.message };
      return { ok: false, code: "unreachable", message: String(error) };
    }
    try {
      if (check(value)) return { ok: true, value };
    } catch {}
    return { ok: false, code: "invalid_reply", message: "" };
  }

  function readReceipt(sessionId: string, actionId: string, previewId?: string) {
    if (!id(sessionId) || !id(actionId)) return badRequest();
    return call<SwitchReceipt>(previewId ? path(sessionId) : `${path(sessionId)}/${encodeURIComponent(actionId)}`,
      value => value.actionId === actionId && value.cutexSessionId === sessionId && receipt(value), previewId ? { actionId, previewId } : undefined);
  }

  return {
    profileSwitchGroups: () => call(groupsPath, groups),
    changeProfileSwitchGroup(write) {
      if (!write || !id(write.actionId) || !revision(write.expectedRevision) || !write.operation) return badRequest();
      const { operation, expectedRevision, actionId } = write;
      const { kind } = operation;
      if (kind !== "create" && !id(operation.id)) return badRequest();
      if (kind === "delete") return call(groupsPath, groups, { actionId, expectedRevision, operation: { kind, id: operation.id } });
      if ((kind !== "create" && kind !== "update") || typeof operation.name !== "string" || !validSwitchGroupName(operation.name) || !distinctIds(operation.profileIds)) return badRequest();
      return call(groupsPath, groups, { actionId, expectedRevision, operation: {
        kind, ...(kind === "update" ? { id: operation.id } : {}), name: operation.name.trim(), profileIds: operation.profileIds,
      } });
    },
    sameServiceTargets: sessionId => id(sessionId) ? call(path(sessionId), candidates) : badRequest(),
    previewSameServiceSwitch(sessionId, targetProfileId, expectedRevision) {
      if (!id(sessionId) || !id(targetProfileId) || !revision(expectedRevision)) return badRequest();
      return call<SwitchPreview>(`${path(sessionId)}/preview`, value => value.targetProfileId === targetProfileId
        && value.sessionRevision === expectedRevision && preview(value), { targetProfileId, expectedRevision });
    },
    submitSameServiceSwitch: (sessionId, actionId, previewId) => id(previewId) ? readReceipt(sessionId, actionId, previewId) : badRequest(),
    sameServiceReceipt: (sessionId, actionId) => readReceipt(sessionId, actionId),
  };
}

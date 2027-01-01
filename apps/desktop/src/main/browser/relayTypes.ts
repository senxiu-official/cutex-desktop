import { MAX_MESSAGE_BYTES, parseBrowserOperation, parseBrowserOperationResult, ProtocolError, type BrowserOperation, type BrowserOperationResult } from "@cutex-desktop/browser-protocol";
import { browserServiceError, parseBrowserServiceUrl } from "./services";
import type { BrowserActionEvidence } from "@cutex-desktop/browser-protocol";
import { validatedEvidence } from "./actionEvidence";
import { checkClickDialogResult } from "./clickDialog";
import { portableTaskFileName } from "./taskFileStorage";

export const RELAY_CAPABILITY = "browser-relay-v1";
export const TASK_FILE_DEADLINE_CAPABILITY = "browser-task-files-transfer-deadline-v1";
export const DEFAULT_COMMAND_LIMIT_MS = 30_000;
/** The relay also checks the negotiated device capabilities before dispatch. */
export function relayCommandLimit(operation: BrowserOperation): number {
  return operation.kind === "tab.files" && operation.mode === "set" && !operation.checkOnly ? 225_000 : DEFAULT_COMMAND_LIMIT_MS;
}
export const ACTION_BATCH_CAPABILITY = "browser-action-batch-v1";
export const ACTION_BATCH_READBACK_CAPABILITY = "browser-action-batch-readback-v1";
export const EDIT_ACTIONS_CAPABILITY = "browser-edit-actions-v1";
export const TAB_OBSERVATION_CAPABILITY = "browser-tab-observation-v1";
export const LOCATOR_CAPABILITY = "browser-locator-v1";
export const CONTENT_READ_CAPABILITY = "browser-content-read-v1";
export const OPEN_VISIBILITY_CAPABILITY = "browser-open-visibility-v1";
export const RELAY_KEY_HEADER = "X-Cutex-Browser-Key";
export const RELAY_GENERATION_HEADER = "X-Cutex-Browser-Generation";
export const RELAY_MAX_BYTES = MAX_MESSAGE_BYTES;
export const RELAY_MAX_LEASES = 256;
export const RELAY_CODES = ["invalid_request", "unsupported_operation", "unsupported_provider", "permission_denied", "loopback_only", "browser_disabled", "browser_unavailable", "target_closed", "lease_revoked", "lease_ended_desktop_restarted", "target_hidden", "owner_paused", "scope_unsupported", "scope_invalid", "stale_connection", "stale_request", "stale_ref", "deadline_exceeded", "cancelled", "outcome_unknown", "request_conflict", "request_result_not_retained", "approval_required", "approval_denied", "lease_limit", "lease_conflict", "busy", "idempotency_capacity_exceeded", "external_pages_unavailable", "service_proxy_required", "service_unavailable", "service_auth_failed", "navigation_failed", "browser_identity_unavailable", "invalid_result", "message_too_large",
  // browser-identities-v1 (negotiated connections only): an identity the caller may not use / no such identity / a
  // name matching several / a direct claim with no tab in an identity open to the caller.
  "identity_not_allowed", "identity_unknown", "identity_ambiguous", "no_matching_tab"] as const;
/** Wire codes; the precise refusals only reach a host advertising REFUSAL_REASONS_CAPABILITY. */
export type RelayErrorCode = typeof RELAY_CODES[number] | BrowserRefusalCode;
export class BrowserRelayError extends Error {
  /**
   * `ownerCode`: a more precise code for the owner's own UI (the message, which IPC carries to the
   * renderer, and the tab's error), e.g. cutex's service_reclaimed behind the relay's service_unavailable.
   * The relay only ever sends `code` (cutex maps unknown relay codes to invalid_result).
   */
  constructor(readonly code: RelayErrorCode, readonly ownerCode?: string, readonly diagnosticCause?: "ledger_capacity" | "guest_already_mounted", readonly detail?: RelayErrorDetail) { super(ownerCode ?? code); this.name = "BrowserRelayError"; }
}
/**
 * Mechanical detail of a failure for hosts with browser-error-detail-v1: the stage it failed in,
 * the tab's display-redacted page, Chromium's net error and what was busy. Never raw messages.
 */
export interface RelayErrorDetail { stage?: string; url?: string; netError?: { code: number; name: string }; reason?: string; field?: string; rule?: string;
  evidence?: BrowserActionEvidence;
}
/** Only the initial response may include values. Keep these out of relayErrorDetail,
 * which is retained in the metadata ledger and used by unrelated operations. */
export function actionErrorEvidence(error: unknown): BrowserActionEvidence | undefined {
  if (error instanceof BrowserRelayError) return validatedEvidence(error.detail?.evidence);
  if (error instanceof ProtocolError && "evidence" in error) return validatedEvidence(error.evidence);
}
const WORD = /^[a-z][a-z0-9_.]{0,63}$/;
// Preserve the distinction between malformed input and a target that cannot
// take the action. Keep the existing wire codes and never forward exception text.
function actionRefusal(error: ProtocolError, reason: unknown): RelayErrorDetail | undefined {
  if (error.code === "invalid_request" && reason === "unsupported_key")
    return { stage: "validate_action", field: "key", rule: "supported_key", reason };
  if (error.code === "invalid_request" && reason === "invalid_numeric_value")
    return { stage: "validate_action", field: "text", rule: "finite_number", reason };
  if (error.code === "not_actionable" && reason === "invalid_temporal_value")
    return { stage: "validate_action", field: "text", rule: "valid_temporal_value", reason };
  // Older hosts use the presence of field to identify bad arguments.
  // A valid ref can still point to a target that cannot take this action.
  if (error.code === "unsupported_frame")
    return { stage: "resolve_target", rule: "main_frame_only", reason: "unsupported_frame" };
  if (error.code === "stale_ref")
    return { stage: "resolve_target", rule: "fresh_ref", reason: "stale_ref" };
  if (error.code !== "not_actionable") return undefined;
  const reasons = ["not_element", "disabled_or_hidden", "outside_viewport", "covered", "not_editable",
    "not_select", "not_checkbox", "not_focused", "viewport_changed", "multiline_required"];
  return { stage: "check_target", rule: "actionable_element",
    reason: typeof reason === "string" && reasons.includes(reason) ? reason : "not_actionable" };
}
/** A thrown error's detail: a BrowserRelayError's own, its diagnostic cause, or a `reason` a
 * provider attached (`busyError`). Shape-checked: anything else is dropped. */
export function relayErrorDetail(error: unknown): RelayErrorDetail | undefined {
  if (!error || typeof error !== "object") return undefined;
  // A BrowserRelayError's own detail, a provider error's attached reason, or a plain detail object.
  const raw: Record<string, unknown> = error instanceof BrowserRelayError ? { ...error.detail } : error instanceof Error ? {} : { ...error };
  if (raw.stage === undefined && "stage" in error) raw.stage = error.stage;
  if (raw.reason === undefined) raw.reason = error instanceof BrowserRelayError && error.diagnosticCause ? error.diagnosticCause : "reason" in error ? error.reason : undefined;
  if (error instanceof ProtocolError) {
    const refusal = actionRefusal(error, raw.reason);
    if (refusal) return refusal;
  }
  const detail: RelayErrorDetail = {};
  if (typeof raw.stage === "string" && WORD.test(raw.stage)) detail.stage = raw.stage;
  if (typeof raw.reason === "string" && WORD.test(raw.reason)) detail.reason = raw.reason;
  if (typeof raw.field === "string" && WORD.test(raw.field)) detail.field = raw.field;
  if (typeof raw.rule === "string" && WORD.test(raw.rule)) detail.rule = raw.rule;
  if (typeof raw.url === "string" && raw.url.length <= 2048 && /^https?:\/\//.test(raw.url)) detail.url = raw.url;
  const net = raw.netError as { code?: unknown; name?: unknown } | undefined;
  if (net && Number.isSafeInteger(net.code) && (net.code as number) < 0 && (net.code as number) > -1000 && typeof net.name === "string" && /^ERR_[A-Z0-9_]{1,60}$/.test(net.name)) detail.netError = { code: net.code as number, name: net.name };
  return Object.keys(detail).length ? detail : undefined;
}
/** A busy refusal that says what is busy (a fixed reason word, never page text). */
export function busyError<T extends Error>(error: T, reason: string): T & { reason: string } { return Object.assign(error, { reason }); }
/** Main's precise admission refusals (network.ts BrowserRefusal minus invalid_url). A host that
 * advertises browser-refusal-reasons receives them as is; older hosts get the established
 * external_pages_unavailable (they map unknown codes to invalid_result). */
export const BROWSER_REFUSAL_CODES = ["external_pages_off", "external_proxy_unavailable", "private_address_blocked", "reserved_address", "protected_endpoint", "remote_loopback"] as const;
export type BrowserRefusalCode = typeof BROWSER_REFUSAL_CODES[number];
export class BrowserRefusalError extends Error {
  constructor(readonly code: BrowserRefusalCode) { super(code); this.name = "BrowserRefusalError"; }
}
export const REFUSAL_REASONS_CAPABILITY = "browser-refusal-reasons";
export const POPUP_GRANT_CAPABILITY = "browser-popup-grant";
/** The host accepts the optional tab.act `scroll` outcome ({dx, dy, atEdge}). */
export const SCROLL_OUTCOME_CAPABILITY = "browser-scroll-outcome";
/** The host accepts the optional tab.act main-frame navigation outcome. */
export const ACTION_NAVIGATION_CAPABILITY = "browser-action-navigation-v1";
/** cutex design 059: the host accepts a tabs.open result with loadState (staged open). */
export const OPEN_STAGES_CAPABILITY = "browser-open-stages-v1";
/** The host reads a failed result's `error.detail` (stage, page, Chromium net error, busy reason). */
export const ERROR_DETAIL_CAPABILITY = "browser-error-detail-v1";
/** The host reads snapshot / find node `url` and tab.act `newTab`. */
export const PAGE_LINKS_CAPABILITY = "browser-page-links-v1";
/** r308 browser identities (docs/research/browser-identities-r308-contract.md). Negotiated: the host lists it and this
 * desktop's registration repeats it; only then do `actor`, `tabs.open.identity`, `identities.list`, the direct
 * `tabs.claim`, `agent-claim` grants, tab summary `identity` and the identity refusal codes cross the relay. */
export const IDENTITIES_CAPABILITY = "browser-identities-v1";
/** Who is asking, as cutex stamps it from the verified session (never from tool arguments). */
export type RelayActor = { kind: "assistant"; assistantId: string } | { kind: "director"; projectId: string } | { kind: "agent" };
/** Absent or malformed: an ordinary agent (least authority). */
export function relayActor(value: unknown): RelayActor {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { kind: "agent" };
  const v = value as Record<string, unknown>, keys = Object.keys(v), id = /^[A-Za-z0-9._:-]{1,200}$/;
  if (v.kind === "assistant" && keys.length === 2 && typeof v.assistantId === "string" && id.test(v.assistantId)) return { kind: "assistant", assistantId: v.assistantId };
  if (v.kind === "director" && keys.length === 2 && typeof v.projectId === "string" && id.test(v.projectId)) return { kind: "director", projectId: v.projectId };
  return { kind: "agent" };
}
export function isBrowserRefusalCode(code: unknown): code is BrowserRefusalCode { return typeof code === "string" && (BROWSER_REFUSAL_CODES as readonly string[]).includes(code); }
/** The code a host may receive: precise refusals only where advertised. */
export function relayWireError(code: RelayErrorCode, precise: boolean): RelayErrorCode { return !precise && isBrowserRefusalCode(code) ? "external_pages_unavailable" : code; }
export function relayError(error: unknown): RelayErrorCode {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (typeof code === "string" && (RELAY_CODES as readonly string[]).includes(code)) return code as RelayErrorCode;
  if (isBrowserRefusalCode(code)) return code;
  const aliases: Record<string, RelayErrorCode> = { lease_expired: "lease_revoked", debugger_detached: "target_closed", request_id_conflict: "request_conflict", tab_busy: "busy", transport_error: "browser_unavailable", not_actionable: "invalid_request", unsupported_frame: "unsupported_operation" };
  return typeof code === "string" && Object.hasOwn(aliases, code) ? aliases[code]! : "browser_unavailable";
}
/**
 * A services-route failure (lease / view-ticket) as a relay code. The daemon's own refusals about the
 * service (service_not_found, service_reclaimed, service_start_failed, lease_not_found, …) are not relay
 * codes; the generic fallback would make them browser_unavailable, which the relay reports for a write
 * as outcome_unknown although nothing happened. They are a definite service_unavailable.
 */
export function browserServiceRelayError(error: unknown): RelayErrorCode {
  const code = browserServiceError(error), mapped = relayError({ code });
  // Only a real transport failure stays browser_unavailable (uncertain); relay codes and aliases pass.
  if (mapped !== "browser_unavailable" || code === "browser_unavailable" || code === "transport_error") return mapped;
  return code === "module_disabled" ? "browser_disabled" : "service_unavailable";
}
export interface RelayTarget { hostId: string; deviceId: string; guestId: string | null }
export interface RelayRegistration { deviceId: string; hostId: string; providerId: "browser"; executor: "inApp"; connectionGeneration: string; connectionKey: string; heartbeatMs: number; offlineMs: number }
export type RelayBinding = Omit<RelayRegistration, "connectionKey" | "heartbeatMs" | "offlineMs">;
export interface RelayLease { leaseId: string; cutexSessionId: string; target: RelayTarget & { guestId: string }; state: "pending" | "active"; title: string; url: string; origin: "owner" | "agent"; agentName: string }
interface RelayBase { version: 1; providerId: "browser"; deviceId: string; connectionGeneration: string }
export interface RelayCommand extends RelayBase { kind: "command"; requestId: string; dispatchSeq: number; remainingMs: number; cutexSessionId: string; turnId: string; target: RelayTarget; leaseId?: string; title: string; operation: BrowserOperation; purpose: "agent" | "owner-turn-shot";
  /** browser-identities-v1; read through relayActor (absent / malformed = agent). */
  actor?: unknown }
export type RelayMessage = RelayCommand
  | { kind: "rejected-command"; command: RelayCommand; error: BrowserRelayError }
  | (RelayBase & { kind: "inventory"; leases: RelayLease[] })
  | (RelayBase & { kind: "cancel"; requestId: string; dispatchSeq: number; reason: string })
  | (RelayBase & { kind: "lease-revoked"; leaseId: string; reason: string });
export type RelayState = "accepted" | "dispatched" | "running" | "succeeded" | "failed" | "cancelled" | "outcome_unknown";
export interface RelayResult { dispatchSeq: number; target: RelayTarget; operationKind: BrowserOperation["kind"]; status: RelayState; metadataOnly?: true; result?: BrowserOperationResult; error?: { code: RelayErrorCode; detail?: RelayErrorDetail } }
export interface RelayGrant { deviceId: string; guestId: string; cutexSessionId: string; title: string; url: string; source: { kind: "owner" } | { kind: "claim"; approvalId: string } | { kind: "agent-open"; requestId: string } | { kind: "agent-claim"; requestId: string } | { kind: "popup"; openerLeaseId: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function relayId(value: unknown): asserts value is string { if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(value)) throw new BrowserRelayError("invalid_request"); }
function text(value: unknown, max: number, empty = false): asserts value is string { if (typeof value !== "string" || (!empty && !value) || Array.from(value).length > max || /[\x00-\x1f\x7f]/.test(value)) throw new BrowserRelayError("invalid_request"); }
function record(value: unknown, keys: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key) && !optional.includes(key)) || keys.some(key => !Object.hasOwn(value, key))) throw new BrowserRelayError("invalid_request");
  return value as Record<string, unknown>;
}
function integer(value: unknown, min: number, max: number): asserts value is number { if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) throw new BrowserRelayError("invalid_request"); }
export function boundedRelayJson(value: unknown): string { let encoded: string; try { encoded = JSON.stringify(value); } catch { throw new BrowserRelayError("invalid_request"); } if (typeof encoded !== "string") throw new BrowserRelayError("invalid_request"); if (Buffer.byteLength(encoded) > RELAY_MAX_BYTES) throw new BrowserRelayError("message_too_large"); return encoded; }
function target(value: unknown, nullable = false): RelayTarget { const v = record(value, ["hostId", "deviceId", "guestId"]); relayId(v.hostId); relayId(v.deviceId); if (!nullable || v.guestId !== null) relayId(v.guestId); return v as unknown as RelayTarget; }
export function parseRelayLease(value: unknown): RelayLease {
  const v = record(value, ["leaseId", "cutexSessionId", "target", "state", "title", "url", "origin", "agentName"]); relayId(v.leaseId); relayId(v.cutexSessionId); target(v.target); text(v.title, 200); text(v.url, 8192); text(v.agentName, 200);
  if (!["pending", "active"].includes(v.state as string) || !["owner", "agent"].includes(v.origin as string)) throw new BrowserRelayError("invalid_request"); return v as unknown as RelayLease;
}
export function parseRelayRegistration(value: unknown, expected: Pick<RelayBinding, "hostId" | "deviceId">): RelayRegistration {
  const v = record(value, ["deviceId", "hostId", "providerId", "executor", "connectionGeneration", "connectionKey", "heartbeatMs", "offlineMs"]);
  if (v.deviceId !== expected.deviceId || v.hostId !== expected.hostId || v.providerId !== "browser" || v.executor !== "inApp" || typeof v.connectionGeneration !== "string" || !UUID.test(v.connectionGeneration) || typeof v.connectionKey !== "string" || !/^[0-9a-f]{64}$/.test(v.connectionKey)) throw new BrowserRelayError("invalid_request");
  integer(v.heartbeatMs, 100, 60_000); integer(v.offlineMs, 1000, 300_000); if (v.offlineMs <= v.heartbeatMs) throw new BrowserRelayError("invalid_request"); return v as unknown as RelayRegistration;
}
export function isTablessOperation(operation: RelayCommand["operation"]): boolean {
  return operation.kind === "tabs.open" || operation.kind === "identities.list" || operation.kind === "tabs.claim" && "reason" in operation;
}

export function parseRelayMessage(value: unknown, binding: RelayBinding): RelayMessage {
  boundedRelayJson(value); const common = ["version", "providerId", "deviceId", "connectionGeneration", "kind"];
  const kind = value && typeof value === "object" && "kind" in value ? value.kind : undefined;
  const extras = kind === "inventory" ? ["leases"] : kind === "cancel" ? ["requestId", "dispatchSeq", "reason"] : kind === "lease-revoked" ? ["leaseId", "reason"] : kind === "command" ? ["requestId", "dispatchSeq", "remainingMs", "cutexSessionId", "turnId", "target", "title", "operation", "purpose"] : undefined;
  if (!extras) throw new BrowserRelayError("invalid_request"); const v = record(value, [...common, ...extras], kind === "command" ? ["leaseId", "actor"] : []);
  if (v.version !== 1 || v.providerId !== "browser") throw new BrowserRelayError("unsupported_provider");
  if (v.deviceId !== binding.deviceId || v.connectionGeneration !== binding.connectionGeneration) throw new BrowserRelayError("stale_connection");
  if (kind === "inventory") { if (!Array.isArray(v.leases) || v.leases.length > RELAY_MAX_LEASES) throw new BrowserRelayError("invalid_request"); const ids = new Set(); for (const raw of v.leases) { const lease = parseRelayLease(raw); if (lease.target.hostId !== binding.hostId || lease.target.deviceId !== binding.deviceId || ids.has(lease.leaseId)) throw new BrowserRelayError("invalid_request"); ids.add(lease.leaseId); } }
  if (kind === "lease-revoked") { relayId(v.leaseId); text(v.reason, 200); }
  if (kind === "cancel") { relayId(v.requestId); integer(v.dispatchSeq, 1, Number.MAX_SAFE_INTEGER); text(v.reason, 200); }
  if (kind === "command") {
    relayId(v.requestId); relayId(v.cutexSessionId); relayId(v.turnId); integer(v.dispatchSeq, 1, Number.MAX_SAFE_INTEGER); text(v.title, 200); if (v.leaseId !== undefined) relayId(v.leaseId);
    // Service aliases are relay/main-only: validate the same strict operation shape
    // without broadening the public executor protocol's browser URL grammar.
    const raw = v.operation as Record<string, unknown> | undefined;
    const action = raw?.action as Record<string, unknown> | undefined, condition = action?.condition as Record<string, unknown> | undefined;
    const service = raw && ["tabs.open", "tab.navigate"].includes(raw.kind as string)
      && typeof raw.url === "string" && raw.url.startsWith("cutex:service/");
    const waitService = raw?.kind === "tab.act" && action?.kind === "wait" && condition?.kind === "url"
      && typeof condition.url === "string" && condition.url.startsWith("cutex:service/");
    // A direct claim's urlHint may name a cutex service as the tool accepts it.
    const hintService = raw?.kind === "tabs.claim" && typeof raw.urlHint === "string" && raw.urlHint.startsWith("cutex:service/");
    const serviceUrl = service ? raw.url : waitService ? condition.url : hintService ? raw.urlHint : undefined;
    if (serviceUrl !== undefined) { text(serviceUrl, 8192); if (!parseBrowserServiceUrl(serviceUrl as string)) throw new BrowserRelayError("invalid_request"); }
    const validated = service ? { ...raw, url: "http://service-validation.localhost/" } : waitService
      ? { ...raw, action: { ...action, condition: { ...condition, url: "http://service-validation.localhost/" } } }
      : hintService ? { ...raw, urlHint: "http://service-validation.localhost/" }
      : raw?.kind === "tab.actBatch" && Array.isArray(raw.actions) ? { ...raw, actions: raw.actions.map(action => {
        if (action?.kind !== "wait" || action.condition?.kind !== "url"
          || typeof action.condition.url !== "string" || !action.condition.url.startsWith("cutex:service/")) return action;
        text(action.condition.url, 8192);
        if (!parseBrowserServiceUrl(action.condition.url)) throw new BrowserRelayError("invalid_request");
        return { ...action, condition: { ...action.condition, url: "http://service-validation.localhost/" } };
      }) } : raw;
    let invalidFileName = false;
    const shape = raw?.kind === "tab.files" && raw.mode === "set" && Array.isArray(raw.files) && raw.files.length <= 8
      ? { ...raw, files: raw.files.map((file: unknown) => {
        if (!file || typeof file !== "object" || Array.isArray(file) || !("name" in file)
          || typeof file.name !== "string" || portableTaskFileName(file.name)) return file;
        invalidFileName = true;
        return { ...file, name: "file" };
      }) } : validated;
    const parsed = parseBrowserOperation(shape);
    integer(v.remainingMs, 0, relayCommandLimit(parsed));
    if (parsed.kind === "tab.files" && parsed.mode === "set") {
      if (new Set(parsed.files.map(file => file.fileRef)).size !== parsed.files.length)
        throw new BrowserRelayError("invalid_request");
      if (parsed.files.reduce((total, file) => total + file.bytes, 0) > 1024 ** 3)
        throw new BrowserRelayError("message_too_large");
    }
    // The service ref itself travels on (main resolves it); only its shape was checked above.
    const operation = hintService && parsed.kind === "tabs.claim" ? { ...parsed, urlHint: raw.urlHint as string } : parsed;
    if (operation !== parsed) v.operation = operation;
    // Operations without a tab: open, the direct claim (reason present) and the identity list.
    const t = target(v.target, isTablessOperation(operation));
    if (t.hostId !== binding.hostId || t.deviceId !== binding.deviceId || !["agent", "owner-turn-shot"].includes(v.purpose as string)) throw new BrowserRelayError("permission_denied");
    if (v.purpose === "owner-turn-shot" && operation.kind !== "tab.screenshot") throw new BrowserRelayError("invalid_request");
    if (operation.kind.startsWith("tab.") && v.leaseId === undefined) throw new BrowserRelayError("permission_denied");
    // The placeholder validates the envelope only. Retain the exact command
    // for replay identity and let the relay reject it before dispatch.
    if (invalidFileName) return { kind: "rejected-command", command: v as unknown as RelayCommand,
      error: new BrowserRelayError("invalid_request", undefined, undefined, { field: "name", reason: "invalid_task_file_name" }) };
  }
  return v as unknown as RelayMessage;
}
export function validateRelayResult(value: BrowserOperationResult, command: RelayCommand): BrowserOperationResult {
  try {
    boundedRelayJson(value);
    const result = parseBrowserOperationResult(value);
    if (result.kind === "tab.find" && command.operation.kind === "tab.find") {
      const query = command.operation.query, match = result.match;
      if (("locator" in query) !== !!match) throw new BrowserRelayError("invalid_result");
      if (match?.matched && "locator" in query && (
        match.count > 1 && (query.strict !== false || query.state === "actionable")
        || match.count === 0 && query.state !== "hidden" && query.state !== "detached"
        || match.count > 0 && query.state === "detached"
        || query.state === "hidden" && match.visible
        || (query.state === "visible" || query.state === "actionable") && match.visible === false
        || (query.state === "enabled" || query.state === "actionable") && match.enabled === false
      )) throw new BrowserRelayError("invalid_result");
    }
    if (result.kind === "tab.snapshot" && command.operation.kind === "tab.snapshot") {
      const query = command.operation.content, page = result.content;
      if (query?.format !== page?.format || query && page &&
        ((query.cursor === undefined) !== (page.offset === 0) || query.cursor !== undefined && (!page.text || page.nextCursor === query.cursor)
          || query.maxChars !== undefined && [...page.text].length > query.maxChars))
        throw new BrowserRelayError("invalid_result");
    }
    if (result.kind === "tab.files") {
      const input = command.operation;
      if (input.kind !== "tab.files" || input.mode !== result.mode) throw new BrowserRelayError("invalid_result");
      if (result.mode === "set") {
        if (input.mode !== "set" || result.count !== input.files.length || (!result.multiple && result.count > 1)
          || result.selected === !!input.checkOnly) throw new BrowserRelayError("invalid_result");
      } else if (new Set(result.downloads.map(row => row.downloadId)).size !== result.downloads.length ||
        input.mode === "cancelDownload" && !result.downloads.some(row => row.downloadId === input.downloadId &&
          row.state !== "pending" && row.state !== "transferring") ||
        result.downloads.some(row => row.state === "completed" && (!row.file.fileRef.startsWith("cutex:file/") ||
          row.file.bytes !== row.receivedBytes || row.file.name !== row.name))) throw new BrowserRelayError("invalid_result");
    }
    if (result.kind !== command.operation.kind || result.kind === "tab.actBatch" && command.operation.kind === "tab.actBatch"
      && result.steps.length !== command.operation.actions.length) throw new BrowserRelayError("invalid_result");
    checkClickDialogResult(command.operation, result);
    return result;
  }
  catch (error) { throw new BrowserRelayError(relayError(error) === "message_too_large" ? "message_too_large" : "invalid_result"); }
}
export function parseRelayGrant(value: unknown, deviceId: string): RelayGrant {
  const v = record(value, ["deviceId", "guestId", "cutexSessionId", "title", "url", "source"]); if (v.deviceId !== deviceId) throw new BrowserRelayError("permission_denied"); relayId(v.guestId); relayId(v.cutexSessionId); text(v.title, 200); text(v.url, 8192);
  const source = v.source as Record<string, unknown> | undefined, kind = source?.kind; record(source, kind === "owner" ? ["kind"] : kind === "claim" ? ["kind", "approvalId"] : kind === "agent-open" || kind === "agent-claim" ? ["kind", "requestId"] : kind === "popup" ? ["kind", "openerLeaseId"] : []);
  if (kind === "claim") relayId(source!.approvalId); else if (kind === "agent-open" || kind === "agent-claim") relayId(source!.requestId); else if (kind === "popup") relayId(source!.openerLeaseId); else if (kind !== "owner") throw new BrowserRelayError("invalid_request"); return v as unknown as RelayGrant;
}

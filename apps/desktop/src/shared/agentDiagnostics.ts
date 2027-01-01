import { candidateModels } from "./firstChat";
// Electron only carries Error.message across invoke. Keep the code prefix for legacy
// readers. Never copy arbitrary details (in particular, adoptRequest) into the UI.
const marker = ":cutex-agent-diagnostic-v1:";
const field = (value: unknown, limit = 512) => typeof value === "string" && value.trim() ? value.slice(0, limit) : undefined;
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const bool = (value: unknown) => typeof value === "boolean" ? value : undefined;

export function agentDiagnostic(error: unknown) {
  const e = record(error);
  const outer = record(e.details);
  const original = record(outer.originalDetails);
  const d = outer.originalDetails ? original : outer;
  const start = record(d.startError);
  const detail = start.details ? record(start.details) : d;
  const code = field(e.code);
  return {
    code, retryable: bool(e.retryable), originalCode: field(outer.originalCode),
    sessionId: field(outer.cutexSessionId ?? d.cutexSessionId),
    step: field(d.step), startCode: field(start.code), startRetryable: bool(d.startRetryable),
    unknown: outer.outcomeUnknown === true || start.outcomeUnknown === true || e.outcomeUnknown === true,
    recovery: field(outer.recovery ?? d.recovery ?? detail.recovery),
    thread: field(outer.nativeThreadId ?? d.nativeThreadId),
    ...(Array.isArray(detail.candidateModels) ? { candidateModels: candidateModels(detail.candidateModels) } : {}),
    suggestedName: field(d.suggestedName ?? d.suggestion, 128),
    stage: field(detail.stage), path: field(detail.path, 4096), source: field(detail.source),
    osCode: Number.isSafeInteger(detail.osCode) ? detail.osCode as number : undefined,
  };
}

export type AgentDiagnostic = ReturnType<typeof agentDiagnostic>;

export function agentDiagnosticWire(error: unknown): string | null {
  const data = agentDiagnostic(error);
  if (!data.code || !/^[a-z][a-z0-9_]+$/.test(data.code)) return null;
  if (!data.suggestedName && !data.stage && !data.recovery && !data.sessionId && !data.unknown &&
    !/^(?:agent_creation_|launch_|agent_name_|name_is_profile$|agent_setup_incomplete$|request_outcome_unknown$|profile_model_unset$|profile_credential_acl$)/.test(data.code)) return null;
  return data.code + marker + JSON.stringify(data);
}

export function readAgentDiagnostic(message: string): AgentDiagnostic | null {
  const at = message.indexOf(marker);
  if (at < 1 || !/^[a-z][a-z0-9_]+$/.test(message.slice(0, at))) return null;
  try {
    const data = JSON.parse(message.slice(at + marker.length));
    if (!data || data.code !== message.slice(0, at)) return null;
    // Validate the flattened wire fields again before rendering them as text.
    return agentDiagnostic({ ...data, outcomeUnknown: data.unknown, details: {
      ...data, cutexSessionId: data.sessionId, nativeThreadId: data.thread, startError: { code: data.startCode },
    } });
  } catch { return null; }
}

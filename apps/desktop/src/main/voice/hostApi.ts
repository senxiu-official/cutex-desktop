// The host's voice endpoint (POST /v2/sessions/{id}/voice; .claude/reports/voice-v3-contract-20261223.md), main only.
// Requests and replies carry SDP: never logged, cached or forwarded. Errors keep only the Management code.
import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import { scopeId } from "../notesSideApi";
import { voiceReason, type VoiceUnavailableReason } from "../../shared/voice";

/** The offer limit the host accepts. */
export const SDP_MAX_BYTES = 64 * 1024;

export interface VoiceHostStatus { available: boolean; reason: VoiceUnavailableReason | null; runtimeGeneration: number | null }

export type VoiceHostEvent =
  | { seq: number; type: "started" }
  | { seq: number; type: "sdp"; sdp: string }
  | { seq: number; type: "transcript/delta"; role: "user" | "assistant"; delta: string }
  | { seq: number; type: "transcript/done"; role: "user" | "assistant"; text: string }
  | { seq: number; type: "error"; code: string }
  | { seq: number; type: "closed"; reason: string | null };

export interface VoiceHostApi {
  status(sessionId: string): Promise<VoiceHostStatus>;
  start(sessionId: string, runtimeGeneration: number, voiceSessionId: string, sdp: string): Promise<void>;
  poll(sessionId: string, runtimeGeneration: number, voiceSessionId: string, after: number): Promise<VoiceHostEvent[]>;
  stop(sessionId: string, runtimeGeneration: number, voiceSessionId: string): Promise<void>;
}

/** A failed voice call: the Management code only (null: not a Management error — the host is unreachable). */
export class VoiceHostError extends Error {
  constructor(readonly code: string | null) { super(code ?? "voice_host_unreachable"); this.name = "VoiceHostError"; }
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ROLE = (value: unknown) => (value === "user" || value === "assistant" ? value : null);

function generation(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("invalid runtime generation");
  return value;
}
function voiceId(value: string): string {
  if (!UUID_V4.test(value)) throw new Error("invalid voice session id");
  return value;
}

/** One host event as the contract has it; anything else is dropped. */
export function hostEvent(raw: unknown): VoiceHostEvent | null {
  const e = (raw ?? {}) as Record<string, unknown>;
  const seq = e.seq;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return null;
  switch (e.type) {
    case "started": return { seq, type: "started" };
    case "sdp": return typeof e.sdp === "string" && e.sdp.length <= SDP_MAX_BYTES ? { seq, type: "sdp", sdp: e.sdp } : null;
    case "transcript/delta": { const role = ROLE(e.role); return role && typeof e.delta === "string" ? { seq, type: "transcript/delta", role, delta: e.delta } : null; }
    case "transcript/done": { const role = ROLE(e.role); return role && typeof e.text === "string" ? { seq, type: "transcript/done", role, text: e.text } : null; }
    case "error": return { seq, type: "error", code: typeof e.code === "string" ? e.code : "voice_native_failed" };
    case "closed": return { seq, type: "closed", reason: typeof e.reason === "string" ? e.reason : null };
    default: return null;
  }
}

/**
 * How long each action may take before it counts as an unreachable host (a stuck daemon must not keep a call, or
 * 正在挂断, going for the client's minutes-long default). start waits longer: the host starts the native call first.
 */
/** Start waits longest: a proxied Native start can take more than 10 s. A start past its deadline reads as 接通超时. */
export const VOICE_TIMEOUT_MS = { status: 5_000, start: 20_000, poll: 5_000, stop: 3_000 } as const;

export function voiceHostApi(client: Pick<CutexClient, "request">): VoiceHostApi {
  const call = async (sessionId: string, body: Record<string, unknown> & { action: keyof typeof VOICE_TIMEOUT_MS }): Promise<Record<string, unknown>> => {
    const signal = AbortSignal.timeout(VOICE_TIMEOUT_MS[body.action]);
    try {
      const reply = await client.request<Record<string, unknown>>("POST", `/v2/sessions/${encodeURIComponent(scopeId(sessionId))}/voice`, { body, signal });
      return reply && typeof reply === "object" ? reply : {};
    } catch (error) {
      // Only the code leaves: a host message could carry what the contract keeps private.
      if (error instanceof CutexApiError) throw new VoiceHostError(error.code);
      // Past its deadline: a start is 接通超时; anything else counts as an unreachable host (offline after a few polls).
      throw new VoiceHostError(signal.aborted && body.action === "start" ? "timeout" : null);
    }
  };
  return {
    async status(sessionId) {
      const r = await call(sessionId, { action: "status" });
      // A reason this desktop has no words for keeps its code (paused, moving workspace …): the button shows it.
      const reason = r.reason == null ? null : voiceReason(r.reason);
      const gen = typeof r.runtimeGeneration === "number" && Number.isSafeInteger(r.runtimeGeneration) ? r.runtimeGeneration : null;
      return { available: r.available === true && gen !== null, reason: r.available === true ? null : reason ?? "other", runtimeGeneration: gen };
    },
    async start(sessionId, runtimeGeneration, voiceSessionId, sdp) {
      if (new TextEncoder().encode(sdp).length > SDP_MAX_BYTES) throw new VoiceHostError("invalid_voice_request");
      const r = await call(sessionId, { action: "start", runtimeGeneration: generation(runtimeGeneration), voiceSessionId: voiceId(voiceSessionId), sdp });
      if (r.accepted !== true) throw new VoiceHostError("voice_native_failed");
    },
    async poll(sessionId, runtimeGeneration, voiceSessionId, after) {
      const r = await call(sessionId, { action: "poll", runtimeGeneration: generation(runtimeGeneration), voiceSessionId: voiceId(voiceSessionId), after });
      return (Array.isArray(r.events) ? r.events : []).map(hostEvent).filter((e): e is VoiceHostEvent => e !== null && e.seq > after).sort((a, b) => a.seq - b.seq);
    },
    async stop(sessionId, runtimeGeneration, voiceSessionId) {
      await call(sessionId, { action: "stop", runtimeGeneration: generation(runtimeGeneration), voiceSessionId: voiceId(voiceSessionId) });
    },
  };
}

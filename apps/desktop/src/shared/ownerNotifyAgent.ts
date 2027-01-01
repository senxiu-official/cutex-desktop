// 可以通知你 for one agent (owner 2026-12-11; cutex `owner-notify-agent-allowlist`, docs/management/owner-notify-settings.md):
// the owner grants `owner_notify` to an agent the global audience leaves out, and sets its delivery (强制送达 / 静音).
// The grant lasts until the owner turns it off; rule expiry and approval rules do not apply. Writes are fenced by the
// shared settings revision (409 stale_revision). Pure helpers for main and the renderer.
import type { OwnerNotifyAgentOverride, OwnerNotifyToolAudience } from "@cutex-desktop/protocol";

export const OWNER_NOTIFY_AGENT_FEATURE = "owner-notify-agent-allowlist";

/** `GET|PATCH /v2/settings/owner-notify/agents/{cutexSessionId}`. */
export interface OwnerNotifyAgentView {
  cutexSessionId: string;
  revision: number;
  /** False for archived / deleted agents: their settings can only be removed. */
  active: boolean;
  /** The owner's explicit grant. */
  allowed: boolean;
  deliveryOverride: OwnerNotifyAgentOverride | null;
  toolAudience: OwnerNotifyToolAudience;
  /** The global audience already admits this agent (e.g. a Director or an owner-created agent). */
  includedByAudience: boolean;
  /** What the call check decides now. */
  toolAllowed: boolean;
  /** Restarting the agent guarantees its client lists the change. */
  toolListRequiresRestart: boolean;
}

export interface OwnerNotifyAgentPatch {
  expectedRevision: number;
  allowed?: boolean;
  deliveryOverride?: OwnerNotifyAgentOverride | null;
}

const ID = /^[A-Za-z0-9._:-]{1,200}$/;

export function validAgentId(id: unknown): id is string {
  return typeof id === "string" && ID.test(id);
}

/** Main's check of a renderer patch: the revision and only the two known fields. */
export function sanitizeOwnerNotifyAgentPatch(raw: unknown): OwnerNotifyAgentPatch {
  const p = (raw ?? {}) as Record<string, unknown>;
  if (Object.keys(p).some((k) => k !== "expectedRevision" && k !== "allowed" && k !== "deliveryOverride")) throw new Error("owner notify agent: unknown field");
  if (typeof p.expectedRevision !== "number" || !Number.isSafeInteger(p.expectedRevision) || p.expectedRevision < 0) throw new Error("owner notify agent: bad expectedRevision");
  const out: OwnerNotifyAgentPatch = { expectedRevision: p.expectedRevision };
  if ("allowed" in p) {
    if (typeof p.allowed !== "boolean") throw new Error("owner notify agent: allowed must be a boolean");
    out.allowed = p.allowed;
  }
  if ("deliveryOverride" in p) {
    if (p.deliveryOverride !== null && p.deliveryOverride !== "mute" && p.deliveryOverride !== "force") throw new Error("owner notify agent: deliveryOverride must be mute, force or null");
    out.deliveryOverride = p.deliveryOverride;
  }
  if (out.allowed === undefined && out.deliveryOverride === undefined) throw new Error("owner notify agent: nothing to change");
  return out;
}

/** What the 可以通知你 switch shows for an agent. */
export type AgentNotifySwitch =
  | { kind: "audienceNone" } // 全局「不开放」: disabled, says why
  | { kind: "inactive"; allowed: boolean } // archived / deleted: only removal
  | { kind: "byAudience"; audience: OwnerNotifyToolAudience } // has the tool anyway: on, cannot be turned off here
  | { kind: "grant"; allowed: boolean }; // the owner's own switch

export function agentNotifySwitch(v: OwnerNotifyAgentView): AgentNotifySwitch {
  if (v.toolAudience === "none") return { kind: "audienceNone" };
  if (!v.active) return { kind: "inactive", allowed: v.allowed };
  if (v.includedByAudience) return { kind: "byAudience", audience: v.toolAudience };
  return { kind: "grant", allowed: v.allowed };
}

/** The agents the 单独设置的智能体 page lists: granted or with a delivery override (cutex's two lists). */
export function individuallySetAgents(s: { allowedAgents?: readonly string[] | null; agentOverrides?: Record<string, unknown> | null }): string[] {
  return [...new Set([...(s.allowedAgents ?? []), ...Object.keys(s.agentOverrides ?? {})])];
}

/** 409 agent_busy: the agent is going online or offline. Unlike stale_revision, the same write can be retried. */
export const isAgentBusy = (e: unknown): boolean => /\bagent_busy\b/.test(e instanceof Error ? e.message : String(e));

/** The waits before each retry of a write cutex refused with agent_busy (about 2 s in all). */
export const AGENT_BUSY_RETRY_MS: readonly number[] = [300, 600, 1200];

/** Runs `write`, retrying after each wait while cutex answers agent_busy; the last error is thrown. */
export async function retryWhileAgentBusy<T>(write: () => Promise<T>, waits: readonly number[] = AGENT_BUSY_RETRY_MS, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await write();
    } catch (e) {
      if (!isAgentBusy(e) || i >= waits.length) throw e;
      await sleep(waits[i]!);
    }
  }
}

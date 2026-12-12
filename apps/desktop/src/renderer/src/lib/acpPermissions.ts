// Sandbox and approval for the ACP runtimes (owner 2026-12-04: Kimi agents were created with no sandbox / approval and
// asked for every command). cutex `runtime-create-permissions-v1` (fix/runtime-create-policy-defaults): a create
// request's omitted `launch.sandbox` / `launch.approvalPolicy` inherit the saved 「新建 Agent」 defaults for every
// runtime, and the response says `permissionFallback` when a runtime cannot do them exactly. The new-agent form starts at
// 「继承默认值（…）」 and sends a field only when the owner picks one; the composer's menu saves the session's own pair
// (`cutex/session/defaults/update` sandboxMode / approvalPolicy), used from the agent's next start.
// Pure (no React, no store): unit-tested.
import type { AcpRuntime } from "./acpRuntimes";
import type { LaunchOverrides } from "../../../shared/launch";

/** cutex: create-time sandbox / approval for every runtime, inheriting the saved defaults, + `permissionFallback`. */
export const ACP_CREATE_PERMISSIONS_FEATURE = "runtime-create-permissions-v1";

export const ACP_SANDBOXES = ["read-only", "workspace-write", "danger-full-access"] as const;
export const ACP_APPROVALS = ["on-request", "never"] as const;
export type AcpSandbox = (typeof ACP_SANDBOXES)[number];
export type AcpApproval = (typeof ACP_APPROVALS)[number];

/** What the owner may set for this runtime on this host (null: nothing — today's behaviour). */
export interface AcpPermissionFields {
  sandboxes: readonly AcpSandbox[];
  approval: boolean;
}

/**
 * Kimi takes both since r266 (any host that runs it); DSH only on hosts with the create fix (older ones refuse them);
 * Gemini (Antigravity) only the approval there — it has no Cutex workspace sandbox and cannot do read-only.
 */
export function acpPermissionFields(runtime: AcpRuntime, features: ReadonlySet<string>): AcpPermissionFields | null {
  if (runtime === "kimi") return { sandboxes: ACP_SANDBOXES, approval: true };
  if (!features.has(ACP_CREATE_PERMISSIONS_FEATURE)) return null;
  if (runtime === "dsh") return { sandboxes: ACP_SANDBOXES, approval: true };
  return { sandboxes: [], approval: true };
}

/** The session's composer menu: Kimi always; DSH where the host has the fix (its runtime follows the session's pair). */
export function acpSessionPermissionsEditable(runtime: AcpRuntime | null, features: ReadonlySet<string>): boolean {
  if (runtime === "kimi") return true;
  return runtime === "dsh" && features.has(ACP_CREATE_PERMISSIONS_FEATURE);
}

/** The create request's `launch`: the model fields as before, plus only the permission fields the owner picked. */
export function acpCreateLaunch(base: LaunchOverrides | undefined, picked: { sandbox: AcpSandbox | null; approval: AcpApproval | null }, fields: AcpPermissionFields | null): LaunchOverrides | undefined {
  const out: LaunchOverrides = { ...(base ?? {}) };
  if (fields && picked.sandbox && fields.sandboxes.includes(picked.sandbox)) out.sandbox = picked.sandbox;
  if (fields?.approval && picked.approval) out.approvalPolicy = picked.approval;
  return Object.keys(out).length ? out : undefined;
}

export const isAcpSandbox = (v: unknown): v is AcpSandbox => typeof v === "string" && (ACP_SANDBOXES as readonly string[]).includes(v);
export const isAcpApproval = (v: unknown): v is AcpApproval => typeof v === "string" && (ACP_APPROVALS as readonly string[]).includes(v);

/** The session's saved pair (`runtimeDefaults.sandboxMode` / `approvalPolicy`), null where unknown. */
export function acpSessionPair(defaults: { sandboxMode?: unknown; approvalPolicy?: unknown } | null | undefined): { sandbox: AcpSandbox | null; approval: AcpApproval | null } {
  return { sandbox: isAcpSandbox(defaults?.sandboxMode) ? defaults.sandboxMode : null, approval: isAcpApproval(defaults?.approvalPolicy) ? defaults.approvalPolicy : null };
}

/** `cutex/session/defaults/update` patch for a pair (only the fields given). */
export function acpDefaultsPatch(pair: { sandbox?: AcpSandbox; approval?: AcpApproval }): Record<string, string> {
  return { ...(pair.sandbox ? { sandboxMode: pair.sandbox } : {}), ...(pair.approval ? { approvalPolicy: pair.approval } : {}) };
}

/** The composer menu's choices for Kimi / DSH: each one sets both fields of the session's pair. */
export const ACP_PRESETS = {
  full: { sandbox: "danger-full-access", approval: "never" },
  workspace: { sandbox: "workspace-write", approval: "on-request" },
  readOnly: { sandbox: "read-only", approval: "on-request" },
} as const satisfies Record<string, { sandbox: AcpSandbox; approval: AcpApproval }>;
export type AcpPreset = keyof typeof ACP_PRESETS;
export const ACP_PRESET_NAMES = Object.keys(ACP_PRESETS) as AcpPreset[];

/** Which choice the saved pair is: "default" when nothing is saved (the 「新建」 defaults apply), "custom" for another pair. */
export function acpPresetOf(pair: { sandbox: AcpSandbox | null; approval: AcpApproval | null }): AcpPreset | "default" | "custom" {
  if (!pair.sandbox && !pair.approval) return "default";
  const hit = ACP_PRESET_NAMES.find((p) => ACP_PRESETS[p].sandbox === pair.sandbox && ACP_PRESETS[p].approval === pair.approval);
  return hit ?? "custom";
}

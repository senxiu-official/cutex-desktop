import { SESSION_DEFAULTS_KEYS, SESSION_DEFAULTS_MODEL_KEYS } from "./ipc";

/** A model id / effort name as cutex stores it: short printable text, no control characters. */
/** The renderer's lib/acpPermissions ACP_SANDBOXES / ACP_APPROVALS (shared code does not import the renderer). */
const SANDBOX_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;
const APPROVAL_POLICIES = ["on-request", "never"] as const;

const modelText = (v: unknown) => typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= 200 && !/[\x00-\x1f\x7f]/.test(v);

/**
 * The renderer may only send these through `cutex/session/defaults/update`: the Claude tool switches and
 * memoryInjection (booleans), and an offline agent's model / reasoning effort (批量换模型: text, used at its next start).
 * Kimi / DSH: the session's own `sandboxMode` / `approvalPolicy` (renderer lib/acpPermissions; used at the agent's next start).
 * `reasoningEffort` may also be null: remove a saved effort (an old agent's effort no longer offered, shared/pinnedModel).
 */
export function checkDefaultsPatch(params: Record<string, unknown>): void {
  const patch = params.patch;
  const keys = Object.keys(params);
  const ok =
    keys.every((k) => k === "patch" || k === "expectedRevision") &&
    !!patch && typeof patch === "object" && !Array.isArray(patch) &&
    Object.keys(patch).length > 0 &&
    Object.entries(patch).every(([k, v]) =>
      ((SESSION_DEFAULTS_KEYS as readonly string[]).includes(k) && typeof v === "boolean") ||
      ((SESSION_DEFAULTS_MODEL_KEYS as readonly string[]).includes(k) && modelText(v)) ||
      (k === "reasoningEffort" && v === null) ||
      (k === "sandboxMode" && typeof v === "string" && (SANDBOX_MODES as readonly string[]).includes(v)) ||
      (k === "approvalPolicy" && typeof v === "string" && (APPROVAL_POLICIES as readonly string[]).includes(v)));
  if (!ok) throw new Error("cutex/session/defaults/update: only claudeAllowWrite / claudeAllowExec / memoryInjection / model / reasoningEffort / sandboxMode / approvalPolicy");
}

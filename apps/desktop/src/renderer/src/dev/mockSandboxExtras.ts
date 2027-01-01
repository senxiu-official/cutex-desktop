// cutex session-sandbox-extras in the preview mock (dev/mockBridge): an agent's network access and extra writable
// directories, read from its profile's live sandbox policy and changed only on workspace-write agents — as cutex's
// read and PUT treat them. Its own file so a test can check the rules without loading the whole preview bridge.
import type { SessionSandboxExtras } from "../../../shared/ipc";

/** The part of a thread's settings the rules read and write. */
export interface SandboxPolicy {
  type?: string;
  networkAccess?: boolean;
  writableRoots?: string[];
  [key: string]: unknown;
}

/** The view of an agent on `profile` whose live sandbox policy is `policy`. */
export function sandboxExtrasOf(sessionId: string, profile: string, policy: SandboxPolicy | undefined): SessionSandboxExtras {
  const p = policy ?? {};
  const workspace = p.type === "workspaceWrite";
  const reason = profile === "claude" ? "unsupported_runtime" : workspace ? null : "sandbox_not_workspace_write";
  return { cutexSessionId: sessionId, sandbox: workspace ? "workspace-write" : p.type === "readOnly" ? "read-only" : "danger-full-access", networkAccess: !!p.networkAccess, writableRoots: p.writableRoots ?? [], editable: !reason, reason };
}

/**
 * The policy after a PUT on `current` (its view): refused where it cannot be edited, for relative roots and roots
 * inside the cutex home; roots lose trailing separators and repeats.
 */
export function patchedSandboxPolicy(current: SessionSandboxExtras, policy: SandboxPolicy | undefined, patch: { networkAccess?: boolean; writableRoots?: string[] }): SandboxPolicy {
  if (!current.editable) throw new Error(current.reason === "unsupported_runtime" ? "Claude agents use their own write / command rules" : "network access and extra writable directories apply only to workspace-write");
  const roots = patch.writableRoots?.map((r) => r.replace(/[\\/]+$/, "") || r);
  if (roots?.some((r) => !/^(\/|[A-Za-z]:[\\/])/.test(r))) throw new Error("writableRoots entries must be absolute paths");
  if (roots?.some((r) => /[\\/]\.cutex([\\/]|$)/.test(r))) throw new Error("writable root is inside the cutex home");
  return { ...(policy ?? {}), networkAccess: patch.networkAccess ?? current.networkAccess, writableRoots: roots ? [...new Set(roots)] : current.writableRoots };
}

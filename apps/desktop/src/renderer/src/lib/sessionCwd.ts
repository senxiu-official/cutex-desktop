// The folder a session works in (owner 2026-12-06: blue-archive-local moved to D: through the Management API, yet
// the header, Explorer and file links kept the C: registration path). cutex keeps the registration value in `cwd`
// and the folder a launch uses in `managedCwd` (cutex session/metadata.rs cutex_session_launch_cwd: managed, trimmed,
// when non-empty, else cwd). Active views carry it as `runtimeDefaults.managedCwd`, archived views at the top level.
// Older hosts send neither: the raw `cwd` stays. Pure: unit-tested.
import type { SessionResource } from "@cutex-desktop/protocol";

type CwdSource = Pick<SessionResource, "cwd"> & { runtimeDefaults?: SessionResource["runtimeDefaults"]; managedCwd?: unknown };

const nonEmpty = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim() : null;

/** The effective working folder of a session, else null. */
export function sessionCwd(session: CwdSource | null | undefined): string | null {
  if (!session) return null;
  return nonEmpty((session.runtimeDefaults as { managedCwd?: unknown } | null | undefined)?.managedCwd)
    ?? nonEmpty(session.managedCwd) ?? (session.cwd || null);
}

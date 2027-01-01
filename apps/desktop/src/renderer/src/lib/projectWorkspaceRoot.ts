// Host project workspace root (cutex `project-workspace-root`, owner 2026-12-06): the folder new projects go in when
// nothing else says where. cutex reports the effective absolute path and the owner's choice (null = its default,
// ~/.cutex-project-workspaces); the desktop never computes either. Existing projects never move.
import { useEffect, useRef, useState } from "react";
import type { ProjectWorkspaceRootView } from "../../../shared/ipc";
import { PROJECT_WORKSPACE_ROOT_FEATURE } from "../../../shared/personalAssistants";
import { apiFor } from "../bridge";
import { featuresOf, useApp } from "../store";

export { PROJECT_WORKSPACE_ROOT_FEATURE };

/** The reply as the desktop uses it, or null when it is not one (an older or other shape). */
export function readProjectRoot(v: unknown): ProjectWorkspaceRootView | null {
  if (!v || typeof v !== "object") return null;
  const { root, configuredRoot } = v as Record<string, unknown>;
  if (typeof root !== "string" || !root) return null;
  return { root, configuredRoot: typeof configuredRoot === "string" && configuredRoot ? configuredRoot : null };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The host's project workspace root: read when the host reports the capability, again on a host switch or reconnect.
 * `save(path | null)` PUTs it (null = 恢复默认). A failed save keeps the last confirmed value and gives cutex's
 * message (its code included) as `error`. A view belongs to the host it was read from.
 */
export function useProjectWorkspaceRoot(hostId: string | null | undefined) {
  const supported = useApp((s) => !!hostId && featuresOf(s, hostId).has(PROJECT_WORKSPACE_ROOT_FEATURE));
  const epoch = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.conn?.epoch);
  const [read, setRead] = useState<{ hostId: string; view: ProjectWorkspaceRootView | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    const mine = ++request.current;
    setError(null);
    setBusy(false);
    if (!hostId || !supported) return;
    apiFor(hostId).projectWorkspaceRoot().then(
      (v) => { if (request.current === mine) setRead({ hostId, view: readProjectRoot(v) }); },
      (e: unknown) => { if (request.current === mine) { setRead({ hostId, view: null }); setError(errorText(e)); } },
    );
    return () => { request.current += 1; };
  }, [hostId, supported, epoch]);
  const save = async (root: string | null): Promise<boolean> => {
    if (!hostId) return false;
    const mine = ++request.current;
    setBusy(true);
    setError(null);
    try {
      const next = readProjectRoot(await apiFor(hostId).setProjectWorkspaceRoot(root));
      if (request.current === mine) setRead({ hostId, view: next });
      return true;
    } catch (e) {
      if (request.current === mine) setError(errorText(e));
      return false;
    } finally {
      if (request.current === mine) setBusy(false);
    }
  };
  const mine = !!hostId && read?.hostId === hostId;
  return { supported, view: supported && mine ? read.view : null, loaded: !supported || mine, error: supported ? error : null, busy, save };
}

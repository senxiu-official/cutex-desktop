// cutex global settings (`GET / PATCH /v2/settings`) for the Settings pages: load once, patch
// field by field, remember a restart notice when cutex says a change needs a daemon restart.
import { useEffect, useState } from "react";
import type { GlobalSettings } from "../../../shared/ipc";
import { useTargetApi } from "./targetHost";

/** cutex `agent-harness` (r218): 指令 → 运行环境说明; the agent message templates are gone. */
export const AGENT_HARNESS_FEATURE = "agent-harness";

/** cutex `prompt-cache-key` (design 034): 新建默认 → 提示缓存, the shared Responses prompt cache key. */
export const PROMPT_CACHE_KEY_FEATURE = "prompt-cache-key";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function useGlobalSettings() {
  const api = useTargetApi();
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    api.getSettings().then(setSettings, (e: unknown) => setError(errorText(e)));
  }, []);
  /** Resolves true when cutex accepted the PATCH; a refusal is shown in `error`. */
  const patch = async (p: Partial<GlobalSettings>, restartNotice?: string): Promise<boolean> => {
    setError(null);
    try {
      const next = await api.patchSettings(p);
      setSettings(next);
      setNotice(next.restartRequired?.length && restartNotice ? restartNotice : null);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  /** Read the host's settings again (after a failed save the host may still have written it); keeps `error`. */
  const reload = () => api.getSettings().then(setSettings, () => undefined);
  /** Replace the view with one a narrower PATCH returned (patchOwnerNotify, …). */
  return { settings, error, notice, patch, reload, replace: setSettings };
}

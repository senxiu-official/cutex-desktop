// r308 Google Antigravity (Gemini): the target host's Google sign-in as cutex reports it (`GET /v2/antigravity/status`)
// and 刷新 (`POST …/status/refresh`, the official CLI check on the host). Read by the 新建 Profile form and the Profile
// editor's 服务与凭证. The guide / tone helpers are in lib/antigravityGuide (unit-tested); this hook only loads.
import { useCallback, useEffect, useRef, useState } from "react";
import { ANTIGRAVITY_PROFILES_FEATURE, type AntigravityStatus } from "../../../shared/antigravity";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "./targetHost";

export interface AntigravityStatusState {
  /** null = not read yet / the host has no such route. */
  status: AntigravityStatus | null;
  /** The host answered 404 (older cutex): nothing to show. */
  missing: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  load(): Promise<void>;
  refresh(): Promise<void>;
}

/** The host's status, read when `enabled` on a host with `antigravity-runtime-profiles`; `refresh` asks cutex to check. */
export function useAntigravityStatus(enabled = true): AntigravityStatusState {
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const on = useTargetFeatures().has(ANTIGRAVITY_PROFILES_FEATURE) && enabled;
  const [status, setStatus] = useState<AntigravityStatus | null>(null);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(hostId);
  current.current = hostId;
  useEffect(() => {
    setStatus(null);
    setMissing(false);
    setError(null);
  }, [hostId]);
  const load = useCallback(async () => {
    const host = hostId;
    setLoading(true);
    try {
      const reply = await api.antigravityStatus();
      if (current.current !== host) return;
      setStatus(reply);
      setMissing(reply === null);
      setError(null);
    } catch (e) {
      if (current.current === host) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current.current === host) setLoading(false);
    }
  }, [api, hostId]);
  const refresh = useCallback(async () => {
    const host = hostId;
    setRefreshing(true);
    try {
      const reply = await api.refreshAntigravityStatus();
      if (current.current !== host) return;
      if (reply.ok) (setStatus(reply.status), setError(null));
      else setError(reply.error.message || reply.error.code);
    } catch (e) {
      if (current.current === host) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current.current === host) setRefreshing(false);
    }
  }, [api, hostId]);
  useEffect(() => {
    if (on) void load();
  }, [on, load]);
  return { status, missing, loading, refreshing, error, load, refresh };
}

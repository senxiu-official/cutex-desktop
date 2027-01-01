// Quota reads of the profile card, by host + profile (display only; contract 2026-12-16 claude-peer-quota).
// One `GET /v2/profiles/{p}/quota` gives the gauges, `source` and `nativeQuota` together, so the card never asks a
// second time for the reason. Unlike the store's `quotas` (which keep the last gauges and swallow a failure), a read
// here says whether it is loading, answered (empty included) or failed, so a first failed read can still fall back
// to another host's reading. Nothing here feeds auto-pick, the quota wall or any alert.
// A peer host that advertises `profile-quota-cache-only` is read with `cacheOnly=true` (its daemon's snapshot,
// no live read on that host). Concurrent reads of one host + profile share one request; re-reads are rate limited
// except on reconnect, a quota update and an explicit retry.
import { create } from "zustand";
import type { ProfileQuotaDetail } from "../../../shared/claudeAccounts";
import { apiFor, bridge } from "../bridge";
import { onHostReset } from "./hostSwitch";
import { QUOTA_UPDATED_EVENT, quotaEventProfiles } from "./quota";

export interface QuotaRead {
  status: "loading" | "ok" | "failed";
  /** The newest answer (kept through a later failure); null before one, or when the host has no such route. */
  detail: ProfileQuotaDetail | null;
  /** The failed request's message (status `failed`). */
  error: string | null;
  /** When the last request settled (ms); 0 while the first one runs. */
  settledAt: number;
  cacheOnly: boolean;
}

/** Re-reads closer than this to the last one are skipped (reconnect, a quota update and 重试 force one). */
export const QUOTA_READ_MIN_GAP_MS = 60_000;

const useReads = create<Record<string, QuotaRead>>(() => ({}));
const inflight = new Map<string, Promise<void>>();
const generations = new Map<string, number>();

export const quotaReadKey = (hostId: string, profile: string): string => `${hostId}\n${profile}`;

onHostReset((hostId) => {
  generations.set(hostId, (generations.get(hostId) ?? 0) + 1);
  for (const key of [...inflight.keys()]) if (key.startsWith(`${hostId}\n`)) inflight.delete(key);
  useReads.setState((s) => Object.fromEntries(Object.entries(s).filter(([key]) => !key.startsWith(`${hostId}\n`))), true);
});

/**
 * Reads a profile's quota on a host into the card's read state. `force` skips the rate limit (reconnect, a quota
 * update, 重试); a request already running for the same host + profile is shared either way.
 */
export function readProfileQuota(hostId: string, profile: string, options: { cacheOnly?: boolean; force?: boolean } = {}): Promise<void> {
  const key = quotaReadKey(hostId, profile);
  const running = inflight.get(key);
  if (running) return running;
  const cacheOnly = options.cacheOnly === true;
  const previous = useReads.getState()[key];
  if (!options.force && previous && previous.cacheOnly === cacheOnly && Date.now() - previous.settledAt < QUOTA_READ_MIN_GAP_MS) return Promise.resolve();
  const generation = generations.get(hostId) ?? 0;
  const current = () => (generations.get(hostId) ?? 0) === generation;
  useReads.setState((s) => ({ ...s, [key]: { status: "loading", detail: previous?.detail ?? null, error: null, settledAt: previous?.settledAt ?? 0, cacheOnly } }));
  const settle = (next: Omit<QuotaRead, "settledAt" | "cacheOnly">) => {
    if (!current()) return;
    useReads.setState((s) => ({ ...s, [key]: { ...next, settledAt: Date.now(), cacheOnly } }));
  };
  const request = (async () => {
    try {
      const detail = await apiFor(hostId).profileQuotaDetail(profile, cacheOnly ? { cacheOnly: true } : undefined);
      settle({ status: "ok", detail, error: null });
    } catch (error) {
      settle({ status: "failed", detail: previous?.detail ?? null, error: error instanceof Error ? error.message : String(error) });
    }
  })().finally(() => {
    if (inflight.get(key) === request) inflight.delete(key);
  });
  inflight.set(key, request);
  return request;
}

export function useQuotaRead(hostId: string, profile: string): QuotaRead | undefined {
  return useReads((s) => s[quotaReadKey(hostId, profile)]);
}

/** Read states of several host + profile pairs (one subscription). */
export function useQuotaReads(): Readonly<Record<string, QuotaRead>> {
  return useReads();
}

/** Drops every read (tests). */
export function resetQuotaReads(): void {
  inflight.clear();
  useReads.setState({}, true);
}

// A host's quota update re-reads the profiles read here (the same way they were read).
if (typeof bridge.on === "function") bridge.on("hostEvent", ({ hostId, envelope }) => {
  if (envelope.cutex?.method !== QUOTA_UPDATED_EVENT) return;
  const named = quotaEventProfiles(envelope.cutex?.params);
  for (const [key, read] of Object.entries(useReads.getState())) {
    const [host, profile] = key.split("\n") as [string, string];
    if (host === hostId && (!named.length || named.includes(profile))) void readProfileQuota(host, profile, { cacheOnly: read.cacheOnly, force: true });
  }
});

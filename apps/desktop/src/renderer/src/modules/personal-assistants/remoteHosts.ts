// r308 cross-host scope: naming the owner's other hosts. cutex identifies a destination by its stable instance id and
// sends no name with it, so a host is named here as this desktop knows it (its host list), else as the assistant's
// host knows that peer (GET /v2/peers: id = instance id, label), and only when neither knows it by a short id.
import { useEffect, useState } from "react";
import { hostApi } from "../../lib/hostLists";
import type { PaProjectRef } from "../../lib/personalAssistants";
import { phase1 } from "./phase1Api";
import { PA_CROSS_HOST_SCOPE_FEATURE, type PaRemoteSources } from "./phase1Contract";
import type { PaHost } from "./paHooks";

/** Peer labels per assistant host, read at most once a minute (pairing changes are rare and only rename). */
const PEER_LABELS_TTL_MS = 60_000;
const cache = new Map<string, { at: number; labels: ReadonlyMap<string, string> }>();
const EMPTY: ReadonlyMap<string, string> = new Map();

/** instance id → the label the assistant's host gave a peer in use (empty until read, and on hosts without peers). */
export function usePeerLabels(hostId: string, on: boolean): ReadonlyMap<string, string> {
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(() => cache.get(hostId)?.labels ?? EMPTY);
  useEffect(() => {
    if (!on) return;
    const hit = cache.get(hostId);
    if (hit) setLabels(hit.labels);
    if (hit && Date.now() - hit.at < PEER_LABELS_TTL_MS) return;
    let live = true;
    // A bridge without peers (older hosts, tests) leaves the map empty.
    Promise.resolve().then(() => hostApi(hostId).peers()).then(
      (list) => {
        // Pairs in use only (a disabled or removed peer is not offered to a rule).
        const next = new Map((list?.peers ?? []).filter((p) => typeof p.id === "string" && typeof p.label === "string" && p.label.trim() && p.enabled !== false && p.state !== "disabled" && p.state !== "removedByPeer").map((p) => [p.id, p.label] as const));
        cache.set(hostId, { at: Date.now(), labels: next });
        if (live) setLabels(next);
      },
      () => {},
    );
    return () => { live = false; };
  }, [hostId, on]);
  return labels;
}

/** A short form of an instance id (a host nobody here has a name for). */
export const shortInstance = (instanceId: string): string => (instanceId.length > 12 ? `${instanceId.slice(0, 8)}…` : instanceId);

/** A host's name: this desktop's label, else the assistant host's peer label, else a short id. */
export function remoteHostLabel(instanceId: string, hosts: readonly Pick<PaHost, "instanceId" | "label">[], peers: ReadonlyMap<string, string> = EMPTY): string {
  return hosts.find((h) => h.instanceId === instanceId)?.label ?? peers.get(instanceId) ?? shortInstance(instanceId);
}

/**
 * Hosts a rule may name besides the assistant's own: the source hosts cutex already lists, this desktop's other hosts
 * with a known instance and the assistant host's peers (cutex refuses one that is not an enrolled same-owner pair with
 * destination_scope_required, which the save shows). Named as above, sorted by name; the home host is left out.
 */
export function ruleHostCandidates(home: string | null, hosts: readonly Pick<PaHost, "instanceId" | "label">[], peers: ReadonlyMap<string, string>, sources: readonly string[]): { instanceId: string; label: string }[] {
  const ids = new Set<string>([...sources, ...hosts.flatMap((h) => (h.instanceId ? [h.instanceId] : [])), ...peers.keys()]);
  if (home) ids.delete(home);
  return [...ids].map((instanceId) => ({ instanceId, label: remoteHostLabel(instanceId, hosts, peers) })).sort((a, b) => a.label.localeCompare(b.label));
}

export interface RemoteSourcesState {
  /** undefined while the first read runs; null on a host without the feature (or no sources sent). */
  sources: PaRemoteSources | null | undefined;
  error: string | null;
  reload(): void;
}

/** The assistant's source hosts from the owner overview, read again per rules snapshot and change event. */
export function useRemoteSources(hostId: string, host: PaHost | undefined, assistantId: string, snapshotKey: string, tick: number, words: (e: unknown) => string): RemoteSourcesState {
  const [sources, setSources] = useState<PaRemoteSources | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const on = !!host?.online && !!host.featureSet?.has(PA_CROSS_HOST_SCOPE_FEATURE);
  useEffect(() => {
    if (!on) return;
    let live = true;
    phase1.remoteOverview(hostId, host?.featureSet, assistantId).then(
      (o) => live && (setSources(o ? o.sources : null), setError(null)),
      (e: unknown) => live && setError(words(e)),
    );
    return () => { live = false; };
  }, [hostId, assistantId, snapshotKey, tick, on, nonce]); // eslint-disable-line react-hooks/exhaustive-deps -- `words` only words the error
  return { sources, error, reload: () => setNonce((n) => n + 1) };
}

/** Projects a single-project rule may name on another host: that host's own list here, then the assistant host's source rows. */
export function remoteRuleProjects(instanceId: string, hosts: readonly Pick<PaHost, "instanceId" | "projects">[], sources: PaRemoteSources | null | undefined): { ref: PaProjectRef; name: string }[] {
  const out = new Map<string, { ref: PaProjectRef; name: string }>();
  const there = hosts.find((h) => h.instanceId === instanceId);
  for (const p of there?.projects ?? []) out.set(p.project_id, { ref: { instanceId, projectId: p.project_id }, name: p.presentation.display_name || p.project_id });
  const row = sources && !sources.unavailable ? sources.sources.find((s) => s.instanceId === instanceId) : undefined;
  for (const p of row?.projects ?? []) if (!out.has(p.projectRef.projectId)) out.set(p.projectRef.projectId, { ref: p.projectRef, name: p.name ?? p.projectRef.projectId });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

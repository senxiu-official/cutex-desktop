// Where an artifact lives (owner 2026-12-02: a Remote assistant's artifact pasted into an EVA conversation read
// 「找不到这一项」). A `cutex:artifact/af-…@N` link names no host, and the composer used to stamp every pasted artifact
// with the conversation's host, so the share was checked against a host that never had it. Artifact ids are random
// 128-bit, so the same id on two hosts is the same artifact: a link copied here remembers its host, and any other link
// is looked up on the conversation's host first, then on the other hosts. Pure state plus one lookup; no component.
import { useMemo } from "react";
import { create } from "zustand";
import type { ChipGrant } from "@cutex-desktop/cutex-client/mentions";
import type { ArtifactWhere } from "./mentionGrantMenu";
import { useApp, sidebarOf } from "../store";
import { hostApi } from "./hostLists";
import type { ArtifactDetail } from "../../../shared/artifactStore";

export interface ArtifactOrigin {
  /** The client host id the artifact was found on (or copied from). */
  hostId: string;
  /** false: no connected host had it (the chip says so instead of 「找不到这一项」). */
  located: boolean;
  /** Its project (null: a session's own artifact, or not read). */
  projectId: string | null;
}

export const useArtifactOrigins = create<{ byId: Record<string, ArtifactOrigin> }>(() => ({ byId: {} }));
const MAX_ORIGINS = 500;

export function rememberArtifactOrigin(artifactId: string, origin: ArtifactOrigin): void {
  useArtifactOrigins.setState(s => {
    const byId = { ...s.byId, [artifactId]: origin };
    const ids = Object.keys(byId);
    for (const id of ids.slice(0, Math.max(0, ids.length - MAX_ORIGINS))) delete byId[id];
    return { byId };
  });
}
export const artifactOriginOf = (artifactId: string): ArtifactOrigin | undefined => useArtifactOrigins.getState().byId[artifactId];

const projectOf = (detail: ArtifactDetail) => (detail.artifact.scope?.kind === "project" ? detail.artifact.scope.id : null);
/** How long one host may take to answer a lookup (a host that is down or slow never holds the paste). */
export const LOCATE_TIMEOUT_MS = 3000;
/** One host lookup: its detail, or null when it has none, fails or does not answer in time. */
function lookup(hostId: string, artifactId: string): Promise<ArtifactDetail | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), LOCATE_TIMEOUT_MS); });
  const answer = (async () => { try { return await hostApi(hostId).artifactStoreGet(artifactId); } catch { return null; } })();
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/**
 * The artifact's host and detail: a remembered origin first, then the conversation's host, then every other host at
 * once. Not found anywhere: `{ hostId: preferHost, detail: null }`, remembered as not located.
 */
export async function locateArtifact(artifactId: string, preferHost: string): Promise<{ hostId: string; detail: ArtifactDetail | null }> {
  const known = artifactOriginOf(artifactId);
  const order = known?.located ? [known.hostId] : [];
  if (!order.includes(preferHost)) order.push(preferHost);
  for (const hostId of order) {
    const detail = await lookup(hostId, artifactId);
    if (detail) { rememberArtifactOrigin(artifactId, { hostId, located: true, projectId: projectOf(detail) }); return { hostId, detail }; }
  }
  // A host known to be down is not asked (its answer could only be a failure, or a stale one).
  const others = (useApp.getState().hosts?.hosts ?? []).filter(h => !h.conn?.daemon || h.conn.daemon.kind === "connected").map(h => h.id).filter(id => !order.includes(id));
  const found = await new Promise<{ hostId: string; detail: ArtifactDetail } | null>(resolve => {
    let left = others.length;
    if (!left) { resolve(null); return; }
    for (const hostId of others) {
      void lookup(hostId, artifactId).then(detail => {
        if (detail) resolve({ hostId, detail });
        else if (--left === 0) resolve(null);
      });
    }
  });
  if (found) { rememberArtifactOrigin(artifactId, { hostId: found.hostId, located: true, projectId: projectOf(found.detail) }); return found; }
  rememberArtifactOrigin(artifactId, { hostId: preferHost, located: false, projectId: null });
  return { hostId: preferHost, detail: null };
}

/** The host an artifact link in a draft stands for: its known origin, else the conversation's host. */
export function artifactHostFor(artifactId: string, conversationHost: string): string {
  const origin = artifactOriginOf(artifactId);
  return origin?.located ? origin.hostId : conversationHost;
}

/** Labels for the chip's 「成果在 …」 and its refusals: the host's name and the project's (id when not listed). */
export function artifactWhere(artifactId: string, hostId: string): { host: string; project: string | null; located: boolean } {
  const state = useApp.getState(), origin = artifactOriginOf(artifactId);
  const host = state.hosts?.hosts.find(h => h.id === hostId)?.label || hostId;
  const projectId = origin?.hostId === hostId ? origin.projectId : null;
  const project = projectId ? (sidebarOf(state, hostId)?.projects?.projects.find(p => p.project_id === projectId)?.presentation?.display_name || projectId) : null;
  return { host, project, located: origin?.located !== false };
}

/** An artifact chip's whereabouts for its texts (null for an agent chip); re-reads when a lookup lands. */
export function useArtifactWhere(chip: ChipGrant | undefined, recipientHost: string): ArtifactWhere | null {
  const artifactId = chip?.resource.kind === "artifact" ? chip.resource.artifactId : null;
  const hostId = chip?.resource.kind === "artifact" ? chip.resource.hostId : null;
  const origin = useArtifactOrigins(s => (artifactId ? s.byId[artifactId] : undefined));
  const hostsKey = useApp(s => (hostId ? s.hosts?.hosts.find(h => h.id === hostId)?.label ?? "" : ""));
  return useMemo(() => (artifactId && hostId ? { ...artifactWhere(artifactId, hostId), remote: hostId !== recipientHost } : null),
    [artifactId, hostId, recipientHost, origin, hostsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- origin / hostsKey: re-read the labels
}

/**
 * The other host's name when a chip's shared thing (an agent or an artifact) lives on another host than the recipient's,
 * for refusals that are about reaching it (lib/mentionGrantMenu failureText `peerHost`); null on the same host.
 */
export function useChipPeerHost(chip: ChipGrant | undefined, recipientHost: string, reportedPeer?: string | null): string | null {
  // The chip's own host first; else the peer the host named in its refusal (cutex r323 details.peerHostId).
  const chipHost = chip?.resource.kind === "artifact" ? chip.resource.hostId : chip?.resource.kind === "agent" ? chip.resource.agent.hostId : null;
  const hostId = chipHost && chipHost !== recipientHost ? chipHost : reportedPeer ?? null;
  const label = useApp(s => (hostId ? s.hosts?.hosts.find(h => h.id === hostId)?.label ?? null : null));
  return hostId && hostId !== recipientHost ? label || hostId : null;
}

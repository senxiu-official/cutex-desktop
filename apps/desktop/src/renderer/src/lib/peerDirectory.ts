import { useCallback, useSyncExternalStore } from "react";
import { hostEpoch } from "../../../shared/hosts";
import { PEER_ID, PEERS_CHANGED_EVENT, PEERS_FEATURE, type PeerList, type PeerRemoteAgent, type PeerView } from "../../../shared/peers";
import { apiFor, bridge } from "../bridge";
import { featuresOf, useApp } from "../store";
import { hostDaemon } from "./hostScope";

const REFRESH_MS = 60_000;
const EMPTY: readonly PeerRemoteAgent[] = [];
const EMPTY_CATALOGUE: readonly PeerDirectoryRows[] = [];

export interface PeerDirectoryRows { peerId: string; label: string; agents: readonly PeerRemoteAgent[] }

interface DirectoryScope {
  hostId: string;
  epoch: string;
  revision: number;
  peers?: Promise<PeerList | null>;
  listed: readonly PeerView[];
  reads: Set<string>;
  rows: Map<string, readonly PeerRemoteAgent[]>;
  stamps: Map<string, string>;
  listeners: Map<string, Set<() => void>>;
  catalogue: readonly PeerDirectoryRows[];
  catalogueListeners: Set<() => void>;
  stop(): void;
}

const scopes = new Map<string, DirectoryScope>();
const keyOf = (hostId: string, epoch: string) => JSON.stringify([hostId, epoch]);
const available = (peer: PeerView) => PEER_ID.test(peer.id) && peer.enabled && peer.policy?.outbound?.visibility === "all"
  && !["disabled", "removedByPeer", "identityChanged", "credentialRejected", "versionMismatch", "pending"].includes(peer.state);

function connection(hostId: string, state = useApp.getState()): string | null {
  if (!featuresOf(state, hostId).has(PEERS_FEATURE)) return null;
  if (typeof bridge.apiFor !== "function" && hostId !== state.hosts?.active) return null;
  const daemon = hostDaemon(state, hostId);
  return daemon?.kind === "connected"
    ? hostEpoch(state.hosts, hostId) ?? daemon.instanceId ?? null
    : null;
}

function scopeCurrent(scope: DirectoryScope, revision: number): boolean {
  return scopes.get(keyOf(scope.hostId, scope.epoch)) === scope
    && scope.revision === revision && connection(scope.hostId) === scope.epoch;
}

function peersOf(scope: DirectoryScope) {
  return scope.peers ??= Promise.resolve().then(() => apiFor(scope.hostId).peers());
}

function publishCatalogue(scope: DirectoryScope) {
  if (!scope.catalogueListeners.size) return;
  scope.catalogue = scope.listed.flatMap(peer => {
    const agents = scope.rows.get(peer.id);
    return typeof peer.label === "string" && agents?.length ? [{ peerId: peer.id, label: peer.label, agents }] : [];
  });
  for (const listener of scope.catalogueListeners) listener();
}

function readCatalogue(scope: DirectoryScope) {
  if (!scope.catalogueListeners.size) return;
  const revision = scope.revision;
  void peersOf(scope).then(list => {
    if (!scopeCurrent(scope, revision) || !scope.catalogueListeners.size) return;
    scope.listed = Array.isArray(list?.peers) ? list.peers.filter(available) : [];
    publishCatalogue(scope);
    for (const peer of scope.listed) read(scope, peer.id);
  }, () => {
    if (!scopeCurrent(scope, revision)) return;
    scope.listed = [];
    publishCatalogue(scope);
  });
}

function read(scope: DirectoryScope, peerId: string) {
  if (scope.reads.has(peerId)) return;
  scope.reads.add(peerId);
  const revision = scope.revision;
  const current = () => scopeCurrent(scope, revision);
  void peersOf(scope).then(async (list) => {
    if (!current()) return EMPTY;
    if (!scope.listeners.has(peerId) && !scope.catalogueListeners.size) {
      scope.reads.delete(peerId);
      return EMPTY;
    }
    const peer = list?.peers.find(p => p.id === peerId);
    if (!peer || !available(peer)) return EMPTY;
    const directory = await apiFor(scope.hostId).peerAgents(peerId);
    if (!current() || !Array.isArray(directory?.agents)) return EMPTY;
    const previous = scope.stamps.get(peerId);
    // Older daemons can return the last cached directory if the peer refuses the refresh.
    const fetched = directory.fetchedAt;
    if (directory.stale || (previous && fetched === previous)
      || (fetched && peer.lastSeenAt && fetched <= peer.lastSeenAt)) return EMPTY;
    if (directory.fetchedAt) scope.stamps.set(peerId, directory.fetchedAt);
    return directory.agents;
  }).catch(() => EMPTY).then((rows) => {
    if (!current()) return;
    scope.rows.set(peerId, rows);
    for (const listener of scope.listeners.get(peerId) ?? []) listener();
    publishCatalogue(scope);
  });
}

function scopeFor(hostId: string, epoch: string): DirectoryScope {
  const key = keyOf(hostId, epoch);
  const known = scopes.get(key);
  if (known) return known;

  const scope: DirectoryScope = {
    hostId, epoch, revision: 0, listed: [], reads: new Set(), rows: new Map(), stamps: new Map(), listeners: new Map(),
    catalogue: EMPTY_CATALOGUE, catalogueListeners: new Set(),
    stop: () => {
      offChanged();
      offResync();
      clearInterval(interval);
      clearTimeout(reload);
      scopes.delete(key);
    },
  };
  let reload: ReturnType<typeof setTimeout> | undefined;
  const refresh = (clear: boolean) => {
    scope.revision++;
    scope.peers = undefined;
    scope.reads.clear();
    if (clear) {
      scope.rows.clear();
      scope.listed = [];
      scope.catalogue = EMPTY_CATALOGUE;
      for (const listeners of scope.listeners.values()) for (const listener of listeners) listener();
      publishCatalogue(scope);
    }
    clearTimeout(reload);
    reload = setTimeout(() => {
      for (const peerId of scope.listeners.keys()) read(scope, peerId);
      readCatalogue(scope);
    }, 100);
  };
  const offChanged = bridge.on("hostEvent", (event) => {
    if (event.hostId === hostId && (!event.epoch || event.epoch === epoch)
      && event.envelope.cutex?.method === PEERS_CHANGED_EVENT) refresh(true);
  });
  const offResync = bridge.on("hostResync", (event) => {
    if (event.hostId === hostId && (!event.epoch || event.epoch === epoch)) refresh(true);
  });
  const interval = setInterval(() => { if (!document.hidden) refresh(false); }, REFRESH_MS);
  scopes.set(key, scope);
  return scope;
}

/** One directory read per subscribed peer and receiving connection, shared by history and queue rows. */
export function usePeerDirectory(hostId: string, peerId: string | null | undefined): readonly PeerRemoteAgent[] {
  const peer = peerId && PEER_ID.test(peerId) ? peerId : null;
  const epoch = useApp(s => peer ? connection(hostId, s) : null);
  const snapshot = useCallback(() => peer && epoch ? scopes.get(keyOf(hostId, epoch))?.rows.get(peer) ?? EMPTY : EMPTY, [hostId, peer, epoch]);
  const subscribe = useCallback((listener: () => void) => {
    if (!peer || !epoch) return () => {};
    const scope = scopeFor(hostId, epoch);
    const listeners = scope.listeners.get(peer) ?? new Set<() => void>();
    scope.listeners.set(peer, listeners);
    listeners.add(listener);
    read(scope, peer);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) scope.listeners.delete(peer);
      if (!scope.listeners.size && !scope.catalogueListeners.size) scope.stop();
    };
  }, [hostId, peer, epoch]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** The same directory reads supply the composer's search while it is open. */
export function usePeerCatalogue(hostId: string, enabled: boolean): readonly PeerDirectoryRows[] {
  const epoch = useApp(s => enabled ? connection(hostId, s) : null);
  const snapshot = useCallback(() => epoch ? scopes.get(keyOf(hostId, epoch))?.catalogue ?? EMPTY_CATALOGUE : EMPTY_CATALOGUE, [hostId, epoch]);
  const subscribe = useCallback((listener: () => void) => {
    if (!epoch) return () => {};
    const scope = scopeFor(hostId, epoch);
    scope.catalogueListeners.add(listener);
    readCatalogue(scope);
    return () => {
      scope.catalogueListeners.delete(listener);
      if (scope.catalogueListeners.size) return;
      scope.catalogue = EMPTY_CATALOGUE;
      scope.listed = [];
      if (!scope.listeners.size) scope.stop();
    };
  }, [hostId, epoch]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

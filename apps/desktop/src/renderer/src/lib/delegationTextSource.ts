// Where the words of a delegation come from, so its Markdown can link into that agent's workspace (owner 2026-12-21,
// review of f79a51f3c P3-1): the brief and its revisions are the requester's, progress, questions and the result (a late
// one too) are the handler's. For paired records use the peer instance in the receipt, never its display name.
// Unattributed and multi-author text stays inert
// (components/DelegationMarkdown). The selected conversation never decides it. cutex's results message that covers
// several delegations at once (涉及多个委托的结果消息) has no single author and is never bound: its links stay inert
// (components/DelegationRows DelegationResultsRow).
import type { AskSummary } from "../../../shared/ipc";
import { asCrossHost } from "../../../shared/crossHost";
import type { CutexRef, RefOpenResult } from "../modules/slots";
import { services } from "../modules/app";
import { agentHost, sidebarOf, useApp } from "../store";
import { requesterSession } from "./delegations";
import { peerHostIn } from "./crossHost";
import type { RefOpener } from "./refOpenVia";
import { inViewScope } from "./scopedAgentOpen";

export interface DelegationTextSource {
  hostId: string;
  sessionId: string;
}
export type DelegationAuthor = "requester" | "handler";

/** The author's agent of a delegation text, or null (see above). `known`: whether an agent id is one of the host's. */
export function delegationTextSource(d: Pick<AskSummary, "requester" | "target" | "remote" | "crossHost">, host: string | null | undefined, author: DelegationAuthor, known: (sessionId: string) => boolean): DelegationTextSource | null {
  if (!host || d.remote || asCrossHost(d.crossHost)) return null;
  const requester = d.requester ?? null;
  if (!requester || (requester.kind !== "owner" && requester.kind !== "agent")) return null;
  const asker = requesterSession(requester);
  if (requester.kind === "agent" && (!asker || !known(asker))) return null;
  if (!d.target || !known(d.target)) return null;
  const sessionId = author === "handler" ? d.target : asker;
  return sessionId ? { hostId: host, sessionId } : null;
}

/** delegationTextSource with the host's agents as the store has them (live or archived). */
export function useDelegationTextSource(d: Pick<AskSummary, "requester" | "target" | "remote" | "crossHost"> | null | undefined, host: string | null | undefined, author: DelegationAuthor): DelegationTextSource | null {
  const asker = d ? requesterSession(d.requester) : null;
  const target = d?.target ?? null;
  // Only whether the two agents are the host's: a new snapshot of the list redraws nothing.
  const knownAsker = useApp((s) => !!host && !!asker && isAgentOf(s, host, asker));
  const knownTarget = useApp((s) => !!host && !!target && isAgentOf(s, host, target));
  const cross = asCrossHost(d?.crossHost);
  const peer = useApp((s) => cross ? peerHostIn(s, cross.peer.instanceId)?.hostId : null);
  const paired = pairedAuthor(d, host, author, peer);
  const known = useApp((s) => !!paired && isAgentOf(s, paired.hostId, paired.sessionId));
  if (!d) return null;
  if (paired) return known ? paired : null;
  const source = delegationTextSource(d, host, author, (id) => (id === asker ? knownAsker : id === target ? knownTarget : false));
  return source;
}

/** Direction and party must agree. A peer id or a label alone cannot identify a host. */
export function pairedAuthor(d: Pick<AskSummary, "requester" | "target" | "remote" | "crossHost"> | null | undefined, host: string | null | undefined, author: DelegationAuthor, peer: string | null | undefined): DelegationTextSource | null {
  const cross = asCrossHost(d?.crossHost);
  if (!d || !host || !cross || host === peer) return null;
  const inbound = cross.direction === "inbound";
  if (inbound !== (d.requester?.kind === "peer") || inbound === !!d.remote) return null;
  const remoteAuthor = inbound === (author === "requester");
  const hostId = remoteAuthor ? peer : host;
  const sessionId = author === "handler" ? d.target : d.requester?.kind === "peer" ? d.requester.cutexSessionId : requesterSession(d.requester);
  return hostId && sessionId ? { hostId, sessionId } : null;
}

function isAgentOf(s: ReturnType<typeof useApp.getState>, host: string, sessionId: string): boolean {
  const bar = sidebarOf(s, host);
  return !!bar && (bar.active.some((r) => r.cutexSessionId === sessionId) || !!bar.retired?.some((r) => r.cutexSessionId === sessionId));
}

/** A `cutex:` link in a delegation text opens on the record's host: that host is brought into view first (as a 备忘's). */
export const delegationRefOpener = (source: DelegationTextSource): RefOpener => async (ref: CutexRef, opts): Promise<RefOpenResult> => {
  const s = useApp.getState();
  if (source.hostId !== (s.hosts?.active ?? "local") && source.hostId !== agentHost(s)) {
    if (!inViewScope(source.hostId)) return { status: "unavailable", reason: "host-changed" };
    await s.openAgent(source.sessionId, source.hostId);
  }
  return services.refs.open(ref, opts);
};

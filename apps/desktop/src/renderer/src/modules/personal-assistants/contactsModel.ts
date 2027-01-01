// 联络 (./ContactsCard) model, kept out of the component file (Fast Refresh). Contract v1
// (.claude/reports/pa-communications-contract-20261202.md): each assistant's home host holds its grant page; an
// assistant pair's outbound side is read and set on the sender's home, so this page shows a peer's 它可以发来 from the
// peer's own page (read only when that host is connected and has the capability) and edits it there. Same-owner pairs
// default to both ways on: the host lists them as `ownerMode: "default"` rows; a pair without a row is unconfirmed
// (no evidence of the peer yet), never assumed allowed (pa-gap-study 2026-12-02); the owner may still set it.
import { PA_COMMUNICATIONS_FEATURE, REPLY_TTL_CHOICES, type PaCommGrant, type PaCommPage, type PaCommRef } from "../../../../shared/paContacts";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import type { PaHost } from "./paHooks";

export { PA_COMMUNICATIONS_FEATURE };

export const hasCommunications = (host: Pick<PaHost, "featureSet"> | null | undefined): boolean => !!host?.featureSet?.has(PA_COMMUNICATIONS_FEATURE);

export function codeOf(e: unknown): string | null {
  const direct = (e as { code?: unknown })?.code;
  if (typeof direct === "string") return direct;
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return /(?:^|\s|')([a-z][a-z0-9_]{2,63}):\s/.exec(text)?.[1] ?? null;
}

/** Contract error codes the page words itself. */
export const COMM_ERROR_CODES = ["revision_conflict", "target_unavailable", "capability_required", "communication_revoked", "communication_not_allowed", "pair_changed", "communication_grant_not_found", "invalid_project_id", "invalid_communication_target", "owner_required", "assistant_not_found", "invalid_communication_state", "assistant_unavailable", "action_conflict"] as const;

// ---------- one side of an assistant pair ----------

export type SideState = "on" | "off" | "suspended" | "unset" | "unknown" | "upgrade";
export interface PeerSide {
  state: SideState;
  /** The rule is cutex's default (no owner choice yet). */
  byDefault: boolean;
  /** Where the side is set: the sender's home host and assistant (and its page revision); null: can't be set now. */
  editAt: { hostId: string; assistantId: string; revision: number } | null;
  /** `suspended`: why, as far as this desktop can tell (suspendReason). */
  suspended?: SuspendReason;
}

/**
 * Why a side reads 已暂停. cutex (personal_assistants/communications.rs `page`, r336) shows an owner's active grant as
 * suspended — nothing is written; it comes back by itself — while the sender's home host cannot find the target in its
 * contact directory: on the same host, an assistant that is turned off, not started or gone; on another host, one the
 * home host's link to that host does not bring in. A peer's directory lists all of its running assistants (no per-peer
 * export), so for another host it is the link (互联 off or not connected, the pair not confirmed as the owner's, the
 * host not online, the feature not negotiated) or the assistant there not running.
 * - `targetOff`: the target is known here and turned off or not started (no link to fix);
 * - `targetGone`: same host as the sender's home, and not known here (deleted or not readable);
 * - `unseen`: another host: the home host's 跨机协作 is where to look (`peerInstanceId`: the entry for that host).
 */
export type SuspendReason =
  | { kind: "targetOff"; name: string }
  | { kind: "targetGone"; name: string; home: string }
  | { kind: "unseen"; name: string; homeHostId: string; home: string; peer: string; peerInstanceId: string | null };

/** The reason for one suspended side: `home` holds the grant, `target` is the assistant it is for. */
export function suspendReason(home: string, target: { hostId: string; assistantId: string }, everyone: readonly PaPlace[], hosts: readonly PaHost[], fallbackName: string): SuspendReason {
  const hostOf = (id: string) => hosts.find((h) => h.hostId === id);
  const known = everyone.find((p) => p.hostId === target.hostId && p.assistant.id === target.assistantId);
  const name = known?.assistant.config.name ?? fallbackName;
  if (known && (!known.assistant.enabled || !known.assistant.sessionId)) return { kind: "targetOff", name };
  const homeLabel = hostOf(home)?.label ?? home;
  if (home === target.hostId) return { kind: "targetGone", name, home: homeLabel };
  const peer = hostOf(target.hostId);
  return { kind: "unseen", name, homeHostId: home, home: homeLabel, peer: peer?.label ?? target.hostId, peerInstanceId: peer?.instanceId ?? null };
}

export interface PeerRow {
  hostId: string;
  hostLabel: string;
  remote: boolean;
  assistantId: string;
  instanceId: string | null;
  name: string;
  /** This assistant may message the peer. */
  outbound: PeerSide;
  /** The peer may message this assistant. */
  inbound: PeerSide;
}

const isAssistant = (ref: PaCommRef, instanceId: string | null, assistantId: string) => ref.kind === "assistant" && !!instanceId && ref.instanceId === instanceId && ref.assistantId === assistantId;

/** The side a sender's page says for messages to `target` (no row: unconfirmed). */
export function sideOf(page: PaCommPage | null | undefined, target: { instanceId: string | null; assistantId: string }, editAt: PeerSide["editAt"]): PeerSide {
  if (!page) return { state: "unknown", byDefault: false, editAt: null };
  const row = page.items.find((g) => g.direction === "outbound" && isAssistant(g.to, target.instanceId, target.assistantId));
  if (!row) return { state: "unset", byDefault: false, editAt };
  const state: SideState = row.state === "active" ? "on" : row.state === "suspended" ? "suspended" : "off";
  return { state, byDefault: row.ownerMode === "default", editAt };
}

export interface PaPlace {
  hostId: string;
  assistant: PaAssistant;
}

/** Pages read so far, by `hostId\nassistantId` (undefined: not read; null: could not be read). */
export type PageMap = ReadonlyMap<string, PaCommPage | null>;
export const pageKey = (hostId: string, assistantId: string) => `${hostId}\n${assistantId}`;

/** Every other assistant with both sides, same host first. */
export function peerRows(self: PaPlace, others: readonly PaPlace[], hosts: readonly PaHost[], pages: PageMap): PeerRow[] {
  const hostOf = (id: string) => hosts.find((h) => h.hostId === id);
  const selfHost = hostOf(self.hostId);
  const selfPage = pages.get(pageKey(self.hostId, self.assistant.id));
  const rows: PeerRow[] = [];
  for (const o of others) {
    if (o.hostId === self.hostId && o.assistant.id === self.assistant.id) continue;
    const h = hostOf(o.hostId);
    const remote = o.hostId !== self.hostId;
    const peerUpgrade = !hasCommunications(h);
    const peerPage = pages.get(pageKey(o.hostId, o.assistant.id));
    const outbound: PeerSide = peerUpgrade && remote
      ? { state: "upgrade", byDefault: false, editAt: null }
      : sideOf(selfPage, { instanceId: h?.instanceId ?? null, assistantId: o.assistant.id }, selfPage ? { hostId: self.hostId, assistantId: self.assistant.id, revision: selfPage.revision } : null);
    const inbound: PeerSide = peerUpgrade
      ? { state: "upgrade", byDefault: false, editAt: null }
      : sideOf(peerPage, { instanceId: selfHost?.instanceId ?? null, assistantId: self.assistant.id }, peerPage ? { hostId: o.hostId, assistantId: o.assistant.id, revision: peerPage.revision } : null);
    // 已暂停: say why (the target of 可以发给它 is the peer, on this assistant's home; of 它可以发来, this assistant, on the peer's).
    if (outbound.state === "suspended") outbound.suspended = suspendReason(self.hostId, { hostId: o.hostId, assistantId: o.assistant.id }, [self, ...others], hosts, o.assistant.config.name);
    if (inbound.state === "suspended") inbound.suspended = suspendReason(o.hostId, { hostId: self.hostId, assistantId: self.assistant.id }, [self, ...others], hosts, self.assistant.config.name);
    rows.push({ hostId: o.hostId, hostLabel: h?.label ?? o.hostId, remote, assistantId: o.assistant.id, instanceId: h?.instanceId ?? null, name: o.assistant.config.name, outbound, inbound });
  }
  return rows.sort((a, b) => Number(a.remote) - Number(b.remote) || a.hostLabel.localeCompare(b.hostLabel) || a.name.localeCompare(b.name));
}

// ---------- Directors that may reply ----------

export interface DirectorRow {
  grant: PaCommGrant;
  name: string;
  projectName: string | null;
  /** null: a host this desktop is not connected to (the card says 另一台主机). */
  hostLabel: string | null;
  remote: boolean;
}

/** A Director grant that is gone for the owner: expired or disabled, or still active past its expiry (not shown). */
export function directorGrantGone(g: PaCommGrant, now: number): boolean {
  return g.state === "expired" || g.state === "disabled" || (g.state === "active" && !!g.expiresAt && Date.parse(g.expiresAt) <= now);
}

/** Inbound Director rows still worth showing: active, suspended, and revoked (so the owner can restore it). */
export function directorRows(page: PaCommPage | null | undefined, selfHostId: string, hosts: readonly PaHost[], now: number): DirectorRow[] {
  if (!page) return [];
  const rows: DirectorRow[] = [];
  for (const g of page.items) {
    if (g.direction !== "inbound" || g.from.kind !== "director") continue;
    if (directorGrantGone(g, now)) continue;
    const ref = g.from;
    const h = hosts.find((x) => x.instanceId === ref.instanceId);
    const project = h?.projects.find((p) => p.project_id === ref.projectId);
    rows.push({
      grant: g,
      name: ref.label || h?.names.get(ref.sessionId) || ref.sessionId.slice(0, 12),
      projectName: ref.projectLabel || project?.presentation.display_name || null,
      hostLabel: h?.label ?? null,
      remote: !h || h.hostId !== selfHostId,
    });
  }
  const rank = (r: DirectorRow) => (r.grant.state === "revoked" ? 2 : r.grant.state === "suspended" ? 1 : 0);
  const at = (r: DirectorRow) => (r.grant.expiresAt ? Date.parse(r.grant.expiresAt) : Infinity);
  return rows.sort((a, b) => rank(a) - rank(b) || at(a) - at(b) || a.name.localeCompare(b.name));
}

/** A ref's shown name (recent messages): its snapshot, else what the connected hosts know. */
export function refName(ref: PaCommRef, hosts: readonly PaHost[], assistants: readonly PaPlace[]): { name: string; hostLabel: string | null } {
  const h = hosts.find((x) => x.instanceId === ref.instanceId);
  if (ref.kind === "assistant") {
    const a = h ? assistants.find((p) => p.hostId === h.hostId && p.assistant.id === ref.assistantId) : undefined;
    return { name: ref.label || a?.assistant.config.name || ref.assistantId.slice(0, 12), hostLabel: h?.label ?? null };
  }
  return { name: ref.label || h?.names.get(ref.sessionId) || ref.sessionId.slice(0, 12), hostLabel: h?.label ?? null };
}

// ---------- timeout ----------

export const ttlKey = (days: number | null): string => (days === null ? "" : String(days));
export const ttlOf = (key: string): number | null => (key === "" ? null : Number(key));
/** The choices, with the saved value always among them. */
export function ttlChoices(saved: number | null): (number | null)[] {
  return REPLY_TTL_CHOICES.includes(saved) ? REPLY_TTL_CHOICES : [...REPLY_TTL_CHOICES, saved].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
}

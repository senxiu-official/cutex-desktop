// 允许发送请求 on a remote Director's contact row (./ContactsCard; R2 contract .claude/reports/R2-contract-rush.md):
// which rows have it, and the one write with the contract's replay rules, kept out of the component file (Fast Refresh).
// - A row qualifies when it is an inbound Director grant from another host's instance and active; `request` among its
//   operations means 已开启.
// - Every new intent gets a new action id. A reply that never came is sent again once with the same id and the exact
//   same body; anything after that is checked against a fresh read before the owner may send that same request again.
// - revision_conflict / action_conflict: read again and let the owner decide (never replay a changed body);
//   invalid_arguments from the host: an older cutex without the change (say upgrade; never fall back to a delegation).
// - unchanged=true on 开启 is not "usable now": after a re-pairing or a new Director the old row may still say request
//   while sends are refused, so the owner is told to have the assistant reach the Director again first.
import type { PaCommGrant, PaCommPage, PaCommPatch, PaCommPatchResult } from "../../../../shared/paContacts";
import { codeOf, directorGrantGone } from "./contactsModel";

/** An inbound grant from a Director on another host (not this host's instance) that is active: the switch applies. */
export function requestSwitchable(g: PaCommGrant, selfInstance: string | null): boolean {
  return g.direction === "inbound" && g.from.kind === "director" && g.state === "active" && !!selfInstance && g.from.instanceId !== selfInstance;
}

export const requestOn = (g: PaCommGrant): boolean => g.operations.includes("request");

/** Remote Director rows of a page that the switch applies to (none: the page says to have the assistant reach one first). */
export function remoteDirectorGrants(page: PaCommPage | null | undefined, selfInstance: string | null): PaCommGrant[] {
  return page ? page.items.filter((g) => requestSwitchable(g, selfInstance)) : [];
}

/**
 * What the Directors section says about 允许发送请求 when no row has the switch (review of bcab59035):
 * - `loading`: this host's instance id is not read yet (which rows are remote is not known);
 * - `restore`: a remote Director's contact exists but was revoked (恢复 it first, then turn it on);
 * - `none`: no remote Director contact at all (have the assistant reach one first);
 * - null: a remote row has the switch, or one is suspended (its row says 已暂停).
 * Rows the list does not show (expired, disabled, active past its expiry: directorGrantGone, as directorRows) count as
 * no row, so an active grant past its expiry leaves the guide, not an empty section.
 */
export type RequestGuide = "loading" | "restore" | "none" | null;
export function requestGuide(page: PaCommPage | null | undefined, selfInstance: string | null, now: number): RequestGuide {
  if (!page) return null;
  if (!selfInstance) return "loading";
  const remote = page.items.filter((g) => g.direction === "inbound" && g.from.kind === "director" && g.from.instanceId !== selfInstance && !directorGrantGone(g, now));
  if (remote.some((g) => g.state === "active" || g.state === "suspended")) return null;
  return remote.some((g) => g.state === "revoked") ? "restore" : "none";
}

export function directorRequestPatch(actionId: string, expectedRevision: number, grantId: string, enabled: boolean): PaCommPatch {
  return { actionId, expectedRevision, change: { kind: "setDirectorRequest", grantId, enabled } };
}

/**
 * One switch flip: the patch at the page's revision, or `notReady` when the revision is not read yet (nothing is sent;
 * the card says so). A new action id is drawn only for a patch that will be sent.
 */
export function directorRequestWrite(at: { revision: number } | null, grantId: string, enabled: boolean, newActionId: () => string): PaCommPatch | "notReady" {
  return at ? directorRequestPatch(newActionId(), at.revision, grantId, enabled) : "notReady";
}

/** What the owner sees after one 允许发送请求 write. */
export type RequestOutcome =
  /** Saved. `unchanged`: the host had it already (only meaningful when turning it on). */
  | { kind: "done"; enabled: boolean; unchanged: boolean }
  /** The answer did not arrive (or the assistant was unavailable) and a fresh read does not show it: the same request may be sent again. */
  | { kind: "unconfirmed"; patch: PaCommPatch; code: string | null }
  /** The list changed elsewhere (or the action id was used for a different body): read again, the owner decides. */
  | { kind: "reread"; code: "revision_conflict" | "action_conflict" }
  /** The host does not know the change (older cutex). */
  | { kind: "upgrade" }
  | { kind: "refused"; error: unknown };

/** A refusal cutex answered (an API error with a code), as opposed to an answer that never arrived. */
const answered = (e: unknown) => codeOf(e) !== null;

/**
 * Send one 允许发送请求 change: once more with the same body if the reply was lost; then, for an unanswered or
 * unavailable result, read the grant again (`reread`) to see whether it took. `reread` returns the grant or null.
 */
export async function sendDirectorRequest(send: (patch: PaCommPatch) => Promise<PaCommPatchResult>, patch: PaCommPatch, reread: () => Promise<PaCommGrant | null>): Promise<RequestOutcome> {
  if (patch.change.kind !== "setDirectorRequest") throw new Error("invalid_request: not a director request change");
  const { grantId, enabled } = patch.change;
  let failure: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await send(patch);
      return { kind: "done", enabled, unchanged: r.unchanged === true };
    } catch (e) {
      failure = e;
      if (answered(e)) break;
    }
  }
  const code = codeOf(failure);
  if (code === "revision_conflict" || code === "action_conflict") return { kind: "reread", code };
  if (code === "invalid_arguments") return { kind: "upgrade" };
  if (code !== null && code !== "assistant_unavailable") return { kind: "refused", error: failure };
  // No answer, or 503 assistant_unavailable: keep the request and check what the host has now.
  let now: PaCommGrant | null = null;
  try {
    now = await reread();
  } catch {
    now = null;
  }
  if (now && now.id === grantId && requestOn(now) === enabled) return { kind: "done", enabled, unchanged: false };
  return { kind: "unconfirmed", patch, code };
}

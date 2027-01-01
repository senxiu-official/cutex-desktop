// Mention grants v1 over one host's management API (cutex `/v2/mention-grants*`): each call checks its arguments,
// reads the answer through the grants validators, and turns a grant refusal into `{ ok: false, error }` (any other
// failure throws). The desktop's main process and the phone call the host through this.
import { CutexApiError } from "../errors";
import type { CutexClient } from "../client";
import {
  asGrant, asGrantIntent, asGrantPage, asGrantPreparation, asGrantPreview, asGrantReceipt, asGrantRevokeResult, asMentionGrantError,
  MENTION_GRANT_ERROR_CODES, type Grant, type GrantAgent, type GrantIntent, type GrantPage, type GrantPreparation, type GrantPreview,
  type GrantReceipt, type GrantResource, type GrantRevokeResult, type GrantState, type MentionGrantAnswer, type MentionGrantError,
} from "./grants";
import type { MentionGrantHostApi } from "./grantStore";

/**
 * A mention-grant refusal in a host error: the contract's camelCase code (MENTION_GRANT_ERROR_CODES), from cutex's
 * error envelope (`code` + `details.chipId / messageId`) or a flat body. null = some other failure.
 */
export function mentionGrantErrorOf(error: unknown): MentionGrantError | null {
  if (!(error instanceof CutexApiError)) return null;
  const details = (error.details && typeof error.details === "object" ? error.details : {}) as Record<string, unknown>;
  const codes = MENTION_GRANT_ERROR_CODES as readonly string[];
  const code = codes.includes(error.code) ? error.code : typeof details.code === "string" && codes.includes(details.code) ? details.code : null;
  if (!code) return null;
  return asMentionGrantError({ ...details, code, retryable: error.retryable || details.retryable === true }, error.status);
}

export interface MentionGrantsApi extends MentionGrantHostApi {
  mentionGrantList(query: { parentId?: string; state?: GrantState; cursor?: string }): Promise<MentionGrantAnswer<GrantPage>>;
  mentionGrantRevoke(grantId: string, body: { actionId: string; expectedRevision: number }): Promise<MentionGrantAnswer<GrantRevokeResult>>;
}

/** `client()`: the host's client, read per call (it may change; none = the call throws `host_unavailable`). */
export function mentionGrantsApi(client: () => Pick<CutexClient, "request"> | null | Promise<Pick<CutexClient, "request"> | null>): MentionGrantsApi {
  async function call<T>(method: "GET" | "POST", path: string, body: unknown, parse: (raw: unknown) => T | null): Promise<MentionGrantAnswer<T>> {
    try {
      const host = await client();
      if (!host) throw new Error("host_unavailable");
      const raw = await host.request<unknown>(method, path, body === undefined ? {} : { body });
      const value = parse(raw);
      if (!value) throw new Error("mention_grant_bad_answer");
      return { ok: true, value };
    } catch (error) {
      const refusal = mentionGrantErrorOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }
  let resolveTakesActionId: boolean | null = null;
  return {
    async mentionGrantResolve(body: { recipient: GrantAgent; resource: GrantResource; actionId?: string }): Promise<MentionGrantAnswer<GrantPreview>> {
      const probe = asGrantIntent({ chipId: "resolve", recipient: body?.recipient, resource: body?.resource, rights: body?.resource?.kind === "artifact" ? ["read"] : ["see"], duration: "untilRevoked" });
      if (!probe) throw new Error("bad mention grant locator");
      const plain = { recipient: probe.recipient, resource: probe.resource };
      // Optional actionId (cutex 2c932914: 1–128 chars, no spaces) ties the check to a later downgrade record. An older
      // host's resolve takes exactly { recipient, resource } (deny_unknown_fields → invalidIntent without a reasonCode):
      // then the same check again without it, and this host is not offered it again.
      const actionId = typeof body.actionId === "string" && /^\S{1,128}$/.test(body.actionId) && resolveTakesActionId !== false ? body.actionId : null;
      if (!actionId) return call("POST", "/v2/mention-grants/resolve", plain, asGrantPreview);
      const answer = await call("POST", "/v2/mention-grants/resolve", { ...plain, actionId }, asGrantPreview);
      if (!answer.ok && answer.error.code === "invalidIntent" && !answer.error.reasonCode) {
        resolveTakesActionId = false;
        return call("POST", "/v2/mention-grants/resolve", plain, asGrantPreview);
      }
      if (answer.ok) resolveTakesActionId = true;
      return answer;
    },
    mentionGrantPrepare(body: { clientMessageId: string; actionId: string; intent: GrantIntent }): Promise<MentionGrantAnswer<GrantPreparation>> {
      const intent = asGrantIntent(body?.intent);
      const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 128;
      if (!intent || !id(body.clientMessageId) || !id(body.actionId)) return Promise.reject(new Error("bad mention grant preparation"));
      // cutex r313 `Prepare` (mention_grants/peer.rs, deny_unknown_fields): exactly messageId / actionId / intent; anything
      // else is 400 invalidIntent. The intent already names both hosts by identity (the grantee is its recipient).
      return call("POST", "/v2/mention-grants/prepare", { messageId: body.clientMessageId, actionId: body.actionId, intent }, asGrantPreparation);
    },
    mentionGrantList(query: { parentId?: string; state?: GrantState; cursor?: string }): Promise<MentionGrantAnswer<GrantPage>> {
      const q = new URLSearchParams();
      const ok = (v: unknown, max: number) => typeof v === "string" && v.length > 0 && v.length <= max;
      if (query?.parentId !== undefined) { if (!ok(query.parentId, 200)) return Promise.reject(new Error("bad grant id")); q.set("parentId", query.parentId); }
      if (query?.state !== undefined) { if (!["pending", "active", "expired", "revoked"].includes(query.state)) return Promise.reject(new Error("bad grant state")); q.set("state", query.state); }
      if (query?.cursor !== undefined) { if (!ok(query.cursor, 1000)) return Promise.reject(new Error("bad cursor")); q.set("cursor", query.cursor); }
      const search = q.toString();
      return call("GET", `/v2/mention-grants${search ? `?${search}` : ""}`, undefined, asGrantPage);
    },
    mentionGrantGet(grantId: string): Promise<MentionGrantAnswer<Grant>> {
      if (typeof grantId !== "string" || !grantId || grantId.length > 200) return Promise.reject(new Error("bad grant id"));
      return call("GET", `/v2/mention-grants/${encodeURIComponent(grantId)}`, undefined, asGrant);
    },
    mentionGrantRevoke(grantId: string, body: { actionId: string; expectedRevision: number }): Promise<MentionGrantAnswer<GrantRevokeResult>> {
      if (typeof grantId !== "string" || !grantId || grantId.length > 200) return Promise.reject(new Error("bad grant id"));
      if (!body || typeof body.actionId !== "string" || !body.actionId || body.actionId.length > 128 || !Number.isSafeInteger(body.expectedRevision)) return Promise.reject(new Error("bad revoke"));
      return call("POST", `/v2/mention-grants/${encodeURIComponent(grantId)}/revoke`, { actionId: body.actionId, expectedRevision: body.expectedRevision }, asGrantRevokeResult);
    },
    mentionGrantSubmission(messageId: string, recipientSessionId?: string): Promise<MentionGrantAnswer<GrantReceipt>> {
      if (typeof messageId !== "string" || !messageId || messageId.length > 200) return Promise.reject(new Error("bad message id"));
      if (recipientSessionId !== undefined && (typeof recipientSessionId !== "string" || !recipientSessionId || recipientSessionId.length > 200))
        return Promise.reject(new Error("bad recipient session id"));
      const query = recipientSessionId ? "?sessionId=" + encodeURIComponent(recipientSessionId) : "";
      return call("GET", `/v2/mention-grants/submissions/${encodeURIComponent(messageId)}${query}`, undefined, asGrantReceipt)
        .catch((error): MentionGrantAnswer<GrantReceipt> => {
          // An unrecognised 404 loses its HTTP status if thrown across Electron IPC.
          if (recipientSessionId && error instanceof CutexApiError && error.status === 404)
            return { ok: false, error: { code: error.code, status: 404, retryable: false } };
          throw error;
        });
    },
  };
}

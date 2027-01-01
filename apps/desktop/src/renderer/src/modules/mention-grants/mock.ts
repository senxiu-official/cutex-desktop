// Mock cutex for mention grants v1 in the browser preview (`mention-grants-v1`, not under `?legacy`).
// - resolve: an agent in the recipient's project (or the recipient's own creator tree) is already visible → existing
//   rights; any other agent / artifact is ready with every right allowed. A resource on the workstation host is offline
//   under `?grants=offline`; `?grants=old` answers featureUnsupported; `?grants=denied` refuses contact rights
//   (allowed = see / read only); `?grants=viewed` answers existing = see for an agent outside the recipient's project;
//   `?grants=notfound` answers resourceNotFound for an artifact (one no connected host has).
// - prepare (a resource on another host): a preparation id; `?grants=peerdown` answers peerUnavailable.
// - list / get / revoke: a few seeded shares (an owner share with two Director re-shares, a 7-day message share, an
//   expired one, one revoked with the peer still syncing); revoke checks the revision like cutex (staleRevision).
// - submissions: a receipt for messages the preview sent with grants is the composer's own record (lib/mentionGrantStore);
//   the host answers grantNotFound for any other id.
import type { ModuleMock } from "../../dev/mockTypes";
import { type Grant, type GrantAgent, type GrantPreview, type GrantResource, type GrantRight, type MentionGrantAnswer, MENTION_GRANTS_FEATURE } from "@cutex-desktop/cutex-client/mentions";

const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const MODE = params.get("grants");
// An artifact of the artifacts module mock (its name reads from there).
const AF = "af-3f9a1c2e7b8d4e05a1c2d3e4f5a6b7c8";
const refuse = <T>(code: string, retryable = false, status = 409): MentionGrantAnswer<T> => ({ ok: false, error: { code, retryable, status } });

export const mock: ModuleMock = {
  features: { new: [MENTION_GRANTS_FEATURE] },
  api(core) {
    const sessions = () => core.projectRecords();
    const long = core.longLists;
    const projectOf = (sessionId: string): string | null => sessions().hostRows[sessionId]?.projectId ?? null;
    const iso = (offsetHours: number) => new Date(Date.now() + offsetHours * 3_600_000).toISOString();
    let grants: Grant[] | null = null;
    const seed = (): Grant[] => {
      if (grants) return grants;
      // Mentionable ids first when there are enough (`?mentions`): 改权限 mentions the agent again.
      const all = sessions().active.map(s => s.cutexSessionId), valid = all.filter(id => id.startsWith("cutex."));
      const active = valid.length >= 4 ? valid : all;
      const [a = "cutex.ag-astra", b = "cutex.ag-sol", c = "cutex.ag-vega", d = "cutex.ag-rigel"] = active;
      const agent = (sessionId: string): GrantAgent => ({ hostId: "local", sessionId });
      const owner = { kind: "owner" as const, hostId: "local" };
      const base = { depth: 0 as const, parentId: null, revision: 1, revokedAt: null, sync: "confirmed" as const, childCount: 0, originMessageId: "m-seed" };
      const root: Grant = { ...base, grantId: "mg-root-1", recipient: agent(a), resource: { kind: "artifact", hostId: "local", artifactId: AF, version: 4 }, rights: ["read"], issuer: owner, createdAt: iso(-26), expiresAt: null, state: "active", childCount: 2 };
      grants = [
        root,
        { ...base, grantId: "mg-child-1", parentId: root.grantId, depth: 1, recipient: agent(b), resource: root.resource, rights: ["read"], issuer: { kind: "agent", agent: agent(a), projectId: projectOf(a) ?? "p-1" }, createdAt: iso(-20), expiresAt: null, state: "active" },
        { ...base, grantId: "mg-child-2", parentId: root.grantId, depth: 1, recipient: agent(c), resource: root.resource, rights: ["read"], issuer: { kind: "agent", agent: agent(a), projectId: projectOf(a) ?? "p-1" }, createdAt: iso(-3), expiresAt: null, state: "active" },
        { ...base, grantId: "mg-msg-1", recipient: agent(b), resource: { kind: "agent", agent: agent(d) }, rights: ["see", "message"], issuer: owner, createdAt: iso(-5), expiresAt: iso(24 * 7 - 5), state: "active" },
        { ...base, grantId: "mg-old-1", recipient: agent(c), resource: { kind: "agent", agent: agent(a) }, rights: ["see"], issuer: owner, createdAt: iso(-24 * 40), expiresAt: iso(-24 * 10), state: "expired" },
        { ...base, grantId: "mg-revoked-1", revision: 2, recipient: agent(d), resource: { kind: "agent", agent: { hostId: "workstation", sessionId: c } }, rights: ["see", "message", "delegate"], issuer: owner, createdAt: iso(-48), expiresAt: iso(24 * 5), revokedAt: iso(-1), state: "revoked", sync: "pending" },
      ];
      // `?longLists=N` (MockCore.longLists): N root shares (most active, some expired / revoked) between the preview's
      // agents, over the past two months; the list pages by 100 like the host.
      const extra = long?.extra(grants.filter(g => g.parentId === null).length) ?? 0;
      for (let i = 0; i < extra; i++) {
        const pick = (k: number) => active[k % active.length] ?? a;
        const recipient = pick(i), other = pick(i + 1 + (i % 3));
        const hours = -long!.agoMs(i) / 3_600_000;
        const state = i % 11 === 7 ? "revoked" as const : i % 7 === 4 ? "expired" as const : "active" as const;
        const resource: GrantResource = i % 4 === 2 ? { kind: "artifact", hostId: "local", artifactId: AF, version: 1 + (i % 4) } : { kind: "agent", agent: agent(other) };
        const rights: GrantRight[] = resource.kind === "artifact" ? ["read"] : i % 3 === 0 ? ["see"] : i % 3 === 1 ? ["see", "message"] : ["see", "message", "delegate"];
        grants.push({ ...base, grantId: `mg-ll-${String(i).padStart(4, "0")}`, recipient: agent(recipient), resource, rights, issuer: owner, createdAt: iso(hours), expiresAt: state === "expired" ? iso(hours + 24) : i % 2 ? iso(hours + 24 * 90) : null, state, ...(state === "revoked" ? { revokedAt: iso(hours + 2), revision: 2 } : {}) });
      }
      return grants;
    };
    const resolve = (recipient: GrantAgent, resource: GrantResource): MentionGrantAnswer<GrantPreview> => {
      if (MODE === "old") return refuse("featureUnsupported");
      if (MODE === "notfound" && resource.kind === "artifact") return refuse("resourceNotFound");
      const remote = resource.kind === "agent" ? resource.agent.hostId !== recipient.hostId : resource.hostId !== recipient.hostId;
      const state: GrantPreview["state"] = remote && MODE === "offline" ? "offline" : "ready";
      let existing: GrantRight[] = [];
      if (resource.kind === "agent") {
        const same = !remote && projectOf(resource.agent.sessionId) !== null && projectOf(resource.agent.sessionId) === projectOf(recipient.sessionId);
        if (same) existing = ["see", "message", "delegate"];
        // `?grants=viewed`: an agent elsewhere was already shared as 「可查看」 (the owner's 12-15 report).
        else if (MODE === "viewed") existing = ["see"];
      }
      const allowed: GrantRight[] = resource.kind === "artifact" ? ["read"] : MODE === "denied" ? ["see"] : ["see", "message", "delegate"];
      const label = resource.kind === "agent" ? (sessions().active.find(s => s.cutexSessionId === resource.agent.sessionId)?.displayName ?? resource.agent.sessionId) : `${resource.artifactId.slice(0, 11)}… v${resource.version}`;
      return { ok: true, value: { recipient, resource, label, existingRights: existing, allowedRights: allowed, state, needsOwnerConnection: false } };
    };
    return {
      async mentionGrantResolve(body) {
        await new Promise(r => setTimeout(r, 250));
        return resolve(body.recipient, body.resource);
      },
      async mentionGrantPrepare(body) {
        await new Promise(r => setTimeout(r, 200));
        if (MODE === "peerdown") return refuse("peerUnavailable", true, 503);
        return { ok: true, value: { preparationId: `prep-${body.actionId}`, digest: "sha256:mock", expiresAt: iso(0.25) } };
      },
      async mentionGrantList(query) {
        const all = seed();
        const items = all.filter(g => (query.parentId ? g.parentId === query.parentId : g.parentId === null) && (!query.state || g.state === query.state));
        if (long && long.rows !== null) {
          const page = long.page([...items].sort((x, y) => y.createdAt.localeCompare(x.createdAt)), query.cursor);
          return { ok: true, value: { items: structuredClone(page.items), nextCursor: page.nextCursor } };
        }
        return { ok: true, value: { items: structuredClone(items), nextCursor: null } };
      },
      async mentionGrantGet(grantId) {
        const grant = seed().find(g => g.grantId === grantId);
        return grant ? { ok: true, value: structuredClone(grant) } : refuse("grantNotFound", false, 404);
      },
      async mentionGrantRevoke(grantId, body) {
        const all = seed();
        const grant = all.find(g => g.grantId === grantId);
        if (!grant) return refuse("grantNotFound", false, 404);
        if (grant.revision !== body.expectedRevision) return refuse("staleRevision");
        const now = new Date().toISOString();
        const cross = grant.resource.kind === "agent" ? grant.resource.agent.hostId !== grant.recipient.hostId : grant.resource.hostId !== grant.recipient.hostId;
        const revoke = (g: Grant) => Object.assign(g, { state: "revoked", revokedAt: now, revision: g.revision + 1, sync: cross ? "pending" : "confirmed" });
        revoke(grant);
        // Revoking a root ends its re-shares on this host at once; a child alone leaves its siblings.
        if (grant.parentId === null) for (const child of all.filter(g => g.parentId === grantId && g.state !== "revoked")) revoke(child);
        return { ok: true, value: { grant: structuredClone(grant), pendingPeers: cross ? 1 : 0 } };
      },
      async mentionGrantSubmission() {
        return refuse("grantNotFound", false, 404);
      },
    };
  },
};

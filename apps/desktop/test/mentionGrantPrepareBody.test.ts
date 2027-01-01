// Cross-host mention grants against cutex r313 (owner 2026-12-02: @example-director on EVA in a message to 岸宝 on remote failed
// with invalidIntent, and the chip showed a bare session id). r313's `Prepare` (mention_grants/peer.rs, deny_unknown_fields)
// takes exactly { messageId, actionId, intent }; a host that cannot name a remote resource answers its id as the label.
import { describe, expect, it, vi } from "vitest";
import { createMentionGrants, grantResourceKey, mentionGrantsApi, type GrantPreview, type MentionGrantHostApi } from "@cutex-desktop/cutex-client/mentions";
import { CutexApiError, CutexClient } from "@cutex-desktop/cutex-client";

const EVA = "host-eva-identity", REMOTE = "host-remote-identity";
const ALICE = { hostId: "local", sessionId: "cutex.alice" };
const KISHI = { hostId: "remote", sessionId: "cutex.kishi" };
const wireHost = (h: string) => (h === "local" ? EVA : h === "remote" ? REMOTE : null);

describe("request bodies (exactly what r313 deserializes)", () => {
  const intent = { chipId: "chip-1", recipient: { hostId: REMOTE, sessionId: "cutex.kishi" }, resource: { kind: "agent" as const, agent: { hostId: EVA, sessionId: "cutex.alice" } }, rights: ["see" as const], duration: "untilRevoked" as const };
  const client = () => {
    const request = vi.fn(async (_method: string, path: string) => path.endsWith("/prepare") ? { preparationId: "prep-1", digest: "sha256:x", expiresAt: new Date(Date.now() + 60_000).toISOString() }
      : path.endsWith("/resolve") ? { recipient: intent.recipient, resource: intent.resource, label: "example-director", existingRights: [], allowedRights: ["see"], state: "ready", needsOwnerConnection: false }
      : null);
    return { request, api: mentionGrantsApi(() => ({ request }) as never) };
  };

  it("prepare: { messageId, actionId, intent } only, the intent's host identities kept", async () => {
    const { request, api } = client();
    const answer = await api.mentionGrantPrepare({ clientMessageId: "msg-1", actionId: "msg-1:chip-1", intent });
    expect(answer.ok).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    const [method, path, options] = request.mock.calls[0]! as unknown as [string, string, { body: Record<string, unknown> }];
    expect([method, path]).toEqual(["POST", "/v2/mention-grants/prepare"]);
    expect(options.body).toEqual({ messageId: "msg-1", actionId: "msg-1:chip-1", intent });
    expect(Object.keys(options.body).sort()).toEqual(["actionId", "intent", "messageId"]);
    expect(Object.keys(options.body.intent as object).sort()).toEqual(["chipId", "duration", "recipient", "resource", "rights"]);
  });

  // Regression guard (843b6422e, owner 2026-12-03): the old clientMessageId / granteeHostId names must never come back
  // on the wire, even if a caller still passes them.
  it("prepare never sends clientMessageId or granteeHostId", async () => {
    const { request, api } = client();
    await api.mentionGrantPrepare({ clientMessageId: "msg-2", actionId: "msg-2:chip-1", intent, granteeHostId: REMOTE } as never);
    const body = (request.mock.calls[0] as unknown as [string, string, { body: Record<string, unknown> }])[2].body;
    expect(body).not.toHaveProperty("clientMessageId");
    expect(body).not.toHaveProperty("granteeHostId");
    expect(body.intent).not.toHaveProperty("granteeHostId");
    expect(body).toEqual({ messageId: "msg-2", actionId: "msg-2:chip-1", intent });
  });

  it("resolve: { recipient, resource } only (r313 resolve Request, deny_unknown_fields)", async () => {
    const { request, api } = client();
    await api.mentionGrantResolve({ recipient: intent.recipient, resource: intent.resource });
    expect((request.mock.calls[0] as unknown as [string, string, { body: unknown }])[2].body).toEqual({ recipient: intent.recipient, resource: intent.resource });
  });
});

describe("resolve actionId (cutex 2c932914, optional) and an older host", () => {
  const intent = { recipient: { hostId: REMOTE, sessionId: "cutex.kishi" }, resource: { kind: "agent" as const, agent: { hostId: EVA, sessionId: "cutex.alice" } } };
  const preview = { ...intent, label: "example-director", existingRights: [], allowedRights: ["see"], state: "ready", needsOwnerConnection: false };
  const refusal = (details: Record<string, unknown>) => new CutexApiError(400, "invalidIntent", "invalid", false, details);
  it("a host that takes it gets { recipient, resource, actionId }; without one the body is unchanged", async () => {
    const request = vi.fn(async () => preview);
    const api = mentionGrantsApi(() => ({ request }) as never);
    await api.mentionGrantResolve({ ...intent, actionId: "resolve-1" });
    await api.mentionGrantResolve(intent);
    expect((request.mock.calls[0] as unknown as [string, string, { body: unknown }])[2].body).toEqual({ ...intent, actionId: "resolve-1" });
    expect((request.mock.calls[1] as unknown as [string, string, { body: unknown }])[2].body).toEqual(intent);
  });
  it("an older host (invalidIntent, no reasonCode) is asked again without it, and not offered it again", async () => {
    const request = vi.fn(async (_m: string, _p: string, o: { body: Record<string, unknown> }) => { if ("actionId" in o.body) throw refusal({}); return preview; });
    const api = mentionGrantsApi(() => ({ request }) as never);
    expect((await api.mentionGrantResolve({ ...intent, actionId: "resolve-1" })).ok).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(await api.mentionGrantResolve({ ...intent, actionId: "resolve-2" })).toMatchObject({ ok: true });
    expect(request).toHaveBeenCalledTimes(3);
    expect((request.mock.calls[2] as unknown as [string, string, { body: unknown }])[2].body).toEqual(intent);
  });
  it("a newer host's invalidIntent keeps its reasonCode and is not retried", async () => {
    const request = vi.fn(async () => { throw refusal({ reasonCode: "targetHostMismatch" }); });
    const api = mentionGrantsApi(() => ({ request }) as never);
    expect(await api.mentionGrantResolve({ ...intent, actionId: "resolve-1" })).toEqual({ ok: false, error: { code: "invalidIntent", retryable: false, status: 400, reasonCode: "targetHostMismatch" } });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

it.each(["grantNotFound", "input_not_found", "http_404"])("retains HTTP 404 across IPC to stop a scoped receipt read for %s", async code => {
  const request = vi.fn().mockRejectedValue(new CutexApiError(404, code, "no submission"));
  const grants = createMentionGrants({ api: () => mentionGrantsApi(() => ({ request }) as never) });
  await expect(grants.readReceipt("local", "m", "s")).resolves.toBe("notFound");
  expect(request).toHaveBeenCalledTimes(1);
});

it("accepts only sessionId on the submission route, including an escaped session id", async () => {
  const sessionId = "cutex.a+b&x=1";
  const receipt = { messageId: "m", state: "accepted", grantIds: ["grant-1"] };
  const fetch = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(url));
    expect(init?.method).toBe("GET");
    expect(pathname).toBe("/v2/mention-grants/submissions/m");
    // The host removes sessionId, then refuses any remaining query fields.
    const session = searchParams.get("sessionId");
    searchParams.delete("sessionId");
    if (session !== sessionId || searchParams.toString()) return Response.json({ code: "invalidIntent" }, { status: 400 });
    return Response.json(receipt);
  });
  const client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, { fetch });
  const api = mentionGrantsApi(() => client);
  await expect(api.mentionGrantSubmission("m", sessionId)).resolves.toMatchObject({ ok: true, value: receipt });
  expect(fetch).toHaveBeenCalledOnce();
});

it("looks up pending grants in the recipient session until the matching receipt is terminal", async () => {
  const pending = { messageId: "m", state: "pending" as const, grantIds: [] };
  const request = vi.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce({ ...pending, messageId: "other", state: "failed" })
    .mockResolvedValueOnce({ ...pending, state: "accepted", grantIds: ["grant-1"] }).mockResolvedValueOnce(null);
  const grants = createMentionGrants({ api: () => mentionGrantsApi(() => ({ request }) as never) });
  grants.noteSent({ hostId: "local", messageId: "m", recipientSessionId: "s/1", receipt: pending, items: [] });
  const read = () => grants.readReceipt("local", "m", "s/1");
  const receipt = () => grants.store.getState().sent["local\nm"]?.receipt;
  await Promise.all([read(), read()]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("GET", "/v2/mention-grants/submissions/m?sessionId=s%2F1", {});
  expect(receipt()).toEqual(pending);
  await read();
  expect(receipt()).toEqual(pending);
  await read();
  expect(receipt()).toMatchObject({ state: "accepted", grantIds: ["grant-1"] });
});

describe("store: a cross-host send and the chip's name", () => {
  const setup = (label: string) => {
    const resolve = vi.fn(async (body: Parameters<MentionGrantHostApi["mentionGrantResolve"]>[0]) => ({ ok: true as const, value: { recipient: body.recipient, resource: body.resource, label, existingRights: [], allowedRights: ["see", "message", "delegate"], state: "ready", needsOwnerConnection: false } as GrantPreview }));
    const prepare = vi.fn(async (body: Parameters<MentionGrantHostApi["mentionGrantPrepare"]>[0]) => ({ ok: true as const, value: { preparationId: `prep-${body.actionId}`, digest: "sha256:x", expiresAt: new Date(Date.now() + 60_000).toISOString() } }));
    const api = () => ({ mentionGrantResolve: resolve, mentionGrantPrepare: prepare, mentionGrantSubmission: vi.fn(), mentionGrantGet: vi.fn() }) as unknown as MentionGrantHostApi;
    const grants = createMentionGrants({ api, wireHost, newId: () => "msg-1" });
    return { grants, resolve, prepare };
  };
  const key = grantResourceKey({ kind: "agent", agent: ALICE });

  it("a chip's checks carry one actionId, kept across re-checks", async () => {
    const { grants, resolve } = setup("example-director");
    grants.addChip("d", KISHI, { kind: "agent", agent: ALICE }, "example-director");
    await vi.waitFor(() => expect(grants.store.getState().drafts.d?.[key]?.check.state).not.toBe("checking"));
    const first = resolve.mock.calls[0]![0].actionId;
    expect(first).toMatch(/^resolve-\S+$/);
    expect(grants.store.getState().drafts.d?.[key]?.actionId).toBe(first);
    await grants.checkChip("d", KISHI, key);
    expect(resolve.mock.calls.at(-1)![0].actionId).toBe(first);
  });

  it("a bare id from the recipient's host keeps the name shown when it was picked", async () => {
    const { grants } = setup("cutex.alice");
    grants.addChip("d", KISHI, { kind: "agent", agent: ALICE }, "example-director");
    await vi.waitFor(() => expect(grants.store.getState().drafts.d?.[key]?.check.state).not.toBe("checking"));
    expect(grants.store.getState().labels[key]).toBe("example-director");
    const check = grants.store.getState().drafts.d?.[key]?.check as { label?: string };
    if (check && "label" in check) expect(check.label).toBe("example-director");
  });

  it("a real name from the host replaces it; with no name known, the id is what there is", async () => {
    const named = setup("Alice (EVA)");
    named.grants.addChip("d", KISHI, { kind: "agent", agent: ALICE }, "example-director");
    await vi.waitFor(() => expect(named.grants.store.getState().labels[key]).toBe("Alice (EVA)"));
    const bare = setup("cutex.alice");
    bare.grants.addChip("d", KISHI, { kind: "agent", agent: ALICE });
    await vi.waitFor(() => expect(bare.grants.store.getState().labels[key]).toBe("cutex.alice"));
  });

  it("sending: the resource's host prepares with the hosts' identities, no extra fields", async () => {
    const { grants, prepare } = setup("example-director");
    grants.addChip("d", KISHI, { kind: "agent", agent: ALICE }, "example-director");
    grants.setChipLevel("d", KISHI, key, "message");
    await vi.waitFor(() => expect(grants.store.getState().drafts.d?.[key]?.check.state).not.toBe("checking"));
    const plan = await grants.planGrantSend("d", KISHI, new Set([key]));
    expect(plan.kind).toBe("ready");
    expect(prepare).toHaveBeenCalledTimes(1);
    const body = prepare.mock.calls[0]![0];
    expect(Object.keys(body).sort()).toEqual(["actionId", "clientMessageId", "intent"]);
    expect(body.intent.recipient).toEqual({ hostId: REMOTE, sessionId: "cutex.kishi" });
    expect(body.intent.resource).toEqual({ kind: "agent", agent: { hostId: EVA, sessionId: "cutex.alice" } });
  });
});

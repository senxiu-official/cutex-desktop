import { describe, expect, it, vi } from "vitest";
import { CutexClient } from "../src/index";

const text = [{ type: "text", text: "once" }];
const options = { clientUserMessageId: "m", ingress: true, allowHeld: true, startIfOffline: true };
const receipt = { disposition: "received", durable: true, clientUserMessageId: "m", inputId: "m",
  sequence: 7, appServerAccepted: false, turnId: null, nativeRequestId: null, queue: null };
function fixture(result: unknown, status = 200) {
  const bodies: any[] = [];
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json(status === 200 ? { requestId: bodies.at(-1).requestId, cutexSessionId: "s", cutex: { method: bodies.at(-1).method, result } } : { error: { source: "cutex", code: result, message: "refused", retryable: true } }, { status });
  });
  return { bodies, fetch, client: new CutexClient({ baseUrl: "http://private.invalid", token: null }, { fetch }) };
}

describe("owner-ingress-all-v1", () => {
  const all = { ...options, ingressAll: true };
  it.each(["auto", "queue", "interrupt"] as const)("preserves rich %s input and the original options without leaking negotiation flags", async strategy => {
    const { client, bodies, fetch } = fixture(receipt);
    const input = [...text, { type: "localImage", path: "/uploads/a" }, { type: "image", url: "data:image/png;base64,AA==" },
      { type: "mention", name: "a", path: "a" }, { type: "skill", name: "s", path: "s" }];
    const mentionGrants = { version: 1 as const, items: [{ id: "grant" }] };
    expect(await client.submitInput("s", input, strategy, { ...all, mentionGrants })).toEqual(receipt);
    expect(bodies[0].params).toMatchObject({ ...options, input, strategy, mentionGrants });
    expect(bodies[0].params).not.toHaveProperty("ingressAll");
    expect(new Headers(fetch.mock.calls[0]![1]?.headers).has("X-Cutex-Interrupt-Receipt")).toBe(false);
  });
  it("never retries the expanded submit even after a capacity error", async () => {
    const { client, bodies } = fixture("idempotency_capacity_exceeded", 503);
    await expect(client.submitInput("s", text, "auto", all)).rejects.toThrow();
    expect(bodies).toHaveLength(1);
  });
  it.each(["requestId", "cutexSessionId", "method"])("rejects a mismatched %s on the envelope", async field => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { requestId, method } = JSON.parse(String(init?.body));
      return Response.json({ requestId, cutexSessionId: "s", [field]: "other", cutex: { method: field === "method" ? "other" : method, result: receipt } });
    });
    const client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, { fetch });
    await expect(client.submitInput("s", text, "auto", all)).rejects.toThrow("request_outcome_unknown");
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("uses a single interrupt envelope id and queries it separately without ingress params", async () => {
    const command = { requestId: "req", sequence: 17, durable: true, disposition: "received", appServerAccepted: false };
    const { client, bodies } = fixture(command);
    const params = { expectedTurnId: "t1", expectedRuntimeGeneration: 2, expectedRev: 7, inputId: "old" };
    expect(await client.inputInterruptIngress("s", params, "req")).toEqual(command);
    expect(bodies).toEqual([{ requestId: "req", method: "cutex/input/interruptSend", params }]);
    const status = fixture({ requestId: "req", sequence: 17, state: "dispatching", outcome: null });
    expect(await status.client.inputInterruptStatus("s", "req")).toMatchObject({ state: "dispatching" });
    expect(status.bodies[0]).toEqual({ requestId: expect.any(String), method: "cutex/input/get", params: { interruptRequestId: "req" } });
    expect(status.bodies[0].requestId).not.toBe("req");
    for (const bad of [{ requestId: "other" }, { sequence: 0 }, { sequence: 2.5 }, { durable: false }, { appServerAccepted: true }]) {
      const malformed = fixture({ ...command, ...bad });
      await expect(malformed.client.inputInterruptIngress("s", params, "req")).rejects.toThrow("request_outcome_unknown");
      expect(malformed.bodies).toHaveLength(1);
    }
  });
  it("keeps ordinary URLs and file attachments out of ingress", async () => {
    const { client, bodies } = fixture({ disposition: "queued" });
    await client.submitInput("s", [...text, { type: "image", url: "https://invalid.invalid/a" }], "auto", all);
    await client.submitInput("s", text, "auto", { ...all, fileAttachments: [{ fileId: "file" }] });
    expect(bodies).toHaveLength(2);
    for (const body of bodies) expect(body.params).not.toHaveProperty("ingress");
    expect(bodies[1].params.fileAttachments).toEqual([{ fileId: "file" }]);
  });
  it("requires an explicit appServerAccepted=false and HTTP 200", async () => {
    const { client } = fixture({ ...receipt, appServerAccepted: undefined });
    await expect(client.submitInput("s", text, "auto", all)).rejects.toThrow("request_outcome_unknown");
    const fetch = vi.fn(async () => Response.json({ cutex: { result: receipt } }, { status: 202 }));
    const pending = new CutexClient({ baseUrl: "http://private.invalid", token: null }, { fetch });
    await expect(pending.submitInput("s", text, "auto", all)).rejects.toThrow("request_outcome_unknown");
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("owner-ingress-v1", () => {
  it.each(["auto", "queue"] as const)("opts in only on ordinary %s and preserves the original identity on replay", async strategy => {
    const { client, bodies } = fixture(receipt);
    for (let i = 0; i < 2; i++) expect(await client.submitInput("s", text, strategy, options)).toEqual(receipt);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ method: "cutex/userInput/submit", params: { ...options, strategy, input: text } });
    expect(bodies[1].params).toEqual(bodies[0].params);
    expect(bodies[1].requestId).not.toBe(bodies[0].requestId);
  });
  it.each([
    ["interrupt", text, {}], ["queue", [], {}], ["auto", [...text, { type: "image" }], {}],
    ["auto", text, { startIfOffline: "true" }], ["auto", text, { joinDelegation: {} }], ["auto", text, { expectedTurnId: "t" }],
    ["auto", text, { interruptSend: {} }], ["auto", text, { mentionGrants: { version: 1, items: [] } }],
    ["auto", text, { fileAttachments: [{ fileId: "file" }] }], ["auto", text, { ingress: false }],
  ] as const)("keeps other routes unchanged (%s %j %j)", async (strategy, input, extra) => {
    const { client, bodies } = fixture({ disposition: "queued" });
    await client.submitInput("s", [...input], strategy, { ...options, ...extra } as never);
    expect(bodies[0].params).not.toHaveProperty("ingress");
    expect(bodies[0].params.allowHeld).toBe(true);
  });
  it.each([
    { durable: false }, { durable: 1 }, { disposition: "started" }, { disposition: "other" },
    { clientUserMessageId: "x" }, { clientUserMessageId: undefined }, { inputId: undefined }, { inputId: "x" },
    { input: { kind: "owner", cutexSessionId: "other", inputId: "m" } }, { input: { kind: "owner", cutexSessionId: "s", inputId: "other" } },
    { input: { kind: "owner", cutexSessionId: "s", inputId: "m" } },
    { appServerAccepted: true }, { turnId: "t" }, { queue: {} },
    ...[undefined, null, 0, -1, 1.2, "1", Number.MAX_SAFE_INTEGER + 1].map(sequence => ({ sequence })),
  ])("rejects an ambiguous receipt exactly once (%j)", async patch => {
    const { client, bodies } = fixture({ ...receipt, ...patch });
    await expect(client.submitInput("s", text, "auto", options)).rejects.toThrow("request_outcome_unknown");
    expect(bodies).toHaveLength(1);
  });
  it.each([{ disposition: "future" }, { disposition: "deduplicated", clientUserMessageId: "wrong" }])("does not consume an unrecognized fallback %j", async result => {
    const { client, bodies } = fixture(result);
    await expect(client.submitInput("s", text, "auto", options)).rejects.toThrow("request_outcome_unknown");
    expect(bodies).toHaveLength(1);
  });
  it.each(["started", "held", "queued", "steered", "deduplicated"])("keeps a host's ordinary %s fallback", async disposition => {
    const result = { disposition, clientUserMessageId: "m" };
    const { client, bodies } = fixture(result);
    await expect(client.submitInput("s", text, "auto", options)).resolves.toEqual(result);
    expect(bodies).toHaveLength(1);
  });
  it("rejects an unsolicited receipt and never falls back to another POST", async () => {
    const { client, bodies } = fixture(receipt);
    await expect(client.submitInput("s", text, "auto", { clientUserMessageId: "m" })).rejects.toThrow("request_outcome_unknown");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].params).not.toHaveProperty("ingress");
  });
  it.each([[409, "idempotency_conflict"], [503, "owner_input_backlog_full"], [503, "request_outcome_unknown"], [503, "event_persistence_unavailable"]] as const)("preserves %s %s without resubmitting", async (status, code) => {
    const { client, bodies } = fixture(code, status);
    await expect(client.submitInput("s", text, "auto", options)).rejects.toMatchObject({ code });
    expect(bodies).toHaveLength(1);
  });
  it.each(["request_outcome_unknown", "outcome_unknown", "user_input_outcome_unknown", "request_in_progress"])("does not retry legacy %s even with retryable:true", async code => {
    const { client, bodies } = fixture(code, 503);
    await expect(client.submitInput("s", text, "auto", { clientUserMessageId: "m", allowHeld: true })).rejects.toMatchObject({ code });
    expect(bodies).toHaveLength(1);
  });
  it("reuses both identities only after a definite pre-write capacity refusal", async () => {
    const bodies: any[] = [];
    const client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, {
      capacityRetryDelaysMs: [0],
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return bodies.length === 1
          ? Response.json({ error: { code: "idempotency_capacity_exceeded", retryable: true } }, { status: 503 })
          : Response.json({ cutex: { result: receipt } });
      },
    });
    expect(await client.submitInput("s", text, "auto", options)).toEqual(receipt);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toEqual(bodies[1]);
  });
  it("accepts the r328 allowHeld compatibility response with no ingress opt-in", async () => {
    const held = { disposition: "held", heldBy: "ownerIngress", clientUserMessageId: "m", appServerAccepted: false,
      heldSince: "2026-12-27T01:02:03Z", heldUntil: "2026-12-27T01:03:03Z" };
    const { client, bodies } = fixture(held);
    expect(await client.submitInput("s", text, "auto", { clientUserMessageId: "m", allowHeld: true, startIfOffline: true })).toEqual(held);
    expect(bodies[0].params).toMatchObject({ allowHeld: true, startIfOffline: true });
    expect(bodies[0].params).not.toHaveProperty("ingress");
  });
});

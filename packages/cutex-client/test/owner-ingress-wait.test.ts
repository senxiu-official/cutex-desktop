import { describe, expect, it, vi } from "vitest";
import { CutexApiError, CutexClient, CutexUnreachableError } from "../src/index";

const text = [{ type: "text", text: "original" }];
const id = "original-id";
const wait = { reason: "ownerIngress", retryAfterMs: 250 };
const result = { disposition: "started", clientUserMessageId: id, turnId: "t" };
function refusal(requestId: string, details: unknown, retryable = true, code = "user_input_in_progress") {
  return Response.json({ contractVersion: 2, requestId, error: { source: "cutex", code,
    message: "earlier owner input of this session is still being admitted", retryable, details } }, { status: 202 });
}
function fixture(reply: (requestId: string, attempt: number) => Response, delays = [10, 500]) {
  const bodies: any[] = [];
  const sleep = vi.fn(async (_ms: number) => {});
  const client = new CutexClient({ baseUrl: "http://private.invalid", token: null }, {
    capacityRetryDelaysMs: delays, sleep, fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      return reply(body.requestId, bodies.length);
    },
  });
  return { client, bodies, sleep };
}

describe("owner ingress HTTP 202 / 503 admission wait", () => {
  it.each(["attachment", "interrupt", "mention"])("retries the unchanged %s only after a definite pre-dispatch refusal", async mode => {
    const { client, bodies, sleep } = fixture((requestId, attempt) => attempt === 1
      ? refusal(requestId, wait) : Response.json({ contractVersion: 2, requestId, cutex: { result } }));
    const extra = mode === "attachment" ? { fileAttachments: [{ fileId: "file" }] }
      : mode === "mention" ? { mentionGrants: { version: 1 as const, items: [{ chipId: "chip" }] } } : {};
    const strategy = mode === "interrupt" ? "interrupt" : "auto";
    await expect(client.submitInput("s", text, strategy, { ...extra, clientUserMessageId: id, ingress: true })).resolves.toEqual(result);
    expect(bodies).toHaveLength(2);
    expect(bodies[0].params).toMatchObject({ ...extra, input: text, clientUserMessageId: id, strategy });
    expect(bodies[0].params).not.toHaveProperty("ingress");
    expect(bodies[1]).toEqual(bodies[0]);
    expect(sleep.mock.calls).toEqual([[250]]);
  });
  it("retains status, code, retryability and server hint after exhausting a bounded budget", async () => {
    const { client, bodies, sleep } = fixture(requestId => refusal(requestId, wait));
    const error = await client.submitInput("s", text, "interrupt", { clientUserMessageId: id }).catch(e => e);
    expect(error).toBeInstanceOf(CutexApiError);
    expect(error).toMatchObject({ status: 202, code: "user_input_in_progress", retryable: true, retryAfterMs: 250, details: wait });
    expect(bodies).toEqual([bodies[0], bodies[0], bodies[0]]);
    expect(sleep.mock.calls).toEqual([[250], [500]]);
  });
  it.each([undefined, { delivery: "unknown", retryAfterMs: 250 }, { reason: "other" },
    { ...wait, delivery: "sending" }, { ...wait, nativeError: {} }, { ...wait, resyncRequired: true }, { ...wait, outcomeUnknown: true }])("never repeats an unresolved 202 (%j)", async details => {
    const { client, bodies, sleep } = fixture(requestId => refusal(requestId, details));
    await expect(client.submitInput("s", text, "interrupt")).rejects.toMatchObject({ code: "user_input_in_progress", status: 202 });
    expect(bodies).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });
  it("does not let transport retries replay an unresolved write on an overload status", async () => {
    const { client, bodies } = fixture(() => Response.json({ error: { code: "user_input_in_progress",
      message: "pending", retryable: true, details: { delivery: "sending" } } }, { status: 503 }));
    await expect(client.submitInput("s", text, "interrupt")).rejects.toMatchObject({ status: 503, code: "user_input_in_progress" });
    expect(bodies).toHaveLength(1);
  });
  it.each([undefined, { ...wait, delivery: "sending" }, { ...wait, outcomeUnknown: true }, { ...wait, originalCode: "other" }])("does not replay an ambiguous ingress 503 (%j)", async details => {
    const { client, bodies, sleep } = fixture(() => Response.json({ error: { code: "owner_input_backlog_pending",
      message: "pending", retryable: true, details } }, { status: 503 }));
    await expect(client.submitInput("s", text, "interrupt")).rejects.toMatchObject({ status: 503, ownerIngressBlocked: false });
    expect(bodies).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });
  it("shares one same-ID retry budget between 202 and 503 ingress waits", async () => {
    const { client, bodies, sleep } = fixture((requestId, attempt) => attempt === 2 ? refusal(requestId, wait)
      : Response.json({ requestId, error: { code: "owner_input_backlog_pending", message: "pending", retryable: true,
        details: { ...wait, retryAfterMs: 500 } } }, { status: 503 }));
    await expect(client.submitInput("s", text, "interrupt", { clientUserMessageId: id })).rejects
      .toMatchObject({ code: "owner_input_backlog_pending", status: 503, ownerIngressBlocked: true });
    expect(bodies).toEqual([bodies[0], bodies[0], bodies[0]]);
    expect(sleep.mock.calls).toEqual([[500], [500]]);
  });
  it("preserves non-retryable and unrelated error envelopes and successful 202 responses", async () => {
    for (const [code, retryable] of [["user_input_in_progress", false], ["request_outcome_unknown", true]] as const) {
      const { client, bodies } = fixture(requestId => refusal(requestId, wait, retryable, code));
      await expect(client.submitInput("s", text, "interrupt")).rejects.toMatchObject({ code, retryable, status: 202 });
      expect(bodies).toHaveLength(1);
    }
    const { client } = fixture(requestId => Response.json({ requestId, cutex: { result } }, { status: 202 }));
    await expect(client.submitInput("s", text, "interrupt")).resolves.toEqual(result);
  });
  it("stops after a transport loss on the retry and never retries another method", async () => {
    const { client, bodies } = fixture((requestId, n) => { if (n === 1) return refusal(requestId, wait); throw new Error("connection lost"); });
    await expect(client.submitInput("s", text, "interrupt")).rejects.toBeInstanceOf(CutexUnreachableError);
    expect(bodies).toHaveLength(2);
    const other = fixture(requestId => refusal(requestId, wait));
    await expect(other.client.cutex("s", "cutex/input/get", { inputIds: [id] })).rejects.toMatchObject({ status: 202, code: "user_input_in_progress" });
    expect(other.bodies).toHaveLength(1);
  });
});

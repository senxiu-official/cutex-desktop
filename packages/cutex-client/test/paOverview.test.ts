import { expect, it, vi } from "vitest";
import { CutexClient, personalAssistantsApi } from "../src/index";

const empty = { items: [], nextCursor: null };
const req = { id: "r1", assistantId: "pa:1", state: "queued", revision: 1 };
const at = "2026-11-29T13:12:00Z";
const data = {
  homeInstanceId: "home", date: "2026-11-29", timezone: "Asia/Shanghai",
  awaitingOwner: empty, inProgress: { items: [req], nextCursor: "9007199254740993" },
  agenda: { items: [{ assistantId: "pa:1", id: "a", kind: "event", at, until: null, text: "Meet" }], nextCursor: "opaque" },
  brief: { items: [{ assistantId: "pa:1", brief: { revision: 2, times: [], timezone: null, latest: { text: "Hello", at, sources: [] } } }], nextCursor: null },
};
function apiFor(body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(body));
  return { api: personalAssistantsApi(new CutexClient({ baseUrl: "http://fixture.test", token: "test" }, { fetch })), fetch };
}
it("reads the r305 overview with four independent opaque cursors", async () => {
  const { api, fetch } = apiFor(data);
  const query = { assistantId: "pa:1", date: data.date, timezone: data.timezone, limit: 7, inProgressCursor: "9007199254740993", awaitingOwnerCursor: "2", agendaCursor: "a_b", briefCursor: "pa:0" };
  const result = await api.paOverview(query);
  expect(result).toMatchObject(data);
  expect(result.inProgress.items[0]?.director).toEqual({ sessionId: null, epoch: 0 });
  const [url, init] = fetch.mock.calls[0]!;
  expect(init?.method).toBe("GET");
  expect(new URL(String(url)).pathname).toBe("/v2/personal-assistants/overview");
  expect(Object.fromEntries(new URL(String(url)).searchParams)).toEqual({ ...query, limit: "7" });
});
it("rejects malformed replies and invalid outgoing parameters", async () => {
  const { api, fetch } = apiFor({ ...data, agenda: { ...data.agenda, nextCursor: 7 } });
  await expect(api.paOverview({ limit: 101 })).rejects.toThrow();
  await expect(api.paOverview({ assistantId: ".." })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  await expect(api.paOverview()).rejects.toThrow();
});

it("round-trips request cursors unchanged and checks the r305 byte limits for agenda and brief", async () => {
  const token = "0".repeat(30) + "1";
  const { api, fetch } = apiFor({ ...data, awaitingOwner: { ...empty, nextCursor: token } });
  const query = { awaitingOwnerCursor: token, inProgressCursor: token, agendaCursor: "a".repeat(800), briefCursor: "é".repeat(80) };
  expect((await api.paOverview(query)).awaitingOwner.nextCursor).toBe(token);
  expect(Object.fromEntries(new URL(String(fetch.mock.calls[0]![0])).searchParams)).toEqual(query);
  await expect(api.paOverview({ agendaCursor: query.agendaCursor + "a" })).rejects.toThrow();
  await expect(api.paOverview({ briefCursor: query.briefCursor + "a" })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});

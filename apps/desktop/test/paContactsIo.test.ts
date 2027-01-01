// 联络 grant list reads within cutex's page cap (1..=100; r315 refused the old 200 with invalid_page) and joins pages.
import { beforeEach, describe, expect, it, vi } from "vitest";

const paCommunications = vi.fn();
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ paCommunications }) }));

import { MAX_PAGES, PAGE_LIMIT, readCommunications } from "../src/renderer/src/modules/personal-assistants/contactsIo";

const grant = (i: number) => ({ grantId: `g${i}` });

/** A host holding `total` grants that refuses a limit outside 1..=100 like cutex does. */
function host(total: number, revision = 7) {
  paCommunications.mockImplementation(async (_id: string, q: { cursor?: string; limit: number }) => {
    if (!(q.limit >= 1 && q.limit <= 100)) throw Object.assign(new Error("invalid_page: limit"), { code: "invalid_page" });
    const start = q.cursor ? Number(q.cursor) : 0;
    const end = Math.min(total, start + q.limit);
    return { revision, items: Array.from({ length: end - start }, (_, k) => grant(start + k)), nextCursor: end < total ? String(end) : null };
  });
}

describe("readCommunications paging", () => {
  beforeEach(() => {
    paCommunications.mockReset();
  });

  it("asks for at most cutex's cap of 100 per page", () => {
    expect(PAGE_LIMIT).toBe(100);
  });

  it("reads past 100 grants to the end, page by page", async () => {
    host(250);
    const page = await readCommunications("h", "a");
    expect(page.items).toHaveLength(250);
    expect(page.items[249]).toEqual(grant(249));
    expect(page.nextCursor).toBeNull();
    expect(paCommunications).toHaveBeenCalledTimes(3);
    for (const [, q] of paCommunications.mock.calls) expect(q.limit).toBe(100);
  });

  it("stops after MAX_PAGES and keeps the cursor for the rest", async () => {
    host(PAGE_LIMIT * MAX_PAGES + 5);
    const page = await readCommunications("h", "a");
    expect(page.items).toHaveLength(PAGE_LIMIT * MAX_PAGES);
    expect(page.nextCursor).toBe(String(PAGE_LIMIT * MAX_PAGES));
  });
});

describe("readCommunications @-granted member paging (r337 mentionWakeNextCursor)", () => {
  beforeEach(() => {
    paCommunications.mockReset();
  });
  const member = (i: number) => ({ grantId: `m${i}`, senderHostId: "h", senderSessionId: `s${i}`, wake: { mode: "never" } });

  it("follows mentionWakeCursor apart from the grants' cursor and joins the members", async () => {
    paCommunications.mockImplementation(async (_id: string, q: { cursor?: string; mentionWakeCursor?: string; limit: number }) => {
      const start = q.mentionWakeCursor ? Number(q.mentionWakeCursor) : 0;
      const end = Math.min(230, start + q.limit);
      return { revision: 3, items: q.cursor ? [] : [grant(0)], nextCursor: null, mentionWake: Array.from({ length: end - start }, (_, k) => member(start + k)), mentionWakeNextCursor: end < 230 ? String(end) : null };
    });
    const page = await readCommunications("h", "a");
    expect(page.items).toEqual([grant(0)]);
    expect(page.mentionWake).toHaveLength(230);
    expect(page.mentionWake![229]).toEqual(member(229));
    expect(page.mentionWakeNextCursor).toBeNull();
    expect(paCommunications.mock.calls.map(([, q]) => q.mentionWakeCursor ?? null)).toEqual([null, "100", "200"]);
    for (const [, q] of paCommunications.mock.calls) expect(q.cursor).toBeUndefined();
  });

  it("a host without member paging: the members as sent", async () => {
    paCommunications.mockResolvedValue({ revision: 1, items: [], nextCursor: null, mentionWake: [member(1)] });
    const page = await readCommunications("h", "a");
    expect(page.mentionWake).toEqual([member(1)]);
    expect(paCommunications).toHaveBeenCalledTimes(1);
  });
});

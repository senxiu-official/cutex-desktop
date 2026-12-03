// @vitest-environment jsdom
// PA calendar subscription (owner 2026-12-02; cutex docs/management/pa-calendar-subscription.md, `pa-calendar-subscription`):
// the ICS link is write-only (sent once through main, never read back, cleared from the page), the card names the feed's
// server only, shows last sync / events / skipped / the latest error in plain words, 立即同步 and click-twice 移除订阅; a
// lost answer is not resent (the status is read again); 今日 shows none of it on a host without the feature.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { personalAssistantsApi } from "../src/main/personalAssistantsApi";
import { paCalendarLink, paCalendarLinkProblem, paCalendarSubscriptionBody, readPaCalendarSubscription, type PaCalendarSubscription } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key) }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = { paCalendarSubscription: vi.fn(), paCalendarSubscriptionSet: vi.fn(), paCalendarSubscriptionSync: vi.fn(), paCalendarSubscriptionRemove: vi.fn() };
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => api }));

const NONE: PaCalendarSubscription = { configured: false, sourceName: null, host: null, fingerprint: null, syncPending: false, revision: 0, lastAttemptAt: null, lastSuccessAt: null, nextSyncAt: null, lastError: null, eventCount: 0, skippedCount: 0 };
const SYNCED: PaCalendarSubscription = { ...NONE, configured: true, sourceName: "ANU Outlook", host: "outlook.office365.com", fingerprint: "4455aabb", revision: 1, lastAttemptAt: "2026-12-02T01:00:00Z", lastSuccessAt: "2026-12-02T01:00:00Z", nextSyncAt: "2026-12-02T01:15:00Z", eventCount: 12, skippedCount: 1 };
const LINK = "https://outlook.office365.com/owa/calendar/0123abcd@calendar@example.test/SECRETTOKEN987/calendar.ics";

describe("the link and the wire", () => {
  it("https or webcal (sent as https); not http, credentials or whitespace", () => {
    expect(paCalendarLinkProblem(LINK)).toBeNull();
    expect(paCalendarLink("webcal://outlook.office365.com/x.ics")).toBe("https://outlook.office365.com/x.ics");
    expect(paCalendarLinkProblem("webcal://outlook.office365.com/x.ics")).toBeNull();
    expect(paCalendarLinkProblem("http://outlook.office365.com/x.ics")).toBe("scheme");
    expect(paCalendarLinkProblem("https://user:pw@host/x.ics")).toBe("invalid");
    expect(paCalendarLinkProblem("https://host/a b.ics")).toBe("invalid");
    expect(paCalendarLinkProblem("")).toBe("empty");
    expect(paCalendarLinkProblem("https://h/" + "a".repeat(2050))).toBe("tooLong");
    expect(() => paCalendarSubscriptionBody({ url: LINK, sourceName: "x".repeat(141), expectedRevision: 0 })).toThrow(/source/);
    expect(paCalendarSubscriptionBody({ url: ` ${LINK} `, sourceName: " ANU Outlook ", expectedRevision: 0, extra: 1 } as never)).toEqual({ url: LINK, sourceName: "ANU Outlook", expectedRevision: 0 });
  });

  it("the status never keeps a link, even if a host sent one", () => {
    const read = readPaCalendarSubscription({ ...SYNCED, url: LINK, lastError: { category: "http", httpStatus: 401 } });
    expect(JSON.stringify(read)).not.toContain("SECRETTOKEN");
    expect(read).toMatchObject({ host: "outlook.office365.com", fingerprint: "4455aabb", lastError: { category: "http", httpStatus: 401 } });
    // Only an eight-hex-digit fingerprint is kept (never a longer piece of anything).
    expect(readPaCalendarSubscription({ ...SYNCED, fingerprint: "SECRETTOKEN987" }).fingerprint).toBeNull();
  });

  it("routes: GET / PUT {url, sourceName, expectedRevision} / POST sync {} / DELETE {expectedRevision}", async () => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    const client = { request: async (method: string, path: string, opts: { body?: unknown }) => (calls.push({ method, path, body: opts?.body }), SYNCED) } as never;
    const pa = personalAssistantsApi(client);
    await pa.paCalendarSubscription("pa-1");
    await pa.paCalendarSubscriptionSet("pa-1", { url: LINK, sourceName: "ANU Outlook", expectedRevision: 0 });
    await pa.paCalendarSubscriptionSync("pa-1");
    await pa.paCalendarSubscriptionRemove("pa-1", { expectedRevision: 1 });
    expect(calls).toEqual([
      { method: "GET", path: "/v2/personal-assistants/pa-1/calendar/subscription", body: undefined },
      { method: "PUT", path: "/v2/personal-assistants/pa-1/calendar/subscription", body: { url: LINK, sourceName: "ANU Outlook", expectedRevision: 0 } },
      { method: "POST", path: "/v2/personal-assistants/pa-1/calendar/subscription/sync", body: {} },
      { method: "DELETE", path: "/v2/personal-assistants/pa-1/calendar/subscription", body: { expectedRevision: 1 } },
    ]);
  });
});

const { CalendarSubscription } = await import("../src/renderer/src/modules/personal-assistants/CalendarSubscription");
let root: Root | null = null, box: HTMLElement | null = null;
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
async function mount(onChanged = vi.fn()) {
  box = document.createElement("div"); document.body.append(box);
  root = createRoot(box);
  await act(async () => root!.render(h(CalendarSubscription, { hostId: "local", assistantId: "pa-1", readOnly: false, onChanged })));
  await flush();
  return onChanged;
}
const q = (sel: string) => box!.querySelector(sel);
const button = (label: string) => [...box!.querySelectorAll("button")].find(b => b.textContent === label) as HTMLButtonElement | undefined;
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
beforeEach(() => { for (const fn of Object.values(api)) fn.mockReset(); });
afterEach(() => { act(() => root?.unmount()); box?.remove(); root = null; box = null; vi.useRealTimers(); });

describe("今日 → 日历 → 订阅", () => {
  it("not set up: 订阅日历链接 opens the panel; the link is typed hidden, sent once, then gone from the page", async () => {
    api.paCalendarSubscription.mockResolvedValue(NONE);
    api.paCalendarSubscriptionSet.mockResolvedValue({ ...SYNCED, syncPending: true, lastSuccessAt: null, eventCount: 0, skippedCount: 0 });
    await mount();
    expect(q("[data-pa-calendar-subscription]")?.getAttribute("data-pa-calendar-subscription")).toBe("none");
    act(() => button("personal-assistants.calendarSub.add")!.click());
    const [link, source] = [...box!.querySelectorAll("[data-pa-calendar-sub-panel] input")] as HTMLInputElement[];
    expect(link!.type).toBe("password");
    type(link!, "http://outlook.office365.com/x.ics");
    expect(q("[data-pa-calendar-sub-problem]")?.getAttribute("data-pa-calendar-sub-problem")).toBe("scheme");
    type(link!, LINK);
    type(source!, "ANU Outlook");
    await act(async () => button("personal-assistants.calendarSub.save")!.click());
    await flush();
    expect(api.paCalendarSubscriptionSet).toHaveBeenCalledWith("pa-1", { url: LINK, sourceName: "ANU Outlook", expectedRevision: 0 });
    // The panel closed; nothing on the page holds the link any more — the server name only.
    expect(q("[data-pa-calendar-sub-panel]")).toBeNull();
    expect(box!.innerHTML).not.toContain("SECRETTOKEN");
    expect(q("[data-pa-calendar-sub-host]")?.textContent).toBe("outlook.office365.com");
    expect(q("[data-pa-calendar-sub-fingerprint]")?.textContent).toContain("4455aabb");
    expect(q("[data-pa-calendar-sub-status]")?.textContent).toContain("personal-assistants.calendarSub.pending");
  });

  it("synced: time, events, skipped, next; 立即同步 posts and polls while pending; 移除订阅 needs a second click", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    api.paCalendarSubscription.mockResolvedValue(SYNCED);
    api.paCalendarSubscriptionSync.mockResolvedValue({ ...SYNCED, syncPending: true });
    api.paCalendarSubscriptionRemove.mockResolvedValue({ ...NONE, revision: 2 });
    const onChanged = await mount();
    const status = q("[data-pa-calendar-sub-status]")!.textContent!;
    expect(status).toContain("personal-assistants.calendarSub.synced");
    expect(status).toContain('"n":12');
    expect(status).toContain('personal-assistants.calendarSub.skipped:{"n":1}');
    expect(q("[data-pa-calendar-sub-relation]")).not.toBeNull();
    await act(async () => button("personal-assistants.calendarSub.syncNow")!.click());
    await flush();
    expect(api.paCalendarSubscriptionSync).toHaveBeenCalledWith("pa-1");
    expect(q("[data-pa-calendar-sub-status]")!.textContent).toContain("personal-assistants.calendarSub.syncing");
    api.paCalendarSubscription.mockResolvedValue({ ...SYNCED, eventCount: 14 });
    const before = onChanged.mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(3000); });
    await flush();
    expect(q("[data-pa-calendar-sub-status]")!.textContent).toContain('"n":14');
    // The sync settled: 今日 reads its calendar again.
    expect(onChanged.mock.calls.length).toBeGreaterThan(before);
    const remove = box!.querySelector("[data-testid=pa-calendar-sub-remove]") as HTMLButtonElement;
    await act(async () => remove.click());
    expect(api.paCalendarSubscriptionRemove).not.toHaveBeenCalled();
    await act(async () => (box!.querySelector("[data-testid=pa-calendar-sub-remove]") as HTMLButtonElement).click());
    await flush();
    expect(api.paCalendarSubscriptionRemove).toHaveBeenCalledWith("pa-1", { expectedRevision: 1 });
  });

  it("the latest error in plain words: 401 = the link was reset; network / parse / limit; another status shows it", async () => {
    for (const [error, key] of [
      [{ category: "http", httpStatus: 401 }, "error.unauthorized"], [{ category: "http", httpStatus: 404 }, "error.notFound"], [{ category: "http", httpStatus: 500 }, "error.http"],
      [{ category: "network", httpStatus: null }, "error.network"], [{ category: "parse", httpStatus: null }, "error.parse"], [{ category: "limit", httpStatus: null }, "error.limit"],
    ] as const) {
      api.paCalendarSubscription.mockResolvedValue({ ...SYNCED, lastError: error });
      await mount();
      expect(q("[data-pa-calendar-sub-error]")?.textContent).toContain(`personal-assistants.calendarSub.${key}`);
      act(() => root?.unmount()); box?.remove();
    }
  });

  it("a refused or lost write is not resent: the status is read again; the link is cleared either way", async () => {
    api.paCalendarSubscription.mockResolvedValue(NONE);
    api.paCalendarSubscriptionSet.mockRejectedValue(Object.assign(new Error("409 revision_conflict"), { code: "revision_conflict" }));
    await mount();
    act(() => button("personal-assistants.calendarSub.add")!.click());
    const [link, source] = [...box!.querySelectorAll("[data-pa-calendar-sub-panel] input")] as HTMLInputElement[];
    type(link!, LINK); type(source!, "ANU Outlook");
    await act(async () => button("personal-assistants.calendarSub.save")!.click());
    await flush();
    expect(api.paCalendarSubscriptionSet).toHaveBeenCalledTimes(1);
    expect(api.paCalendarSubscription).toHaveBeenCalledTimes(2);
    expect((box!.querySelector("[data-pa-calendar-sub-panel] input") as HTMLInputElement).value).toBe("");
  });
});

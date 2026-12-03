// @vitest-environment jsdom
// r303 passive request markers (owner default 2026-11-29): `reportOverdue` → 待汇报, `notPickedUp` → 还没人接, beside the
// state in request rows, the hover saying since when (`staleSince`) and that nobody is chased automatically.
// - the reader keeps the three fields (only `true` counts) and the capability;
// - a marker set or cleared without a new revision / updatedAt still shows after the next read (no skip by revision);
// - a host whose detail lacks `passiveRequestMarkers` shows nothing; a list-row view (capabilities not read yet) shows
//   what the host sent.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPaAgenda, readPaRequestPage, type PaAssistant, type PaCapabilities, type PaRequest, type PaView } from "../src/shared/personalAssistants";

let page: unknown = { items: [], nextCursor: null };
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  // The host's reply goes through the shared reader, as main does.
  hostApi: () => ({ paRequests: () => Promise.resolve(readPaRequestPage(page)), paRequest: () => new Promise(() => {}) }),
  openHostAgent: () => Promise.resolve(),
  hostDataNow: () => null,
}));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: () => {}, toast: () => {}, notice: () => {} }, side: { open: () => {}, list: () => [] }, panes: { open: () => {} } } }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { passiveMarker, passiveMarkersOn } from "../src/renderer/src/lib/personalAssistants";
import { refreshRequests, resetPaStore, usePa, type HostPa } from "../src/renderer/src/lib/personalAssistantStore";
import { InFlightList } from "../src/renderer/src/modules/personal-assistants/ShelfToday";
import { RequestList } from "../src/renderer/src/modules/personal-assistants/RequestList";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STALE = "2026-11-27T09:00:00Z";
const wire = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
  id, assistantId: "pa-1", projectId: "desktop", outcome: `做 ${id}`, constraints: "", sourceRef: "", director: { sessionId: "dir", epoch: 1 },
  assistantRevision: 3, state, revision: 4, updatedAt: "2026-11-27T08:00:00Z", detail: null, ...extra,
});
const a: PaAssistant = { id: "pa-1", revision: 3, enabled: true, sessionId: "pa-1-s", coordinationProjectId: "pa-pa-1", grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "生活助理", profile: "claude", homeInstanceId: "inst-a", projectIds: ["desktop"] } } as PaAssistant;
const host = { hostId: "a", look: null, label: "EVA", online: true, instanceId: "inst-a", supported: true, features: { recurring: true, qualifiedRefs: true, ownerViews: false, crossHost: false, readiness: true }, featureSet: new Set(), projects: [{ project_id: "desktop", presentation: { display_name: "cutex-desktop" } }], names: new Map() } as unknown as PaHost;
const view = (capabilities: PaCapabilities, fromList = false): PaView => ({ assistant: a, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: "claude", capabilities, ...(fromList ? { fromList: true } : {}) }) as PaView;
const seed = (v: PaView, requests: PaRequest[]) => usePa.setState({ byHost: { a: { instanceId: "inst-a", assistants: [a], views: { "pa-1": v }, requests: { "pa-1": requests }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } as HostPa } });

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); });
function Rows() {
  const rows = usePa((s) => s.byHost.a?.requests["pa-1"] ?? []);
  return h(InFlightList, { items: rows.map((request) => ({ hostId: "a", assistant: a, request })), hosts: [host], readOnly: () => false });
}
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
const marks = () => $$("[data-pa-marker]").map((e) => e.getAttribute("data-pa-marker"));

beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetPaStore();
});

describe("reading the markers", () => {
  it("keeps staleSince, reportOverdue and notPickedUp; only `true` counts; absent on older hosts", () => {
    const { items } = readPaRequestPage({ items: [
      wire("r1", "accepted", { staleSince: STALE, reportOverdue: true }),
      wire("r2", "queued", { staleSince: STALE, notPickedUp: true }),
      wire("r3", "queued", { reportOverdue: "yes", notPickedUp: 1, staleSince: 5 }),
      wire("r4", "queued"),
    ], nextCursor: null });
    expect(items[0]).toMatchObject({ staleSince: STALE, reportOverdue: true });
    expect(items[1]).toMatchObject({ staleSince: STALE, notPickedUp: true });
    for (const r of items.slice(2)) {
      expect(r).not.toHaveProperty("staleSince");
      expect(r).not.toHaveProperty("reportOverdue");
      expect(r).not.toHaveProperty("notPickedUp");
    }
    expect(items.map(passiveMarker)).toEqual(["reportOverdue", "notPickedUp", null, null]);
  });
  it("the agenda's requests carry them too", () => {
    const agenda = readPaAgenda({ date: "2026-11-29", timezone: "UTC", items: [wire("r1", "accepted", { reportOverdue: true, staleSince: STALE })], reminders: [], schedules: [] });
    expect(agenda.items[0]).toMatchObject({ reportOverdue: true, staleSince: STALE });
  });
  it("the capability: a detail decides; a list-row view shows what the host sent", () => {
    expect(passiveMarkersOn({ passiveRequestMarkers: true })).toBe(true);
    expect(passiveMarkersOn({ passiveRequestMarkers: false }, true)).toBe(false);
    expect(passiveMarkersOn({ agenda: true })).toBe(false);
    expect(passiveMarkersOn({ agenda: true }, true)).toBe(true);
    expect(passiveMarkersOn(null)).toBe(false);
  });
});

describe("showing the markers", () => {
  it("待汇报 / 还没人接 beside the state, in the warning tone; the hover says since when and that nobody is chased", async () => {
    seed(view({ passiveRequestMarkers: true }), readPaRequestPage({ items: [wire("r1", "accepted", { staleSince: STALE, reportOverdue: true }), wire("r2", "queued", { notPickedUp: true }), wire("r3", "queued")], nextCursor: null }).items);
    await render(h(Rows));
    expect(marks()).toEqual(["reportOverdue", "notPickedUp"]);
    const overdue = $("[data-pa-shelf-request=r1] [data-pa-marker]")!;
    expect(overdue.textContent).toBe("待汇报");
    expect(overdue.getAttribute("data-tag")).toBe("attention");
    expect(overdue.getAttribute("data-tip")).toMatch(/2026.*起没有新进展/);
    expect(overdue.getAttribute("data-tip")).toContain("不会自动去催");
    const idle = $("[data-pa-shelf-request=r2] [data-pa-marker]")!;
    expect(idle.textContent).toBe("还没人接");
    // Without staleSince: no time, the general wording.
    expect(idle.getAttribute("data-tip")).toContain("排队超过一天没人接");
    expect($("[data-pa-shelf-request=r3] [data-pa-marker]")).toBeNull();
    // No chase button or anything to click besides the row.
    expect(overdue.closest("button")?.getAttribute("data-pa-shelf-request")).toBe("r1");
  });
  it("English", async () => {
    localStorage.setItem("cutex-desktop.locale", "en");
    seed(view({ passiveRequestMarkers: true }), readPaRequestPage({ items: [wire("r1", "accepted", { staleSince: STALE, reportOverdue: true }), wire("r2", "queued", { notPickedUp: true })], nextCursor: null }).items);
    await render(h(Rows));
    expect($$("[data-pa-marker]").map((e) => e.textContent)).toEqual(["Report overdue", "Not picked up"]);
    expect($("[data-pa-marker=reportOverdue]")!.getAttribute("data-tip")).toMatch(/no progress since .*isn't chased automatically/);
  });
  it("a marker set or cleared without a new revision or updatedAt shows after the next read", async () => {
    seed(view({ passiveRequestMarkers: true }), readPaRequestPage({ items: [wire("r1", "accepted"), wire("r2", "queued", { notPickedUp: true, staleSince: STALE })], nextCursor: null }).items);
    await render(h(Rows));
    expect(marks()).toEqual(["notPickedUp"]);
    // Same revision and updatedAt; r1 now overdue, r2's marker cleared.
    page = { items: [wire("r1", "accepted", { reportOverdue: true, staleSince: STALE }), wire("r2", "queued")], nextCursor: null };
    await act(async () => refreshRequests("a", "pa-1"));
    await settle();
    expect(marks()).toEqual(["reportOverdue"]);
    expect($("[data-pa-shelf-request=r1] [data-pa-marker]")).not.toBeNull();
  });
  it("the request list (个人助理 › 请求) shows them too", async () => {
    const rows = readPaRequestPage({ items: [wire("r1", "accepted", { reportOverdue: true })], nextCursor: null }).items;
    seed(view({ passiveRequestMarkers: true }), rows);
    await render(h(RequestList, { rows: rows.map((request) => ({ hostId: "a", assistant: a, request })), hosts: [host], showAssistant: false, showHost: false, readOnlyHosts: new Set<string>() }));
    await act(async () => $("[data-pa-request-group=open], [data-pa-group=open]")?.click());
    await settle();
    expect($("[data-pa-request-row=r1] [data-pa-marker=reportOverdue]")).not.toBeNull();
  });
  it("a host without the capability shows nothing; a list-row view shows what the host sent", async () => {
    const rows = readPaRequestPage({ items: [wire("r1", "accepted", { reportOverdue: true, staleSince: STALE })], nextCursor: null }).items;
    seed(view({ agenda: true }), rows);
    await render(h(Rows));
    expect(marks()).toEqual([]);
    seed(view({ passiveRequestMarkers: false }, true), rows);
    await settle();
    expect(marks()).toEqual([]);
    seed(view({ agenda: true }, true), rows);
    await settle();
    expect(marks()).toEqual(["reportOverdue"]);
  });
});

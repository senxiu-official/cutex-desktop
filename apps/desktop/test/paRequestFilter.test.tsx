// @vitest-environment jsdom
// 长列表 C (docs/ui/long-list.md): the 个人助理 request lists — RequestList (one group of the rows given) and PagedRequests
// (the host's pages) — get a filter once longer than 8 rows, on what a row shows: the outcome and the state word among
// others. PagedRequests with a next page says the filter only looks at what is loaded.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPaRequestPage, type PaAssistant, type PaRequest, type PaRequestPage } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({ paRequests: () => Promise.resolve(readPaRequestPage({ items: [], nextCursor: null })), paRequest: () => new Promise(() => {}) }),
  openHostAgent: () => Promise.resolve(),
  hostDataNow: () => null,
}));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: () => {}, toast: () => {}, notice: () => {} }, side: { open: () => {}, list: () => [] }, panes: { open: () => {} } } }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { resetPaStore, usePa } from "../src/renderer/src/lib/personalAssistantStore";
import { RequestList } from "../src/renderer/src/modules/personal-assistants/RequestList";
import { PagedRequests } from "../src/renderer/src/modules/personal-assistants/PagedRequests";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const wire = (id: string, state: string, outcome: string) => ({
  id, assistantId: "pa-1", projectId: "desktop", outcome, constraints: "", sourceRef: "", director: { sessionId: "dir", epoch: 1 },
  assistantRevision: 3, state, revision: 4, updatedAt: `2026-11-27T08:00:${String(10 + Number(id.replace(/\D/g, "")))}Z`, detail: null,
});
const a: PaAssistant = { id: "pa-1", revision: 3, enabled: true, sessionId: "pa-1-s", coordinationProjectId: "pa-pa-1", grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "Life helper", profile: "claude", homeInstanceId: "inst-a", projectIds: ["desktop"] } } as PaAssistant;
const host = { hostId: "a", look: null, label: "EVA", online: true, instanceId: "inst-a", supported: true, features: { recurring: true, qualifiedRefs: true, ownerViews: false, crossHost: false, readiness: true }, featureSet: new Set(), projects: [{ project_id: "desktop", presentation: { display_name: "cutex-desktop" } }], names: new Map() } as unknown as PaHost;
// Nine open requests: seven queued, one accepted, one waiting on clarification; every outcome its own words.
const nine = (): PaRequest[] => readPaRequestPage({ items: [
  ...Array.from({ length: 7 }, (_, i) => wire(`r${i}`, "queued", `tidy drawer ${i}`)),
  wire("r7", "accepted", "book the zebra vet"),
  wire("r8", "clarification", "plan the trip"),
], nextCursor: null }).items;

let container: HTMLDivElement;
let root: Root;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
const rowIds = () => [...container.querySelectorAll<HTMLElement>("[data-pa-request-row]")].map((r) => r.getAttribute("data-pa-request-row"));
const filterInput = () => container.querySelector<HTMLInputElement>("[data-settings-list-filter] input");
const typeFilter = (value: string) => {
  const input = filterInput();
  expect(input).not.toBeNull();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetPaStore();
  localStorage.removeItem("cutex-desktop.locale");
});

describe("RequestList", () => {
  const list = () => h(RequestList, { rows: nine().map((request) => ({ hostId: "a", assistant: a, request })), hosts: [host], showAssistant: false, showHost: false, readOnlyHosts: new Set<string>() });

  it("filters a long group by outcome and by the state word; nothing matching says so", async () => {
    await render(list());
    expect(rowIds()).toHaveLength(9);
    typeFilter("ZEBRA");
    expect(rowIds()).toEqual(["r7"]);
    typeFilter("needs clarification");
    expect(rowIds()).toEqual(["r8"]);
    typeFilter("queued");
    expect(rowIds()).toHaveLength(7);
    expect(rowIds()).not.toContain("r7");
    typeFilter("nothing like this");
    expect(rowIds()).toEqual([]);
    expect(container.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("");
    expect(container.querySelector("[data-pa-requests-none]")).toBeNull();
    typeFilter("");
    expect(rowIds()).toHaveLength(9);
  });
});

// Review baad8760d: 全部 / a project's requests hold only the pages read; with older ones the filter says loaded-only.
describe("RequestList with older requests", () => {
  it("says the filter only looks at what is loaded", async () => {
    await render(h(RequestList, { rows: nine().map((request) => ({ hostId: "a", assistant: a, request })), hosts: [host], showAssistant: false, showHost: false, readOnlyHosts: new Set<string>(), loadedOnly: true }));
    expect(container.querySelector("[data-list-loaded-only]")).not.toBeNull();
    typeFilter("nothing like this");
    expect(container.querySelector('[data-list-filter-none="loaded"]')).not.toBeNull();
  });
  it("paRows carries whether an assistant has older requests", async () => {
    const { paRows } = await import("../src/renderer/src/modules/personal-assistants/paHooks");
    const rows = paRows([host], { a: { assistants: [a], views: {}, requests: { "pa-1": [] }, moreRequests: { "pa-1": true } } } as never, "en");
    expect(rows[0]!.more).toBe(true);
  });
});

describe("PagedRequests", () => {
  const paged = (load: (query: { state?: string; cursor: number | null; limit: number }) => Promise<PaRequestPage>) =>
    h(PagedRequests, { hostId: "a", host, load, assistantFor: () => a, refreshKey: 0, showAssistant: false, readOnly: false });

  it("filters the loaded page by outcome and by the state word", async () => {
    const load = vi.fn(async (): Promise<PaRequestPage> => ({ items: nine(), nextCursor: null }));
    await render(paged(load));
    expect(load).toHaveBeenCalled();
    expect(rowIds()).toHaveLength(9);
    expect(container.querySelector("[data-list-loaded-only]")).toBeNull();
    typeFilter("drawer 4");
    expect(rowIds()).toEqual(["r4"]);
    typeFilter("accepted");
    expect(rowIds()).toEqual(["r7"]);
    typeFilter("nothing like this");
    expect(rowIds()).toEqual([]);
    expect(container.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("");
    expect(container.querySelector("[data-pa-requests-none]")).toBeNull();
  });

  it("with a next page, the filter says it only looks at what is loaded", async () => {
    const load = vi.fn(async (): Promise<PaRequestPage> => ({ items: nine(), nextCursor: 9 }));
    await render(paged(load));
    expect(container.querySelector("[data-pa-requests-more]")).not.toBeNull();
    expect(container.querySelector("[data-list-loaded-only]")).not.toBeNull();
    typeFilter("nothing like this");
    expect(rowIds()).toEqual([]);
    expect(container.querySelector('[data-list-filter-none="loaded"]')).not.toBeNull();
  });

  // Review baad8760d: the filter matches the status tag and result line the row shows on a host with r303 results —
  // 「Stop requested」, 「Reported」 (not 「Completed」), the outcome and who it waits on.
  it("matches the stop, reported, outcome and waiting-on words a row shows", async () => {
    usePa.setState({ byHost: { a: { views: { "pa-1": { capabilities: { requestStopReceipts: true, requestReportOutcomes: true, requestFollowup: true } } } } } } as never);
    const items = nine();
    items[0] = { ...items[0]!, stopRequested: { requestedAt: "2026-11-27T08:00:00Z", source: { origin: "owner", actor: "", actionId: "" } } } as PaRequest;
    items[7] = { ...items[7]!, state: "completed", reportOutcome: "failed" } as PaRequest;
    items[8] = { ...items[8]!, waitingOn: "the plumber" } as PaRequest;
    await render(paged(async () => ({ items, nextCursor: null })));
    typeFilter("stop requested");
    expect(rowIds()).toEqual(["r0"]);
    typeFilter("reported");
    expect(rowIds()).toEqual(["r7"]);
    typeFilter("failed");
    expect(rowIds()).toEqual(["r7"]);
    typeFilter("waiting on the plumber");
    expect(rowIds()).toEqual(["r8"]);
  });
});

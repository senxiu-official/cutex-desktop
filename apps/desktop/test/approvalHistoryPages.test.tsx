// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ApprovalRecord } from "../src/shared/ipc";
import { NOTIFICATION_PAGES_FEATURE } from "../src/shared/notificationPaging";
import type { ListHosts } from "../src/renderer/src/lib/hostLists";
import type { HostData } from "../src/renderer/src/lib/hostScope";
import type { AppState } from "../src/renderer/src/store/types";

const mocks = vi.hoisted(() => ({ hosts: null as unknown as ListHosts, refresh: vi.fn(), retry: vi.fn(), reads: {} as AppState["approvalReads"], apis: new Map<string, { approvalsPage: ReturnType<typeof vi.fn>; approvals: ReturnType<typeof vi.fn> }>() }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ useListHosts: () => mocks.hosts, hostApi: (id: string) => mocks.apis.get(id) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (selector: (state: unknown) => unknown) => selector({ refreshApprovals: mocks.refresh, refreshApprovalsOn: mocks.retry, approvalReads: mocks.reads }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, string | number>) => {
  if (key === "unknownCode.with") return `${vars?.words} (${vars?.code})`;
  if (vars?.message) return `${key}: ${vars.message}`;
  return key.startsWith("approvals.scope.") && vars?.n != null ? `${key} ${vars.n}` : key;
} }) }));
vi.mock("../src/renderer/src/components/HostListParts", () => ({ MissingHosts: () => null, RowHost: () => null }));
vi.mock("../src/renderer/src/components/Page", () => ({ PageBody: ({ children }: { children: ReactNode }) => h("main", null, children), PageToolbar: ({ children }: { children: ReactNode }) => h("nav", null, children), PageEmpty: ({ children }: { children: ReactNode }) => h("p", { "data-page-empty": "" }, children), PageFixed: ({ children }: { children: ReactNode }) => h("div", null, children) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ Loading: () => h("p", { role: "status" }, "…"), Segmented: ({ options, onChange }: { options: { value: string; label: string }[]; onChange(value: string): void }) => h("div", null, options.map(o => h("button", { key: o.value, onClick: () => onChange(o.value) }, o.label))), TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: HTMLInputElement }) => onChange(e.target.value) }) }));
vi.mock("../src/renderer/src/modules/approvals/PendingApprovalCard", () => ({ PendingCard: ({ record }: { record: ApprovalRecord }) => h("p", null, record.summary), Requester: () => null, When: () => null }));
import { ApprovalsPage } from "../src/renderer/src/modules/approvals/ApprovalsPage";
import { mock } from "../src/renderer/src/modules/approvals/mock";
import type { MockCore } from "../src/renderer/src/dev/mockTypes";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let node: HTMLDivElement, root: Root;
const record = (summary: string, state: ApprovalRecord["state"] = "approved"): ApprovalRecord => ({ approvalId: "same-id", kind: "managed_service", reason: "test", details: null, requesterCutexSessionId: "agent", requestSha256: "x", createdAt: "2026-11-04T00:00:00Z", summary, state });
function setup(ids = ["a"]) {
  mocks.reads = {};
  mocks.retry.mockClear();
  mocks.hosts = { data: ids.map(hostId => ({ hostId, features: new Set(["owner-approvals", NOTIFICATION_PAGES_FEATURE]), approvals: [], sidebar: null, services: null }) as unknown as HostData), missing: [], stale: new Set(), marks: false, multi: ids.length > 1, look: () => null, focus: ids[0]! };
  for (const id of ids) mocks.apis.set(id, { approvalsPage: vi.fn().mockResolvedValue({ approvals: [], nextCursor: null }), approvals: vi.fn().mockResolvedValue([]) });
}
async function click(label: string, index = 0) {
  const button = [...node.querySelectorAll("button")].filter(b => b.textContent === label)[index];
  expect(button).toBeTruthy();
  await act(async () => { button!.click(); });
}
beforeEach(() => { mocks.apis.clear(); mocks.refresh.mockClear(); node = document.createElement("div"); root = createRoot(node); setup(); });
afterEach(() => { act(() => root.unmount()); node.remove(); history.replaceState(null, "", "/"); });

it("waits for every pending list, names the missing host and retries only that host", async () => {
  setup(["a", "b"]);
  const show = () => act(async () => { root.render(h(ApprovalsPage)); });
  const line = (host: string) => node.querySelector(`[data-approvals-read="${host}"]`);
  mocks.hosts.data[1]!.approvals = null;
  mocks.reads.b = "loading";
  await show();
  expect(node.textContent).not.toContain("approvals.empty");
  expect(node.textContent).toContain("approvals.state.pending");
  expect(node.textContent).not.toContain("approvals.scope.pending 0");
  expect(line("b")?.textContent).toContain("common.loading");
  mocks.reads.b = { code: "future_approval_read" };
  mocks.reads.a = { code: "host_unavailable" };
  await show();
  expect(node.textContent).not.toContain("approvals.empty");
  expect(line("b")?.querySelector('[role="alert"]')?.textContent).toBe("approvals.pendingFailed (future_approval_read)");
  expect(line("a")?.querySelector('[role="alert"]')?.textContent).toBe("approvals.pendingFailed (host_unavailable)");
  const retry = line("b")!.querySelector("button")!;
  expect(retry.getAttribute("type")).toBe("button");
  await act(async () => { retry.click(); });
  expect(mocks.retry.mock.calls).toEqual([["b"]]);
  delete mocks.reads.b;
  mocks.hosts = { ...mocks.hosts, data: mocks.hosts.data.map(d => d.hostId === "b" ? { ...d, approvals: [record("Arrived", "pending")] } : d) };
  await show();
  expect(node.textContent).toContain("Arrived");
  expect(node.textContent).toContain("approvals.scope.partial 1");
  expect(line("b")).toBeNull();
  expect(line("a")?.textContent).toContain("host_unavailable");
  expect(line("a")?.textContent).toContain("approvals.pendingStale");
  setup(["a", "b"]);
  await show();
  expect(node.textContent).toContain("approvals.scope.pending 0");
  expect(node.textContent).toContain("approvals.empty");
});

it("offers a retry instead of an endless skeleton after a single host's initial read fails", async () => {
  mocks.hosts.data[0]!.approvals = null;
  mocks.reads.a = { code: null };
  await act(async () => { root.render(h(ApprovalsPage)); });
  expect(node.querySelector('[role="status"]')).toBeNull();
  expect(node.querySelector('[role="alert"]')?.textContent).toBe("approvals.pendingFailed");
  expect(node.textContent).not.toContain("approvals.empty");
  expect(node.textContent).not.toContain("approvals.pendingStale");
  await click("hostAction.retry");
  expect(mocks.retry.mock.calls).toEqual([["a"]]);
});

it("marks cached approvals even on one host and never presents a failed refresh as empty", async () => {
  mocks.reads.a = { code: "approval_list_unavailable" };
  await act(async () => { root.render(h(ApprovalsPage)); });
  expect(node.textContent).not.toContain("approvals.empty");
  expect(node.textContent).toContain("approvals.pendingStale");
  await click("hostAction.retry");
  expect(mocks.retry.mock.calls).toEqual([["a"]]);
  mocks.hosts = { ...mocks.hosts, data: [{ ...mocks.hosts.data[0]!, approvals: [record("Cached", "pending")] }] };
  await act(async () => { root.render(h(ApprovalsPage)); });
  expect(node.textContent).toContain("Cached");
  expect(node.textContent).toContain("approvals.pendingStale");
  mocks.hosts.stale = new Set(["a"]);
  await act(async () => { root.render(h(ApprovalsPage)); });
  expect(node.textContent).toContain("host.status.disconnected");
  expect(node.textContent).not.toContain("hostAction.retry");
});

it("keeps Pending on store data and shows continuation when the all-page contains only pending records", async () => {
  const a = mocks.apis.get("a")!;
  mocks.hosts.data[0]!.approvals = [record("Store pending", "pending")];
  a.approvalsPage.mockResolvedValueOnce({ approvals: [record("Page pending", "pending")], nextCursor: "opaque" })
    .mockResolvedValueOnce({ approvals: [record("Past decision")] });
  await act(async () => { root.render(h(ApprovalsPage)); });
  expect(node.textContent).toContain("Store pending");
  expect(a.approvalsPage).not.toHaveBeenCalled();
  await click("approvals.scope.decided");
  expect(node.textContent).toContain("approvals.noHistory");
  expect(node.textContent).not.toContain("Page pending");
  await click("delegation.loadMore");
  expect(node.textContent).toContain("Past decision");
  expect(a.approvalsPage).toHaveBeenLastCalledWith("all", { limit: 100, cursor: "opaque" });
  expect(node.textContent).not.toContain("delegation.loadMore");
});

it("renders equal IDs from different hosts separately and loads/reloads only the chosen host", async () => {
  setup(["a", "b"]);
  const a = mocks.apis.get("a")!, b = mocks.apis.get("b")!;
  a.approvalsPage.mockResolvedValue({ approvals: [record("Host A decision")], nextCursor: "a-next" });
  b.approvalsPage.mockResolvedValue({ approvals: [record("Host B decision")], nextCursor: "b-next" });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(node.textContent).toContain("Host A decision");
  expect(node.textContent).toContain("Host B decision");
  await click("delegation.loadMore", 1);
  expect(a.approvalsPage).toHaveBeenCalledTimes(1);
  expect(b.approvalsPage).toHaveBeenLastCalledWith("all", { limit: 100, cursor: "b-next" });
  await click("approvals.rules.refresh", 0);
  expect(a.approvalsPage).toHaveBeenLastCalledWith("all", { limit: 100 });
  expect(b.approvalsPage).toHaveBeenCalledTimes(2);
});

it("shows a retry control after a first-page failure and recovers without legacy fallback", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage.mockRejectedValueOnce(new Error("409 resync_required")).mockResolvedValueOnce({ approvals: [record("Recovered")] });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(node.querySelector('[role="alert"]')!.textContent).toBe("approvals.historyFailed: 409 resync_required");
  await click("hostAction.retry");
  expect(node.textContent).toContain("Recovered");
  expect(a.approvals).not.toHaveBeenCalled();
});

it("opt-in s10pages mock history crosses two boundaries and retains pending and legacy behavior", async () => {
  history.replaceState(null, "", "/?s10pages");
  const api = mock.api!({ legacy: false } as MockCore);
  const first = (await api.approvalsPage!("all", { limit: 100 }))!;
  const second = (await api.approvalsPage!("all", { limit: 100, cursor: first.nextCursor! }))!;
  const third = (await api.approvalsPage!("all", { limit: 100, cursor: second.nextCursor! }))!;
  expect(first.approvals).toHaveLength(100);
  expect(second.approvals).toHaveLength(100);
  expect(third.approvals.length).toBeGreaterThan(0);
  expect(third.nextCursor).toBeNull();
  const combined = [...first.approvals, ...second.approvals, ...third.approvals];
  expect(new Set(combined.map(r => r.approvalId)).size).toBe(combined.length);
  expect(await api.approvals!("all")).toEqual(combined);
  expect((await api.approvals!("pending"))!.every(r => r.state === "pending")).toBe(true);
  expect(await mock.api!({ legacy: true } as MockCore).approvalsPage!("all")).toBeNull();
  history.replaceState(null, "", "/");
  expect((await api.approvalsPage!("all", { limit: 100 }))!.approvals.length).toBeLessThan(100);
});

// Review P1-11: 「最近没有处理过的请求」 only when every host read its first page and found nothing; a failed read
// says so on its host's line with a retry, and other hosts' rows stay.
const empty = () => node.querySelector("[data-page-empty]");
it("a failed first read is not an empty history; after a retry that finds nothing it is", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage.mockRejectedValueOnce(new Error("bus_unreachable")).mockResolvedValueOnce({ approvals: [], nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(node.querySelector("[data-approvals-history-failed=a]")!.textContent).toContain("bus_unreachable");
  expect(empty()).toBeNull();
  await click("hostAction.retry");
  expect(node.querySelector("[data-approvals-history-failed]")).toBeNull();
  expect(empty()?.textContent).toBe("approvals.noHistory");
});

it("with one host failing, the other host's rows stay and the page never says there is no history", async () => {
  setup(["a", "b"]);
  const a = mocks.apis.get("a")!, b = mocks.apis.get("b")!;
  a.approvalsPage.mockResolvedValue({ approvals: [record("Host A decision")], nextCursor: null });
  b.approvalsPage.mockRejectedValueOnce(new Error("bus_unreachable")).mockResolvedValueOnce({ approvals: [], nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(node.textContent).toContain("Host A decision");
  expect(node.querySelector("[data-approvals-history-failed=b]")!.textContent).toContain("bus_unreachable");
  expect(node.querySelector("[data-approvals-history-failed=a]")).toBeNull();

  a.approvalsPage.mockResolvedValue({ approvals: [], nextCursor: null });
  b.approvalsPage.mockReset().mockRejectedValue(new Error("bus_unreachable"));
  await click("approvals.rules.refresh", 0);
  await click("approvals.rules.refresh", 1);
  expect(node.querySelector("[data-approvals-history-failed=b]")).not.toBeNull();
  expect(empty()).toBeNull();
});

it("does not show an empty history after a failed continuation (review P1-11 r2)", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage
    .mockResolvedValueOnce({ approvals: [record("Pending", "pending")], nextCursor: "next" })
    .mockRejectedValueOnce(new Error("read_future_xyz"))
    .mockResolvedValueOnce({ approvals: [record("Earlier decision")], nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(empty()?.textContent).toBe("approvals.noHistory");
  await click("delegation.loadMore");
  expect(node.querySelector('[role="alert"]')?.textContent).toContain("read_future_xyz");
  expect(empty()).toBeNull();
  await click("hostAction.retry");
  expect(a.approvalsPage).toHaveBeenLastCalledWith("all", { limit: 100, cursor: "next" });
  expect(node.textContent).toContain("Earlier decision");
});

// 长列表 C (docs/ui/long-list.md): the decided history gets a filter once longer than 8 rows; it matches what a row
// shows (title, state, note), and over a host with more pages it says it only looked at what is loaded.
const decidedRecord = (i: number, summary: string, state: ApprovalRecord["state"] = "approved", note?: string): ApprovalRecord => ({ ...record(summary, state), approvalId: `id-${i}`, createdAt: `2026-11-04T00:00:${String(10 + i)}Z`, ...(note ? { note } : {}) });
const historyRows = () => [...node.querySelectorAll(".rounded-xl > div")].map(r => r.textContent ?? "");
const filterInput = () => node.querySelector<HTMLInputElement>("[data-settings-list-filter] input");
async function typeFilter(value: string) {
  const input = filterInput();
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const nineDecided = () => [
  ...Array.from({ length: 7 }, (_, i) => decidedRecord(i, `Routine decision ${i}`)),
  decidedRecord(7, "Deploy the zebra service", "denied"),
  decidedRecord(8, "Another routine", "approved", "owner said quokka"),
];

it("filters a long decided history by title, state word and note; nothing matching says so", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage.mockResolvedValue({ approvals: nineDecided(), nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(historyRows()).toHaveLength(9);
  expect(filterInput()).not.toBeNull();
  expect(node.querySelector("[data-list-loaded-only]")).toBeNull();

  await typeFilter("zebra");
  expect(historyRows()).toHaveLength(1);
  expect(historyRows()[0]).toContain("Deploy the zebra service");

  await typeFilter("denied");
  expect(historyRows()).toHaveLength(1);
  expect(historyRows()[0]).toContain("Deploy the zebra service");

  await typeFilter("QUOKKA");
  expect(historyRows()).toHaveLength(1);
  expect(historyRows()[0]).toContain("Another routine");

  await typeFilter("nothing like this");
  expect(historyRows()).toHaveLength(0);
  expect(node.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("");
  expect(node.querySelector("[data-page-empty]")).toBeNull();

  await typeFilter("");
  expect(historyRows()).toHaveLength(9);
  expect(node.querySelector("[data-list-filter-none]")).toBeNull();
});

it("over a host with more history pages, the filter says it only looks at what is loaded", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage.mockResolvedValue({ approvals: nineDecided(), nextCursor: "more" });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(node.querySelector("[data-list-loaded-only]")).not.toBeNull();
  await typeFilter("nothing like this");
  expect(historyRows()).toHaveLength(0);
  expect(node.querySelector('[data-list-filter-none="loaded"]')).not.toBeNull();
  expect(node.textContent).toContain("delegation.loadMore");
});

it("a short decided history has no filter", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage.mockResolvedValue({ approvals: nineDecided().slice(0, 8), nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  expect(historyRows()).toHaveLength(8);
  expect(filterInput()).toBeNull();
});

// Review baad8760d: the filter finds a row by who asked and its project as the row names them now (the host's agent
// and project names), not only by the name the record kept.
it("finds a decided row by the requester's current name and its project's name", async () => {
  const rows = nineDecided();
  rows[3] = { ...rows[3]!, requesterCutexSessionId: "agent-nova", requesterName: "old-name", projectId: "p-garden" };
  mocks.hosts.data[0]!.sidebar = { active: [{ cutexSessionId: "agent-nova", displayName: "Nova Keeper" }], retired: [], projects: { projects: [{ project_id: "p-garden", presentation: { display_name: "Rose Garden" } }] } } as unknown as HostData["sidebar"];
  mocks.apis.get("a")!.approvalsPage.mockResolvedValue({ approvals: rows, nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  await typeFilter("nova keeper");
  expect(historyRows()).toHaveLength(1);
  expect(historyRows()[0]).toContain("Routine decision 3");
  await typeFilter("rose garden");
  expect(historyRows()).toHaveLength(1);
  await typeFilter("old-name");
  expect(historyRows()).toHaveLength(1);
});

// Review baad8760d: a history refreshed to nothing while a query is typed keeps the filter (to clear it), one notice only.
it("a history refreshed to nothing under a query keeps the filter and shows only the empty history", async () => {
  const a = mocks.apis.get("a")!;
  a.approvalsPage.mockResolvedValue({ approvals: nineDecided(), nextCursor: null });
  await act(async () => { root.render(h(ApprovalsPage)); });
  await click("approvals.scope.decided");
  await typeFilter("zebra");
  a.approvalsPage.mockResolvedValue({ approvals: [], nextCursor: null });
  await click("approvals.rules.refresh");
  await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
  expect(filterInput()?.value).toBe("zebra");
  expect(empty()).not.toBeNull();
  expect(node.querySelector("[data-list-filter-none]")).toBeNull();
});

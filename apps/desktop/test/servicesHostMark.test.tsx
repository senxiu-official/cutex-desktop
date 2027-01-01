// @vitest-environment jsdom
// 管理服务 with two hosts (owner 2026-12-07, HOST-A + Remote, 当前): every row showed 「● HOST-A」 where the service name
// should be, and each project header began with it. Host marks now show only while the listed rows come from more than
// one host, as a compact chip after the name (the name keeps its room); the rows' columns share one grid.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceView } from "../src/shared/ipc";

vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, apiFor: () => ({ serviceTile: async () => null }), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key), locale: "zh-CN" }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const O = await import("../src/renderer/src/modules/services/overview");
const { ServiceOverview } = await import("../src/renderer/src/modules/services/overview/ServiceOverview");
const { ServicesEntry } = await import("../src/renderer/src/modules/services/overview/ServicesEntry");
type Api = import("../src/renderer/src/modules/services/overview/api").OverviewApi;
type Row = import("../src/renderer/src/modules/services/overview/api").Row;

const NOW = Date.parse("2026-12-07T12:00:00Z");
const sv = (slug: string, displayName: string): ServiceView => ({
  slug, displayName, host: "h", port: 1, path: null, ownerCutexSessionId: null, projectId: null, runtime: "managed", lifetime: "persistent",
  health: "reachable", createdAt: new Date(NOW - 86_400_000).toISOString(), lastSeenAt: null, url: `http://h/${slug}`, localUrl: null, idleStopPreset: "24h", lastTrafficAt: null,
} as ServiceView);
const row = (item: ServiceView, hostId: string): Row => ({ hostId, key: JSON.stringify([hostId, item.slug]), item });
const LOOKS = {
  eva: { label: "HOST-A", color: "#e5484d", indicator: { status: "online" } },
  remote: { label: "Remote", color: "#3e63dd", indicator: { status: "online" } },
} as const;

const evaRows = [row(sv("board", "Director Board"), "eva"), row(sv("photos", "Photo Manager"), "eva")];
const remoteRow = row(sv("grafana", "Waveline Grafana"), "remote");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const api = (marks: boolean, over: Partial<Api> = {}): Api => ({
  now: NOW, narrow: false, pinColumns: 4, hostLook: (id) => LOOKS[id as keyof typeof LOOKS] as never, marks, idleOn: () => true, stale: () => false, organizable: () => true, tileEnabled: () => false,
  policyEditable: () => true, stoppable: () => true, setPreset: vi.fn(), action: vi.fn(), hide: vi.fn(), menu: () => [],
  open: vi.fn(), toggleLogs: vi.fn(), logs: () => null, timing: () => null, projectOf: () => null, askDirector: () => null, badgeOf: () => null,
  selected: new Set(), toggleSelected: vi.fn(), clearSelected: vi.fn(), pins: [], pinned: new Set(), pin: vi.fn(), unpin: vi.fn(), movePin: vi.fn(),
  tile: null, setTile: vi.fn(), purpose: null, setPurpose: vi.fn(), ...over,
});
const draw = (rows: Row[], ov: Api) => act(() => root.render(h(ServiceOverview, { ov, rows, counts: O.tileCounts(rows, { now: NOW, idleOn: () => true }), organize: true, pinnedCount: 0,
  groups: [{ key: "g", label: "Group", hostId: rows[0]!.hostId, projectId: null, rows }] })));
const names = () => [...host.querySelectorAll("[data-service-row] [data-service-name]")].map((el) => el.textContent);

describe("host marks on the services lists", () => {
  it("marks only when the listed rows come from more than one host", () => {
    expect(O.listsManyHosts([])).toBe(false);
    expect(O.listsManyHosts(evaRows)).toBe(false);
    expect(O.listsManyHosts([...evaRows, remoteRow])).toBe(true);
  });

  for (const narrow of [false, true]) {
    it(`当前 (one host's rows, ${narrow ? "narrow" : "wide"}): every row shows its name and no host mark`, () => {
      draw(evaRows, api(O.listsManyHosts(evaRows), { narrow }));
      expect(names()).toEqual(["Director Board", "Photo Manager"]);
      expect(host.querySelector("[data-service-host]")).toBeNull();
      expect(host.textContent).not.toContain("HOST-A");
    });

    it(`所有主机 (two hosts' rows, ${narrow ? "narrow" : "wide"}): a compact chip after the name, the full host name in its tooltip`, () => {
      const rows = [...evaRows, remoteRow];
      draw(rows, api(O.listsManyHosts(rows), { narrow }));
      expect(names()).toEqual(["Director Board", "Photo Manager", "Waveline Grafana"]);
      for (const r of rows) {
        const nameEl = host.querySelector(`[data-service-row='${r.key}'] [data-service-name]`)!;
        const chip = host.querySelector(`[data-service-row='${r.key}'] [data-service-host]`)!;
        expect(chip.getAttribute("data-service-host")).toBe(LOOKS[r.hostId as keyof typeof LOOKS].label);
        // After the name, never before it; capped and shrinking before the name.
        expect(nameEl.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(chip.className).toMatch(/max-w-28/);
        expect(chip.className).toMatch(/shrink-\[20\]/);
        expect(chip.querySelector("[data-tip]")?.getAttribute("data-tip")).toBe(LOOKS[r.hostId as keyof typeof LOOKS].label);
      }
    });
  }

  it("wide: one grid for the list, every row a subgrid of it (the columns line up and size to their content); the name column takes the rest, at least 12rem", () => {
    draw([...evaRows, remoteRow], api(true));
    const grid = host.querySelector("[data-service-groups]")!;
    expect(grid.className).toMatch(/\bgrid\b/);
    expect(grid.className).toContain("minmax(12rem,1fr)");
    expect(grid.className).toMatch(/max-w-\[80rem\]/);
    for (const el of host.querySelectorAll("[data-service-row], [data-service-grid]")) expect(el.className).toContain("grid-cols-subgrid");
  });

  it("the 服务 entry: the name, then the chip only across hosts", () => {
    const rows = [...evaRows, remoteRow];
    const entry = (ov: Api, list: Row[]) => act(() => root.render(h(ServicesEntry, { ov, all: new Map(list.map((r) => [r.key, r])), rows: list, searching: false, triage: 0, manage: vi.fn() })));
    entry(api(false), evaRows);
    expect(host.querySelector("[data-service-host]")).toBeNull();
    expect([...host.querySelectorAll("[data-service-entry-row] [data-service-name]")].map((el) => el.textContent)).toEqual(["Director Board", "Photo Manager"]);
    entry(api(true), rows);
    expect(host.querySelectorAll("[data-service-entry-row] [data-service-host]")).toHaveLength(3);
  });
});

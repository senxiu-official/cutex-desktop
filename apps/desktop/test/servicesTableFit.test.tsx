// @vitest-environment jsdom
// Owner 2026-12-03 「这个服务页面居然需要左右滑动条才能展示完全，改」: the services details list fits its width (lib/sizeFlags,
// no horizontal scroll): full = one row of columns whose fixed widths leave the name room; medium = address under the
// name, 空闲后休眠 under 保留; compact = two-line rows without a header. The name always shows (semibold), the project
// page has no 负责人 column, 端口 is part of the address, headers never wrap, times are relative (absolute on hover).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fx = vi.hoisted(() => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const service = { slug: "report", displayName: "Annual Report", url: "http://remote:24416/", port: 24416, lifetime: "persistent", purpose: "foreground", runtime: "managed", status: "running", health: "ok", projectId: "annual-report", ownerScope: "project",
    idleStopPreset: "24h", idleStopAt: new Date(now + 5 * 3600_000).toISOString(), lastTrafficAt: new Date(now - 3 * 3600_000).toISOString() };
  const portOnly = { ...service, slug: "api", displayName: "Report API", url: null, port: 24420, idleStopAt: null, lastTrafficAt: null };
  const remote = { hostId: "host-a", services: [service, portOnly], features: new Set(["services", "services-organize", "service-idle-presets-v1"]), sidebar: { active: [], retired: [], projects: { projects: [{ project_id: "annual-report", presentation: { display_name: "annual-report", badge_label: "AR", color: "blue" } }] } }, daemon: { kind: "connected" } };
  const state = { hosts: { active: "host-a" }, servicesIssues: {}, refreshServices: vi.fn() };
  const hosts = { data: [remote], missing: [], stale: new Set(), marks: false, multi: false, look: () => null };
  return { now, state, remote, hosts, flags: { w32: true, w40: true, w44: true, w54: true } as Record<string, boolean> };
});
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: any) => select(fx.state), { getState: () => fx.state, setState: vi.fn(), subscribe: () => () => {} }) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: {}, side: {} } }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ useListHosts: () => fx.hosts, openHostAgent: vi.fn() }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => fx.remote }));
vi.mock("../src/renderer/src/lib/projectIconSync", () => ({ useProjectIcons: () => ({}) }));
vi.mock("../src/renderer/src/components/ServiceClaimStrip", () => ({ ServiceClaimStrip: () => null }));
vi.mock("../src/renderer/src/components/Page", () => ({ PageBody: ({ children }: any) => children, PageToolbar: ({ children }: any) => children }));
vi.mock("../src/renderer/src/lib/time", async (original) => ({ ...(await original<object>()), useClock: () => fx.now }));
vi.mock("../src/renderer/src/lib/sizeFlags", async (original) => ({ ...(await original<object>()), useSizeFlags: () => [() => undefined, fx.flags] }));
import { ProjectServicesTab, ServicesPage } from "../src/renderer/src/modules/services/ServicesPage";
import { relativeAt } from "../src/renderer/src/modules/services/serviceTime";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
afterEach(() => { act(() => root.unmount()); node.remove(); });
const widths = (on: string[]) => { for (const k of Object.keys(fx.flags)) fx.flags[k] = on.includes(k); };
const headers = () => [...node.querySelectorAll("thead th")].map((th) => th.textContent);
const project = () => act(async () => root.render(h(ProjectServicesTab, { hostId: "host-a", projectId: "annual-report" })));

describe("the services list fits its width", () => {
  it("project page, full: one row; no 负责人 or 端口 column; the name semibold; the port in the address; nowrap headers", async () => {
    widths(["w32", "w40", "w44"]);
    await project();
    expect(node.querySelector("[data-services-fit]")!.getAttribute("data-services-fit")).toBe("full");
    expect(headers()).toEqual(["", "", "table.service", "services.retention", "services.url", "services.idleStop", "services.lastTraffic", ""]);
    expect(headers()).not.toContain("table.owner");
    expect(headers()).not.toContain("table.port");
    expect([...node.querySelectorAll("thead th")].every((th) => th.className.includes("whitespace-nowrap"))).toBe(true);
    const name = node.querySelector("[data-service-name]")!;
    expect(name.className).toContain("font-semibold");
    expect(name.textContent).toBe("Annual Report");
    expect([...node.querySelectorAll("[data-service-address]")].map((a) => a.textContent)).toEqual(["http://remote:24416/", ":24420"]);
  });
  it("空闲后休眠 and 最近访问 are relative, absolute on hover", async () => {
    widths(["w32", "w40", "w44"]);
    await project();
    const traffic = node.querySelector<HTMLElement>("[data-service-traffic]")!;
    expect(traffic.textContent).toBe(relativeAt(fx.remote.services[0]!.lastTrafficAt, fx.now, "en"));
    expect(traffic.title).toBe(new Date(fx.remote.services[0]!.lastTrafficAt!).toLocaleString());
    expect(node.querySelector("[data-service-idle]")!.textContent).toContain(relativeAt(fx.remote.services[0]!.idleStopAt, fx.now, "en"));
    expect(relativeAt("2026-12-03T09:00:00Z", fx.now, "en")).toMatch(/3 hr\. ago|3 hours ago/);
    expect(relativeAt("2026-12-04T12:00:00Z", fx.now, "en")).toBe("tomorrow");
  });
  it("medium: address under the name; compact: two-line rows, no header", async () => {
    widths(["w32"]);
    await project();
    expect(node.querySelector("[data-services-fit]")!.getAttribute("data-services-fit")).toBe("medium");
    expect(headers()).toEqual(["", "", "table.service", "services.retention", "services.lastTraffic", ""]);
    widths([]);
    await project();
    expect(node.querySelector("[data-services-fit]")!.getAttribute("data-services-fit")).toBe("compact");
    expect(node.querySelector("thead")).toBeNull();
    const row = node.querySelector("[data-service-compact]")!;
    expect(row.querySelector("[data-service-name]")!.textContent).toBe("Annual Report");
    expect(row.querySelector("[data-service-address]")!.textContent).toBe("http://remote:24416/");
    expect(row.textContent).toContain("services.purpose.foreground");
  });
  it("所有服务 keeps 负责人; it needs more width for the full row", async () => {
    localStorage.setItem("cutex.services.view.v1", "details");
    widths(["w32", "w40", "w44"]);
    await act(async () => root.render(h(ServicesPage, {})));
    expect(node.querySelector("[data-services-fit]")!.getAttribute("data-services-fit")).toBe("medium");
    expect(headers()).toContain("table.owner");
    widths(["w32", "w40", "w44", "w54"]);
    await act(async () => root.render(h(ServicesPage as (p: { params: { q: string } }) => ReturnType<typeof ServicesPage>, { params: { q: "" } })));
    expect(node.querySelector("[data-services-fit]")!.getAttribute("data-services-fit")).toBe("full");
    expect(headers()).toContain("table.owner");
  });
});

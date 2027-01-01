// @vitest-environment jsdom
// The 服务 page's lifecycle columns (owner 2026-12-06): 类型 / 停止策略 / 状态 / 最近使用 per row; the stop policy is a select
// where the owner may change it (the existing PATCH idleStopPreset) and words elsewhere (不适用 for static / external /
// integration, read-only in an agent's view); 「常驻且 30 天未用」 and the project filter; unknown codes keep their code.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const fx = vi.hoisted(() => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const base = { host: "h", path: null, lifetime: "persistent", purpose: "foreground", runtime: "managed", health: "reachable", url: null, localUrl: null, lastSeenAt: null, ownerCutexSessionId: null, createdAt: ago(100) };
  const services = [
    { ...base, slug: "old", displayName: "Old Dashboard", port: 1, projectId: "p1", idleStopPreset: "forever", lastTrafficAt: ago(45) },
    { ...base, slug: "timer", displayName: "Annotator", port: 2, projectId: "p1", idleStopPreset: "1h", idleStopAt: new Date(now + 1800_000).toISOString(), lastTrafficAt: ago(0.01) },
    { ...base, slug: "ext", displayName: "Scraper UI", port: 3, projectId: "p2", runtime: "external", lastTrafficAt: null, createdAt: ago(60) },
    { ...base, slug: "docs", displayName: "Docs", port: null, projectId: null, runtime: "static", lastTrafficAt: ago(90) },
    { ...base, slug: "ro", displayName: "Read Only", port: 4, projectId: "p2", idleStopPreset: "24h", youMayManage: false, lastTrafficAt: ago(1) },
    { ...base, slug: "box", displayName: "Container", port: 5, projectId: null, runtime: "container", health: "paused", idleStopPreset: "2w", lastTrafficAt: ago(1) },
    { ...base, slug: "two", displayName: "Two Weeks", port: 6, projectId: null, idleStopPreset: "2w", lastTrafficAt: ago(1) },
    { ...base, slug: "temp", displayName: "Temp Preview", port: 7, projectId: null, lifetime: "ephemeral", effectiveIdleTtlMinutes: 120, idleReclaimAt: new Date(now + 95 * 60_000).toISOString(), expiresAt: new Date(now + 5 * 86_400_000).toISOString(), lastTrafficAt: ago(0.02) },
  ];
  const projects = [{ project_id: "p1", presentation: { display_name: "Alpha", badge_label: "A", color: "blue" } }, { project_id: "p2", presentation: { display_name: "Beta", badge_label: "B", color: "red" } }];
  const remote = { hostId: "host-a", services, features: new Set(["services", "services-organize", "service-idle-presets-v1"]), sidebar: { active: [], retired: [], projects: { projects } }, daemon: { kind: "connected" } };
  const state = { hosts: { active: "host-a" }, servicesIssues: {}, refreshServices: vi.fn(), openPage: vi.fn() };
  const hosts = { data: [remote], missing: [], stale: new Set(), marks: false, multi: false, look: () => null };
  return { now, state, remote, hosts, patch: vi.fn(async () => ({})) };
});
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({ patchService: fx.patch }), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (key === "unknownCode.with" ? `${vars?.words}（${vars?.code}）` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: any) => select(fx.state), { getState: () => fx.state, setState: vi.fn(), subscribe: () => () => {} }) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: {}, side: {} } }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ useListHosts: () => fx.hosts, openHostAgent: vi.fn() }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => fx.remote }));
vi.mock("../src/renderer/src/lib/projectIconSync", () => ({ useProjectIcons: () => ({}) }));
vi.mock("../src/renderer/src/components/ServiceClaimStrip", () => ({ ServiceClaimStrip: () => null }));
vi.mock("../src/renderer/src/components/Page", () => ({ PageBody: ({ children }: any) => children, PageToolbar: ({ children }: any) => children }));
vi.mock("../src/renderer/src/components/Avatar", async (original) => ({
  ...(await original<object>()),
  Avatar: ({ hostId, seed }: { hostId?: string; seed?: string }) => h("span", { "data-test-avatar-host": hostId, "data-test-avatar-session": seed }),
}));
vi.mock("../src/renderer/src/lib/time", async (original) => ({ ...(await original<object>()), useClock: () => fx.now }));
vi.mock("../src/renderer/src/lib/sizeFlags", async (original) => ({ ...(await original<object>()), useSizeFlags: () => [() => undefined, { w32: true, w40: true, w44: true, w54: true }] }));
import { installImeGuards } from "../src/renderer/src/lib/ime";
import * as services from "../src/renderer/src/lib/services";
import { ServicesManagePage } from "../src/renderer/src/modules/services/ServicesPage";
import { openHostAgent } from "../src/renderer/src/lib/hostLists";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// A fixed clock for everything (relative times, 30-day boundaries, dates): no result depends on when the test runs.
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(fx.now); });
afterAll(() => vi.useRealTimers());
let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  fx.patch.mockClear();
  localStorage.setItem("cutex.services.view.v1", "details");
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  await act(async () => root.render(h(ServicesManagePage, {})));
});
afterEach(() => { act(() => root.unmount()); node.remove(); });

/** The row of a service, by its name. */
const row = (name: string) => [...node.querySelectorAll("tbody tr")].find((tr) => tr.querySelector("[data-service-name]")?.textContent === name) as HTMLElement | undefined;
const names = () => [...node.querySelectorAll("[data-service-name]")].map((n) => n.textContent);

it("validates the inline service note without trimming the submitted draft or committing IME Enter", () => {
  const dispose = installImeGuards(document);
  const menu = vi.spyOn(services, "serviceMenu").mockImplementationOnce((_s, _t, _error, _logs, _host, organize) => {
    organize?.();
    return [];
  });
  try {
    act(() => row("Old Dashboard")!.querySelector<HTMLButtonElement>("[data-service-row-more]")!.click());
    const field = node.querySelector<HTMLTextAreaElement>("[data-services-fit] textarea")!;
    const enter = (options: KeyboardEventInit = {}) => act(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", ...options }));
    });
    field.focus();
    field.value = "  文本\n";
    enter({ isComposing: true });
    act(() => field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })));
    enter();
    act(() => field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));
    expect(document.activeElement).toBe(field);
    expect(fx.patch).not.toHaveBeenCalled();
    field.value = "甲\n乙";
    enter();
    expect(field.value).toBe("甲\n乙");
    expect(fx.patch).not.toHaveBeenCalled();
    field.value = "  文本\n";
    enter();
    expect(fx.patch).toHaveBeenCalledExactlyOnceWith("old", { note: "  文本\n" });
    field.focus();
    field.value = "  \t\n";
    enter();
    expect(fx.patch).toHaveBeenCalledTimes(2);
    expect(fx.patch).toHaveBeenLastCalledWith("old", { note: null });
  } finally {
    menu.mockRestore();
    dispose();
  }
});

describe("lifecycle columns", () => {
  it("kind, policy and state per row; 不适用 for static and external", () => {
    expect(row("Old Dashboard")!.querySelector("[data-service-kind]")!.textContent).toBe("services.kind.managed");
    expect(row("Scraper UI")!.querySelector("[data-service-policy]")!.textContent).toBe("services.policy.na");
    expect(row("Docs")!.querySelector("[data-service-policy]")!.textContent).toBe("services.policy.na");
    expect(row("Annotator")!.querySelector("[data-service-state]")!.getAttribute("data-service-state")).toBe("running");
    expect(row("Annotator")!.querySelector("[data-service-state-at]")!.textContent).toBe("services.state.stopsAt");
    expect(row("Scraper UI")!.querySelector("[data-service-traffic]")!.textContent).toBe("services.lastUsed.none");
    expect(row("Old Dashboard")!.querySelector("[data-service-created]")).not.toBeNull();
  });

  it("a static page is 可访问 with why on hover; a temporary one shows when it is reclaimed, exact time on hover", () => {
    const docs = row("Docs")!.querySelector("[data-service-state]")!;
    expect(docs.getAttribute("data-service-state")).toBe("available");
    expect(docs.textContent).toContain("services.state.available");
    expect(docs.querySelector<HTMLElement>("[title]")!.title).toContain("services.state.available.hint");
    const temp = row("Temp Preview")!.querySelector<HTMLElement>("[data-service-state-at]")!;
    expect(temp.textContent).toBe("services.state.reclaimAt");
    expect(temp.getAttribute("data-service-reclaim")).toBe("idle");
    expect(temp.title).toBe("services.state.reclaimIdle.hint");
  });

  it("the owner changes the preset inline (PATCH idleStopPreset); an agent view's read-only one shows words", async () => {
    const select = row("Old Dashboard")!.querySelector<HTMLSelectElement>("select[data-service-policy]")!;
    expect(select.value).toBe("forever");
    await act(async () => { select.value = "24h"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fx.patch).toHaveBeenCalledWith("old", { idleStopPreset: "24h" });
    expect(row("Read Only")!.querySelector("select")).toBeNull();
    expect(row("Read Only")!.querySelector("[data-service-readonly]")).not.toBeNull();
  });

  it("unknown runtime, preset and health keep their raw codes, not truncated", () => {
    const box = row("Container")!;
    expect(box.querySelector("[data-service-kind]")!.textContent).toBe("services.kind.other（container）");
    expect(box.querySelector("[data-service-kind]")!.className).not.toContain("truncate");
    expect(box.querySelector("[data-service-state]")!.textContent).toContain("services.state.other（paused）");
    // An unknown kind has no presets to offer: 不适用 with nothing to pick.
    expect(box.querySelector("select")).toBeNull();
    // A known kind with an unknown preset: the code, then a select to pick a known one.
    const two = row("Two Weeks")!;
    expect(two.querySelector("[data-service-policy-code]")!.textContent).toBe("services.policy.other（2w）");
    expect(two.querySelector<HTMLSelectElement>("select[data-service-policy]")!.value).toBe("");
  });
});

it("binds each registrant face and link to the service host when session IDs repeat", async () => {
  const original = fx.hosts.data;
  const sessionId = "same-id";
  const on = (hostId: string, serviceName: string, registrant: string) => ({
    ...fx.remote, hostId,
    services: [{ ...fx.remote.services[0], slug: "shared-service", displayName: serviceName, ownerCutexSessionId: sessionId }],
    sidebar: { ...fx.remote.sidebar, active: [{ cutexSessionId: sessionId, displayName: registrant }] },
  });
  fx.hosts.data = [on("host-a", "Local Service", "Local Registrant"), on("host-b", "Remote Service", "Remote Registrant")] as never;
  vi.mocked(openHostAgent).mockClear();
  try {
    await act(async () => root.render(h(ServicesManagePage, {})));
    const local = row("Local Service")!.querySelector('[data-test-avatar-session="same-id"]')!;
    const remote = row("Remote Service")!.querySelector('[data-test-avatar-session="same-id"]')!;
    expect(local.getAttribute("data-test-avatar-host")).toBe("host-a");
    expect(remote.getAttribute("data-test-avatar-host")).toBe("host-b");
    const target = remote.closest("button")!;
    expect(target.textContent).toBe("Remote Registrant");
    await act(async () => target.click());
    expect(openHostAgent).toHaveBeenCalledExactlyOnceWith("host-b", sessionId);
  } finally {
    fx.hosts.data = original;
  }
});

describe("back to the entry (owner 2026-12-07)", () => {
  it("管理 has 「← 服务」 back to the entry; the crumbs read 服务 › 管理 with 服务 a link", async () => {
    act(() => node.querySelector<HTMLButtonElement>("[data-services-back]")!.click());
    expect(fx.state.openPage).toHaveBeenLastCalledWith("services.page", {});
    const { useServicesTitle } = await import("../src/renderer/src/modules/services/title");
    let crumbs: unknown = null;
    const Probe = ({ params }: { params: Record<string, unknown> }) => { crumbs = useServicesTitle(params as never); return null; };
    await act(async () => root.render(h(Probe, { params: { view: "manage" } })));
    expect(crumbs).toEqual([{ text: "services.nav", to: { page: "services.page", params: {} } }, { text: "services.manage.crumb" }]);
    await act(async () => root.render(h(Probe, { params: {} })));
    expect(crumbs).toEqual([{ text: "services.nav" }]);
  });
});

describe("filters", () => {
  it("「常驻且 30 天未用」: running, never stopping, no cutex visit for 30 days", async () => {
    const chip = node.querySelector<HTMLButtonElement>("[data-services-waste]")!;
    expect(chip.getAttribute("data-services-waste")).toBe("2");
    await act(async () => chip.click());
    expect(names().sort()).toEqual(["Old Dashboard", "Scraper UI"]);
    await act(async () => chip.click());
    expect(names()).toHaveLength(8);
  });

  it("by project, and 未归属项目", async () => {
    const select = [...node.querySelectorAll<HTMLSelectElement>("select")].find((s) => [...s.options].some((o) => o.textContent === "services.projectFilter.all"))!;
    await act(async () => { select.value = "p2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(names().sort()).toEqual(["Read Only", "Scraper UI"]);
    await act(async () => { select.value = select.options[select.options.length - 1]!.value; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(names().sort()).toEqual(["Container", "Docs", "Temp Preview", "Two Weeks"]);
  });
});

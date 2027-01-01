// @vitest-environment jsdom
// 设置 › 外部 MCP (r311): 删除 is armed, refused while agents still have the service attached (named from cutex's
// targetSessionIds); 记录 pages the audit; a host that can't read the audit shows neither (as before r311).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  const calls = { registeredMcp: vi.fn(), deleteMcpService: vi.fn(), registeredMcpAudit: vi.fn() };
  return { ...calls, all: Object.values(calls), api: calls };
});
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  useTargetApi: () => fx.api,
  useTargetFeatures: () => new Set(["registered-mcp"]),
  useTargetHostId: () => "local",
  useTargetSidebar: () => ({ active: [{ cutexSessionId: "eva", displayName: "Eva" }, { cutexSessionId: "lead", displayName: "Lead" }, { cutexSessionId: "kai", displayName: "Kai" }], retired: [] }),
}));
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({ usePa: (select: (s: unknown) => unknown) => select({ assistants: [], byHost: {} }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key) }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => {
  const pass = ({ children }: { children?: unknown }) => h("div", null, children as never);
  return {
    Section: ({ children, title, actions }: { children?: unknown; title: string; actions?: unknown }) => h("section", { "data-title": title }, actions as never, children as never),
    ListRow: ({ title, detail, actions, below }: Record<string, unknown>) => h("div", null, title as never, detail as never, actions as never, below as never),
    ArmedRemove: ({ title, onRemove, disabled }: { title: string; onRemove(): void; disabled?: boolean }) => h("button", { "data-armed": title, disabled, onClick: onRemove }),
    RemoveButton: ({ title, onRemove, disabled }: { title: string; onRemove(): void; disabled?: boolean }) => h("button", { "data-remove": title, disabled, onClick: onRemove }),
    Button: ({ children, onClick, disabled }: { children?: unknown; onClick(): void; disabled?: boolean }) => h("button", { "data-button": "", onClick, disabled }, children as never),
    IconButton: ({ children, onClick }: { children?: unknown; onClick(): void }) => h("button", { onClick }, children as never),
    AddButton: ({ children }: { children?: unknown }) => h("button", null, children as never),
    RefreshButton: () => h("button"),
    EmptyState: pass, ErrorNote: pass, Loading: () => null, InfoTip: pass, SettingRow: pass, SettingsGroup: pass,
    Checkbox: () => null, Segmented: () => null, Select: () => null, TextArea: () => null,
    TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
    Card: pass, SubPageRow: ({ title, onOpen }: { title: unknown; onOpen(): void }) => h("button", { "data-settings-subpage": "", onClick: onOpen }, title as never),
    ListFilter: () => null,
  };
});
vi.mock("../src/renderer/src/components/settings/McpServerForm", () => ({ FieldBlock: () => null, MapEditor: () => null }));

import { RegisteredMcpPage } from "../src/renderer/src/components/settings/RegisteredMcpSettings";

const SHA = "a".repeat(64);
const service = (id: string, name: string) => ({ id, name, description: "d", dataScope: "s", transport: "stdio", version: "1", definitionSha256: SHA, revision: 3 });
const state = (services = [service("baidu_netdisk", "百度网盘"), service("notion_docs", "Notion")]) => ({ ok: true, value: { contractVersion: 1, revision: 6, services, grants: [] } });
const entry = (action: string, actor: { kind: string; sessionId: string | null }, targetSessionId: string | null = null) => ({ at: "2026-12-02T03:04:05Z", actor, action, serviceId: "baidu_netdisk", targetSessionId, definitionSha256: SHA, revision: 5 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = (all?: "services" | "grants") => act(async () => root.render(h(RegisteredMcpPage, { all })));
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());

describe("设置 › 外部 MCP · 删除 and 记录", () => {
  beforeEach(() => {
    for (const f of fx.all) f.mockReset();
    fx.registeredMcp.mockResolvedValue(state());
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
  });
  afterEach(() => { act(() => root.unmount()); div.remove(); });

  it("a host without the audit shows no 删除 and no 记录", async () => {
    fx.registeredMcpAudit.mockResolvedValue({ ok: false, code: "unsupported", message: "" });
    await render();
    expect(div.querySelector('[data-registered-service="baidu_netdisk"]')).not.toBeNull();
    expect(div.querySelector("[data-registered-delete]")).toBeNull();
    expect(div.querySelector('[data-title="codex-config.registered.audit"]')).toBeNull();
  });

  it("lists who did what to which service (and agent), and loads earlier pages", async () => {
    fx.registeredMcpAudit
      .mockResolvedValueOnce({ ok: true, value: { items: [entry("enable", { kind: "agent", sessionId: "kai" }, "eva"), entry("register", { kind: "owner", sessionId: null })], nextCursor: "2" } })
      .mockResolvedValueOnce({ ok: true, value: { items: [entry("grant", { kind: "owner", sessionId: null }, "lead")], nextCursor: null } });
    await render();
    expect(fx.registeredMcpAudit).toHaveBeenLastCalledWith(null);
    const rows = () => [...div.querySelectorAll("[data-registered-audit-entry]")].map((e) => e.textContent);
    expect(rows()).toEqual([
      expect.stringMatching(/Kai.*audit\.action\.enable.*百度网盘.*audit\.for:Eva/),
      expect.stringMatching(/audit\.owner.*audit\.action\.register.*百度网盘/),
    ]);
    await click(div.querySelector('[data-title="codex-config.registered.audit"] [data-button]'));
    expect(fx.registeredMcpAudit).toHaveBeenLastCalledWith("2");
    expect(rows()).toHaveLength(3);
    expect(rows()[2]).toMatch(/audit\.action\.grant.*audit\.for:Lead/);
    expect(div.querySelector('[data-title="codex-config.registered.audit"] [data-button]')).toBeNull();
  });

  it("deletes at the catalog revision and reloads", async () => {
    fx.registeredMcpAudit.mockResolvedValue({ ok: true, value: { items: [], nextCursor: null } });
    fx.deleteMcpService.mockResolvedValue({ ok: true, value: { revision: 7 } });
    await render();
    fx.registeredMcp.mockResolvedValue(state([service("notion_docs", "Notion")]));
    await click(div.querySelector('[data-registered-delete="baidu_netdisk"] button'));
    expect(fx.deleteMcpService).toHaveBeenCalledWith("baidu_netdisk", 6);
    expect(div.querySelector('[data-registered-service="baidu_netdisk"]')).toBeNull();
    expect(fx.registeredMcpAudit).toHaveBeenCalledTimes(2);
  });

  it("a service still attached is refused under its row, naming the agents", async () => {
    fx.registeredMcpAudit.mockResolvedValue({ ok: true, value: { items: [], nextCursor: null } });
    fx.deleteMcpService.mockResolvedValue({ ok: false, code: "registered_mcp_service_attached", message: "", targetSessionIds: ["eva", "lead"] });
    await render();
    await click(div.querySelector('[data-registered-delete="notion_docs"] button'));
    const note = div.querySelector('[data-registered-service="notion_docs"] [data-registered-delete-error]');
    expect(note?.textContent).toBe("codex-config.registered.error.registered_mcp_service_attached:Evacodex-config.registered.listSepLead");
    expect(div.querySelector('[data-registered-service="baidu_netdisk"] [data-registered-delete-error]')).toBeNull();
    expect(div.querySelector('[data-registered-service="notion_docs"]')).not.toBeNull();
  });
});

// 长列表 batch 1: the card shows 5 services by name and 「全部（M）›」; the sub-pages list every service and every grant of
// a service (inventory §2 #18 「谁可以替哪个 Maid 开关」), each with a filter.
describe("设置 › 外部 MCP · long lists", () => {
  const many = Array.from({ length: 8 }, (_, i) => service(`svc_${i}`, `Service ${8 - i}`));
  beforeEach(() => {
    for (const f of fx.all) f.mockReset();
    fx.registeredMcpAudit.mockResolvedValue({ ok: false, code: "unsupported", message: "" });
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
  });
  afterEach(() => { act(() => root.unmount()); div.remove(); });
  const ids = () => [...div.querySelectorAll<HTMLElement>("[data-registered-service]")].map((el) => el.dataset.registeredService);
  const type = (value: string) => act(async () => {
    const input = div.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  it("the card: the first 5 by name and 全部 (8)", async () => {
    fx.registeredMcp.mockResolvedValue(state(many));
    await render();
    expect(ids()).toEqual(["svc_7", "svc_6", "svc_5", "svc_4", "svc_3"]);
    expect(div.querySelector("[data-settings-subpage]")?.textContent).toBe("list.all:8");
  });
  it("the services sub-page: all 8 and a filter", async () => {
    fx.registeredMcp.mockResolvedValue(state(many));
    await render("services");
    expect(ids()).toHaveLength(8);
    await type("Service 2");
    expect(ids()).toEqual(["svc_6"]);
  });
  it("the grants sub-page: every grant of the service, by name, with a filter", async () => {
    const grants = Array.from({ length: 7 }, (_, i) => ({ serviceId: "baidu_netdisk", actorSessionId: "eva", targetSessionId: `t${i}`, enable: true, disable: true }));
    fx.registeredMcp.mockResolvedValue({ ok: true, value: { contractVersion: 1, revision: 6, services: [service("baidu_netdisk", "百度网盘")], grants } });
    await render("grants");
    const rows = () => [...div.querySelectorAll<HTMLElement>("[data-registered-grant]")].map((el) => el.dataset.registeredGrant);
    expect(rows()).toHaveLength(7);
    await type("t3");
    expect(rows()).toEqual(["eva>t3"]);
  });
  // Review 4157ce3b3 P2-5: a 删除 refused after the person turned the page is said in the bar with the service's name.
  it("a 删除 refused after its row left the page: the bar says it with the name; the row says it once back", async () => {
    const services = Array.from({ length: 25 }, (_, i) => service(`svc_${String(i).padStart(2, "0")}`, `Service ${String(i).padStart(2, "0")}`));
    fx.registeredMcp.mockResolvedValue(state(services));
    fx.registeredMcpAudit.mockResolvedValue({ ok: true, value: { items: [], nextCursor: null } });
    let release!: () => void;
    fx.deleteMcpService.mockImplementation(() => new Promise((r) => { release = () => r({ ok: false, code: "registered_mcp_service_attached", message: "", targetSessionIds: ["eva"] }); }));
    await render("services");
    await click(div.querySelector('[data-registered-delete="svc_01"] button'));
    await click(div.querySelector("[data-list-page-next]"));
    await act(async () => release());
    const away = div.querySelector('[data-registered-failed-away="svc_01"]');
    expect(away?.textContent).toContain("Service 01");
    expect(away?.textContent).toContain("registered_mcp_service_attached");
    await click(div.querySelector("[data-list-page-prev]"));
    expect(div.querySelector('[data-registered-service="svc_01"] [data-registered-delete-error]')?.textContent).toContain("registered_mcp_service_attached");
    fx.deleteMcpService.mockReset();
  });

  // Review f9c359c46 P2-4: a version conflict on 删除 reads the list again and is said at the service's row (or the
  // bar), not at the page's top.
  it("a 删除 version conflict is said under its row after the list is read again, not at the page's top", async () => {
    const services = Array.from({ length: 25 }, (_, i) => service(`svc_${String(i).padStart(2, "0")}`, `Service ${String(i).padStart(2, "0")}`));
    fx.registeredMcp.mockResolvedValue(state(services));
    fx.registeredMcpAudit.mockResolvedValue({ ok: true, value: { items: [], nextCursor: null } });
    fx.deleteMcpService.mockResolvedValue({ ok: false, code: "revision_conflict", message: "" });
    await render("services");
    const reads = fx.registeredMcp.mock.calls.length;
    await click(div.querySelector('[data-registered-delete="svc_19"] button'));
    expect(fx.registeredMcp.mock.calls.length).toBe(reads + 1);
    expect(div.querySelector('[data-registered-service="svc_19"] [data-registered-delete-error="svc_19"]')).not.toBeNull();
    // Said only where it is tied to the service (its row, or the bar naming it), not as the page's own error.
    const conflict = div.querySelector('[data-registered-delete-error="svc_19"]')!.textContent!;
    const clone = div.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-registered-delete-error], [data-registered-failed-away]").forEach((n) => n.remove());
    expect(clone.textContent).not.toContain(conflict);
    // Turned away from its page: the bar names the service.
    await click(div.querySelector("[data-list-page-next]"));
    expect(div.querySelector('[data-registered-failed-away="svc_19"]')?.textContent).toContain("Service 19");
    fx.deleteMcpService.mockReset();
  });
});

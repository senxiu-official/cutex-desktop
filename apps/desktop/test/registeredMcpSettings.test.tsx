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
    Checkbox: () => null, Segmented: () => null, Select: () => null, TextArea: () => null, TextInput: () => null,
  };
});
vi.mock("../src/renderer/src/components/settings/CapabilitiesSettings", () => ({ FieldBlock: () => null, MapEditor: () => null }));

import { RegisteredMcpPage } from "../src/renderer/src/components/settings/RegisteredMcpSettings";

const SHA = "a".repeat(64);
const service = (id: string, name: string) => ({ id, name, description: "d", dataScope: "s", transport: "stdio", version: "1", definitionSha256: SHA, revision: 3 });
const state = (services = [service("baidu_netdisk", "百度网盘"), service("notion_docs", "Notion")]) => ({ ok: true, value: { contractVersion: 1, revision: 6, services, grants: [] } });
const entry = (action: string, actor: { kind: string; sessionId: string | null }, targetSessionId: string | null = null) => ({ at: "2026-12-02T03:04:05Z", actor, action, serviceId: "baidu_netdisk", targetSessionId, definitionSha256: SHA, revision: 5 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = () => act(async () => root.render(h(RegisteredMcpPage)));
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

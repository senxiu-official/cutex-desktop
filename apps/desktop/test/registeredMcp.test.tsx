// @vitest-environment jsdom
// 外部 MCP (cutex `registered-mcp`, owner 2026-12-02): the wire parsers, what the owner's review shows (names, never secret
// values), the draft as a whole server table, who can be granted, and the agent MCP dialog's section — attachments with
// their state, add from the catalog with its current digest, remove by the attached digest.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ agentMcp: vi.fn(), setAgentRegisteredMcp: vi.fn(), registeredMcp: vi.fn(), session: null as unknown, features: new Set<string>() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} }, apiFor: () => ({ agentMcp: fx.agentMcp, setAgentRegisteredMcp: fx.setAgentRegisteredMcp, registeredMcp: fx.registeredMcp }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: unknown) => unknown) => select({}), sidebarOf: () => ({ active: fx.session ? [fx.session, { cutexSessionId: "kai", displayName: "Kai" }] : [], retired: [] }), featuresOf: () => fx.features }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key) }) }));
vi.mock("../src/renderer/src/lib/hostSwitch", () => ({ captureHostAction: () => () => true, onHostReset: () => () => {}, onHostSwitch: () => () => {} }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ closeDialog: vi.fn() }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Toggle: ({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label?: string }) => h("button", { role: "switch", "aria-checked": checked, "aria-label": label, onClick: () => onChange(!checked) }),
  InfoTip: ({ children }: { children: unknown }) => h("span", { "data-info": "" }, children as string),
  Select: ({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange(v: string): void }) =>
    h("select", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }, options.map((o) => h("option", { key: o.value, value: o.value }, o.label))),
}));
import { agentMcpView } from "../src/shared/sessionMcp";
import { definitionProblems, definitionReview, parseActor, parseAttachments, parseAuditPage, parseRegisteredState, REGISTERED_MCP_FEATURE, type RegisteredMcpDefinition } from "../src/shared/registeredMcp";
import { registerDialogOptions, registerPromptText } from "../src/main/registeredMcpPrompt";
import { emptyMcpDraft, mcpDraftConfig } from "../src/renderer/src/lib/codexTools";
import { mcpOperators, mcpTargets } from "../src/renderer/src/lib/registeredMcpAgents";
import { noteMcpStartup, useAgentMcpLive } from "../src/renderer/src/lib/agentMcpLive";
import { AgentMcpDialog } from "../src/renderer/src/components/AgentMcpDialog";
import { zhCN as configZh } from "../src/renderer/src/modules/codex-config/i18n";
import { en as configEn } from "../src/renderer/src/modules/codex-config/i18n.en";
import { zhCN as agentZh } from "../src/renderer/src/modules/agent-config/i18n";
import { en as agentEn } from "../src/renderer/src/modules/agent-config/i18n.en";

const SHA = "a".repeat(64);
const OLD = "b".repeat(64);
const service = { id: "baidu_netdisk", name: "百度网盘", description: "d", dataScope: "只读资料", transport: "stdio", version: "1.2.0", definitionSha256: SHA, revision: 3 };
const grant = { actorSessionId: "kai", targetSessionId: "eva", serviceId: "baidu_netdisk", definitionSha256: SHA, enable: true, disable: false };
const definition = (config: Record<string, unknown>): RegisteredMcpDefinition => ({ name: "百度网盘", description: "d", dataScope: "只读资料", version: "1.2.0", config });

describe("registered MCP wire", () => {
  it("reads the catalog and the grants (one revision)", () => {
    const state = parseRegisteredState({ contractVersion: 1, revision: 6, items: [service, { id: "x" }] }, { revision: 7, items: [grant, { actorSessionId: "a" }] });
    expect(state).toEqual({ contractVersion: 1, revision: 7, services: [service], grants: [grant] });
    expect(parseRegisteredState({ revision: 1 }, { items: [] })).toBeNull();
  });

  it("reads attachments and refusals from the effective view; an older cutex has none", () => {
    const e = { registered: [{ serviceId: "baidu_netdisk", definitionSha256: SHA, serverName: "registered_baidu_netdisk", definitionChanged: true }, { serviceId: 3 }], registeredRefusals: [{ serviceId: "baidu_netdisk", refusalCode: "registered_mcp_name_collision" }] };
    expect(parseAttachments(e)).toEqual({ registered: [{ serviceId: "baidu_netdisk", definitionSha256: SHA, serverName: "registered_baidu_netdisk", definitionChanged: true, enabledBy: null, enabledAt: null }], registeredRefusals: [{ serviceId: "baidu_netdisk", refusalCode: "registered_mcp_name_collision" }] });
    expect(parseAttachments({ servers: [] })).toEqual({ registered: [], registeredRefusals: [] });
    expect(agentMcpView("a", { revision: 1 }, { servers: [], ...e })!.registered).toHaveLength(1);
  });

  it("checks what cutex would refuse before the owner's review", () => {
    expect(definitionProblems("baidu_netdisk", definition({ command: "npx" }))).toEqual([]);
    expect(definitionProblems("Baidu-Disk", definition({ command: "npx" }))).toEqual(["id"]);
    expect(definitionProblems("x".repeat(41), definition({ command: "npx" }))).toEqual(["id"]);
    expect(definitionProblems("x", { ...definition({ url: "https://x" }), version: " " })).toEqual(["version"]);
    expect(definitionProblems("x", definition({}))).toEqual(["config"]);
    expect(definitionProblems("x", definition({ command: "a", url: "b" }))).toEqual(["config"]);
    expect(definitionProblems("x", definition({ command: "a", enabled: false }))).toEqual(["config"]);
  });

  it("the review names env values and headers but never shows their values", () => {
    const stdio = definitionReview(definition({ command: "npx", args: ["-y", "@baidu/netdisk mcp"], env: { TOKEN: "s3cret" } }));
    expect(stdio).toEqual({ transport: "stdio", target: 'npx -y "@baidu/netdisk mcp"', cwd: null, envNames: ["TOKEN"], headerNames: [], envRefs: [] });
    const http = definitionReview(definition({ url: "https://x/mcp", http_headers: { Authorization: "Bearer s3cret" }, bearer_token_env_var: "MY_TOKEN" }));
    expect(http).toMatchObject({ transport: "streamableHttp", target: "https://x/mcp", headerNames: ["Authorization"], envRefs: ["MY_TOKEN"] });
    for (const locale of ["zh-CN", "zh-Hant-TW", "en"]) {
      const text = registerPromptText(locale, "baidu_netdisk", definition({ command: "npx", args: ["-y"], env: { TOKEN: "s3cret" } }), false);
      const all = JSON.stringify(text);
      expect(all).toContain("npx -y");
      expect(all).toContain("TOKEN");
      expect(all).toContain("1.2.0");
      expect(all).toContain("只读资料");
      expect(all).not.toContain("s3cret");
    }
    expect(registerPromptText("zh-CN", "x", definition({ url: "https://x" }), true).detail).toContain("原有的授权全部失效");
    // Cancel is first and the default.
    const options = registerDialogOptions(registerPromptText("en", "x", definition({ url: "https://x" }), false));
    expect(options).toMatchObject({ buttons: ["Cancel", "Register"], defaultId: 0, cancelId: 0 });
  });

  it("a form draft is one whole server table", () => {
    expect(mcpDraftConfig({ ...emptyMcpDraft(), command: " npx ", args: "-y\n@baidu/netdisk-mcp\n", env: [{ key: "TOKEN", value: "v", existing: false, kept: false }, { key: " ", value: "x", existing: false, kept: false }] }))
      .toEqual({ command: "npx", args: ["-y", "@baidu/netdisk-mcp"], env: { TOKEN: "v" } });
    expect(mcpDraftConfig({ ...emptyMcpDraft(), transport: "http", url: "https://x", httpHeaders: [{ key: "Authorization", value: "Bearer t", existing: false, kept: false }], startupTimeoutSec: 20 }))
      .toEqual({ url: "https://x", http_headers: { Authorization: "Bearer t" }, startup_timeout_sec: 20 });
  });

  it("operators are the host's assistants and seated Directors; targets are live non-ACP agents", () => {
    const snapshot = {
      active: [
        { cutexSessionId: "kai", displayName: "Kai" },
        { cutexSessionId: "eva", displayName: "Eva" },
        { cutexSessionId: "lead", displayName: "Lead" },
        { cutexSessionId: "kimi", displayName: "Kimi", runtime: { backend: "kimi" } },
      ],
      retired: [],
      projects: { projects: [{ project_id: "desktop", director_cutex_session_id: "eva", presentation: { display_name: "cutex-desktop" } }, { project_id: "notes", director_cutex_session_id: null, presentation: { display_name: "notes" } }] },
    } as never;
    expect(mcpOperators(snapshot, new Set(["kai", "gone"]))).toEqual([
      { sessionId: "kai", name: "Kai", kind: "assistant", project: null },
      { sessionId: "eva", name: "Eva", kind: "director", project: "cutex-desktop" },
    ]);
    expect(mcpTargets(snapshot).map((t) => t.sessionId)).toEqual(expect.arrayContaining(["eva", "kai", "lead"]));
    expect(mcpTargets(null)).toEqual([]);
  });

  it("reads who turned an attachment on and when; an attachment from before r311 has neither", () => {
    const { registered } = parseAttachments({ registered: [
      { serviceId: "baidu_netdisk", definitionSha256: SHA, serverName: "registered_baidu_netdisk", enabledBy: { kind: "agent", sessionId: "kai" }, enabledAt: "2026-12-02T03:04:05Z" },
      { serviceId: "notion_docs", definitionSha256: OLD, serverName: "registered_notion_docs", enabledBy: null, enabledAt: null },
      { serviceId: "older", definitionSha256: OLD, serverName: "registered_older" },
    ] });
    expect(registered.map((a) => [a.enabledBy, a.enabledAt])).toEqual([[{ kind: "agent", sessionId: "kai" }, "2026-12-02T03:04:05Z"], [null, null], [null, null]]);
    expect(parseActor({ kind: "owner" })).toEqual({ kind: "owner", sessionId: null });
    expect(parseActor({ sessionId: "kai" })).toBeNull();
  });

  it("reads an audit page, newest first, skipping malformed entries; the cursor is passed back as a string", () => {
    const page = parseAuditPage({ items: [
      { at: "2026-12-02T03:00:00Z", actor: { kind: "owner" }, action: "delete", serviceId: "baidu_netdisk", definitionSha256: SHA, revision: 9 },
      { at: "2026-12-02T02:00:00Z", actor: { kind: "agent", sessionId: "kai" }, action: "enable", serviceId: "baidu_netdisk", targetSessionId: "eva", definitionSha256: SHA, revision: 8 },
      { at: "2026-12-02T01:00:00Z", action: "grant", serviceId: "x" },
    ], nextCursor: 42 })!;
    expect(page.items.map((e) => [e.action, e.actor.kind, e.actor.sessionId, e.targetSessionId, e.revision])).toEqual([["delete", "owner", null, null, 9], ["enable", "agent", "kai", "eva", 8]]);
    expect(page.nextCursor).toBe("42");
    expect(parseAuditPage({ items: [], nextCursor: null })).toEqual({ items: [], nextCursor: null });
    expect(parseAuditPage({ entries: [] })).toBeNull();
  });

  it("every string has zh-CN and en", () => {
    const pairs: [Record<string, string>, Record<string, string>, string][] = [[configZh, configEn, "codex-config.registered"], [agentZh, agentEn, "agent-config.mcp.registered."]];
    for (const [zh, en, prefix] of pairs) {
      const keys = Object.keys(zh).filter((k) => k.startsWith(prefix));
      expect(keys.length).toBeGreaterThan(10);
      for (const k of keys) expect(en[k], k).toBeTruthy();
    }
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = () => act(async () => root.render(h(AgentMcpDialog, { sessionId: "eva", hostId: "h", resolve: () => {} })));
const effective = (registered: unknown[], refusals: unknown[] = []) => ({
  appliesOn: "next launch",
  servers: [
    { name: "github", layer: "global", layers: ["global"], enabled: true, disabledBy: null, config: { url: "https://x" } },
    { name: "registered_baidu_netdisk", layer: "agent", layers: ["agent"], enabled: true, disabledBy: null, config: { command: "<redacted>" } },
  ],
  registered,
  registeredRefusals: refusals,
});
const view = (registered: unknown[], refusals: unknown[] = [], revision = 4) => agentMcpView("eva", { revision, disabled: [], servers: {} }, effective(registered, refusals))!;
const attached = (sha = SHA, changed = false) => ({ serviceId: "baidu_netdisk", definitionSha256: sha, serverName: "registered_baidu_netdisk", definitionChanged: changed });

describe("agent MCP dialog · 外部 MCP", () => {
  beforeEach(() => {
    useAgentMcpLive.setState({ byKey: {} });
    fx.agentMcp.mockReset();
    fx.setAgentRegisteredMcp.mockReset();
    fx.registeredMcp.mockReset();
    fx.features = new Set([REGISTERED_MCP_FEATURE]);
    fx.session = { cutexSessionId: "eva", displayName: "Eva", runtime: { status: "online", runtimeGeneration: 2 } };
    fx.registeredMcp.mockResolvedValue({ ok: true, value: { contractVersion: 1, revision: 6, services: [service, { ...service, id: "notion_docs", name: "Notion", definitionSha256: "c".repeat(64) }], grants: [grant] } });
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
  });
  afterEach(() => { act(() => root.unmount()); div.remove(); });

  it("lists attachments apart from the plain servers, with who may switch them", async () => {
    // The agent reported its servers this run, not the registered one: it was attached after the start.
    noteMcpStartup("h", "eva", 2, { name: "github", status: "ready", error: null, at: null });
    fx.agentMcp.mockResolvedValue({ ok: true, view: view([attached()]) });
    await render();
    expect(div.querySelector('[data-mcp-server="registered_baidu_netdisk"]')).toBeNull();
    const row = div.querySelector('[data-registered-attachment="baidu_netdisk"]')!;
    expect(row.textContent).toContain("百度网盘");
    expect(row.textContent).toContain("1.2.0");
    expect(row.textContent).toContain("aaaaaaaaaaaa");
    expect(row.querySelector("[data-mcp-pending]")).not.toBeNull();
    expect(row.textContent).toContain("agent-config.mcp.registered.grantedTo:agent-config.mcp.registered.grantee:Kai");
    // Only services not attached yet can be added.
    expect([...div.querySelectorAll("[data-registered-add] option")].map((o) => (o as HTMLOptionElement).value)).toEqual(["", "notion_docs"]);
  });

  it("says who turned an attachment on and when; nothing when the host doesn't report it", async () => {
    fx.agentMcp.mockResolvedValue({ ok: true, view: view([{ ...attached(), enabledBy: { kind: "agent", sessionId: "kai" }, enabledAt: "2026-12-02T03:04:05Z" }, { ...attached(), serviceId: "notion_docs", enabledBy: { kind: "owner" }, enabledAt: "2026-12-01T03:04:05Z" }]) });
    await render();
    const kai = div.querySelector('[data-registered-attachment="baidu_netdisk"] [data-registered-enabled-by]')!;
    expect(kai.textContent).toMatch(/^agent-config\.mcp\.registered\.enabledBy:Kai,\S/);
    expect(div.querySelector('[data-registered-attachment="notion_docs"] [data-registered-enabled-by]')!.textContent).toContain("enabledBy:agent-config.mcp.registered.you,");
    await act(async () => root.render(h("div")));
    fx.agentMcp.mockResolvedValue({ ok: true, view: view([attached()]) });
    await render();
    expect(div.querySelector('[data-registered-attachment="baidu_netdisk"]')).not.toBeNull();
    expect(div.querySelector("[data-registered-enabled-by]")).toBeNull();
  });

  it("an edited service and a refused one say so; a running one isn't pending", async () => {
    noteMcpStartup("h", "eva", 2, { name: "registered_baidu_netdisk", status: "ready", error: null, at: null });
    fx.agentMcp.mockResolvedValue({ ok: true, view: view([attached(OLD, true)], [{ serviceId: "baidu_netdisk", refusalCode: "registered_mcp_name_collision" }]) });
    await render();
    const row = div.querySelector('[data-registered-attachment="baidu_netdisk"]')!;
    expect(row.querySelector("[data-registered-changed]")).not.toBeNull();
    expect(row.querySelector("[data-registered-refused]")).not.toBeNull();
    expect(row.querySelector("[data-mcp-pending]")).toBeNull();
    expect(row.textContent).toContain("bbbbbbbbbbbb");
  });

  it("adds with the catalog's digest and removes by the attached one, at the agent scope revision", async () => {
    fx.agentMcp.mockResolvedValue({ ok: true, view: view([attached(OLD, true)]) });
    fx.setAgentRegisteredMcp.mockResolvedValue({ ok: true, view: view([], [], 5) });
    await render();
    await act(async () => (div.querySelector('[data-registered-attachment] button[aria-label]') as HTMLButtonElement).click());
    expect(fx.setAgentRegisteredMcp).toHaveBeenLastCalledWith("eva", { serviceId: "baidu_netdisk", definitionSha256: OLD, enabled: false }, 4);
    fx.setAgentRegisteredMcp.mockResolvedValue({ ok: true, view: view([attached()], [], 6) });
    const select = div.querySelector("[data-registered-add] select") as HTMLSelectElement;
    await act(async () => {
      select.value = "baidu_netdisk";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(fx.setAgentRegisteredMcp).toHaveBeenLastCalledWith("eva", { serviceId: "baidu_netdisk", definitionSha256: SHA, enabled: true }, 5);
    expect(div.querySelector("[data-registered-attachment] [data-mcp-pending]")).not.toBeNull();
  });

  it("a refusal shows cutex's reason; a host without the capability shows no section", async () => {
    fx.agentMcp.mockResolvedValue({ ok: true, view: view([]) });
    fx.setAgentRegisteredMcp.mockResolvedValue({ ok: false, code: "registered_mcp_name_collision", message: "" });
    await render();
    const select = div.querySelector("[data-registered-add] select") as HTMLSelectElement;
    await act(async () => {
      select.value = "baidu_netdisk";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(div.querySelector('[role="alert"]')!.textContent).toBe("agent-config.mcp.error.registered_mcp_name_collision");
    act(() => root.unmount());
    root = createRoot(div);
    fx.features = new Set();
    await render();
    expect(div.querySelector("[data-registered-mcp]")).toBeNull();
    expect(fx.registeredMcp).toHaveBeenCalledTimes(1);
  });
});
